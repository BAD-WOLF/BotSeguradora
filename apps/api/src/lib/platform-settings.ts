import { eq } from 'drizzle-orm';
import { db, schema } from '../db/client.js';
import { decrypt, encrypt } from './crypto.js';

/**
 * Configurações do dono da plataforma (credenciais da Efí, forma de cobrança...). Cada valor é
 * guardado criptografado (AES-256-GCM com a ENCRYPTION_KEY) e nunca volta inteiro para o navegador.
 * Uma memória curta evita ir ao banco a cada cobrança.
 */
const memo = new Map<string, { at: number; value: string | null }>();
const TTL_MS = 10_000;

export async function getSetting(key: string): Promise<string | null> {
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const [row] = await db.select().from(schema.platformSettings).where(eq(schema.platformSettings.key, key));
  let value: string | null = null;
  if (row?.value) {
    try {
      value = decrypt(row.value);
    } catch {
      value = null; // criptografado com outra chave: tratado como vazio
    }
  }
  memo.set(key, { at: Date.now(), value });
  return value;
}

/** Grava (ou apaga, com null/vazio) uma configuração. */
export async function putSetting(key: string, value: string | null | undefined): Promise<void> {
  const v = value == null || value === '' ? null : encrypt(value);
  await db
    .insert(schema.platformSettings)
    .values({ key, value: v })
    .onConflictDoUpdate({ target: schema.platformSettings.key, set: { value: v, updatedAt: new Date() } });
  memo.delete(key);
}

export function flushSettingsMemo() {
  memo.clear();
}
