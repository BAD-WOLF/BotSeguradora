import bcrypt from 'bcryptjs';
import { and, eq, or } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db, schema } from '../../db/client.js';
import { authenticate, forgetUserState, requireRole, revokeUserSessions } from '../../http/auth.js';
import { audit } from '../../lib/audit.js';
import { docs, IdParams, parse } from '../../http/zod.js';
import { AppError, conflict, forbidden, notFound } from '../../lib/errors.js';
import { checkEmail } from '../../lib/email-address.js';
import { sendVerification } from '../auth/email-flows.js';
import { assertWithinLimit } from '../billing/plans.js';

const cols = { id: schema.users.id, name: schema.users.name, email: schema.users.email, role: schema.users.role, active: schema.users.active, lastLoginAt: schema.users.lastLoginAt, createdAt: schema.users.createdAt };

const Create = z.object({
  name: z.string().min(2),
  email: z.string().max(200),
  password: z.string().min(8),
  role: z.enum(['admin', 'agent']).default('agent'),
});
const Update = z.object({ name: z.string().min(2).optional(), role: z.enum(['admin', 'agent']).optional(), active: z.boolean().optional(), password: z.string().min(8).optional() });

export default async function userRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);

  app.get('/users', docs({ tags: ['users'], summary: 'Equipe' }), async (req) =>
    db.select(cols).from(schema.users).where(eq(schema.users.tenantId, req.auth.tenantId)),
  );

  app.post('/users', { preHandler: requireRole('owner', 'admin'), ...docs({ tags: ['users'], summary: 'Adicionar membro', body: Create }) }, async (req, reply) => {
    const b = parse(Create, req.body);
    if (b.role === 'admin' && req.auth.role !== 'owner' && !req.auth.isSuperAdmin) throw forbidden('Só o dono da conta cria administradores');
    await assertWithinLimit(req.auth.tenantId, 'users');
    const check = checkEmail(b.email);
    if (!check.ok) throw new AppError(400, check.message, 'email_not_allowed');
    const [exists] = await db.select({ id: schema.users.id }).from(schema.users).where(or(eq(schema.users.email, check.email), eq(schema.users.emailCanonical, check.canonical)));
    if (exists) throw conflict('E-mail já cadastrado');
    const [u] = await db
      .insert(schema.users)
      .values({ tenantId: req.auth.tenantId, name: b.name, email: check.email, emailCanonical: check.canonical, role: b.role, passwordHash: await bcrypt.hash(b.password, 11) })
      .returning(cols);
    // a pessoa da equipe também confirma o próprio e-mail antes de usar
    await sendVerification({ id: u!.id, name: u!.name, email: u!.email });
    reply.code(201);
    return u;
  });

  app.patch('/users/:id', { preHandler: requireRole('owner', 'admin'), ...docs({ tags: ['users'], summary: 'Editar membro', params: IdParams, body: Update }) }, async (req) => {
    const { id } = parse(IdParams, req.params);
    const b = parse(Update, req.body);
    const [target] = await db.select().from(schema.users).where(and(eq(schema.users.id, id), eq(schema.users.tenantId, req.auth.tenantId)));
    if (!target) throw notFound('Usuário');
    if (target.role === 'owner') throw forbidden('O dono da conta não pode ser alterado aqui');
    // administrador não mexe em outro administrador nem cria administradores: isso é com o dono
    const actorIsOwner = req.auth.role === 'owner' || req.auth.isSuperAdmin;
    if (!actorIsOwner && target.id !== req.auth.userId && (target.role === 'admin' || b.role === 'admin')) {
      throw forbidden('Só o dono da conta altera administradores');
    }
    const [u] = await db
      .update(schema.users)
      .set({ ...(b.name ? { name: b.name } : {}), ...(b.role ? { role: b.role } : {}), ...(b.active !== undefined ? { active: b.active } : {}), ...(b.password ? { passwordHash: await bcrypt.hash(b.password, 11) } : {}) })
      .where(eq(schema.users.id, id))
      .returning(cols);
    // desativar ou trocar a senha de alguém derruba as sessões dela na hora; mudar o papel vale no próximo pedido
    if (b.active === false || b.password) await revokeUserSessions(id);
    else await forgetUserState(id);
    await audit(req.auth.tenantId, req.auth.userId, 'user.update', { id, role: b.role, active: b.active, passwordReset: !!b.password });
    return u;
  });

  app.delete('/users/:id', { preHandler: requireRole('owner', 'admin'), ...docs({ tags: ['users'], summary: 'Remover membro', params: IdParams }) }, async (req) => {
    const { id } = parse(IdParams, req.params);
    const [target] = await db.select().from(schema.users).where(and(eq(schema.users.id, id), eq(schema.users.tenantId, req.auth.tenantId)));
    if (!target) throw notFound('Usuário');
    if (target.role === 'owner') throw forbidden('O dono da conta não pode ser removido');
    if (target.role === 'admin' && req.auth.role !== 'owner' && !req.auth.isSuperAdmin) throw forbidden('Só o dono da conta remove administradores');
    await revokeUserSessions(id);
    await db.delete(schema.users).where(eq(schema.users.id, id));
    await forgetUserState(id);
    await audit(req.auth.tenantId, req.auth.userId, 'user.delete', { id, email: target.email });
    return { ok: true };
  });
}
