import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BRAND } from '../brand';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Badge, Button, Card, ErrorText, Field, Input, PasswordField, Select } from './ui';

interface Status {
  available: boolean;
  source: 'tenant' | 'admin' | 'env' | null;
  ownClientId: string | null;
  planAllows: boolean;
  redirectUri: string;
  connected: boolean;
  email: string | null;
  defaultCalendarId: string | null;
}

/** Plano pago e em dia (inclui contas cortesia): tem direito à configuração feita pela VieiraTechnology. */
export function usePaidActive() {
  const { tenant } = useAuth();
  return !!tenant && tenant.plan !== 'trial' && tenant.status === 'active';
}

/** Link do WhatsApp da VieiraTechnology já com a mensagem pronta. */
export function helpLink(company: string | undefined, what: string) {
  const text = `Olá! Sou da empresa ${company ?? ''} no ${BRAND.name} e quero ajuda para configurar ${what}.`;
  return `https://wa.me/${BRAND.company.whatsapp}?text=${encodeURIComponent(text)}`;
}

/** Caixa "Prefere que a gente configure?": WhatsApp da VieiraTechnology para planos pagos e em dia. */
export function AssistedSetup({ what, className }: { what: string; className?: string }) {
  const { tenant } = useAuth();
  const paid = usePaidActive();
  return (
    <section aria-labelledby="ajuda-config" className={`rounded-xl border border-brand-100 bg-brand-50 p-4 text-sm ${className ?? ''}`} data-testid="configuracao-assistida">
      <h3 id="ajuda-config" className="font-semibold text-brand-900">Prefere que a gente configure para você?</h3>
      {paid ? (
        <>
          <p className="mt-1 text-zinc-700">
            Incluído no seu plano: a equipe da <b>{BRAND.company.name}</b> configura {what} para você. Chame no WhatsApp e combine um horário.
          </p>
          <a href={helpLink(tenant?.name, what)} target="_blank" rel="noopener" className="mt-3 inline-block rounded-lg bg-brand-solid px-4 py-2 font-semibold text-white hover:bg-brand-solid-hover">
            Falar no WhatsApp {BRAND.company.whatsappLabel}
          </a>
        </>
      ) : (
        <p className="mt-1 text-zinc-700">
          A configuração feita pela {BRAND.company.name} está incluída para quem tem um plano pago e em dia.{' '}
          <Link to="/planos" className="font-semibold text-brand-700 underline">
            Ver os planos
          </Link>
        </p>
      )}
    </section>
  );
}

const STEPS = [
  <>Abra <a href="https://console.cloud.google.com/" target="_blank" rel="noopener" className="underline">console.cloud.google.com</a> com a conta Google da sua agenda e crie um projeto (ex.: "Agenda da minha empresa").</>,
  <>No menu, vá em <b>APIs e serviços</b> {'>'} <b>Biblioteca</b>, procure <b>Google Calendar API</b> e toque em <b>Ativar</b>.</>,
  <>Vá em <b>Google Auth Platform</b>: escolha o público <b>Externo</b>, preencha o nome do app e o seu e-mail. Em <b>Público</b>, adicione o seu e-mail como <b>usuário de teste</b>.</>,
  <>Em <b>Clientes</b>, crie um cliente do tipo <b>Aplicativo da Web</b> e, em <b>URIs de redirecionamento autorizados</b>, cole o endereço abaixo.</>,
  <>Copie o <b>ID do cliente</b> e a <b>Chave secreta do cliente</b>, cole nos campos abaixo e toque em <b>Salvar</b>.</>,
  <>Toque em <b>Conectar com o Google</b> e entre com a mesma conta. Pronto.</>,
];

