import bcrypt from 'bcryptjs';
import { eq, sql } from 'drizzle-orm';
import { env, isProd } from '../config/env.js';
import { logger } from '../lib/logger.js';
import { db, schema } from './client.js';

/**
 * Cria o super admin (dono do SaaS) na primeira vez que a API sobe, a partir de SUPERADMIN_EMAIL e
 * SUPERADMIN_PASSWORD. Assim a instalação não tem passo manual de seed. Não faz nada se já existir um
 * super admin; com várias réplicas subindo juntas, um "advisory lock" garante que só uma cria.
 * Não cria dados de demonstração (isso é o "npm run seed", para desenvolvimento).
 */
export async function ensureSuperAdmin(): Promise<void> {
  const email = env.SUPERADMIN_EMAIL?.trim().toLowerCase();
  const password = env.SUPERADMIN_PASSWORD;
  if (!email || !password) return;
  if (isProd && (password.length < 12 || password === 'admin12345' || password.startsWith('troque'))) {
    logger.error('SUPERADMIN_PASSWORD fraca (mínimo de 12 caracteres): super admin não criado');
    return;
  }
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(727274)`);
    const [any] = await tx.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.isSuperAdmin, true)).limit(1);
    if (any) return;
    const [taken] = await tx.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, email));
    if (taken) {
      // a conta já existe (cadastrada pelo site): vira super admin
      await tx.update(schema.users).set({ isSuperAdmin: true }).where(eq(schema.users.id, taken.id));
      logger.info({ email }, 'conta existente promovida a super admin');
      return;
    }
    const slug = `administracao-${Date.now().toString(36)}`;
    const [tenant] = await tx.insert(schema.tenants).values({ name: 'Administração', slug, plan: 'enterprise', billingExempt: true, phoneVerifiedAt: new Date() }).returning();
    await tx.insert(schema.users).values({
      tenantId: tenant!.id,
      name: 'Super Admin',
      email,
      emailCanonical: email,
      emailVerifiedAt: new Date(),
      guideSeenAt: new Date(),
      passwordHash: await bcrypt.hash(password, 11),
      role: 'owner',
      isSuperAdmin: true,
    });
    logger.info({ email }, 'super admin criado');
  });
}
