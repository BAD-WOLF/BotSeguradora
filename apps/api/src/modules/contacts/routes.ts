import { and, desc, eq, ilike, inArray, lt, ne, or } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db, schema } from '../../db/client.js';
import { authenticate, requireRole } from '../../http/auth.js';
import { docs, IdParams, parse } from '../../http/zod.js';
import { audit } from '../../lib/audit.js';
import { badRequest, notFound } from '../../lib/errors.js';
import { sendWaCommand } from '../../lib/queues.js';
import { emitToTenant } from '../../realtime/events.js';
import { assertMediaOwned } from '../media/service.js';

export default async function contactRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);

  const ListQ = z.object({ q: z.string().optional(), limit: z.coerce.number().int().min(1).max(200).default(50) });
  app.get('/contacts', docs({ tags: ['contatos'], summary: 'Contatos', query: ListQ }), async (req) => {
    const q = parse(ListQ, req.query);
    const conds = [eq(schema.contacts.tenantId, req.auth.tenantId)];
    if (q.q) conds.push(or(ilike(schema.contacts.name, `%${q.q}%`), ilike(schema.contacts.phone, `%${q.q}%`))!);
    return db.select().from(schema.contacts).where(and(...conds)).orderBy(desc(schema.contacts.lastMessageAt)).limit(q.limit);
  });

  // LGPD: portabilidade e eliminação dos dados do titular
  app.get('/contacts/:id/export', { preHandler: requireRole('owner', 'admin'), ...docs({ tags: ['contatos'], summary: 'LGPD: exportar dados do contato', params: IdParams }) }, async (req) => {
    const { id } = parse(IdParams, req.params);
    const [c] = await db.select().from(schema.contacts).where(and(eq(schema.contacts.id, id), eq(schema.contacts.tenantId, req.auth.tenantId)));
    if (!c) throw notFound('Contato');
    const convs = await db.select().from(schema.conversations).where(eq(schema.conversations.contactId, id));
    const msgs = [];
    for (const cv of convs) msgs.push(...(await db.select().from(schema.messages).where(eq(schema.messages.conversationId, cv.id))));
    const appts = await db.select().from(schema.appointments).where(eq(schema.appointments.contactId, id));
    const subs = await db.select().from(schema.submissions).where(eq(schema.submissions.contactId, id));
    await audit(req.auth.tenantId, req.auth.userId, 'contact.export', { id });
    return { contact: c, messages: msgs, appointments: appts, submissions: subs };
  });

  app.delete('/contacts/:id', { preHandler: requireRole('owner', 'admin'), ...docs({ tags: ['contatos'], summary: 'LGPD: eliminar contato e histórico', params: IdParams }) }, async (req) => {
    const { id } = parse(IdParams, req.params);
    await db.update(schema.appointments).set({ customerName: null, notes: null }).where(and(eq(schema.appointments.contactId, id), eq(schema.appointments.tenantId, req.auth.tenantId)));
    await db.delete(schema.submissions).where(and(eq(schema.submissions.contactId, id), eq(schema.submissions.tenantId, req.auth.tenantId)));
    await db.delete(schema.contacts).where(and(eq(schema.contacts.id, id), eq(schema.contacts.tenantId, req.auth.tenantId)));
    await audit(req.auth.tenantId, req.auth.userId, 'contact.erase', { id });
    return { ok: true };
  });

  // ---------- caixa de entrada ----------
  const ConvQ = z.object({ status: z.enum(['bot', 'human', 'closed']).optional(), limit: z.coerce.number().int().min(1).max(200).default(50) });
  app.get('/conversations', docs({ tags: ['atendimento'], summary: 'Conversas', query: ConvQ }), async (req) => {
    const q = parse(ConvQ, req.query);
    const conds = [eq(schema.conversations.tenantId, req.auth.tenantId)];
    if (q.status) conds.push(eq(schema.conversations.status, q.status));
    const rows = await db
      .select({ c: schema.conversations, contact: schema.contacts, instance: schema.waInstances.name })
      .from(schema.conversations)
      .innerJoin(schema.contacts, eq(schema.contacts.id, schema.conversations.contactId))
      .innerJoin(schema.waInstances, eq(schema.waInstances.id, schema.conversations.instanceId))
      .where(and(...conds))
      .orderBy(desc(schema.conversations.lastMessageAt))
      .limit(q.limit);
    // último agendamento de cada cliente: vira a etiqueta "Agendou" na lista de conversas
    const contactIds = [...new Set(rows.map((r) => r.c.contactId))];
    const appts = contactIds.length
      ? await db
          .select({ id: schema.appointments.id, contactId: schema.appointments.contactId, startsAt: schema.appointments.startsAt, status: schema.appointments.status, seenAt: schema.appointments.seenAt, service: schema.services.name })
          .from(schema.appointments)
          .innerJoin(schema.services, eq(schema.services.id, schema.appointments.serviceId))
          .where(and(eq(schema.appointments.tenantId, req.auth.tenantId), inArray(schema.appointments.contactId, contactIds), ne(schema.appointments.status, 'cancelled')))
          .orderBy(desc(schema.appointments.createdAt))
      : [];
    const lastAppt = new Map<string, (typeof appts)[number]>();
    for (const a of appts) if (a.contactId && !lastAppt.has(a.contactId)) lastAppt.set(a.contactId, a);
    return rows.map((r) => {
      const a = lastAppt.get(r.c.contactId);
      return {
        ...r.c,
        state: undefined,
        contact: r.contact,
        instanceName: r.instance,
        appointment: a ? { id: a.id, startsAt: a.startsAt, status: a.status, service: a.service, isNew: !a.seenAt } : null,
      };
    });
  });

  // conversa aberta na tela: mensagens que chegam já contam como lidas
  app.post('/conversations/:id/read', docs({ tags: ['atendimento'], summary: 'Marcar conversa como lida', params: IdParams }), async (req) => {
    const { id } = parse(IdParams, req.params);
    const [u] = await db
      .update(schema.conversations)
      .set({ unread: 0 })
      .where(and(eq(schema.conversations.id, id), eq(schema.conversations.tenantId, req.auth.tenantId)))
      .returning({ id: schema.conversations.id });
    if (!u) throw notFound('Conversa');
    return { ok: true };
  });

  // agendamentos feitos nesta conversa: aparecem como marcações no meio das mensagens
  app.get('/conversations/:id/appointments', docs({ tags: ['atendimento'], summary: 'Agendamentos do cliente desta conversa', params: IdParams }), async (req) => {
    const { id } = parse(IdParams, req.params);
    const [c] = await db.select().from(schema.conversations).where(and(eq(schema.conversations.id, id), eq(schema.conversations.tenantId, req.auth.tenantId)));
    if (!c) throw notFound('Conversa');
    return db
      .select({
        id: schema.appointments.id,
        startsAt: schema.appointments.startsAt,
        createdAt: schema.appointments.createdAt,
        status: schema.appointments.status,
        source: schema.appointments.source,
        notes: schema.appointments.notes,
        answers: schema.appointments.answers,
        service: schema.services.name,
        resource: schema.resources.name,
      })
      .from(schema.appointments)
      .innerJoin(schema.services, eq(schema.services.id, schema.appointments.serviceId))
      .innerJoin(schema.resources, eq(schema.resources.id, schema.appointments.resourceId))
      .where(and(eq(schema.appointments.tenantId, req.auth.tenantId), eq(schema.appointments.contactId, c.contactId)))
      .orderBy(desc(schema.appointments.createdAt))
      .limit(50);
  });

  const MsgQ = z.object({ before: z.string().datetime({ offset: true }).optional(), limit: z.coerce.number().int().min(1).max(200).default(50) });
  app.get('/conversations/:id/messages', docs({ tags: ['atendimento'], summary: 'Mensagens', params: IdParams, query: MsgQ }), async (req) => {
    const { id } = parse(IdParams, req.params);
    const q = parse(MsgQ, req.query);
    const [c] = await db.select().from(schema.conversations).where(and(eq(schema.conversations.id, id), eq(schema.conversations.tenantId, req.auth.tenantId)));
    if (!c) throw notFound('Conversa');
    const conds = [eq(schema.messages.conversationId, id)];
    if (q.before) conds.push(lt(schema.messages.createdAt, new Date(q.before)));
    await db.update(schema.conversations).set({ unread: 0 }).where(eq(schema.conversations.id, id));
    return (await db.select().from(schema.messages).where(and(...conds)).orderBy(desc(schema.messages.createdAt)).limit(q.limit)).reverse();
  });

  async function setHandoff(tenantId: string, id: string, human: boolean, userId?: string) {
    const [c] = await db.select().from(schema.conversations).where(and(eq(schema.conversations.id, id), eq(schema.conversations.tenantId, tenantId)));
    if (!c) throw notFound('Conversa');
    // assumir: marca handoff na sessão do motor (o bot fica em silêncio)
    // devolver: zera a sessão; na próxima mensagem o cliente recomeça pelo início do fluxo
    const now = new Date().toISOString();
    const base = (c.state as Record<string, unknown> | null) ?? { nodeId: null, awaiting: null, vars: {}, stack: [], retries: 0, ended: false, startedAt: now };
    const [u] = await db
      .update(schema.conversations)
      .set({
        status: human ? 'human' : 'bot',
        assignedUserId: human ? (userId ?? null) : null,
        state: human ? { ...base, handoff: true, updatedAt: now } : null,
      })
      .where(eq(schema.conversations.id, id))
      .returning();
    emitToTenant(tenantId, 'conversation:update', { id, status: u!.status });
    return u;
  }

  app.post('/conversations/:id/takeover', docs({ tags: ['atendimento'], summary: 'Assumir conversa (pausa o bot)', params: IdParams }), async (req) => {
    const { id } = parse(IdParams, req.params);
    return setHandoff(req.auth.tenantId, id, true, req.auth.userId);
  });

  app.post('/conversations/:id/release', docs({ tags: ['atendimento'], summary: 'Devolver ao bot', params: IdParams }), async (req) => {
    const { id } = parse(IdParams, req.params);
    return setHandoff(req.auth.tenantId, id, false);
  });

  const Reply = z
    .object({ text: z.string().max(4096).default(''), image: z.string().regex(/^media:[0-9a-fA-F-]{36}$/).optional() })
    .refine((b) => b.text.trim() || b.image, 'Escreva uma mensagem ou escolha uma foto');
  app.post('/conversations/:id/reply', docs({ tags: ['atendimento'], summary: 'Responder como atendente', params: IdParams, body: Reply }), async (req) => {
    const { id } = parse(IdParams, req.params);
    const b = parse(Reply, req.body);
    const [row] = await db
      .select({ c: schema.conversations, contact: schema.contacts, inst: schema.waInstances })
      .from(schema.conversations)
      .innerJoin(schema.contacts, eq(schema.contacts.id, schema.conversations.contactId))
      .innerJoin(schema.waInstances, eq(schema.waInstances.id, schema.conversations.instanceId))
      .where(and(eq(schema.conversations.id, id), eq(schema.conversations.tenantId, req.auth.tenantId)));
    if (!row) throw notFound('Conversa');
    if (row.inst.status !== 'connected') throw badRequest('WhatsApp desta conversa está desconectado');
    if (row.c.status !== 'human') await setHandoff(req.auth.tenantId, id, true, req.auth.userId);
    await assertMediaOwned(req.auth.tenantId, b.image);
    await sendWaCommand({ type: 'send', instanceId: row.inst.id, to: row.contact.jid, text: b.text, image: b.image, userId: req.auth.userId });
    return { queued: true };
  });

  const SubQ = z.object({ limit: z.coerce.number().int().min(1).max(500).default(100) });
  app.get('/submissions', docs({ tags: ['atendimento'], summary: 'Respostas coletadas pelos fluxos (cotações, pedidos, cadastros)', query: SubQ }), async (req) => {
    const q = parse(SubQ, req.query);
    return db
      .select({ s: schema.submissions, contactName: schema.contacts.name, contactPhone: schema.contacts.phone })
      .from(schema.submissions)
      .leftJoin(schema.contacts, eq(schema.contacts.id, schema.submissions.contactId))
      .where(eq(schema.submissions.tenantId, req.auth.tenantId))
      .orderBy(desc(schema.submissions.createdAt))
      .limit(q.limit)
      .then((rows) => rows.map((r) => ({ ...r.s, contactName: r.contactName, contactPhone: r.contactPhone })));
  });
}
