import { businessVars, withBusinessVars } from '../modules/business/info.js';
import { parseFlow, step, type FlowDocument, type OutMessage, type Session } from '@sempraberto/flow-engine';
import { and, desc, eq, sql } from 'drizzle-orm';
import { db, schema } from '../db/client.js';
import { logger } from '../lib/logger.js';
import { emitToTenant } from '../realtime/events.js';
import { canSendMessages, incrementMessageUsage, hasFeature } from '../modules/billing/plans.js';
import { updateAppointment } from '../modules/scheduling/service.js';
import { emitWebhook } from '../modules/webhooks/dispatch.js';
import { loadImage } from '../modules/media/service.js';
import { createFlowHost } from './flow-host.js';
import type { InboundHandler, SessionManager } from './session-manager.js';

const log = logger.child({ mod: 'inbound' });

/** Serializa mensagens do mesmo contato (evita respostas fora de ordem quando ele digita rápido). */
const chains = new Map<string, Promise<unknown>>();
function serialize<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = chains.get(key) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  chains.set(key, next.catch(() => {}));
  void next.finally(() => {
    if (chains.get(key) === next) chains.delete(key);
  }).catch(() => {});
  return next;
}

const flowCache = new Map<string, { version: number; flow: FlowDocument }>();
async function loadFlow(tenantId: string, flowId: string | null): Promise<{ id: string; flow: FlowDocument } | null> {
  const [row] = flowId
    ? await db.select().from(schema.flows).where(eq(schema.flows.id, flowId))
    : await db.select().from(schema.flows).where(eq(schema.flows.tenantId, tenantId)).orderBy(desc(schema.flows.updatedAt)).limit(1);
  if (!row) return null;
  const cached = flowCache.get(row.id);
  if (cached && cached.version === row.version) return { id: row.id, flow: cached.flow };
  const parsed = parseFlow(row.source, row.format);
  if (!parsed.ok || !parsed.flow) {
    log.error({ flowId: row.id, errors: parsed.errors }, 'fluxo salvo está inválido');
    return null;
  }
  flowCache.set(row.id, { version: row.version, flow: parsed.flow });
  return { id: row.id, flow: parsed.flow };
}

export async function ensureConversation(tenantId: string, instanceId: string, jid: string, info: { name?: string | null; phone?: string | null } = {}) {
  const [contact] = await db
    .insert(schema.contacts)
    .values({ tenantId, jid, name: info.name ?? null, phone: info.phone ?? null, lastMessageAt: new Date() })
    .onConflictDoUpdate({
      target: [schema.contacts.tenantId, schema.contacts.jid],
      set: {
        lastMessageAt: new Date(),
        // só preenche nome/telefone se ainda não tiver (o cliente pode ter corrigido no fluxo)
        name: sql`coalesce(${schema.contacts.name}, ${info.name ?? null})`,
        phone: sql`coalesce(${schema.contacts.phone}, ${info.phone ?? null})`,
      },
    })
    .returning();
  const [conv] = await db
    .insert(schema.conversations)
    .values({ tenantId, instanceId, contactId: contact!.id, lastMessageAt: new Date() })
    .onConflictDoUpdate({ target: [schema.conversations.instanceId, schema.conversations.contactId], set: { lastMessageAt: new Date() } })
    .returning();
  return { contact: contact!, conversation: conv! };
}

export async function recordMessage(p: {
  tenantId: string;
  conversationId: string;
  direction: 'in' | 'out';
  body: string;
  waMessageId?: string;
  fromBot?: boolean;
  userId?: string;
  image?: string;
}) {
  const [m] = await db
    .insert(schema.messages)
    .values({ tenantId: p.tenantId, conversationId: p.conversationId, direction: p.direction, body: p.body, waMessageId: p.waMessageId, fromBot: p.fromBot ?? false, userId: p.userId, image: p.image ?? null })
    .returning();
  if (p.direction === 'in') {
    await db.update(schema.conversations).set({ unread: sql`${schema.conversations.unread} + 1` }).where(eq(schema.conversations.id, p.conversationId));
  }
  emitToTenant(p.tenantId, 'message:new', m);
  return m!;
}

/** Telefone real (PN). Com LID o WhatsApp pode esconder o número; o Baileys 7 expõe o alternativo. */
function phoneFrom(key: { remoteJid?: string | null; remoteJidAlt?: string | null }): string | null {
  for (const j of [key.remoteJid, key.remoteJidAlt]) {
    if (j?.endsWith('@s.whatsapp.net')) return j.split('@')[0]!.split(':')[0]!;
  }
  return null;
}

