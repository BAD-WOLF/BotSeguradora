import { businessVars, withBusinessVars } from '../business/info.js';
import { parseFlow, step, toYaml, type Session } from '@sempraberto/flow-engine';
import { and, desc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db, schema } from '../../db/client.js';
import { authenticate, requireRole } from '../../http/auth.js';
import { docs, IdParams, parse } from '../../http/zod.js';
import { badRequest, notFound } from '../../lib/errors.js';
import { createFlowHost } from '../../gateway/flow-host.js';
import { assertFlowAllowed, assertWithinLimit } from '../billing/plans.js';
import { detectKind, listTemplates } from './templates.js';
import { assertMediaOwned } from '../media/service.js';

const Body = z.object({
  name: z.string().min(1).max(80),
  source: z.string().min(1).max(500_000),
  format: z.enum(['yaml', 'json', 'builder']).optional(),
});

const syntax = (f?: string) => (f === 'yaml' ? 'yaml' : f === 'json' || f === 'builder' ? 'json' : undefined);

function compile(source: string, format?: string) {
  const r = parseFlow(source, syntax(format));
  if (!r.ok || !r.flow) throw badRequest('Fluxo inválido', r.errors);
  return r;
}

export default async function flowRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);
  const admin = { preHandler: requireRole('owner', 'admin') };

  app.get('/flows/templates', docs({ tags: ['fluxos'], summary: 'Modelos prontos por segmento (kind=builder são os do construtor visual)' }), async () => listTemplates());

  app.post('/flows/validate', docs({ tags: ['fluxos'], summary: 'Valida YAML/JSON sem salvar', body: Body.pick({ source: true, format: true }) }), async (req) => {
    const b = parse(Body.pick({ source: true, format: true }), req.body);
    const r = parseFlow(b.source, syntax(b.format));
    return { ok: r.ok, errors: r.errors, convertedFromLegacy: !!r.convertedFromLegacy, builder: !!r.builder, normalized: r.flow ? toYaml(r.flow) : null };
  });

  app.get('/flows', docs({ tags: ['fluxos'], summary: 'Listar fluxos' }), async (req) =>
    db
      .select({ id: schema.flows.id, name: schema.flows.name, format: schema.flows.format, version: schema.flows.version, updatedAt: schema.flows.updatedAt })
      .from(schema.flows)
      .where(eq(schema.flows.tenantId, req.auth.tenantId))
      .orderBy(desc(schema.flows.updatedAt)),
  );

  app.get('/flows/:id', docs({ tags: ['fluxos'], summary: 'Obter fluxo', params: IdParams }), async (req) => {
    const { id } = parse(IdParams, req.params);
    const [f] = await db.select().from(schema.flows).where(and(eq(schema.flows.id, id), eq(schema.flows.tenantId, req.auth.tenantId)));
    if (!f) throw notFound('Fluxo');
    return f;
  });

  app.post('/flows', { ...admin, ...docs({ tags: ['fluxos'], summary: 'Criar fluxo', body: Body }) }, async (req, reply) => {
    const b = parse(Body, req.body);
    await assertWithinLimit(req.auth.tenantId, 'flows');
    const r = compile(b.source, b.format);
    await assertFlowAllowed(req.auth.tenantId, r.flow);
    await assertMediaOwned(req.auth.tenantId, r.flow);
    const [f] = await db
      .insert(schema.flows)
      .values({ tenantId: req.auth.tenantId, name: b.name, source: b.source, format: b.format ?? detectKind(b.source), compiled: r.flow! })
      .returning();
    reply.code(201);
    return f;
  });

  app.put('/flows/:id', { ...admin, ...docs({ tags: ['fluxos'], summary: 'Salvar nova versão do fluxo', params: IdParams, body: Body }) }, async (req) => {
    const { id } = parse(IdParams, req.params);
    const b = parse(Body, req.body);
    const r = compile(b.source, b.format);
    await assertFlowAllowed(req.auth.tenantId, r.flow);
    await assertMediaOwned(req.auth.tenantId, r.flow);
    const [cur] = await db.select().from(schema.flows).where(and(eq(schema.flows.id, id), eq(schema.flows.tenantId, req.auth.tenantId)));
    if (!cur) throw notFound('Fluxo');
    const [f] = await db
      .update(schema.flows)
      .set({ name: b.name, source: b.source, format: b.format ?? detectKind(b.source), compiled: r.flow!, version: cur.version + 1 })
      .where(eq(schema.flows.id, id))
      .returning();
    return f;
  });

  app.delete('/flows/:id', { ...admin, ...docs({ tags: ['fluxos'], summary: 'Excluir fluxo', params: IdParams }) }, async (req) => {
    const { id } = parse(IdParams, req.params);
    await db.delete(schema.flows).where(and(eq(schema.flows.id, id), eq(schema.flows.tenantId, req.auth.tenantId)));
    return { ok: true };
  });

  const SimSource = z.object({ source: z.string().min(1).max(500_000), text: z.string().max(4000), session: z.any().nullable().optional(), contactName: z.string().optional() });
  app.post('/flows/simulate', docs({ tags: ['fluxos'], summary: 'Simulador de um fluxo ainda não salvo (o painel usa para testar enquanto edita)', body: SimSource }), async (req) => {
    const b = parse(SimSource, req.body);
    const r = compile(b.source);
    return step({
      flow: withBusinessVars(r.flow!, await businessVars(req.auth.tenantId)),
      session: (b.session as Session | null) ?? null,
      text: b.text,
      contact: { id: 'simulator', name: b.contactName ?? 'Cliente Teste' },
      host: createFlowHost({ tenantId: req.auth.tenantId, dryRun: true }),
    });
  });

  const Sim = z.object({ text: z.string().max(4000), session: z.any().nullable().optional(), contactName: z.string().optional() });
  app.post('/flows/:id/simulate', docs({ tags: ['fluxos'], summary: 'Simulador: conversa de teste sem WhatsApp (ações não têm efeito)', params: IdParams, body: Sim }), async (req) => {
    const { id } = parse(IdParams, req.params);
    const b = parse(Sim, req.body);
    const [f] = await db.select().from(schema.flows).where(and(eq(schema.flows.id, id), eq(schema.flows.tenantId, req.auth.tenantId)));
    if (!f) throw notFound('Fluxo');
    const r = compile(f.source, f.format);
    const out = await step({
      flow: withBusinessVars(r.flow!, await businessVars(req.auth.tenantId)),
      session: (b.session as Session | null) ?? null,
      text: b.text,
      contact: { id: 'simulator', name: b.contactName ?? 'Cliente Teste' },
      host: createFlowHost({ tenantId: req.auth.tenantId, dryRun: true }),
    });
    return out;
  });
}
