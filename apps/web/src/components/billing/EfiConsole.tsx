import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api, brl } from '../../lib/api';
import { dueLabel } from '../../lib/billing';
import { Icon, type IconName } from '../icons';
import { Badge, Button, Card, ErrorText, Field, Input, Select, Textarea, cx } from '../ui';

type Env = 'production' | 'sandbox';
type Status = 'ok' | 'warning' | 'failed' | 'missing' | 'skipped';
interface Item { status: Status; title: string; detail: string | null; fix: string | null }
interface Check { environment: Env; checkedAt: string; level: Status; boleto: Item; pix: Item; webhook: Item; stale?: boolean }
interface EnvState {
  clientId: string | null;
  hasClientSecret: boolean;
  pixKey: string | null;
  certificate: { subject: string; validTo: string; expired: boolean; fingerprint: string } | null;
  lastCheck: Check | null;
  fromEnvVars: boolean;
}
interface BillingAdmin {
  sameCertificate: boolean;
  provider: 'efi' | 'manual';
  manualInstructions: string;
  environment: Env;
  environments: Record<Env, EnvState>;
  webhookUrl: string;
  lastWebhookAt: string | null;
  lastCycleAt: string | null;
  allowSimulated: boolean;
}
interface AdminInvoice {
  id: string; number: string; tenantName: string; description: string; amountCents: number; status: 'open' | 'paid' | 'void';
  providerStatus: string | null; provider: string; dueDate: string; paidAt: string | null; paymentMethod: string | null; issueError: string | null;
  doublePayments: string[];
}

const ENV_LABEL: Record<Env, string> = { production: 'Produção', sandbox: 'Homologação' };
const STATUS_STYLE: Record<Status, { icon: IconName; cls: string; label: string }> = {
  ok: { icon: 'checkCircle', cls: 'text-emerald-600', label: 'Funcionando' },
  warning: { icon: 'alert', cls: 'text-amber-600', label: 'Atenção' },
  failed: { icon: 'alert', cls: 'text-red-600', label: 'Falhou' },
  missing: { icon: 'info', cls: 'text-zinc-400', label: 'Falta configurar' },
  skipped: { icon: 'info', cls: 'text-zinc-400', label: 'Não testado' },
};

const daysLeft = (iso: string) => Math.ceil((new Date(iso).getTime() - Date.now()) / 86400000);

const toBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });

function CheckItem({ item }: { item: Item }) {
  const st = STATUS_STYLE[item.status];
  return (
    <li className="flex gap-3 py-3">
      <Icon name={st.icon} className={cx('mt-0.5 h-5 w-5 shrink-0', st.cls)} />
      <div className="text-sm">
        <div className="font-semibold">{item.title} <span className={cx('ml-1 text-xs font-medium', st.cls)}>{st.label}</span></div>
        {item.detail && <div className="text-zinc-600">{item.detail}</div>}
        {item.fix && <div className="mt-1 rounded-lg bg-zinc-50 p-2 text-zinc-700"><b>Como resolver:</b> {item.fix}</div>}
      </div>
    </li>
  );
}

