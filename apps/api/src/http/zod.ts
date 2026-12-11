import { z, type ZodType } from 'zod';
import { badRequest } from '../lib/errors.js';

export function parse<T extends ZodType>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data);
  if (!r.success) {
    throw badRequest(
      'Dados inválidos',
      r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    );
  }
  return r.data;
}

/** Gera JSON Schema (OpenAPI/Swagger) a partir dos schemas zod. A validação real é feita com parse(). */
export function docs(opts: {
  tags: string[];
  summary: string;
  body?: ZodType;
  query?: ZodType;
  params?: ZodType;
  security?: boolean;
}) {
  const js = (s?: ZodType) => (s ? (z.toJSONSchema(s, { io: 'input', unrepresentable: 'any' }) as object) : undefined);
  const parts = Object.fromEntries(
    Object.entries({ body: js(opts.body), querystring: js(opts.query), params: js(opts.params) }).filter(([, v]) => v !== undefined),
  );
  return {
    schema: {
      tags: opts.tags,
      summary: opts.summary,
      ...parts,
      security: (opts.security === false ? [] : [{ bearer: [] }, { apiKey: [] }]) as Record<string, string[]>[],
    },
  };
}

export const IdParams = z.object({ id: z.string().uuid() });
