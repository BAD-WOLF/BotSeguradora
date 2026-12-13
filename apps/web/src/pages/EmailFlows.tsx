import { MadeBy } from '../components/MadeBy';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Logo } from '../components/Logo';
import { Icon } from '../components/icons';
import { Button, ErrorText, Field, Input, PasswordField } from '../components/ui';
import { api } from '../lib/api';
import { useAppConfig } from '../lib/appConfig';
import { useAuth } from '../lib/auth';

export const GMAIL_HINT = 'Use o seu e-mail do Gmail (termina com @gmail.com). Vamos mandar um link para confirmar.';

/** Mesma regra do servidor, para avisar antes de enviar */
export function gmailProblem(email: string): string | null {
  const e = email.trim().toLowerCase();
  if (!e) return null;
  if (!e.endsWith('@gmail.com')) return 'Use um e-mail @gmail.com. Outros e-mails não são aceitos.';
  if (e.split('@')[0]!.includes('+')) return 'Use o seu e-mail do Gmail sem o “+”.';
  return null;
}

/**
 * Botão para abrir a caixa de e-mail. No desenvolvimento (make dev) nada sai de verdade: os e-mails ficam no Mailpit,
 * e o botão abre ele. Fora do desenvolvimento, abre o Gmail.
 */
function MailboxButton({ gmail }: { gmail: string }) {
  const devMailbox = useAppConfig().data?.devMailbox;
  const cls = 'flex w-full items-center justify-center rounded-lg bg-brand-solid px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-solid-hover';
  if (devMailbox) {
    return (
      <div className="space-y-2" data-testid="dev-mailbox">
        <a href={devMailbox} target="_blank" rel="noreferrer" className={cls}>
          Abrir a caixa de e-mails de teste (Mailpit)
        </a>
        <p className="text-center text-xs text-zinc-500">
          Ambiente de desenvolvimento: nenhum e-mail sai de verdade. Todos chegam em <a href={devMailbox} target="_blank" rel="noreferrer" className="underline">{devMailbox}</a>.
        </p>
      </div>
    );
  }
  return (
    <a href={gmail} target="_blank" rel="noreferrer" className={cls}>
      Abrir o Gmail
    </a>
  );
}

export function AuthCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="grid min-h-full place-items-center bg-gradient-to-br from-brand-50 to-zinc-50 p-6">
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center justify-between">
          <Link to="/" aria-label="Sempraberto, página inicial"><Logo /></Link>
          <Link to="/como-usar" className="rounded-full border-2 border-accent-500 px-3 py-1.5 text-sm font-semibold text-accent-600 hover:bg-accent-50"><Icon name="book" className="mr-1 inline h-4 w-4 align-[-3px]" />Como usar</Link>
        </div>
        <div className="rounded-2xl border border-zinc-200 bg-surface p-6 shadow-sm">
          <h1 className="mb-4 text-lg font-semibold">{title}</h1>
          {children}
        </div>
        <MadeBy variant="compact" className="mt-4 text-center" />
      </div>
    </div>
  );
}

/** Tela que aparece para quem entrou mas ainda não confirmou o e-mail. Não dá para usar o painel antes. */
export function VerifyEmailPending() {
  const { user, logout } = useAuth();
  const devMailbox = useAppConfig().data?.devMailbox;
  const [cooldown, setCooldown] = useState(0);
  const timer = useRef<number>(undefined);
  useEffect(() => () => window.clearInterval(timer.current), []);
  const resend = useMutation({
    mutationFn: () => api('/auth/resend-verification', { method: 'POST' }),
    onSuccess: () => {
      setCooldown(60);
      timer.current = window.setInterval(() => setCooldown((c) => (c <= 1 ? (window.clearInterval(timer.current), 0) : c - 1)), 1000);
    },
  });
  return (
    <AuthCard title="Confirme o seu e-mail">
      <div className="space-y-4 text-zinc-700">
        <p>
          Enviamos um link para <b>{user?.email}</b>. Abra o e-mail e toque em <b>“Confirmar meu e-mail”</b>.
        </p>
        {!devMailbox && <p className="text-sm text-zinc-500">Não achou? Olhe também em “Promoções” e “Spam”. O link vale por 48 horas.</p>}
        <MailboxButton gmail="https://mail.google.com/mail/u/0/#search/Sempraberto" />
        <Button variant="secondary" className="w-full" onClick={() => resend.mutate()} disabled={resend.isPending || cooldown > 0}>
          {cooldown > 0 ? `Reenviar em ${cooldown}s` : resend.isSuccess ? 'Reenviado. Reenviar de novo' : 'Reenviar o e-mail'}
        </Button>
        <ErrorText error={resend.error} />
        <p className="text-center text-sm text-zinc-500">
          E-mail errado? <button className="text-brand-700 underline" onClick={() => void logout()}>Sair e criar a conta de novo</button>
        </p>
      </div>
    </AuthCard>
  );
}