/** Configuração da cobrança da plataforma: Efí Bank (Pix e boleto) ou manual, com teste de conexão. */
export function EfiConsole() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin-billing'], queryFn: () => api<BillingAdmin>('/admin/billing') });
  const invoices = useQuery({ queryKey: ['admin-invoices'], queryFn: () => api<AdminInvoice[]>('/admin/invoices') });
  const [envTab, setEnvTab] = useState<Env>('sandbox');
  const [cred, setCred] = useState({ clientId: '', clientSecret: '', pixKey: '' });
  const [manual, setManual] = useState('');
  const [certPass, setCertPass] = useState('');
  const [certFile, setCertFile] = useState<File | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin-billing'] });

  useEffect(() => {
    if (!q.data) return;
    setEnvTab(q.data.environment);
    setManual(q.data.manualInstructions);
  }, [q.data?.environment, q.data?.manualInstructions]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setCred({ clientId: '', clientSecret: '', pixKey: q.data?.environments[envTab].pixKey ?? '' });
  }, [envTab, q.data]);

  const save = useMutation({ mutationFn: (body: Record<string, unknown>) => api('/admin/billing', { method: 'PUT', body }), onSuccess: refresh });
  const upload = useMutation({
    mutationFn: async () => api('/admin/billing/certificate', { body: { environment: envTab, fileBase64: await toBase64(certFile!), password: certPass } }),
    onSuccess: () => {
      setCertFile(null);
      setCertPass('');
      void refresh();
    },
  });
  const test = useMutation({ mutationFn: () => api<Check>('/admin/billing/test', { method: 'POST' }), onSuccess: refresh });
  const cycle = useMutation({ mutationFn: () => api<Record<string, number>>('/admin/billing/cycle', { method: 'POST' }), onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-invoices'] }) });
  const act = useMutation({
    mutationFn: ({ id, action }: { id: string; action: string }) => api(`/admin/invoices/${id}/${action}`, { method: 'POST' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin-invoices'] });
      void qc.invalidateQueries({ queryKey: ['admin-tenants'] });
    },
  });

  if (!q.data) return null;
  const d = q.data;
  const e = d.environments[envTab];
  const check = e.lastCheck;

  return (
    <div className="space-y-6">
      <Card title="Cobrança da plataforma">
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Como as faturas são cobradas">
              <Select value={d.provider} onChange={(ev) => save.mutate({ provider: ev.target.value })} data-testid="billing-provider">
                <option value="efi">Efí Bank (Pix com vencimento e boleto com Pix)</option>
                <option value="manual">Manual (fatura com instruções; você dá baixa)</option>
              </Select>
            </Field>
            {d.provider === 'efi' && (
              <Field label="Ambiente da Efí em uso">
                <Select value={d.environment} onChange={(ev) => save.mutate({ environment: ev.target.value })}>
                  <option value="sandbox">Homologação (testes, sem dinheiro de verdade)</option>
                  <option value="production">Produção</option>
                </Select>
              </Field>
            )}
          </div>
          {d.provider === 'manual' && (
            <div className="space-y-2">
              <Field label="Instruções de pagamento (aparecem na fatura e no e-mail)">
                <Textarea rows={3} value={manual} onChange={(ev) => setManual(ev.target.value)} />
              </Field>
              <Button variant="secondary" onClick={() => save.mutate({ manualInstructions: manual })}>Salvar instruções</Button>
            </div>
          )}
          <div className="grid gap-2 text-xs text-zinc-500 sm:grid-cols-3">
            <div>Último aviso da Efí: {d.lastWebhookAt ? new Date(d.lastWebhookAt).toLocaleString('pt-BR') : 'nenhum'}</div>
            <div>Última conferência automática: {d.lastCycleAt ? new Date(d.lastCycleAt).toLocaleString('pt-BR') : 'ainda não rodou'}</div>
            <div>Pagamentos simulados: {d.allowSimulated ? 'permitidos' : 'desligados'}</div>
          </div>
          <ErrorText error={save.error} />
        </div>
      </Card>

      {d.provider === 'efi' && (
        <Card
          title="Efí Bank"
          actions={
            <div className="flex rounded-lg bg-zinc-100 p-0.5 text-sm">
              {(['sandbox', 'production'] as Env[]).map((k) => (
                <button key={k} type="button" onClick={() => setEnvTab(k)} className={cx('rounded-md px-3 py-1', envTab === k ? 'bg-surface font-semibold shadow-sm' : 'text-zinc-600')}>
                  {ENV_LABEL[k]}{d.environment === k ? ' (em uso)' : ''}
                </button>
              ))}
            </div>
          }
        >
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="space-y-3">
              <EfiChecklist env={envTab} />
              <h3 className="text-sm font-semibold">Credenciais da aplicação ({ENV_LABEL[envTab]})</h3>
              <p className="text-xs text-zinc-500">
                No app ou site da Efí: API, Aplicações, sua aplicação, Credenciais de {ENV_LABEL[envTab].toLowerCase()}. Cada ambiente tem as suas: as de Homologação não servem em Produção.
              </p>
              {e.fromEnvVars && <p className="rounded-lg bg-zinc-50 p-2 text-xs text-zinc-600">Usando as variáveis EFI_* do servidor. O que for salvo aqui tem prioridade.</p>}
              <Field label="Client ID" hint={e.clientId ? `Atual: ${e.clientId}` : undefined}>
                <Input value={cred.clientId} onChange={(ev) => setCred({ ...cred, clientId: ev.target.value })} placeholder={e.clientId ? 'Manter o atual' : 'Client_Id_...'} autoComplete="off" />
              </Field>
              <Field label="Client Secret" hint={e.hasClientSecret ? 'Já salvo (deixe vazio para manter)' : undefined}>
                <Input type="password" value={cred.clientSecret} onChange={(ev) => setCred({ ...cred, clientSecret: ev.target.value })} autoComplete="new-password" />
              </Field>
              <Field label="Chave Pix que recebe (cadastrada na conta Efí)">
                <Input value={cred.pixKey} onChange={(ev) => setCred({ ...cred, pixKey: ev.target.value })} placeholder="e-mail, CNPJ, telefone ou chave aleatória" />
              </Field>
              <Button
                onClick={() =>
                  save.mutate(
                    { credentials: { environment: envTab, ...(cred.clientId ? { clientId: cred.clientId } : {}), ...(cred.clientSecret ? { clientSecret: cred.clientSecret } : {}), pixKey: cred.pixKey } },
                    // no ambiente em uso, salvar já testa a conexão e registra os avisos de Pix
                    { onSuccess: () => d.environment === envTab && test.mutate() },
                  )
                }
                disabled={save.isPending || test.isPending}
              >
                {d.environment === envTab ? 'Salvar e conectar' : 'Salvar credenciais'}
              </Button>

              <h3 className="pt-3 text-sm font-semibold">Certificado (necessário para o Pix)</h3>
              {e.certificate ? (
                <p className={cx('rounded-lg p-2 text-sm', e.certificate.expired ? 'bg-red-50 text-red-800' : daysLeft(e.certificate.validTo) < 30 ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-800')}>
                  {e.certificate.subject} · válido até {new Date(e.certificate.validTo).toLocaleDateString('pt-BR')}
                  {e.certificate.expired ? ' (vencido)' : ` (${daysLeft(e.certificate.validTo)} dias)`}
                  <span className="mt-0.5 block font-mono text-xs opacity-80" title={`SHA-256 ${e.certificate.fingerprint}`}>
                    SHA-256 {e.certificate.fingerprint.slice(0, 23)}…
                  </span>
                </p>
              ) : (
                <p className="text-xs text-zinc-500">Baixe o certificado da aplicação (.p12) na Efí e envie aqui. Ele fica guardado criptografado.</p>
              )}
              <div className="flex flex-wrap items-end gap-2">
                <input type="file" accept=".p12,.pfx,.pem" onChange={(ev) => setCertFile(ev.target.files?.[0] ?? null)} className="text-sm" />
                <Input type="password" value={certPass} onChange={(ev) => setCertPass(ev.target.value)} placeholder="Senha (se tiver)" className="w-40" />
                <Button variant="secondary" disabled={!certFile || upload.isPending} onClick={() => upload.mutate()}>{upload.isPending ? 'Enviando…' : 'Enviar certificado'}</Button>
              </div>
              <ErrorText error={upload.error} />
              {d.sameCertificate && (
                <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900" data-testid="mesmo-certificado">
                  O mesmo certificado está salvo em Produção e em Homologação, mas cada ambiente da Efí emite o seu: envie o certificado de cada ambiente.
                </p>
              )}
              <p className="text-xs text-zinc-500">Endereço dos avisos de pagamento: <code className="break-all">{d.webhookUrl}</code></p>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">Teste de conexão</h3>
                <Button size="sm" onClick={() => test.mutate()} disabled={test.isPending || d.environment !== envTab} data-testid="efi-testar">
                  {test.isPending ? 'Testando…' : 'Testar agora'}
                </Button>
              </div>
              {d.environment !== envTab && <p className="mt-1 text-xs text-zinc-500">O teste roda no ambiente em uso ({ENV_LABEL[d.environment]}).</p>}
              <ErrorText error={test.error} />
              {check ? (
                <>
                  <p className="mt-2 text-xs text-zinc-500">
                    Testado em {new Date(check.checkedAt).toLocaleString('pt-BR')}
                    {check.stale && <b className="text-amber-700"> · as credenciais mudaram depois deste teste; teste de novo</b>}
                  </p>
                  <ul className="divide-y divide-zinc-100">
                    <CheckItem item={check.boleto} />
                    <CheckItem item={check.pix} />
                    <CheckItem item={check.webhook} />
                  </ul>
                </>
              ) : (
                <p className="mt-3 text-sm text-zinc-500">Ainda não testado. Salve as credenciais e clique em Testar agora.</p>
              )}
            </div>
          </div>
        </Card>
      )}

      <Card title="Faturas" actions={<Button size="sm" variant="secondary" onClick={() => cycle.mutate()} disabled={cycle.isPending}>{cycle.isPending ? 'Conferindo…' : 'Rodar conferência agora'}</Button>}>
        {cycle.data && <p className="mb-3 text-xs text-zinc-500">Renovadas: {cycle.data.renewed} · em atraso: {cycle.data.overdue} · suspensas: {cycle.data.suspended} · conferidas na Efí: {cycle.data.reconciled}</p>}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase text-zinc-500">
              <tr><th className="pb-2">Fatura</th><th>Empresa</th><th>Valor</th><th>Vencimento</th><th>Situação</th><th /></tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {invoices.data?.map((i) => (
                <tr key={i.id}>
                  <td className="py-2"><div className="font-medium">{i.number}</div><div className="text-xs text-zinc-500">{i.description}</div></td>
                  <td>{i.tenantName}</td>
                  <td>{brl(i.amountCents)}</td>
                  <td>{dueLabel(i.dueDate)}</td>
                  <td>
                    <Badge color={i.status === 'paid' ? 'green' : i.status === 'void' ? 'gray' : 'yellow'}>{i.status === 'paid' ? `Paga${i.paymentMethod ? ` (${i.paymentMethod})` : ''}` : i.status === 'void' ? 'Cancelada' : 'Em aberto'}</Badge>
                    {i.providerStatus && <div className="text-xs text-zinc-500">{i.provider}: {i.providerStatus}</div>}
                    {i.issueError && <div className="max-w-xs text-xs text-red-600">{i.issueError}</div>}
                    {i.doublePayments.length > 0 && (
                      <div className="max-w-xs text-xs font-medium text-red-700">Paga duas vezes (cobrança {i.doublePayments.join(', ')}): devolva um dos pagamentos pela Efí.</div>
                    )}
                  </td>
                  <td className="whitespace-nowrap text-right">
                    {i.status === 'open' && (
                      <div className="flex justify-end gap-1">
                        {i.provider === 'efi' && <Button size="sm" variant="ghost" onClick={() => act.mutate({ id: i.id, action: 'sync' })}>Conferir</Button>}
                        <Button size="sm" variant="ghost" onClick={() => act.mutate({ id: i.id, action: 'reissue' })}>Nova cobrança</Button>
                        <Button size="sm" variant="ghost" onClick={() => confirm(`Dar baixa manual na fatura ${i.number}?`) && act.mutate({ id: i.id, action: 'mark-paid' })}>Marcar paga</Button>
                        <Button size="sm" variant="ghost" onClick={() => confirm(`Cancelar a fatura ${i.number}?`) && act.mutate({ id: i.id, action: 'cancel' })}>Cancelar</Button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!invoices.data?.length && <p className="text-sm text-zinc-500">Nenhuma fatura ainda.</p>}
        </div>
        <ErrorText error={act.error ?? cycle.error} />
      </Card>
    </div>
  );
}

/** O que ligar na conta da Efí, por ambiente: o mesmo roteiro do VieiraTechnologyCoolify. */
function EfiChecklist({ env }: { env: Env }) {
  const label = ENV_LABEL[env];
  return (
    <details className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-xs text-zinc-700" data-testid="efi-checklist">
      <summary className="cursor-pointer text-sm font-semibold text-zinc-900">O que ligar na conta da Efí ({label})</summary>
      <ol className="mt-2 list-decimal space-y-1.5 pl-5">
        <li>
          Na Efí, vá em <b>API</b>, <b>Aplicações</b>, <b>Criar aplicação</b> (serve conta de pessoa física, Efí Pro, ou de empresa).
        </li>
        <li>
          Na aplicação, ligue a <b>API Cobranças</b> (boleto) e a <b>API Pix</b> com os escopos <code>cobv.write</code>, <code>cobv.read</code>, <code>webhook.write</code> e{' '}
          <code>webhook.read</code>, em {label}.
        </li>
        <li>
          Copie o <b>Client ID</b> e o <b>Client Secret</b> de {label} e cole abaixo. Produção e Homologação têm credenciais próprias.
        </li>
        <li>
          Em <b>API</b>, <b>Meus certificados</b>, crie o certificado de {label}, baixe o <code>.p12</code> e envie abaixo como veio (os de algoritmo antigo também abrem).
        </li>
        <li>
          Cadastre uma <b>chave Pix</b> na conta (e-mail, CNPJ/CPF, telefone ou aleatória) e informe abaixo.
        </li>
        <li>
          Clique em <b>Salvar e conectar</b>: o painel testa o boleto, o Pix e os escopos e, com o endereço público em HTTPS, registra sozinho os avisos de Pix pago.
        </li>
      </ol>
      <p className="mt-2">
        Sem chave Pix ou sem certificado, toda fatura sai como boleto com QR Code Pix. Para testar sem dinheiro, use Homologação e o botão Simular pagamento.
      </p>
    </details>
  );
}
