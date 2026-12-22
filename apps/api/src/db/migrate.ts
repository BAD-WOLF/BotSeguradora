import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { db, sqlClient } from './client.js';

const migrationsFolder = fileURLToPath(new URL('../../drizzle', import.meta.url));

/** As réplicas da API sobem juntas: a trava faz uma migrar por vez (a segunda já encontra tudo pronto). */
export async function runMigrations() {
  const lock = await sqlClient.reserve();
  try {
    await lock`select pg_advisory_lock(727275)`;
    await migrate(db, { migrationsFolder });
  } finally {
    await lock`select pg_advisory_unlock(727275)`.catch(() => {});
    lock.release();
  }
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop()!)) {
  runMigrations()
    .then(() => {
      console.log('migrações aplicadas');
      return sqlClient.end();
    })
    .catch((e) => {
      console.error(e);
      process.exit(1);
    });
}
