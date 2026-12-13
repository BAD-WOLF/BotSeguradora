import { assertPhoneVerified } from '../verification/service.js';
import { and, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db, schema } from '../../db/client.js';
import { authenticate, requireRole } from '../../http/auth.js';
import { docs, IdParams, parse } from '../../http/zod.js';
import { audit } from '../../lib/audit.js';
import { badRequest, notFound } from '../../lib/errors.js';
import { sendWaCommand } from '../../lib/queues.js';
import { assertWithinLimit, canSendMessages, incrementMessageUsage } from '../billing/plans.js';
import { assertMediaOwned } from '../media/service.js';

const Create = z.object({ name: z.string().min(1).max(60), flowId: z.string().uuid().nullable().optional() });
const Update = z.object({ name: z.string().min(1).max(60).optional(), flowId: z.string().uuid().nullable().optional() });
const Connect = z.object({ pairingPhone: z.string().regex(/^\+?\d{10,15}$/).optional() });
const Send = z
  .object({
    // número com DDI (5511999998888) ou o jid de uma pessoa; grupos, listas e canais não
    to: z.string().min(8).max(80).regex(/^(\+?\d{8,15}|\d{8,20}@(s\.whatsapp\.net|lid))$/, 'Informe o número com DDI, ex.: 5511999998888'),
    text: z.string().max(4096).default(''), image: z.string().regex(/^(media:[0-9a-fA-F-]{36}|https:\/\/\S+)$/).optional() })
  .refine((b) => b.text.trim() || b.image, 'Envie um texto ou uma imagem');

export default async function whatsappRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);
  const admin = { preHandler: requireRole('owner', 'admin') };

  async function own(tenantId: string, id: string) {
    const [i] = await db.select().from(schema.waInstances).where(and(eq(schema.waInstances.id, id), eq(schema.waInstances.tenantId, tenantId)));
    if (!i) throw notFound('Conexão');
    return i;
  }
  async function checkFlow(tenantId: string, flowId?: string | null) {
    if (!flowId) return;
    const [f] = await db.select({ id: schema.flows.id }).from(schema.flows).where(and(eq(schema.flows.id, flowId), eq(schema.flows.tenantId, tenantId)));
    if (!f) throw badRequest('Fluxo inválido');
  }

  app.get('/instances', docs({ tags: ['whatsapp'], summary: 'Conexões de WhatsApp' }), async (req) =>
    db.select().from(schema.waInstances).where(eq(schema.waInstances.tenantId, req.auth.tenantId)),
  );

  app.post('/instances', { ...admin, ...docs({ tags: ['whatsapp'], summary: 'Nova conexão', body: Create }) }, async (req, reply) => {
    const b = parse(Create, req.body);
    await assertWithinLimit(req.auth.tenantId, 'instances');
    await checkFlow(req.auth.tenantId, b.flowId);
    const [i] = await db.insert(schema.waInstances).values({ tenantId: req.auth.tenantId, name: b.name, flowId: b.flowId ?? null }).returning();
    reply.code(201);
    return i;
  });

  app.patch('/instances/:id', { ...admin, ...docs({ tags: ['whatsapp'], summary: 'Renomear / trocar fluxo', params: IdParams, body: Update }) }, async (req) => {
    const { id } = parse(IdParams, req.params);
    const b = parse(Update, req.body);
    await own(req.auth.tenantId, id);
    await checkFlow(req.auth.tenantId, b.flowId);
    const [i] = await db.update(schema.waInstances).set(b).where(eq(schema.waInstances.id, id)).returning();
    return i;
  });

  app.post('/instances/:id/connect', { ...admin, ...docs({ tags: ['whatsapp'], summary: 'Iniciar conexão: QR Code (evento wa:qr) ou código de pareamento (wa:pairing_code)', params: IdParams, body: Connect }) }, async (req) => {
    // teste grátis: só conecta depois de confirmar o número (um teste grátis por número)
    await assertPhoneVerified(req.auth.tenantId);
    const { id } = parse(IdParams, req.params);
    const b = parse(Connect, req.body ?? {});
    await own(req.auth.tenantId, id);
    await sendWaCommand({ type: 'connect', instanceId: id, pairingPhone: b.pairingPhone });
    return { ok: true };
  });

  app.post('/instances/:id/disconnect', { ...admin, ...docs({ tags: ['whatsapp'], summary: 'Pausar (mantém o pareamento)', params: IdParams }) }, async (req) => {
    const { id } = parse(IdParams, req.params);
    await own(req.auth.tenantId, id);
    await sendWaCommand({ type: 'disconnect', instanceId: id });
    return { ok: true };
  });

  app.post('/instances/:id/logout', { ...admin, ...docs({ tags: ['whatsapp'], summary: 'Desparear o número', params: IdParams }) }, async (req) => {
    const { id } = parse(IdParams, req.params);
    await own(req.auth.tenantId, id);
    await sendWaCommand({ type: 'logout', instanceId: id });
    await audit(req.auth.tenantId, req.auth.userId, 'instance.logout', { id });
    return { ok: true };
  });

  app.delete('/instances/:id', { ...admin, ...docs({ tags: ['whatsapp'], summary: 'Excluir conexão', params: IdParams }) }, async (req) => {
    const { id } = parse(IdParams, req.params);
    await own(req.auth.tenantId, id);
    await sendWaCommand({ type: 'logout', instanceId: id });
    // o logout roda no gateway; aguarda um pouco antes de apagar o registro
    setTimeout(() => void db.delete(schema.waInstances).where(eq(schema.waInstances.id, id)).catch(() => {}), 5000);
    return { ok: true };
  });

  app.post('/instances/:id/messages', docs({ tags: ['whatsapp'], summary: 'Enviar texto ou imagem (image: media:<id> ou URL https; text vira legenda)', params: IdParams, body: Send }), async (req) => {
    const { id } = parse(IdParams, req.params);
    const b = parse(Send, req.body);
    const i = await own(req.auth.tenantId, id);
    if (i.status !== 'connected') throw badRequest('WhatsApp não está conectado');
    if (!(await canSendMessages(req.auth.tenantId))) throw badRequest('Limite mensal de mensagens do plano atingido');
    await assertMediaOwned(req.auth.tenantId, b.image);
    await sendWaCommand({ type: 'send', instanceId: id, to: b.to, text: b.text, image: b.image, userId: req.auth.userId });
    await incrementMessageUsage(req.auth.tenantId);
    return { queued: true };
  });
}
