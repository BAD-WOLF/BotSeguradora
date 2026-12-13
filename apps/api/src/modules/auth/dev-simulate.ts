import { and, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db, schema } from '../../db/client.js';
import { createInboundHandler, recordMessage } from '../../gateway/inbound.js';
import { prepareReminder } from '../scheduling/reminders.js';
import type { SessionManager } from '../../gateway/session-manager.js';
import { authenticate, requireRole } from '../../http/auth.js';
import { parse } from '../../http/zod.js';
import { notFound } from '../../lib/errors.js';
import { simulatedAllowed } from '../verification/service.js';

/**
 * Cliente de mentira mandando mensagem, só em desenvolvimento e nos testes (nunca em produção).
 * Passa pelo caminho de verdade (contato, conversa, robô, agenda no banco, eventos em tempo real);
 * só o WhatsApp é simulado: as respostas do robô ficam gravadas e voltam aqui, sem sair para lugar nenhum.
 * É o que o vídeo do "Como usar" usa para mostrar um cliente agendando sozinho.
 */
export default async function devSimulateRoutes(app: FastifyInstance) {
  if (!simulatedAllowed()) return;
  const Body = z.object({
    instanceId: z.string().uuid(),
    text: z.string().min(1).max(500),
    name: z.string().max(60).default('Cliente'),
    phone: z.string().regex(/^\d{10,15}$/).default('5571999990000'),
  });
  app.post('/dev/simulate-inbound', { schema: { hide: true }, preHandler: [authenticate, requireRole('owner', 'admin')] }, async (req) => {
    const b = parse(Body, req.body);
    const [inst] = await db.select().from(schema.waInstances).where(and(eq(schema.waInstances.id, b.instanceId), eq(schema.waInstances.tenantId, req.auth.tenantId)));
    if (!inst) throw notFound('WhatsApp');
    const replies: string[] = [];
    const fake = {
      sendText: async (_i: string, _to: string, text: string) => {
        replies.push(text);
        return `sim-${Date.now()}-${replies.length}`;
      },
      sendImage: async (_i: string, _to: string, _img: Buffer, caption?: string) => {
        replies.push(caption ?? '[foto]');
        return `sim-${Date.now()}-${replies.length}`;
      },
    } as unknown as SessionManager;
    await createInboundHandler(() => fake)({
      instanceId: inst.id,
      tenantId: inst.tenantId,
      text: b.text,
      sock: {} as never,
      msg: { key: { remoteJid: `${b.phone}@s.whatsapp.net`, id: `sim${Date.now()}${Math.random()}`, fromMe: false }, pushName: b.name, message: { conversation: b.text } } as never,
    });
    return { replies };
  });

  // lembrete agora (sem esperar a véspera): mesma mensagem do worker, gravada na conversa como se tivesse saído
  const Reminder = z.object({ appointmentId: z.string().uuid() });
  app.post('/dev/reminder-now', { schema: { hide: true }, preHandler: [authenticate, requireRole('owner', 'admin')] }, async (req) => {
    const { appointmentId } = parse(Reminder, req.body);
    const [a] = await db.select({ tenantId: schema.appointments.tenantId }).from(schema.appointments).where(eq(schema.appointments.id, appointmentId));
    if (!a || a.tenantId !== req.auth.tenantId) throw notFound('Agendamento');
    const r = await prepareReminder(appointmentId);
    if (typeof r === 'string') return { sent: false, reason: r };
    const [conv] = await db
      .select({ id: schema.conversations.id })
      .from(schema.conversations)
      .where(and(eq(schema.conversations.instanceId, r.instanceId), eq(schema.conversations.contactId, r.contactId)));
    if (conv) await recordMessage({ tenantId: r.tenantId, conversationId: conv.id, direction: 'out', body: r.text, fromBot: true });
    return { sent: true, text: r.text };
  });
}
