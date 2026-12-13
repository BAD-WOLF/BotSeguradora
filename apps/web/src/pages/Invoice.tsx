import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Icon } from '../components/icons';
import { Badge, Button, Card, ErrorText, PageHeader, cx } from '../components/ui';
import { api, brl } from '../lib/api';
import { useAuth } from '../lib/auth';
import { dueLabel, type InvoiceView } from '../lib/billing';

function CopyBox({ label, value, testId }: { label: string; value: string; testId: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const el = document.getElementById(testId) as HTMLTextAreaElement | null;
      el?.select();
      document.execCommand?.('copy');
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };
  return (
    <div className="space-y-1.5">
      <div className="text-sm font-medium">{label}</div>
      <textarea id={testId} data-testid={testId} readOnly value={value} rows={3} className="w-full resize-none rounded-xl border border-zinc-200 bg-zinc-50 p-3 font-mono text-xs break-all" onFocus={(e) => e.currentTarget.select()} />
      <Button variant="secondary" onClick={copy} className="w-full justify-center">
        <Icon name={copied ? 'check' : 'copy'} className="h-4 w-4" /> {copied ? 'Copiado' : 'Copiar código'}
      </Button>
    </div>
  );
}

/** Fatura para pagar: Pix (QR Code e copia e cola), boleto (linha e PDF) ou instruções; confirma sozinha. */
export default function InvoicePage() {
  const { id = '' } = useParams();
  const qc = useQueryClient();
  const { reload } = useAuth();
  const wasOpen = useRef(false);
  const [justPaid, setJustPaid] = useState(false);

  const q = useQuery({
    queryKey: ['invoice', id],
    queryFn: () => api<InvoiceView>(`/billing/invoices/${id}`),
  });
  const inv = q.data;

  // enquanto está aberta, pergunta a cada 5 s (o servidor confere na Efí no máximo a cada 20 s)
  useEffect(() => {
    if (inv?.status !== 'open') return;
    wasOpen.current = true;
    const t = setInterval(async () => {
      if (document.hidden) return;
      try {
        qc.setQueryData(['invoice', id], await api<InvoiceView>(`/billing/invoices/${id}/check`, { method: 'POST' }));
      } catch {
        /* tenta de novo no próximo ciclo */
      }
    }, 5000);
    return () => clearInterval(t);
  }, [inv?.status, id, qc]); // eslint-disable-line react-hooks/exhaustive-deps

  const announced = useRef(false);
  useEffect(() => {
    if (inv?.status === 'paid' && wasOpen.current && !announced.current) {
      announced.current = true;
      setJustPaid(true);
      void qc.invalidateQueries({ queryKey: ['usage'] });
      void qc.invalidateQueries({ queryKey: ['subscription'] });
      void qc.invalidateQueries({ queryKey: ['invoices'] });
      void reload();
    }
  }, [inv?.status, qc, reload]);

  const simulate = useMutation({
    mutationFn: () => api<InvoiceView>(`/billing/invoices/${id}/simulate`, { method: 'POST' }),
    onSuccess: (r) => qc.setQueryData(['invoice', id], r),
  });
  const reissue = useMutation({
    mutationFn: () => api<InvoiceView>(`/billing/invoices/${id}/reissue`, { method: 'POST' }),
    onSuccess: (r) => qc.setQueryData(['invoice', id], r),
  });

  if (q.error) return <ErrorText error={q.error} />;
  if (!inv) return <div className="text-zinc-400">Carregando fatura…</div>;

  const qrSrc = inv.qrSvg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(inv.qrSvg)}` : null;
  const status =
    inv.status === 'paid' ? <Badge color="green">Paga</Badge> : inv.status === 'void' ? <Badge color="gray">Cancelada</Badge> : inv.overdue ? <Badge color="red">Vencida</Badge> : <Badge color="yellow">Aguardando pagamento</Badge>;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title={`Fatura ${inv.number}`} subtitle={inv.description} actions={<Link to="/settings?aba=plano" className="text-sm font-medium text-brand-700 underline underline-offset-2">Todas as faturas</Link>} />

      {(justPaid || inv.status === 'paid') && (
        <div role="status" data-testid="fatura-paga" className="flex items-start gap-3 rounded-xl bg-emerald-50 p-4 text-emerald-800">
          <Icon name="checkCircle" className="h-6 w-6 shrink-0" />
          <div>
            <div className="font-semibold">Pagamento confirmado{inv.paidAt ? ` em ${new Date(inv.paidAt).toLocaleString('pt-BR')}` : ''}.</div>
            <div className="text-sm">O plano {inv.planName} está liberado. Obrigado!</div>
            <Link to="/" className="mt-2 inline-block text-sm font-semibold underline">Voltar ao painel</Link>
          </div>
        </div>
      )}

      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="text-sm text-zinc-500">Valor</div>
            <div className="text-3xl font-extrabold" data-testid="fatura-valor">{brl(inv.amountCents)}</div>
            {inv.amountPaidCents != null && inv.amountPaidCents !== inv.amountCents && <div className="text-xs text-zinc-500">Pago: {brl(inv.amountPaidCents)} (com multa e juros)</div>}
          </div>
          <div className="text-right">
            {status}
            <div className="mt-1 text-sm text-zinc-600">Vencimento: {dueLabel(inv.dueDate)}</div>
          </div>
        </div>
        <ul className="mt-4 divide-y divide-zinc-100 border-t border-zinc-100 text-sm">
          {inv.lines.map((l, i) => (
            <li key={i} className="flex justify-between gap-3 py-2"><span>{l.description}</span><span className="font-medium">{brl(l.amountCents)}</span></li>
          ))}
        </ul>
      </Card>

      {inv.status === 'open' && (
        <>
          {inv.issueError && (
            <div className="rounded-xl bg-red-50 p-4 text-sm text-red-800">
              <div className="font-semibold">Não conseguimos gerar a cobrança no banco.</div>
              <div>{inv.issueError}</div>
              <div className="mt-1">Confira seus dados de cobrança em Configurações e tente de novo. Nós também tentamos de novo sozinhos.</div>
            </div>
          )}

          {(inv.pixCode || inv.boletoLine || inv.instructions) && (
            <Card title={inv.rail === 'boleto' ? 'Pague com boleto ou Pix' : inv.rail === 'pix' ? 'Pague com Pix' : 'Como pagar'}>
              <div className={cx('grid gap-6', qrSrc && 'md:grid-cols-[220px_1fr]')}>
                {qrSrc && (
                  <div className="flex flex-col items-center gap-2">
                    <img src={qrSrc} alt="QR Code Pix da fatura" data-testid="pix-qr" className="h-52 w-52 rounded-xl border border-zinc-200 bg-white p-2" />
                    <span className="text-center text-xs text-zinc-500">Abra o app do banco, escolha Pix e leia o código.</span>
                  </div>
                )}
                <div className="space-y-4">
                  {inv.pixCode && <CopyBox label="Pix copia e cola" value={inv.pixCode} testId="pix-code" />}
                  {inv.boletoLine && <CopyBox label="Linha digitável do boleto" value={inv.boletoLine} testId="boleto-line" />}
                  {inv.boletoUrl && (
                    <a href={inv.boletoUrl} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-2 text-sm font-semibold text-brand-700 underline underline-offset-2">
                      <Icon name="book" className="h-4 w-4" /> Abrir o boleto em PDF
                    </a>
                  )}
                  {inv.instructions && <p className="whitespace-pre-line rounded-xl bg-zinc-50 p-4 text-sm" data-testid="instrucoes">{inv.instructions}</p>}
                </div>
              </div>
              <p className="mt-4 flex items-center gap-2 text-sm text-zinc-500">
                <span className="relative flex h-2.5 w-2.5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-brand-400 opacity-60" /><span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-brand-600" /></span>
                {inv.rail === 'manual' ? 'Assim que confirmarmos o pagamento, esta página atualiza sozinha.' : 'Esta página confirma o pagamento sozinha. Pode deixar aberta.'}
              </p>
            </Card>
          )}

          <div className="flex flex-wrap gap-2">
            {(inv.overdue || inv.issueError || inv.rail === 'boleto' || inv.rail === 'pix') && (
              <Button variant="secondary" onClick={() => reissue.mutate()} disabled={reissue.isPending}>
                {reissue.isPending ? 'Gerando…' : inv.overdue ? 'Gerar nova cobrança com novo vencimento' : 'Gerar nova cobrança (com a forma de pagamento escolhida)'}
              </Button>
            )}
            {inv.canSimulate && (
              <Button variant="ghost" onClick={() => simulate.mutate()} disabled={simulate.isPending} data-testid="simular-pagamento">
                <Icon name="zap" className="h-4 w-4" /> {simulate.isPending ? 'Simulando…' : 'Simular pagamento (ambiente de testes)'}
              </Button>
            )}
          </div>
          <ErrorText error={reissue.error ?? simulate.error} />
        </>
      )}
    </div>
  );
}
