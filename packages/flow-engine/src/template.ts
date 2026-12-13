/** Templates simples e seguros: {{vars.nome}}, {{contact.name}}, {{vars.servico.label}} — sem eval. */

export function getPath(obj: unknown, path: string): unknown {
  let cur: unknown = obj;
  for (const part of path.split('.')) {
    if (cur == null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

export function setPath(obj: Record<string, unknown>, path: string, value: unknown): void {
  const parts = path.split('.');
  let cur: Record<string, unknown> = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const k = parts[i]!;
    if (typeof cur[k] !== 'object' || cur[k] === null) cur[k] = {};
    cur = cur[k] as Record<string, unknown>;
  }
  cur[parts[parts.length - 1]!] = value;
}

function stringify(v: unknown): string {
  if (v == null) return '';
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if (typeof o.label === 'string') return o.label;
    return JSON.stringify(v);
  }
  // respostas de sim ou não aparecem em português nas mensagens
  if (typeof v === 'boolean') return v ? 'sim' : 'não';
  return String(v);
}

export function render(template: string, scope: Record<string, unknown>): string {
  return template.replace(/\{\{\s*([\w.]+)\s*(?:\|\s*([^}]*?)\s*)?\}\}/g, (_m, path: string, fallback?: string) => {
    const v = getPath(scope, path);
    const s = stringify(v);
    if (s === '' && fallback !== undefined) return fallback.replace(/^['"]|['"]$/g, '');
    return s;
  });
}

/** Renderiza recursivamente params (strings com template). Um template "puro" ({{x}}) preserva o tipo original. */
export function renderParams(params: unknown, scope: Record<string, unknown>): unknown {
  if (typeof params === 'string') {
    const pure = params.match(/^\{\{\s*([\w.]+)\s*\}\}$/);
    if (pure) return getPath(scope, pure[1]!);
    return render(params, scope);
  }
  if (Array.isArray(params)) return params.map((p) => renderParams(p, scope));
  if (params && typeof params === 'object') {
    return Object.fromEntries(Object.entries(params).map(([k, v]) => [k, renderParams(v, scope)]));
  }
  return params;
}

export function normalize(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/\p{Extended_Pictographic}|️|⃣/gu, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}
