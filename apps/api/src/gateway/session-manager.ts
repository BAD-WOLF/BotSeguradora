import makeWASocket, {
  Browsers,
  DisconnectReason,
  isJidGroup,
  isJidBroadcast,
  isJidNewsletter,
  isJidStatusBroadcast,
  makeCacheableSignalKeyStore,
  type WAMessage,
  type WASocket,
} from 'baileys';
import type { Boom } from '@hapi/boom';
import { eq } from 'drizzle-orm';
import QRCode from 'qrcode';
import { env } from '../config/env.js';
import { db, schema } from '../db/client.js';
import { logger as rootLogger } from '../lib/logger.js';
import { waInstancesGauge, waMessagesCounter } from '../lib/metrics.js';
import { shardOf } from '../lib/queues.js';
import { emitToTenant } from '../realtime/events.js';
import { emitWebhook } from '../modules/webhooks/dispatch.js';
import { usePostgresAuthState } from './auth-state.js';

type Status = (typeof schema.waInstances.$inferSelect)['status'];

interface Managed {
  instanceId: string;
  tenantId: string;
  sock: WASocket;
  status: Status;
  qrCount: number;
  retries: number;
  stopping: boolean;
  pairingPhone?: string;
}

export type InboundHandler = (ctx: { instanceId: string; tenantId: string; msg: WAMessage; text: string; sock: WASocket }) => Promise<void>;

const log = rootLogger.child({ mod: 'wa' });
/** logger silencioso para o Baileys (ele é bem verboso); suba para 'debug' para investigar */
const baileysLogger = rootLogger.child({ mod: 'baileys' }, { level: env.LOG_LEVEL === 'trace' ? 'debug' : 'warn' });

export function extractText(msg: WAMessage): string {
  const m = msg.message;
  if (!m) return '';
  const inner = m.ephemeralMessage?.message ?? m.viewOnceMessage?.message ?? m;
  return (
    inner.conversation ??
    inner.extendedTextMessage?.text ??
    inner.buttonsResponseMessage?.selectedDisplayText ??
    inner.listResponseMessage?.title ??
    inner.templateButtonReplyMessage?.selectedDisplayText ??
    inner.imageMessage?.caption ??
    inner.videoMessage?.caption ??
    inner.documentMessage?.caption ??
    ''
  ).trim();
}

export class SessionManager {
  private sessions = new Map<string, Managed>();

  constructor(private onInbound: InboundHandler) {}

  owns(instanceId: string) {
    return shardOf(instanceId) === env.GATEWAY_SHARD_INDEX;
  }

  get(instanceId: string) {
    return this.sessions.get(instanceId);
  }

  private updateGauge() {
    const counts: Record<string, number> = {};
    for (const s of this.sessions.values()) counts[s.status] = (counts[s.status] ?? 0) + 1;
    waInstancesGauge.reset();
    for (const [k, v] of Object.entries(counts)) waInstancesGauge.set({ status: k }, v);
  }

  private async setStatus(m: { instanceId: string; tenantId: string }, status: Status, extra: Partial<typeof schema.waInstances.$inferInsert> = {}) {
    const s = this.sessions.get(m.instanceId);
    if (s) s.status = status;
    await db.update(schema.waInstances).set({ status, lastSeenAt: new Date(), ...extra }).where(eq(schema.waInstances.id, m.instanceId));
    emitToTenant(m.tenantId, 'wa:status', { instanceId: m.instanceId, status, phone: extra.phone });
    if (['connected', 'logged_out', 'replaced'].includes(status)) {
      await emitWebhook(m.tenantId, 'instance.status', { instanceId: m.instanceId, status, phone: extra.phone });
    }
    this.updateGauge();
  }

  /** Reconecta, no boot, todas as instâncias habilitadas deste shard que já foram pareadas. */
  async bootstrap() {
    const rows = await db.select().from(schema.waInstances).where(eq(schema.waInstances.enabled, true));
    const mine = rows.filter((r) => this.owns(r.id) && r.status !== 'logged_out' && r.phone);
    log.info({ shard: env.GATEWAY_SHARD_INDEX, total: mine.length }, 'restaurando sessões');
    for (const r of mine) {
      await this.connect(r.id).catch((err) => log.error({ err, instanceId: r.id }, 'falha ao restaurar'));
      await new Promise((res) => setTimeout(res, 300)); // evita rajada de conexões
    }
  }

