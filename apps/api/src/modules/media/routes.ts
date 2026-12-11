import multipart from '@fastify/multipart';
import { desc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { env } from '../../config/env.js';
import { db, schema } from '../../db/client.js';
import { authenticate, requireRole } from '../../http/auth.js';
import { docs, IdParams, parse } from '../../http/zod.js';
import { badRequest } from '../../lib/errors.js';
import { deleteMedia, getMedia, mediaRef, mediaUrl, readMedia, saveImage, type Media } from './service.js';

const view = (m: Media) => ({ id: m.id, ref: mediaRef(m.id), url: mediaUrl(m.id), size: m.size, width: m.width, height: m.height, name: m.originalName, createdAt: m.createdAt });

export default async function mediaRoutes(app: FastifyInstance) {
  await app.register(multipart, { limits: { fileSize: env.MEDIA_MAX_MB * 1024 * 1024, files: 1, fields: 2 } });

  app.post(
    '/media',
    {
      preHandler: [authenticate, requireRole('owner', 'admin')],
      config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
      ...docs({ tags: ['imagens'], summary: 'Enviar imagem (multipart, campo "file"). Devolve "ref" para usar em fluxos: media:<id>' }),
    },
    async (req, reply) => {
      const file = await req.file().catch(() => undefined);
      if (!file) throw badRequest('Envie a imagem no campo "file"');
      let buf: Buffer;
      try {
        buf = await file.toBuffer();
      } catch {
        throw badRequest(`Imagem muito grande (máximo ${env.MEDIA_MAX_MB} MB)`);
      }
      const m = await saveImage(req.auth.tenantId, buf, file.filename);
      reply.code(201);
      return view(m);
    },
  );

  app.get('/media', { preHandler: authenticate, ...docs({ tags: ['imagens'], summary: 'Imagens da empresa (galeria)' }) }, async (req) =>
    (await db.select().from(schema.media).where(eq(schema.media.tenantId, req.auth.tenantId)).orderBy(desc(schema.media.createdAt)).limit(200)).map(view),
  );

  // Pública e com id impossível de adivinhar: o <img> do painel e as prévias não mandam token.
  app.get('/media/:id', { schema: { hide: true } }, async (req, reply) => {
    const { id } = parse(IdParams, req.params);
    const m = await getMedia(id);
    reply.header('content-type', m.mime).header('cache-control', 'public, max-age=31536000, immutable').header('x-content-type-options', 'nosniff');
    return reply.send(await readMedia(m));
  });

  app.delete('/media/:id', { preHandler: [authenticate, requireRole('owner', 'admin')], ...docs({ tags: ['imagens'], summary: 'Apagar imagem', params: IdParams }) }, async (req) => {
    const { id } = parse(IdParams, req.params);
    await deleteMedia(req.auth.tenantId, id);
    return { ok: true };
  });
}
