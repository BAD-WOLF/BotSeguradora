import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Button, ErrorText, Field, Input } from '../components/ui';
import { api } from '../lib/api';
import { useAppConfig } from '../lib/appConfig';
import { useAuth } from '../lib/auth';
import { AuthCard } from './EmailFlows';

type Channel = 'whatsapp' | 'sms' | 'simulado';
interface Status { required: boolean; verified: boolean; channels: Channel[]; phone: string | null; phoneMasked: string | null }
interface Sent { sentTo: string; channel: Channel; resendIn: number }

const CHANNEL: Record<Channel, string> = { whatsapp: 'no WhatsApp', sms: 'por SMS', simulado: 'por e-mail (envio simulado)' };

/** "5571984056597" -> "(71) 98405-6597" para já vir preenchido */
function prettyPhone(p: string | null) {
  if (!p) return '';
  const d = p.startsWith('55') ? p.slice(2) : p;
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `+${p}`;
}

/**
 * Confirmação do número de WhatsApp de quem criou a conta. Libera o teste grátis: um teste por número,
 * para ninguém criar várias contas com o mesmo celular.
 */
export function VerifyPhonePage() {
  const { logout, reload } = useAuth();
  const qc = useQueryClient();
  const devMailbox = useAppConfig().data?.devMailbox;
  const status = useQuery({ queryKey: ['verification'], queryFn: () => api<Status>('/verification') });
  const [phone, setPhone] = useState('');
  const [sent, setSent] = useState<Sent | null>(null);
  const [code, setCode] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [result, setResult] = useState<'ok' | 'used' | null>(null);
  const timer = useRef<number>(undefined);
  const codeInput = useRef<HTMLInputElement>(null);
  useEffect(() => () => window.clearInterval(timer.current), []);
  useEffect(() => {
    if (status.data?.phone && !phone) setPhone(prettyPhone(status.data.phone));
  }, [status.data?.phone]); // eslint-disable-line react-hooks/exhaustive-deps

  const startCooldown = (s: number) => {
    setCooldown(s);
    window.clearInterval(timer.current);
    timer.current = window.setInterval(() => setCooldown((c) => (c <= 1 ? (window.clearInterval(timer.current), 0) : c - 1)), 1000);
  };
  const send = useMutation({
    mutationFn: (channel: Channel) => api<Sent>('/verification/send', { body: { phone, channel } }),
    onSuccess: (r) => {
      setSent(r);
      setCode('');
      startCooldown(r.resendIn);
      setTimeout(() => codeInput.current?.focus(), 50);
    },
  });
  const check = useMutation({
    mutationFn: () => api<{ trial: 'ok' | 'used' }>('/verification/check', { body: { code } }),
    onSuccess: (r) => setResult(r.trial),
  });
  const finish = async () => {
    await reload();
    void qc.invalidateQueries();
  };

  const channels = status.data?.channels ?? [];
  const submitPhone = (e: FormEvent) => {
    e.preventDefault();
    if (channels[0]) send.mutate(channels[0]);
  };
  const submitCode = (e: FormEvent) => {
    e.preventDefault();
    check.mutate();
  };

  if (result) {
    return (
      <AuthCard title={result === 'ok' ? 'Número confirmado!' : 'Número confirmado'}>
        <div className="space-y-4 text-zinc-700" role="status">
          {result === 'ok' ? (
            <p>Tudo certo. O seu teste grátis está liberado: agora é só configurar a empresa e conectar o WhatsApp.</p>
          ) : (
            <p>
              Este número já foi usado em um teste grátis de outra conta. Esta conta foi criada, mas sem teste grátis: para o robô responder,
              escolha um plano.
            </p>
          )}
          <Button className="w-full" onClick={() => void finish()}>
            {result === 'ok' ? 'Continuar' : 'Continuar e ver os planos'}
          </Button>
        </div>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Confirme o seu WhatsApp">
      <div className="space-y-4 text-zinc-700">
        {!sent ? (
          <form onSubmit={submitPhone} className="space-y-4">
            <p>Para liberar o teste grátis, confirme o seu número. Vamos mandar um código de 6 números {channels[0] ? CHANNEL[channels[0]] : ''}.</p>
            <Field label="Seu WhatsApp, com DDD" hint="Um teste grátis por número.">
              <Input autoFocus type="tel" inputMode="tel" autoComplete="tel" required value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(71) 98405-6597" />
            </Field>
            <ErrorText error={send.error} />
            <Button className="w-full" disabled={!phone.trim() || send.isPending || channels.length === 0}>
              {send.isPending ? 'Enviando…' : 'Receber o código'}
            </Button>
          </form>
        ) : (
          <form onSubmit={submitCode} className="space-y-4">
            <p role="status">
              Mandamos o código {CHANNEL[sent.channel]} para <b>{sent.sentTo}</b>. Ele vale por 10 minutos.
            </p>
            {sent.channel === 'simulado' && devMailbox && (
              <p className="text-sm">
                Ambiente de desenvolvimento: o código chegou no{' '}
                <a href={devMailbox} target="_blank" rel="noreferrer" className="text-brand-700 underline">
                  Mailpit
                </a>
                .
              </p>
            )}
            <Field label="Código de 6 números">
              <Input
                ref={codeInput}
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9 ]*"
                maxLength={7}
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="text-center text-2xl tracking-[0.4em]"
              />
            </Field>
            <ErrorText error={check.error} />
            <Button className="w-full" disabled={code.replace(/\D/g, '').length < 6 || check.isPending}>
              {check.isPending ? 'Conferindo…' : 'Confirmar'}
            </Button>
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <button type="button" className="text-brand-700 underline disabled:text-zinc-500 disabled:no-underline" disabled={cooldown > 0 || send.isPending} onClick={() => send.mutate(sent.channel)}>
                {cooldown > 0 ? `Reenviar em ${cooldown}s` : 'Reenviar o código'}
              </button>
              {channels
                .filter((c) => c !== sent.channel)
                .map((c) => (
                  <button key={c} type="button" className="text-brand-700 underline disabled:text-zinc-500 disabled:no-underline" disabled={cooldown > 0 || send.isPending} onClick={() => send.mutate(c)}>
                    Receber {CHANNEL[c]}
                  </button>
                ))}
              <button type="button" className="text-brand-700 underline" onClick={() => setSent(null)}>
                Trocar o número
              </button>
            </div>
            <ErrorText error={send.error} />
          </form>
        )}
        <p className="text-center text-sm text-zinc-500">
          <button className="text-brand-700 underline" onClick={() => void logout()}>
            Sair
          </button>{' '}
          · <Link to="/como-usar" className="underline">Como usar</Link>
        </p>
      </div>
    </AuthCard>
  );
}
