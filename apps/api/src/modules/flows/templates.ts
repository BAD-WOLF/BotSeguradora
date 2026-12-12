import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseFlow } from '@sempraberto/flow-engine';

export type FlowKind = 'builder' | 'yaml' | 'json' | 'legacy';

export interface FlowTemplate {
  file: string;
  name: string;
  segment: string | null;
  kind: FlowKind;
  source: string;
}

export function templatesDir(): string | null {
  const c = [process.env.FLOW_TEMPLATES_DIR, resolve(process.cwd(), 'examples/flows'), resolve(process.cwd(), '../../examples/flows')];
  return c.find((p): p is string => !!p && existsSync(p)) ?? null;
}

export function listTemplates(): FlowTemplate[] {
  const dir = templatesDir();
  if (!dir) return [];
  return readdirSync(dir)
    .filter((f) => /\.(ya?ml|json)$/.test(f))
    .sort()
    .map((file) => {
      const source = readFileSync(resolve(dir, file), 'utf8');
      const r = parseFlow(source);
      const kind: FlowKind = r.builder ? 'builder' : r.convertedFromLegacy ? 'legacy' : file.endsWith('.json') ? 'json' : 'yaml';
      return { file, name: r.flow?.name ?? file, segment: r.flow?.segment ?? null, kind, source };
    });
}

/** Modelo visual (menu-tree) do segmento; cai no genérico "outro". */
export function builderTemplateFor(segment?: string | null): FlowTemplate | null {
  const list = listTemplates().filter((t) => t.kind === 'builder');
  return list.find((t) => t.segment === segment) ?? list.find((t) => t.segment === 'outro') ?? list[0] ?? null;
}

export function detectKind(source: string): 'builder' | 'yaml' | 'json' {
  const r = parseFlow(source);
  if (r.builder) return 'builder';
  return source.trimStart().startsWith('{') ? 'json' : 'yaml';
}