export function createInboundHandler(getManager: () => SessionManager): InboundHandler {
  return async ({ instanceId, tenantId, msg, text }) => {
    const jid = msg.key.remoteJid!;
    await serialize(`${instanceId}:${jid}`, async () => {
      const { contact, conversation } = await ensureConversation(tenantId, instanceId, jid, {
        name: msg.pushName ?? null,
        phone: phoneFrom(msg.key as { remoteJid?: string; remoteJidAlt?: string }),
      });
      const body = text || '[mídia]';
      await recordMessage({ tenantId, conversationId: conversation.id, direction: 'in', body, waMessageId: msg.key.id ?? undefined });
      await emitWebhook(tenantId, 'message.received', { instanceId, contact: { id: contact.id, jid, phone: contact.phone, name: contact.name }, text: body });

      if (!text) return; // áudio/figurinha sem texto: deixa para o humano
      const mgr = getManager();
      const reply = async (out: string | OutMessage) => {
        if (!(await canSendMessages(tenantId))) {
          log.warn({ tenantId }, 'limite mensal do plano atingido; resposta não enviada');
          return;
        }
        let msg: OutMessage = typeof out === 'string' ? { type: 'text', text: out } : out;
        // plano sem fotos (ex.: voltou para o Essencial): o robô continua, só que em texto
        if (msg.type === 'image' && !(await hasFeature(tenantId, 'images'))) {
          if (!msg.caption) return;
          msg = { type: 'text', text: msg.caption };
        }
        let waId: string | undefined;
        let body: string;
        let image: string | undefined;
        if (msg.type === 'image') {
          body = msg.caption ?? '';
          try {
            waId = await mgr.sendImage(instanceId, jid, await loadImage(tenantId, msg.image), msg.caption);
            image = msg.image;
          } catch (err) {
            // imagem apagada ou fora do ar: o atendimento continua com o texto
            log.warn({ err, tenantId, image: msg.image }, 'imagem não pôde ser enviada; enviando só o texto');
            if (!body) return;
            waId = await mgr.sendText(instanceId, jid, body);
          }
        } else {
          body = msg.text;
          waId = await mgr.sendText(instanceId, jid, body);
        }
        await incrementMessageUsage(tenantId);
        await recordMessage({ tenantId, conversationId: conversation.id, direction: 'out', body: body || '[imagem]', waMessageId: waId, fromBot: true, image });
      };

      // 1) Resposta a lembrete com confirmação pendente
      if (conversation.pendingConfirmationId) {
        const t = text.trim().toLowerCase();
        const apptId = conversation.pendingConfirmationId;
        if (['1', 'sim', 'confirmo', 'confirmar'].includes(t) || ['2', 'cancelar', 'não', 'nao'].includes(t)) {
          const confirm = ['1', 'sim', 'confirmo', 'confirmar'].includes(t);
          await updateAppointment(tenantId, apptId, { status: confirm ? 'confirmed' : 'cancelled' }).catch(() => {});
          await db.update(schema.conversations).set({ pendingConfirmationId: null }).where(eq(schema.conversations.id, conversation.id));
          await reply(confirm ? 'Presença confirmada. Até lá!' : 'Agendamento cancelado. Se quiser remarcar, digite *menu*.');
          return;
        }
        await db.update(schema.conversations).set({ pendingConfirmationId: null }).where(eq(schema.conversations.id, conversation.id));
      }

      // 2) Motor de fluxos
      const [inst] = await db.select().from(schema.waInstances).where(and(eq(schema.waInstances.id, instanceId), eq(schema.waInstances.tenantId, tenantId)));
      const loaded = await loadFlow(tenantId, inst?.flowId ?? null);
      if (!loaded) return; // sem fluxo configurado: só caixa de entrada

      const out = await step({
        flow: withBusinessVars(loaded.flow, await businessVars(tenantId)),
        session: (conversation.state as Session | null) ?? null,
        text,
        contact: { id: contact.id, name: contact.name ?? undefined, phone: contact.phone ?? undefined },
        host: createFlowHost({ tenantId, contactId: contact.id, instanceId }),
      });

      for (const m of out.messages) await reply(m);

      for (const e of out.effects) {
        if (e.type === 'handoff') {
          emitToTenant(tenantId, 'handoff:requested', { conversationId: conversation.id, contact: { id: contact.id, name: contact.name, phone: contact.phone }, queue: e.queue });
          await emitWebhook(tenantId, 'handoff.requested', { conversationId: conversation.id, contactId: contact.id, queue: e.queue });
        } else if (e.type === 'submission') {
          const [sub] = await db.insert(schema.submissions).values({ tenantId, flowId: loaded.id, contactId: contact.id, data: e.data }).returning();
          await emitWebhook(tenantId, 'submission.created', sub);
        } else if (e.type === 'optout') {
          await db.update(schema.contacts).set({ optOut: true }).where(eq(schema.contacts.id, contact.id));
        }
      }

      await db
        .update(schema.conversations)
        .set({ state: out.session, status: out.session.handoff ? 'human' : 'bot' })
        .where(eq(schema.conversations.id, conversation.id));
      emitToTenant(tenantId, 'conversation:update', { id: conversation.id, status: out.session.handoff ? 'human' : 'bot' });
    });
  };
}
