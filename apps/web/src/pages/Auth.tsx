import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Button, ErrorText, Field, Input, Select } from '../components/ui';
import { useAuth } from '../lib/auth';
import { Logo } from '../components/Logo';
import { Icon } from '../components/icons';
import { GMAIL_HINT, gmailProblem } from './EmailFlows';

function Shell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="grid min-h-full place-items-center bg-gradient-to-br from-brand-50 to-zinc-50 p-6">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center justify-between">
          <Link to="/" aria-label="Página inicial"><Logo /></Link>
          <Link to="/como-usar" className="rounded-full border-2 border-accent-500 px-3 py-1.5 text-sm font-semibold text-accent-600 hover:bg-accent-50"><Icon name="book" className="mr-1 inline h-4 w-4 align-[-3px]" />Como usar</Link>
        </div>
        <div className="rounded-2xl border border-zinc-200 bg-surface p-6 shadow-sm">
          <h1 className="mb-5 text-lg font-semibold">{title}</h1>
          {children}
        </div>
      </div>
    </div>
  );
}

export function LoginPage() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(email, password);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Shell title="Entrar">
      <form onSubmit={submit} className="space-y-4">
        <Field label="E-mail"><Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoFocus /></Field>
        <Field label="Senha"><Input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        <div className="-mt-2 text-right"><Link to="/esqueci-senha" className="text-sm text-brand-700 hover:underline">Esqueci minha senha</Link></div>
        <ErrorText error={error} />
        <Button className="w-full" disabled={busy}>{busy ? 'Entrando…' : 'Entrar'}</Button>
        <p className="text-center text-sm text-zinc-500">Ainda não tem conta? <Link to="/register" className="text-brand-700 hover:underline">Teste grátis</Link></p>
      </form>
    </Shell>
  );
}

export function RegisterPage() {
  const { register } = useAuth();
  const [f, setF] = useState({ company: '', name: '', email: '', password: '', segment: 'barbearia' });
  const [confirm, setConfirm] = useState('');
  const mismatch = confirm !== '' && confirm !== f.password;
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (confirm !== f.password) return;
    setBusy(true);
    setError(null);
    try {
      await register(f);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Shell title="Crie sua conta">
      <form onSubmit={submit} className="space-y-4">
        <Field label="Nome da empresa"><Input required value={f.company} onChange={set('company')} /></Field>
        <Field label="Segmento">
          <Select value={f.segment} onChange={set('segment')}>
            <option value="barbearia">Barbearia</option>
            <option value="salao">Salão de beleza / estética</option>
            <option value="restaurante">Restaurante</option>
            <option value="clinica">Clínica / consultório</option>
            <option value="seguradora">Corretora / seguradora</option>
            <option value="outro">Outro</option>
          </Select>
        </Field>
        <Field label="Seu nome"><Input required value={f.name} onChange={set('name')} /></Field>
        <Field label="E-mail" hint={gmailProblem(f.email) ?? GMAIL_HINT}>
          <Input type="email" required value={f.email} onChange={set('email')} placeholder="seunome@gmail.com" className={gmailProblem(f.email) ? 'border-red-400' : ''} />
        </Field>
        <Field label="Senha" hint="Mínimo de 8 caracteres"><Input type="password" required minLength={8} autoComplete="new-password" value={f.password} onChange={set('password')} /></Field>
        <Field label="Confirme a senha"><Input type="password" required autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className={mismatch ? 'border-red-400' : ''} /></Field>
        {mismatch && <p className="text-sm text-red-600">As senhas não são iguais.</p>}
        <ErrorText error={error} />
        <Button className="w-full" disabled={busy || !!gmailProblem(f.email) || confirm !== f.password}>{busy ? 'Criando…' : 'Começar teste grátis'}</Button>
        <p className="text-center text-sm text-zinc-500">Já tem conta? <Link to="/login" className="text-brand-700 hover:underline">Entrar</Link></p>
      </form>
    </Shell>
  );
}
