import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db, schema } from '../../db/client.js';
import { authenticate, requireRole } from '../../http/auth.js';
import { docs, parse } from '../../http/zod.js';
import { publicTenant } from './dto.js';

const Settings = z.object({
  name: z.string().min(2).max(80).optional(),
  timezone: z.string().optional(),
  settings: z
    .object({
      resourceLabel: z.string().max(30).optional(),
      segment: z.string().max(30).optional(),
      onboardingDismissed: z.boolean().optional(),
      address: z.string().max(300).optional(),
      openingHours: z
        .array(z.object({ weekday: z.number().int().min(0).max(6), start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/) }))
        .max(28)
        .optional(),
      slotStepMin: z.number().int().min(5).max(240).optional(),
      minNoticeMin: z.number().int().min(0).max(10080).optional(),
      maxDaysAhead: z.number().int().min(1).max(365).optional(),
      reminderOffsetsMin: z.array(z.number().int().min(5).max(10080)).max(5).optional(),
      reminderTemplate: z.string().max(1000).optional(),
      autoConfirm: z.boolean().optional(),
      notifyPhone: z.string().max(20).optional(),
    })
    .optional(),
});

export default async function tenantRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);

  app.get('/tenant', docs({ tags: ['tenant'], summary: 'Dados da empresa' }), async (req) => {
    const [t] = await db.select().from(schema.tenants).where(eq(schema.tenants.id, req.auth.tenantId));
    return publicTenant(t!);
  });

  app.patch('/tenant', { preHandler: requireRole('owner', 'admin'), ...docs({ tags: ['tenant'], summary: 'Atualiza dados e configurações', body: Settings }) }, async (req) => {
    const b = parse(Settings, req.body);
    if (b.timezone) {
      try {
        new Intl.DateTimeFormat('pt-BR', { timeZone: b.timezone });
      } catch {
        b.timezone = undefined;
      }
    }
    const [cur] = await db.select().from(schema.tenants).where(eq(schema.tenants.id, req.auth.tenantId));
    const [t] = await db
      .update(schema.tenants)
      .set({
        ...(b.name ? { name: b.name } : {}),
        ...(b.timezone ? { timezone: b.timezone } : {}),
        ...(b.settings ? { settings: { ...cur!.settings, ...b.settings } } : {}),
      })
      .where(eq(schema.tenants.id, req.auth.tenantId))
      .returning();
    return publicTenant(t!);
  });
}
