import { useQuery } from '@tanstack/react-query';
import { Card, Empty, PageHeader } from '../components/ui';
import { api } from '../lib/api';

interface Sub { id: string; data: Record<string, unknown>; createdAt: string; contactName: string | null; contactPhone: string | null }

function flatten(obj: unknown, prefix = ''): [string, string][] {
  if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
    const o = obj as Record<string, unknown>;
    if (typeof o.label === 'string' && 'id' in o) return [[prefix, o.label]];
    return Object.entries(o).flatMap(([k, v]) => flatten(v, prefix ? `${prefix}.${k}` : k));
  }
  return [[prefix, Array.isArray(obj) ? obj.join(', ') : String(obj ?? '')]];
}

/** "qual_o_seu_nome" vira "Qual o seu nome"; "dados.placa" vira "Dados · placa" */
function niceKey(k: string) {
  const t = k.split('.').map((p) => p.replace(/[_-]+/g, ' ').trim()).join(' · ');
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** datas gravadas como 2026-12-20 aparecem como 20/12/2026 */
function niceValue(v: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : v;
}

export default function SubmissionsPage() {
  const subs = useQuery({ queryKey: ['submissions'], queryFn: () => api<Sub[]>('/submissions') });
  const csv = () => {
    const rows = (subs.data ?? []).map((s) => ({ data: new Date(s.createdAt).toLocaleString('pt-BR'), contato: s.contactName ?? '', telefone: s.contactPhone ?? '', ...Object.fromEntries(flatten(s.data).map(([k, v]) => [niceKey(k), niceValue(v)])) }));
    const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const content = [cols.map(esc).join(';'), ...rows.map((r) => cols.map((c) => esc((r as Record<string, unknown>)[c])).join(';'))].join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + content], { type: 'text/csv;charset=utf-8' }));
    a.download = 'respostas.csv';
    a.click();
  };
  return (
    <>
      <PageHeader title="Respostas" subtitle="Dados coletados pelos fluxos: cotações, pedidos, cadastros, pesquisas." actions={<button onClick={csv} className="text-sm text-brand-700 underline underline-offset-2">Exportar CSV</button>} />
      {subs.data?.length === 0 && <Empty>Nenhuma resposta ainda. Quando um cliente preencher um formulário do robô (um pedido, um orçamento, um cadastro), as respostas aparecem aqui.</Empty>}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {subs.data?.map((s) => (
          <Card key={s.id} title={<span>{s.contactName ?? 'Contato'} <span className="text-xs font-normal text-zinc-500">{s.contactPhone && `+${s.contactPhone}`}</span></span>} actions={<span className="text-xs text-zinc-500">{new Date(s.createdAt).toLocaleString('pt-BR')}</span>}>
            <dl className="space-y-2 text-sm">
              {flatten(s.data).map(([k, v]) => (
                <div key={k}><dt className="text-xs text-zinc-500">{niceKey(k)}</dt><dd className="break-words">{niceValue(v)}</dd></div>
              ))}
            </dl>
          </Card>
        ))}
      </div>
    </>
  );
}
