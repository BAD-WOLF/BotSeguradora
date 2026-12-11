import {
  BufferJSON,
  initAuthCreds,
  proto,
  type AuthenticationCreds,
  type AuthenticationState,
  type SignalDataTypeMap,
} from 'baileys';
import { and, eq, inArray } from 'drizzle-orm';
import { db, schema } from '../db/client.js';
import { decrypt, encrypt } from '../lib/crypto.js';

const CREDS = 'creds';
const enc = (v: unknown) => encrypt(JSON.stringify(v, BufferJSON.replacer));
const dec = <T>(v: string): T => JSON.parse(decrypt(v), BufferJSON.reviver) as T;

/**
 * Estado de autenticação do Baileys guardado no Postgres (criptografado com AES-256-GCM).
 * Assim o gateway é descartável: qualquer réplica do shard reassume a sessão sem pedir QR de novo.
 */
export async function usePostgresAuthState(instanceId: string): Promise<{
  state: AuthenticationState;
  saveCreds: () => Promise<void>;
  clear: () => Promise<void>;
}> {
  const t = schema.waAuth;
  const [row] = await db.select().from(t).where(and(eq(t.instanceId, instanceId), eq(t.category, CREDS), eq(t.keyId, CREDS)));
  const creds: AuthenticationCreds = row ? dec<AuthenticationCreds>(row.value) : initAuthCreds();

  const upsert = async (category: string, keyId: string, value: unknown) => {
    const v = enc(value);
    await db
      .insert(t)
      .values({ instanceId, category, keyId, value: v })
      .onConflictDoUpdate({ target: [t.instanceId, t.category, t.keyId], set: { value: v, updatedAt: new Date() } });
  };

  return {
    state: {
      creds,
      keys: {
        async get<T extends keyof SignalDataTypeMap>(type: T, ids: string[]) {
          const out: { [id: string]: SignalDataTypeMap[T] } = {};
          if (!ids.length) return out;
          const rows = await db.select().from(t).where(and(eq(t.instanceId, instanceId), eq(t.category, type), inArray(t.keyId, ids)));
          for (const r of rows) {
            let value: unknown = dec(r.value);
            if (type === 'app-state-sync-key' && value) {
              value = proto.Message.AppStateSyncKeyData.fromObject(value as object);
            }
            out[r.keyId] = value as SignalDataTypeMap[T];
          }
          return out;
        },
        async set(data) {
          const ops: Promise<unknown>[] = [];
          for (const [category, entries] of Object.entries(data)) {
            for (const [keyId, value] of Object.entries(entries ?? {})) {
              ops.push(
                value == null
                  ? db.delete(t).where(and(eq(t.instanceId, instanceId), eq(t.category, category), eq(t.keyId, keyId)))
                  : upsert(category, keyId, value),
              );
            }
          }
          await Promise.all(ops);
        },
      },
    },
    saveCreds: () => upsert(CREDS, CREDS, creds),
    clear: async () => {
      await db.delete(t).where(eq(t.instanceId, instanceId));
    },
  };
}
