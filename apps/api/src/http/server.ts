import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import Fastify, { type FastifyError } from 'fastify';
import { sql } from 'drizzle-orm';
import { devMailbox, env } from '../config/env.js';
import { db } from '../db/client.js';
import { safeEqual } from '../lib/crypto.js';
import { AppError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { httpDuration, registry } from '../lib/metrics.js';
import { redis } from '../lib/redis.js';
import adminRoutes from '../modules/admin/routes.js';
import apiKeyRoutes from '../modules/apikeys/routes.js';
import authRoutes from '../modules/auth/routes.js';
import billingRoutes from '../modules/billing/routes.js';
import catalogRoutes from '../modules/catalog/routes.js';
import contactRoutes from '../modules/contacts/routes.js';
import flowRoutes from '../modules/flows/routes.js';
import googleRoutes from '../modules/google/routes.js';
import schedulingRoutes from '../modules/scheduling/routes.js';
import notificationRoutes from '../modules/notifications/routes.js';
import verificationRoutes from '../modules/verification/routes.js';
import { audit } from '../lib/audit.js';
import { verificationRequired } from '../modules/verification/service.js';
import tenantRoutes from '../modules/tenants/routes.js';
import businessRoutes from '../modules/business/routes.js';
import userRoutes from '../modules/users/routes.js';
import webhookRoutes from '../modules/webhooks/routes.js';
import whatsappRoutes from '../modules/whatsapp/routes.js';
import mediaRoutes from '../modules/media/routes.js';
import devOutboxRoutes from '../modules/auth/dev-outbox.js';
import devSimulateRoutes from '../modules/auth/dev-simulate.js';

export async function buildServer() {
  const app = Fastify({
    loggerInstance: logger,
    // confia só no(s) proxy(s) da frente (Traefik): X-Forwarded-For inventado pelo visitante não muda o IP
    trustProxy: (_address: string, hop: number) => hop < env.TRUST_PROXY_HOPS,
    bodyLimit: 2 * 1024 * 1024,
  });
  // POST sem corpo com "content-type: application/json" (botões de ação) vale como {}
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
    const text = String(body);
    if (!text.trim()) return done(null, {});
    try {
      done(null, JSON.parse(text));
    } catch {
      const err = new Error('JSON inválido no corpo da requisição') as Error & { statusCode: number };
      err.statusCode = 400;
      done(err, undefined);
    }
  });

  // validação é feita com zod dentro das rotas; o JSON Schema serve só para a documentação
  app.setValidatorCompiler(() => (data) => ({ value: data }));
  app.setSerializerCompiler(() => (data) => JSON.stringify(data));

  await app.register(helmet, { contentSecurityPolicy: false });
  await app.register(cors, { origin: env.CORS_ORIGINS.split(','), credentials: true });
  await app.register(cookie);
  await app.register(rateLimit, {
    max: env.RATE_LIMIT_MAX,
    timeWindow: '1 minute',
    redis,
    // por IP. (Antes usava o começo do X-Api-Key: qualquer valor inventado ganhava uma cota nova.)
    keyGenerator: (req) => req.ip,
    errorResponseBuilder: (_req, ctx) => ({
      statusCode: 429,
      error: 'rate_limited',
      message: `Muitas tentativas seguidas. Aguarde ${Math.ceil(ctx.ttl / 1000)} segundos e tente de novo.`,
    }),
  });

  await app.register(swagger, {
    openapi: {
      info: {
        title: 'Sempraberto API',
        version: '1.0.0',
        description: 'API de atendimento e agendamento via WhatsApp. Autentique com Bearer (painel) ou X-Api-Key (integrações).\n\n© VieiraTechnology. Todos os direitos reservados.',
        contact: { name: 'VieiraTechnology', url: 'https://vieiratechnology.github.io/' },
        license: { name: 'Proprietário (VieiraTechnology)', url: 'https://vieiratechnology.github.io/' },
      },
      components: {
        securitySchemes: {
          bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
          apiKey: { type: 'apiKey', in: 'header', name: 'X-Api-Key' },
        },
      },
    },
  });
  await app.register(swaggerUi, { routePrefix: '/api/docs' });

  app.addHook('onResponse', async (req, reply) => {
    httpDuration.observe({ method: req.method, route: req.routeOptions.url ?? 'unknown', status: reply.statusCode }, reply.elapsedTime / 1000);
  });

  app.setErrorHandler((err: FastifyError | AppError, req, reply) => {
    if (err instanceof AppError) {
      return reply.code(err.statusCode).send({ error: err.code, message: err.message, details: err.details });
    }
    if ((err as FastifyError).statusCode && (err as FastifyError).statusCode! < 500) {
      return reply.code((err as FastifyError).statusCode!).send({ error: 'request_error', message: err.message });
    }
    req.log.error({ err }, 'erro não tratado');
    return reply.code(500).send({ error: 'internal', message: 'Erro interno' });
  });

  // configuração pública do painel (sem segredos). devMailbox só existe no ambiente de desenvolvimento com Mailpit
  // "Entrar na conta": tudo o que o Admin do SaaS muda dentro da conta de um cliente fica no histórico, com o nome dele
  app.addHook('onResponse', async (req, reply) => {
    const imp = req.auth?.impersonatorId;
    if (!imp || req.method === 'GET' || req.method === 'HEAD' || reply.statusCode >= 400) return;
    await audit(req.auth.tenantId, imp, 'admin.impersonated.action', { method: req.method, route: req.routeOptions?.url ?? req.url.split('?')[0], as: req.auth.userId });
  });

  app.get('/api/app-config', { schema: { hide: true } }, async () => ({ devMailbox, verifyPhone: await verificationRequired() }));

  app.get('/api/health', { schema: { hide: true } }, async () => {
    await db.execute(sql`select 1`);
    await redis.ping();
    return { ok: true };
  });

  // métricas pela internet só com token; o Prometheus lê pela porta interna 9100 (ver main.ts)
  app.get('/api/metrics', { schema: { hide: true } }, async (req, reply) => {
    if (!env.METRICS_TOKEN || !safeEqual(String(req.headers.authorization ?? ''), `Bearer ${env.METRICS_TOKEN}`)) return reply.code(404).send();
    reply.header('content-type', registry.contentType);
    return registry.metrics();
  });

  await app.register(
    async (api) => {
      for (const r of [authRoutes, tenantRoutes, businessRoutes, userRoutes, apiKeyRoutes, whatsappRoutes, flowRoutes, catalogRoutes, schedulingRoutes, notificationRoutes, verificationRoutes, contactRoutes, googleRoutes, webhookRoutes, billingRoutes, adminRoutes, mediaRoutes, devOutboxRoutes, devSimulateRoutes]) {
        await api.register(r);
      }
    },
    { prefix: '/api' },
  );

  return app;
}
