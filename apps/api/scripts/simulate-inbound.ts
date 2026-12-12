/**
 * Teste de integração do caminho completo de uma mensagem recebida, sem WhatsApp real:
 * contato -> conversa -> motor de fluxo -> agenda no Postgres -> respostas.
 *   DATABASE_URL=... npx tsx scripts/simulate-inbound.ts
 */
import { eq } from 'drizzle-orm';
import { db, schema, sqlClient } from '../src/db/client.js';
import { createInboundHandler } from '../src/gateway/inbound.js';
import type { SessionManager } from '../src/gateway/session-manager.js';

const sent: string[] = [];
const fakeManager = {
  sendText: async (_i: string, _to: string, text: string) => {
    sent.push(text);
    return `fake-${sent.length}`;
  },
  sendImage: async (_i: string, _to: string, image: Buffer, caption?: string) => {
    sent.push(`[foto ${image.length} bytes] ${caption ?? ''}`);
    return `fake-${sent.length}`;
  },
} as unknown as SessionManager;
const handler = createInboundHandler(() => fakeManager);

const [inst] = await db.select().from(schema.waInstances).limit(1);
if (!inst) throw new Error('rode o seed antes');
const jid = `55119${Math.floor(Math.random() * 1e8)}@s.whatsapp.net`;

for (const text of ['oi', '1', '1', '1', '1', '1', '1']) {
  sent.length = 0;
  await handler({
    instanceId: inst.id,
    tenantId: inst.tenantId,
    text,
    sock: {} as never,
    msg: { key: { remoteJid: jid, id: `m${Math.random()}`, fromMe: false }, pushName: 'Carlos', message: { conversation: text } } as never,
  });
  console.log(`> ${text}\n${sent.map((s) => '  ' + s.replace(/\n/g, '\n  ')).join('\n')}`);
}
const [contact] = await db.select().from(schema.contacts).where(eq(schema.contacts.jid, jid));
const appts = await db.select().from(schema.appointments).where(eq(schema.appointments.contactId, contact!.id));
const msgs = await db.select().from(schema.messages);
console.log(`\nagendamentos do contato: ${appts.length} | status: ${appts[0]?.status} | mensagens gravadas: ${msgs.length}`);
await sqlClient.end();
process.exit(0);
