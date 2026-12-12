import { randomUUID } from 'node:crypto';
import { and, eq, inArray, sum } from 'drizzle-orm';
import sharp from 'sharp';
import { env } from '../../config/env.js';
import { db, schema } from '../../db/client.js';
import { badRequest, notFound, planLimit } from '../../lib/errors.js';
import { redis } from '../../lib/redis.js';
import { assertPublicUrl } from '../../lib/ssrf.js';
import { storage } from '../../lib/storage.js';
import { getPlan } from '../billing/plans.js';

export type Media = typeof schema.media.$inferSelect;
const MEDIA_RE = /^media:([0-9a-fA-F-]{36})$/;
/** maior lado da imagem enviada ao WhatsApp: boa qualidade no celular e arquivo leve */
const MAX_SIDE = 1600;

export const mediaUrl = (id: string) => `/api/media/${id}`;
export const mediaRef = (id: string) => `media:${id}`;
export const mediaIdOf = (ref: string | null | undefined) => (ref ? MEDIA_RE.exec(ref)?.[1] : undefined);

/**
 * Valida (pelo conteúdo, não pela extensão), corrige a rotação do celular, remove metadados
 * (GPS, câmera), reduz para no máximo 1600px e converte para JPEG — formato que o WhatsApp mostra
 * como foto em qualquer aparelho.
 */
export async function saveImage(tenantId: string, input: Buffer, originalName?: string): Promise<Media> {
  if (input.length > env.MEDIA_MAX_MB * 1024 * 1024) throw badRequest(`Imagem muito grande (máximo ${env.MEDIA_MAX_MB} MB)`);
  let meta: Awaited<ReturnType<ReturnType<typeof sharp>['metadata']>>;
  try {
    meta = await sharp(input).metadata();
  } catch {
    throw badRequest('Arquivo não é uma imagem válida. Use JPG, PNG ou WEBP.');
  }
  if (!meta.format || !['jpeg', 'png', 'webp', 'gif', 'heif', 'avif'].includes(meta.format)) {
    throw badRequest('Formato não suportado. Use JPG, PNG ou WEBP.');
  }
  const { data, info } = await sharp(input, { animated: false })
    .rotate()
    .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 82, mozjpeg: true })
    .toBuffer({ resolveWithObject: true });

  const { limits, id: planId } = await getPlan(tenantId);
  const [used] = await db.select({ total: sum(schema.media.size) }).from(schema.media).where(eq(schema.media.tenantId, tenantId));
  if (Number(used?.total ?? 0) + data.length > limits.storageMb * 1024 * 1024) {
    throw planLimit(`Espaço para imagens do plano ${planId} esgotado (${limits.storageMb} MB). Apague imagens antigas ou faça upgrade.`);
  }

  const key = `${tenantId}/${randomUUID()}.jpg`;
  await storage.put(key, data, 'image/jpeg');
  const [row] = await db
    .insert(schema.media)
    .values({ tenantId, storageKey: key, mime: 'image/jpeg', size: data.length, width: info.width, height: info.height, originalName: originalName?.slice(0, 200) })
    .returning();
  return row!;
}

export async function getMedia(id: string, tenantId?: string): Promise<Media> {
  const conds = [eq(schema.media.id, id)];
  if (tenantId) conds.push(eq(schema.media.tenantId, tenantId));
  const [m] = await db.select().from(schema.media).where(and(...conds));
  if (!m) throw notFound('Imagem');
  return m;
}

/** Bytes da imagem. Cache curto no Redis porque o mesmo menu é enviado para muitos clientes. */
export async function readMedia(m: Media): Promise<Buffer> {
  const ck = `media:${m.id}`;
  const cached = await redis.getBuffer(ck);
  if (cached) return cached;
  const buf = await storage.get(m.storageKey);
  if (buf.length < 512 * 1024) await redis.set(ck, buf, 'EX', 600);
  return buf;
}

/** Resolve uma referência de imagem de um fluxo para bytes, sempre dentro do tenant. */
export async function loadImage(tenantId: string, ref: string): Promise<Buffer> {
  const id = mediaIdOf(ref);
  if (id) return readMedia(await getMedia(id, tenantId));
  const url = await assertPublicUrl(ref);
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`imagem respondeu ${res.status}`);
  const len = Number(res.headers.get('content-length') ?? 0);
  if (len > env.MEDIA_MAX_MB * 1024 * 1024) throw new Error('imagem externa muito grande');
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > env.MEDIA_MAX_MB * 1024 * 1024) throw new Error('imagem externa muito grande');
  return buf;
}

/** Todas as referências "media:<id>" em qualquer objeto (fluxo compilado, serviço...). */
export function collectMediaIds(obj: unknown, out = new Set<string>()): Set<string> {
  if (typeof obj === 'string') {
    const id = mediaIdOf(obj);
    if (id) out.add(id);
  } else if (Array.isArray(obj)) obj.forEach((x) => collectMediaIds(x, out));
  else if (obj && typeof obj === 'object') Object.values(obj).forEach((x) => collectMediaIds(x, out));
  return out;
}

/** Impede que um fluxo ou serviço aponte para imagens de outra empresa. */
export async function assertMediaOwned(tenantId: string, obj: unknown) {
  const ids = [...collectMediaIds(obj)];
  if (!ids.length) return;
  const rows = await db.select({ id: schema.media.id }).from(schema.media).where(and(eq(schema.media.tenantId, tenantId), inArray(schema.media.id, ids)));
  if (rows.length !== ids.length) throw badRequest('Uma das imagens não existe mais. Escolha a imagem de novo.');
}

export async function deleteMedia(tenantId: string, id: string) {
  const m = await getMedia(id, tenantId);
  await storage.delete(m.storageKey).catch(() => {});
  await db.delete(schema.media).where(eq(schema.media.id, id));
  await redis.del(`media:${id}`);
}