  async connect(instanceId: string, pairingPhone?: string): Promise<void> {
    const existing = this.sessions.get(instanceId);
    if (existing && ['connected', 'connecting', 'qr'].includes(existing.status)) return;

    const [inst] = await db.select().from(schema.waInstances).where(eq(schema.waInstances.id, instanceId));
    if (!inst) throw new Error('instância não existe');
    await db.update(schema.waInstances).set({ enabled: true }).where(eq(schema.waInstances.id, instanceId));

    const { state, saveCreds, clear } = await usePostgresAuthState(instanceId);
    const sock = makeWASocket({
      auth: { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, baileysLogger) },
      logger: baileysLogger,
      browser: Browsers.ubuntu(env.WA_BROWSER_NAME),
      markOnlineOnConnect: false,
      syncFullHistory: false,
      generateHighQualityLinkPreview: false,
      // ignora grupos, status e canais: o bot é para atendimento 1:1
      shouldIgnoreJid: (jid) => !!(isJidGroup(jid) || isJidBroadcast(jid) || isJidStatusBroadcast(jid) || isJidNewsletter(jid)),
      getMessage: async () => undefined,
    });

    const m: Managed = {
      instanceId,
      tenantId: inst.tenantId,
      sock,
      status: 'connecting',
      qrCount: 0,
      retries: existing?.retries ?? 0,
      stopping: false,
      pairingPhone: pairingPhone ?? existing?.pairingPhone,
    };
    this.sessions.set(instanceId, m);
    await this.setStatus(m, 'connecting');

    sock.ev.on('creds.update', () => {
      void saveCreds().catch((err) => log.error({ err, instanceId }, 'falha ao salvar creds'));
    });