/** Google Agenda da empresa: conectar, configurar por conta própria (com passo a passo) ou pedir ajuda. */
export function GoogleSetup({ status }: { status: string | null }) {
  const qc = useQueryClient();
  const s = useQuery({ queryKey: ['google'], queryFn: () => api<Status>('/google/status') });
  const cals = useQuery({ enabled: !!s.data?.connected, queryKey: ['google-cals'], queryFn: () => api<{ id: string; name: string; primary: boolean }[]>('/google/calendars') });
  const refresh = () => void qc.invalidateQueries({ queryKey: ['google'] });
  const connect = useMutation({ mutationFn: () => api<{ url: string }>('/google/connect', { method: 'POST' }), onSuccess: (r) => (window.location.href = r.url) });
  const disconnect = useMutation({ mutationFn: () => api('/google', { method: 'DELETE' }), onSuccess: refresh });
  const setDef = useMutation({ mutationFn: (id: string) => api('/google', { method: 'PATCH', body: { defaultCalendarId: id } }), onSuccess: refresh });
  const [f, setF] = useState({ clientId: '', clientSecret: '' });
  const save = useMutation({
    mutationFn: () => api('/google/client', { method: 'PUT', body: f }),
    onSuccess: () => {
      setF({ clientId: '', clientSecret: '' });
      refresh();
    },
  });
  const remove = useMutation({ mutationFn: () => api('/google/client', { method: 'DELETE' }), onSuccess: refresh });
  const [copied, setCopied] = useState(false);
  const d = s.data;
  if (!d) return <ErrorText error={s.error} />;
  const own = d.source === 'tenant';
  return (
    <div className="space-y-6">
      <Card title="Google Agenda" actions={d.connected ? <Badge color="green">Conectado</Badge> : <Badge color="yellow">Não conectado</Badge>}>
        {status === 'ok' && <div role="status" className="mb-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">Conta Google conectada!</div>}
        {status === 'norefresh' && <div className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">O Google não liberou acesso offline. Remova o app em myaccount.google.com/permissions e conecte de novo.</div>}
        {status === 'error' && <div className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">Não deu certo conectar. Confira o passo a passo abaixo ou peça ajuda.</div>}
        {d.connected ? (
          <div className="space-y-4 text-sm">
            <p>Conectado como <b>{d.email}</b>. Cada agendamento vira um evento; eventos nas agendas próprias de cada profissional bloqueiam horários.</p>
            <Field label="Agenda padrão">
              <Select value={d.defaultCalendarId ?? 'primary'} onChange={(e) => setDef.mutate(e.target.value)} className="max-w-sm">
                {cals.data?.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.primary ? ' (principal)' : ''}
                  </option>
                ))}
              </Select>
            </Field>
            <Button variant="secondary" onClick={() => disconnect.mutate()}>Desconectar</Button>
          </div>
        ) : d.available ? (
          <div className="space-y-3 text-sm">
            <p>Conecte a conta Google da sua agenda: os agendamentos aparecem sozinhos no Google Agenda, e os compromissos de lá bloqueiam horários aqui.</p>
            <ErrorText error={connect.error} />
            <Button onClick={() => connect.mutate()}>Conectar com o Google</Button>
          </div>
        ) : (
          <p className="text-sm text-zinc-700">
            O Google Agenda ainda não está configurado para a sua empresa. Você mesmo configura em poucos minutos com o passo a passo abaixo, ou pede para a gente
            configurar.
          </p>
        )}
      </Card>

      <AssistedSetup what="o Google Agenda" />

      <Card title="Configurar por conta própria">
        <div className="space-y-4 text-sm">
          <p className="text-zinc-700">
            {own ? (
              <>A sua empresa usa um Google próprio (<code className="break-all text-xs">{d.ownClientId}</code>). </>
            ) : d.available ? (
              <>Hoje a sua empresa usa o Google da plataforma. Se preferir, use o seu próprio projeto do Google: </>
            ) : null}
            São 6 passos no site do Google, feitos uma vez só:
          </p>
          <ol className="list-decimal space-y-2 pl-5 text-zinc-800">
            {STEPS.map((st, i) => (
              <li key={i}>{st}</li>
            ))}
          </ol>
          <div>
            <p className="mb-1 font-medium text-zinc-700">Endereço de retorno (passo 4)</p>
            <div className="flex flex-wrap items-center gap-2">
              <code className="min-w-0 flex-1 break-all rounded-lg bg-zinc-100 p-2 text-xs text-zinc-800" data-testid="google-retorno">{d.redirectUri}</code>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  void navigator.clipboard?.writeText(d.redirectUri).then(() => setCopied(true));
                }}
              >
                {copied ? 'Copiado' : 'Copiar'}
              </Button>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="ID do cliente">
              <Input value={f.clientId} onChange={(e) => setF({ ...f, clientId: e.target.value })} placeholder="...apps.googleusercontent.com" autoComplete="off" />
            </Field>
            <PasswordField label="Chave secreta do cliente" value={f.clientSecret} onChange={(e) => setF({ ...f, clientSecret: e.target.value })} autoComplete="off" />
          </div>
          <p className="text-xs text-zinc-600">A chave fica guardada criptografada e nunca aparece de novo na tela. Trocar o Google desconecta a agenda: conecte de novo depois.</p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => save.mutate()} disabled={!f.clientId || !f.clientSecret || save.isPending}>
              Salvar
            </Button>
            {own && (
              <Button variant="secondary" onClick={() => remove.mutate()} disabled={remove.isPending}>
                Voltar a usar o Google da plataforma
              </Button>
            )}
          </div>
          {save.isSuccess && <p role="status" className="text-emerald-700">Salvo. Agora toque em Conectar com o Google, lá em cima.</p>}
          <ErrorText error={save.error ?? remove.error} />
          <p className="text-xs text-zinc-600">
            Enquanto o app estiver em teste no Google, só os e-mails adicionados como usuários de teste (passo 3) conseguem conectar.
          </p>
        </div>
      </Card>
    </div>
  );
}
