import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { db, sqlClient } from './client.js';

const migrationsFolder = fileURLToPath(new URL('../../drizzle', import.meta.url));

export async function runMigrations() {
  await migrate(db, { migrationsFolder });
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
