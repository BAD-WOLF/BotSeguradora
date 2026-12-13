/**
 * Seed: cria o super admin (dono do SaaS) e uma empresa demo de barbearia com
 * serviços, profissionais, expediente e o fluxo de exemplo.
 *   SUPERADMIN_EMAIL=voce@dominio.com SUPERADMIN_PASSWORD=... npm run seed
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseFlow } from '@sempraberto/flow-engine';
import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { env, isProd } from '../config/env.js';
import { db, schema, sqlClient } from './client.js';
import { runMigrations } from './migrate.js';

async function main() {
  await runMigrations();
  const email = env.SUPERADMIN_EMAIL ?? 'admin@sempraberto.local';
  const password = env.SUPERADMIN_PASSWORD ?? 'admin12345';
  // o super admin enxerga todas as empresas: em produção, nada de e-mail/senha de exemplo
  if (isProd && process.env.CI !== 'true') {
    if (!env.SUPERADMIN_EMAIL || !env.SUPERADMIN_PASSWORD) throw new Error('Defina SUPERADMIN_EMAIL e SUPERADMIN_PASSWORD para criar o super admin em produção');
    if (password.length < 12 || password === 'admin12345') throw new Error('SUPERADMIN_PASSWORD precisa ter pelo menos 12 caracteres');
  }

  const [exists] = await db.select().from(schema.users).where(eq(schema.users.email, email));
  if (exists) {
    console.log('seed já aplicado');
    return;
  }

  const [tenant] = await db
    .insert(schema.tenants)
    .values({
      name: 'Barbearia Demo',
      slug: 'demo',
      plan: 'enterprise',
      phoneVerifiedAt: new Date(),
      settings: { segment: 'barbearia', resourceLabel: 'Barbeiro', slotStepMin: 30, minNoticeMin: 60, maxDaysAhead: 30, reminderOffsetsMin: [1440, 120], autoConfirm: true },
    })
    .returning();
  await db.insert(schema.users).values({ tenantId: tenant!.id, name: 'Super Admin', email, emailCanonical: email.toLowerCase(), emailVerifiedAt: new Date(), passwordHash: await bcrypt.hash(password, 11), role: 'owner', isSuperAdmin: true });

  const svcs = await db
    .insert(schema.services)
    .values([
      { tenantId: tenant!.id, name: 'Corte', durationMin: 30, priceCents: 4000, sort: 1 },
      { tenantId: tenant!.id, name: 'Barba', durationMin: 30, priceCents: 3000, sort: 2 },
      { tenantId: tenant!.id, name: 'Corte + Barba', durationMin: 60, priceCents: 6500, sort: 3 },
    ])
    .returning();
  const res = await db
    .insert(schema.resources)
    .values([
      { tenantId: tenant!.id, name: 'João', sort: 1 },
      { tenantId: tenant!.id, name: 'Pedro', sort: 2 },
    ])
    .returning();
  for (const r of res) {
    for (const weekday of [1, 2, 3, 4, 5, 6]) {
      await db.insert(schema.availabilityRules).values([
        { tenantId: tenant!.id, resourceId: r.id, weekday, start: '09:00', end: '12:00' },
        { tenantId: tenant!.id, resourceId: r.id, weekday, start: '13:00', end: weekday === 6 ? '17:00' : '19:00' },
      ]);
    }
  }
  void svcs;

  // robô no formato visual (o mesmo que o painel edita); YAML continua aceito pela API
  const src = readFileSync(resolve(process.cwd(), '../../examples/flows/barbearia.menu.json'), 'utf8');
  const parsed = parseFlow(src);
  const [flow] = await db.insert(schema.flows).values({ tenantId: tenant!.id, name: 'Robô da barbearia', format: 'builder', source: src, compiled: parsed.flow! }).returning();
  await db.insert(schema.waInstances).values({ tenantId: tenant!.id, name: 'WhatsApp principal', flowId: flow!.id });

  console.log(`\nSeed OK\n  login: ${email}\n  senha: ${password}\n  (troque a senha no primeiro acesso)\n`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => sqlClient.end());