    sock.ev.on('connection.update', async (u) => {
      try {
        if (u.qr) {
          m.qrCount++;
          if (m.qrCount > env.WA_MAX_QR_ATTEMPTS) {
            log.info({ instanceId }, 'QR expirou sem leitura; parando');
            m.stopping = true;
            sock.end(undefined);
            await this.setStatus(m, 'disconnected');
            return;
          }
          if (m.pairingPhone && !sock.authState.creds.registered && m.qrCount === 1) {
            // conexão por código (sem câmera): o usuário digita o código em "Dispositivos conectados"
            const code = await sock.requestPairingCode(m.pairingPhone.replace(/\D/g, ''));
            emitToTenant(m.tenantId, 'wa:pairing_code', { instanceId, code });
          } else {
            const dataUrl = await QRCode.toDataURL(u.qr, { margin: 1, width: 320 });
            emitToTenant(m.tenantId, 'wa:qr', { instanceId, qr: dataUrl, attempt: m.qrCount, max: env.WA_MAX_QR_ATTEMPTS });
          }
          await this.setStatus(m, 'qr');
        }

        if (u.connection === 'open') {
          m.retries = 0;
          m.qrCount = 0;
          const phone = sock.user?.id?.split(':')[0]?.split('@')[0];
          log.info({ instanceId, phone }, 'conectado');
          await this.setStatus(m, 'connected', { phone });
        }

        if (u.connection === 'close') {
          const code = (u.lastDisconnect?.error as Boom | undefined)?.output?.statusCode;
          log.warn({ instanceId, code }, 'conexão fechada');
          if (this.sessions.get(instanceId) === m) this.sessions.delete(instanceId);
          if (m.stopping) return;

          if (code === DisconnectReason.loggedOut || code === DisconnectReason.forbidden || code === DisconnectReason.multideviceMismatch) {
            await clear();
            await this.setStatus(m, 'logged_out', { enabled: false, phone: null });
            return;
          }
          if (code === DisconnectReason.connectionReplaced) {
            await this.setStatus(m, 'replaced', { enabled: false });
            return;
          }
          // reconecta com backoff exponencial (515 = restart após parear: imediato)
          m.retries++;
          const delay = code === DisconnectReason.restartRequired ? 0 : Math.min(30_000, 1000 * 2 ** Math.min(m.retries, 5));
          await this.setStatus(m, 'connecting');
          this.sessions.set(instanceId, { ...m, status: 'disconnected' });
          setTimeout(async () => {
            this.sessions.delete(instanceId);
            const [cur] = await db.select({ enabled: schema.waInstances.enabled }).from(schema.waInstances).where(eq(schema.waInstances.id, instanceId));
            if (!cur?.enabled) return; // usuário desligou durante a espera
            void this.connect(instanceId).catch((err) => log.error({ err, instanceId }, 'falha ao reconectar'));
          }, delay);
        }
      } catch (err) {
        log.error({ err, instanceId }, 'erro em connection.update');
      }
    });

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (type !== 'notify') return;
      for (const msg of messages) {
        if (!msg.message || msg.key.fromMe) continue;
        const jid = msg.key.remoteJid ?? '';
        if (!jid || isJidGroup(jid) || isJidStatusBroadcast(jid) || isJidNewsletter(jid)) continue;
        const text = extractText(msg);
        waMessagesCounter.inc({ direction: 'in' });
        try {
          await this.onInbound({ instanceId, tenantId: m.tenantId, msg, text, sock });
        } catch (err) {
          log.error({ err, instanceId }, 'falha ao processar mensagem');
        }
      }
    });
  }

  async disconnect(instanceId: string) {
    const m = this.sessions.get(instanceId);
    await db.update(schema.waInstances).set({ enabled: false }).where(eq(schema.waInstances.id, instanceId));
    if (!m) return;
    m.stopping = true;
    m.sock.end(undefined);
    this.sessions.delete(instanceId);
    await this.setStatus(m, 'disconnected');
  }

  async logout(instanceId: string) {
    const m = this.sessions.get(instanceId);
    if (m) {
      m.stopping = true;
      await m.sock.logout().catch(() => {});
      this.sessions.delete(instanceId);
    }
    const { clear } = await usePostgresAuthState(instanceId);
    await clear();
    const [inst] = await db.select().from(schema.waInstances).where(eq(schema.waInstances.id, instanceId));
    if (inst) await this.setStatus({ instanceId, tenantId: inst.tenantId }, 'logged_out', { enabled: false, phone: null });
  }

  /**
   * Número solto (sem @) vira o endereço certo no WhatsApp. No Brasil, contas antigas de celular
   * existem sem o 9 da frente: pergunta ao WhatsApp qual das duas formas tem conta.
   */
  private async resolveJid(sock: { onWhatsApp: (...ids: string[]) => Promise<{ exists: boolean | unknown; jid: string }[] | undefined> }, to: string): Promise<string> {
    const d = to.replace(/\D/g, '');
    const candidates = [d];
    if (/^55\d{2}9\d{8}$/.test(d)) candidates.push(d.slice(0, 4) + d.slice(5));
    else if (/^55\d{2}\d{8}$/.test(d)) candidates.push(`${d.slice(0, 4)}9${d.slice(4)}`);
    try {
      const found = (await sock.onWhatsApp(...candidates)) ?? [];
      const hit = found.find((r) => r.exists);
      if (hit) return hit.jid;
    } catch {
      /* consulta opcional: segue com o número como veio */
    }
    return `${d}@s.whatsapp.net`;
  }

  /** Envia texto ou foto simulando digitação (reduz cara de robô e risco de bloqueio). */
  async send(instanceId: string, to: string, content: { text: string } | { image: Buffer; caption?: string }): Promise<string | undefined> {
    const m = this.sessions.get(instanceId);
    if (!m || m.status !== 'connected') throw new Error('Instância não conectada');
    const jid = to.includes('@') ? to : await this.resolveJid(m.sock, to);
    const len = 'text' in content ? content.text.length : (content.caption?.length ?? 0) + 200;
    try {
      await m.sock.presenceSubscribe(jid).catch(() => {});
      await m.sock.sendPresenceUpdate('composing', jid);
      await new Promise((r) => setTimeout(r, Math.min(2500, 400 + len * 15)));
      await m.sock.sendPresenceUpdate('paused', jid);
    } catch {
      /* presença é opcional */
    }
    const sent = await m.sock.sendMessage(jid, 'text' in content ? { text: content.text } : { image: content.image, caption: content.caption, mimetype: 'image/jpeg' });
    waMessagesCounter.inc({ direction: 'out' });
    return sent?.key.id ?? undefined;
  }

  sendText(instanceId: string, to: string, text: string) {
    return this.send(instanceId, to, { text });
  }

  sendImage(instanceId: string, to: string, image: Buffer, caption?: string) {
    return this.send(instanceId, to, { image, caption });
  }

  async shutdown() {
    for (const m of this.sessions.values()) {
      m.stopping = true;
      m.sock.end(undefined);
    }
    this.sessions.clear();
  }
}