/** Destino do link do e-mail de confirmação */
export function VerifyEmailPage() {
  const [params] = useSearchParams();
  const { acceptSession } = useAuth();
  const navigate = useNavigate();
  const token = params.get('token') ?? '';
  const ran = useRef(false);
  const verify = useMutation({
    mutationFn: () => api<{ accessToken: string }>('/auth/verify-email', { body: { token } }),
    onSuccess: async (r) => {
      await acceptSession(r.accessToken);
      setTimeout(() => navigate('/'), 1200);
    },
  });
  useEffect(() => {
    if (token && !ran.current) {
      ran.current = true;
      verify.mutate();
    }
  }, [token, verify]);
  return (
    <AuthCard title="Confirmação de e-mail">
      {verify.isSuccess ? (
        <p className="flex items-center gap-2 text-emerald-700"><Icon name="checkCircle" className="h-5 w-5" /> E-mail confirmado! Entrando…</p>
      ) : verify.isError ? (
        <div className="space-y-3">
          <ErrorText error={verify.error} />
          <Link to="/login" className="text-brand-700 underline">Entrar e pedir um link novo</Link>
        </div>
      ) : (
        <p className="text-zinc-500">{token ? 'Confirmando…' : 'Link incompleto. Abra de novo o link do e-mail.'}</p>
      )}
    </AuthCard>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const m = useMutation({ mutationFn: () => api('/auth/forgot-password', { body: { email } }) });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    m.mutate();
  };
  return (
    <AuthCard title="Esqueci minha senha">
      {m.isSuccess ? (
        <div className="space-y-3 text-zinc-700">
          <p>Se existir uma conta com <b>{email}</b>, você vai receber um e-mail com um link para criar uma senha nova. O link vale por 1 hora.</p>
          <MailboxButton gmail="https://mail.google.com" />
          <Link to="/login" className="block text-center text-sm text-brand-700 underline">Voltar para entrar</Link>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <Field label="Seu e-mail"><Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoFocus placeholder="seunome@gmail.com" /></Field>
          <ErrorText error={m.error} />
          <Button className="w-full" disabled={m.isPending}>Enviar link</Button>
          <Link to="/login" className="block text-center text-sm text-zinc-500 hover:underline">Lembrei a senha</Link>
        </form>
      )}
    </AuthCard>
  );
}

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const { acceptSession } = useAuth();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const m = useMutation({
    mutationFn: () => api<{ accessToken: string }>('/auth/reset-password', { body: { token: params.get('token') ?? '', password } }),
    onSuccess: async (r) => {
      await acceptSession(r.accessToken);
      navigate('/');
    },
  });
  const mismatch = confirm && confirm !== password;
  return (
    <AuthCard title="Criar senha nova">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!mismatch) m.mutate();
        }}
        className="space-y-4"
      >
        <PasswordField label="Senha nova" hint="Mínimo de 8 caracteres" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
        <PasswordField label="Repita a senha nova" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        {mismatch && <p className="text-sm text-red-600">As senhas não são iguais.</p>}
        <ErrorText error={m.error} />
        <Button className="w-full" disabled={m.isPending || password.length < 8 || !!mismatch}>Salvar senha e entrar</Button>
      </form>
    </AuthCard>
  );
}
