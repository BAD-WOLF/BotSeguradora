import { createServer } from 'node:http';
import { Worker } from 'bullmq';
import { env } from '../config/env.js';
import { db, schema } from '../db/client.js';
import { logger } from '../lib/logger.js';
import { registry } from '../lib/metrics.js';
import { newRedis } from '../lib/redis.js';
import { waQueueName, type WaCommand } from '../lib/queues.js';
import { eq } from 'drizzle-orm';
import { createInboundHandler, ensureConversation, recordMessage } from './inbound.js';
import { loadImage } from '../modules/media/service.js';
import { SessionManager } from './session-manager.js';

/**
 * Gateway WhatsApp (stateful). Cada réplica = 1 shard.
 * Escale com GATEWAY_SHARD_COUNT=N e N réplicas com GATEWAY_SHARD_INDEX=0..N-1.
 */
export async function startGateway() {
  let manager: SessionManager;
  manager = new SessionManager(createInboundHandler(() => manager));

  const worker = new Worker<WaCommand>(
    waQueueName(env.GATEWAY_SHARD_INDEX),
    async (job) => {
      const c = job.data;
      switch (c.type) {
        case 'connect':
          return manager.connect(c.instanceId, c.pairingPhone);
        case 'disconnect':
          return manager.disconnect(c.instanceId);
        case 'logout':
          return manager.logout(c.instanceId);
        case 'send': {
          const [inst] = await db.select().from(schema.waInstances).where(eq(schema.waInstances.id, c.instanceId));
          if (!inst) return;
          const jid = c.to.includes('@') ? c.to : `${c.to.replace(/\D/g, '')}@s.whatsapp.net`;
          if (!/@(s\.whatsapp\.net|lid)$/.test(jid)) throw new Error('destino não permitido');
          const waId = c.image
            ? await manager.sendImage(c.instanceId, jid, await loadImage(inst.tenantId, c.image), c.text || undefined)
            : await manager.sendText(c.instanceId, jid, c.text);
          const { conversation } = await ensureConversation(inst.tenantId, c.instanceId, jid);
          await recordMessage({ tenantId: inst.tenantId, conversationId: conversation.id, direction: 'out', body: c.text || '[imagem]', waMessageId: waId, fromBot: c.fromBot, userId: c.userId, image: c.image });
          return { waId };
        }
      }
    },
    { connection: newRedis(), concurrency: 8 },
  );
  worker.on('failed', (job, err) => logger.warn({ err: err.message, job: job?.name }, 'comando WA falhou'));

  await manager.bootstrap();

  // health + métricas do gateway
  const srv = createServer(async (req, res) => {
    if (req.url === '/health') {
      res.writeHead(200).end('ok');
      return;
    }
    if (req.url === '/metrics') {
      res.writeHead(200, { 'content-type': registry.contentType }).end(await registry.metrics());
      return;
    }
    res.writeHead(404).end();
  });
  srv.listen(9101, '0.0.0.0');
  logger.info({ shard: env.GATEWAY_SHARD_INDEX, of: env.GATEWAY_SHARD_COUNT }, 'gateway WhatsApp iniciado');

  return async () => {
    await worker.close();
    await manager.shutdown();
    srv.close();
  };
}
