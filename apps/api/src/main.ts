import { devMailbox, env } from './config/env.js';
import { ensureSuperAdmin } from './db/bootstrap.js';
import { runMigrations } from './db/migrate.js';
import { sqlClient } from './db/client.js';
import { logger } from './lib/logger.js';

/**
 * Um único artefato (imagem Docker) com três papéis:
 *   api     -> HTTP + Socket.IO (stateless, escala horizontal)
 *   gateway -> conexões Baileys (stateful, escala por shard)
 *   worker  -> filas: lembretes, Google Agenda, webhooks
 *   all     -> tudo junto (desenvolvimento / VPS pequena)
 */
const role = (process.argv[2] ?? process.env.ROLE ?? 'all') as 'api' | 'gateway' | 'worker' | 'all';

async function main() {
  const stops: (() => Promise<void>)[] = [];

  if (role === 'api' || role === 'all') {
    if (process.env.MIGRATE_ON_START !== 'false') await runMigrations();
    await ensureSuperAdmin();
    const { buildServer } = await import('./http/server.js');
    const { attachSocket } = await import('./realtime/socket.js');
    const app = await buildServer();
    await app.ready();
    const io = attachSocket(app.server);
    await app.listen({ port: env.PORT, host: env.HOST });
    if (devMailbox) logger.info(`e-mails do desenvolvimento (Mailpit): ${devMailbox}`);
    // métricas só na rede interna (o Prometheus lê aqui; a porta não passa pelo Traefik)
    const { createServer } = await import('node:http');
    const { registry } = await import('./lib/metrics.js');
    const metricsSrv = createServer(async (req, res) => {
      if (req.url === '/metrics') return void res.writeHead(200, { 'content-type': registry.contentType }).end(await registry.metrics());
      res.writeHead(404).end();
    });
    metricsSrv.on('error', (err) => logger.warn({ err }, 'porta de métricas 9100 indisponível'));
    metricsSrv.listen(9100, '0.0.0.0');
    stops.push(async () => {
      io.close();
      metricsSrv.close();
      await app.close();
    });
  }
  if (role === 'gateway' || role === 'all') {
    const { startGateway } = await import('./gateway/index.js');
    stops.push(await startGateway());
  }
  if (role === 'worker' || role === 'all') {
    const { startWorkers } = await import('./workers/index.js');
    stops.push(await startWorkers());
  }

  let closing = false;
  const shutdown = async (sig: string) => {
    if (closing) return;
    closing = true;
    logger.info({ sig }, 'encerrando...');
    const timer = setTimeout(() => process.exit(1), 15_000);
    for (const s of stops.reverse()) await s().catch((err) => logger.error({ err }, 'erro ao encerrar'));
    await sqlClient.end({ timeout: 5 });
    clearTimeout(timer);
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('unhandledRejection', (err) => logger.error({ err }, 'unhandledRejection'));
}

main().catch((err) => {
  logger.fatal({ err }, `falha ao iniciar (${role})`);
  process.exit(1);
});
