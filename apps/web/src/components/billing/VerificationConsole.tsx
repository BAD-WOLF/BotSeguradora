import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { Badge, Button, Card, ErrorText, Field, Input, PasswordField, Select } from '../ui';

interface VerifyAdmin {
  required: boolean;
  active: boolean;
  channels: ('whatsapp' | 'sms' | 'simulado')[];
  simulated: boolean;
  whatsappInstanceId: string | null;
  whatsappConnected: boolean;
  instances: { id: string; name: string; status: string; phone: string | null }[];
  sms: { url: string | null; user: string | null; passwordSet: boolean; configured: boolean; enabled: boolean };
}

/**
 * Confirmação do número no teste grátis (um teste por número). Um canal por vez, os dois sem custo por
 * mensagem: o WhatsApp conectado na conta de administração (padrão) ou, ligado, o SMS pelo app
 * "SMS Gateway for Android" num celular com chip (aí o WhatsApp para de enviar códigos).
 */
export function VerificationConsole() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin-verification'], queryFn: () => api<VerifyAdmin>('/admin/verification') });
  const [f, setF] = useState({ required: true, whatsappInstanceId: '', smsUrl: '', smsUser: '', smsPassword: '', smsEnabled: false });
  const [test, setTest] = useState({ phone: '', channel: 'whatsapp' as 'whatsapp' | 'sms' });
  useEffect(() => {
    if (q.data) setF({ required: q.data.required, whatsappInstanceId: q.data.whatsappInstanceId ?? '', smsUrl: q.data.sms.url ?? '', smsUser: q.data.sms.user ?? '', smsPassword: '', smsEnabled: q.data.sms.enabled });
  }, [q.data]);
  const save = useMutation({
    mutationFn: () =>
      api('/admin/verification', {
        method: 'PUT',
        body: { required: f.required, whatsappInstanceId: f.whatsappInstanceId || null, smsUrl: f.smsUrl || null, smsUser: f.smsUser || null, ...(f.smsPassword ? { smsPassword: f.smsPassword } : {}), smsEnabled: f.smsEnabled },
      }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['admin-verification'] }),
  });
  const send = useMutation({ mutationFn: () => api('/admin/verification/test', { body: test }) });
  const d = q.data;
  if (!d) return null;
  const status = !d.required ? (
    <Badge color="yellow">Desligada</Badge>
  ) : d.active && !d.channels.includes('simulado') ? (
    <Badge color="green">Ligada</Badge>
  ) : d.active ? (
    <Badge color="blue">Simulada (desenvolvimento)</Badge>
  ) : (
    <Badge color="yellow">Sem canal configurado</Badge>
  );
  return (
    <Card title="Confirmação do número no teste grátis" actions={status}>
      <div className="space-y-5 text-sm">
        <p className="text-zinc-600">
          Quem cria uma conta recebe um código de 6 números e só conecta o WhatsApp depois de confirmar. Cada número tem direito a um teste grátis: a
          segunda conta com o mesmo número fica sem teste grátis. Os códigos saem por um jeito de cada vez, os dois sem custo por mensagem: pelo WhatsApp da
          conta de administração ou, se você ligar, por SMS (aí o WhatsApp para de enviar códigos).
        </p>
        {d.active && !d.channels.includes('simulado') && (
          <p role="status" className="rounded-lg bg-emerald-50 p-3 text-emerald-900" data-testid="canal-em-uso">
            Hoje os códigos saem {d.channels[0] === 'sms' ? <b>por SMS</b> : <b>pelo WhatsApp da conta de administração</b>}.
          </p>
        )}
        {d.channels[0] === 'whatsapp' && !d.whatsappConnected && (
          <p className="rounded-lg bg-red-50 p-3 text-red-800">
            O número que envia os códigos está desconectado: ninguém recebe o código. Conecte ele em <Link to="/connections" className="underline">Meu WhatsApp</Link>.
          </p>
        )}
        {!d.active && f.required && (
          <p className="rounded-lg bg-amber-50 p-3 text-amber-900">Nenhum canal configurado: hoje qualquer pessoa pode criar várias contas de teste grátis.</p>
        )}

        <section aria-labelledby="ver-wa" className="space-y-2">
          <h3 id="ver-wa" className="font-semibold">1. Pelo WhatsApp da conta de administração (padrão)</h3>
          <p className="text-zinc-600">
            Conecte um número em <Link to="/connections" className="text-brand-700 underline">Meu WhatsApp</Link> desta conta de administração e escolha ele aqui. Só os números
            desta conta aparecem. Use um número só para isso, não o pessoal.
            {f.smsEnabled && <b> Com o SMS ligado, este número não envia códigos.</b>}
          </p>
          <Field label="Número que envia os códigos">
            <Select value={f.whatsappInstanceId} onChange={(e) => setF({ ...f, whatsappInstanceId: e.target.value })}>
              <option value="">Não enviar pelo WhatsApp</option>
              {d.instances.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name}
                  {i.phone ? ` (+${i.phone})` : ''} {i.status === 'connected' ? '· conectado' : '· desconectado'}
                </option>
              ))}
            </Select>
          </Field>
        </section>

        <section aria-labelledby="ver-sms" className="space-y-2">
          <h3 id="ver-sms" className="font-semibold">2. Por SMS, com um celular Android (opcional)</h3>
          <p className="text-zinc-600">
            Instale o app de código aberto <b>SMS Gateway for Android</b> (sms-gate.app) num celular com chip. O celular envia os SMS: custa só o que o plano do chip
            cobra (muitos planos têm SMS ilimitado). Copie da tela inicial do app o endereço, o usuário e a senha. No modo nuvem o endereço é{' '}
            <code className="rounded bg-zinc-100 px-1">https://api.sms-gate.app/3rdparty/v1/message</code>; no modo local, <code className="rounded bg-zinc-100 px-1">http://IP-do-celular:8080/message</code>.
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Endereço (URL)">
              <Input value={f.smsUrl} onChange={(e) => setF({ ...f, smsUrl: e.target.value })} placeholder="https://api.sms-gate.app/3rdparty/v1/message" />
            </Field>
            <Field label="Usuário">
              <Input value={f.smsUser} onChange={(e) => setF({ ...f, smsUser: e.target.value })} autoComplete="off" />
            </Field>
            <PasswordField label="Senha" hint={d.sms.passwordSet ? 'Já salva. Deixe vazio para manter.' : undefined} autoComplete="new-password" value={f.smsPassword} onChange={(e) => setF({ ...f, smsPassword: e.target.value })} />
          </div>
        </section>

        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            className="mt-0.5 h-4 w-4 accent-brand-600"
            checked={f.smsEnabled}
            disabled={!d.sms.configured && !f.smsEnabled}
            onChange={(e) => setF({ ...f, smsEnabled: e.target.checked })}
          />
          <span>
            Mandar os códigos por SMS (o WhatsApp para de enviar códigos)
            {!d.sms.configured && <span className="block text-xs text-zinc-500">Preencha e salve o endereço, o usuário e a senha do SMS Gateway para poder ligar.</span>}
          </span>
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={f.required} onChange={(e) => setF({ ...f, required: e.target.checked })} />
          Exigir a confirmação do número para o teste grátis
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={() => save.mutate()} disabled={save.isPending}>
            Salvar
          </Button>
          {save.isSuccess && <span role="status" className="text-emerald-700">Salvo.</span>}
        </div>
        <ErrorText error={save.error} />

        <section aria-labelledby="ver-teste" className="space-y-2 border-t border-zinc-100 pt-4">
          <h3 id="ver-teste" className="font-semibold">Testar o envio</h3>
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Número para o teste">
              <Input type="tel" value={test.phone} onChange={(e) => setTest({ ...test, phone: e.target.value })} placeholder="(71) 98405-6597" />
            </Field>
            <Field label="Por onde">
              <Select value={test.channel} onChange={(e) => setTest({ ...test, channel: e.target.value as 'whatsapp' | 'sms' })}>
                <option value="whatsapp">WhatsApp</option>
                <option value="sms">SMS</option>
              </Select>
            </Field>
            <Button variant="secondary" onClick={() => send.mutate()} disabled={!test.phone || send.isPending}>
              Enviar mensagem de teste
            </Button>
          </div>
          {send.isSuccess && <p role="status" className="text-emerald-700">Enviado. Confira o celular.</p>}
          <ErrorText error={send.error} />
        </section>
      </div>
    </Card>
  );
}
