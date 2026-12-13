import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../lib/api';
import { Badge, Button, Card, ErrorText, Field, Input } from '../ui';

interface GoogleAdmin {
  configured: boolean;
  source: 'admin' | 'env' | null;
  clientId: string | null;
  redirectUri: string;
}

/** Cliente OAuth do Google Agenda da plataforma: salvo aqui, vale na hora (sem editar .env nem reiniciar). */
export function GoogleConsole() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin-google'], queryFn: () => api<GoogleAdmin>('/admin/google') });
  const [f, setF] = useState({ clientId: '', clientSecret: '' });
  const save = useMutation({
    mutationFn: () => api('/admin/google', { method: 'PUT', body: f }),
    onSuccess: () => {
      setF({ clientId: '', clientSecret: '' });
      void qc.invalidateQueries({ queryKey: ['admin-google'] });
    },
  });
  const d = q.data;
  if (!d) return null;
  return (
    <Card
      title="Google Agenda (padrão da plataforma)"
      actions={d.configured ? <Badge color="green">{d.source === 'admin' ? 'Configurado aqui' : 'Configurado pelo .env'}</Badge> : <Badge color="yellow">Não configurado</Badge>}
    >
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-2 text-sm text-zinc-600">
          <p>
            No Google Cloud: Google Auth Platform, Clientes, criar cliente do tipo <b>Aplicativo da Web</b>, com este URI de redirecionamento autorizado:
          </p>
          <code className="block break-all rounded-lg bg-zinc-100 p-2 text-xs text-zinc-800" data-testid="google-redirect">{d.redirectUri}</code>
          <p>Ative a Google Calendar API e os escopos calendar.events e calendar.readonly. O que for salvo aqui vale na hora, sem reiniciar nada.</p>
          <p>
            Este é o Google <b>padrão</b> de todas as empresas. Uma empresa também pode usar um Google próprio: ela mesma configura em Configurações {'>'} Google
            Agenda (com passo a passo), ou você configura por ela na página da empresa (aba Empresas {'>'} Detalhes).
          </p>
          {d.clientId && <p>ID atual: <code className="break-all text-xs">{d.clientId}</code></p>}
        </div>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <Field label="ID do cliente">
            <Input value={f.clientId} onChange={(e) => setF({ ...f, clientId: e.target.value })} placeholder="....apps.googleusercontent.com" autoComplete="off" required />
          </Field>
          <Field label="Chave secreta do cliente">
            <Input type="password" value={f.clientSecret} onChange={(e) => setF({ ...f, clientSecret: e.target.value })} autoComplete="new-password" required />
          </Field>
          <ErrorText error={save.error} />
          <Button type="submit" disabled={save.isPending}>{save.isPending ? 'Salvando…' : 'Salvar'}</Button>
          {save.isSuccess && <p className="text-sm text-emerald-700">Salvo. As empresas já podem conectar o Google Agenda.</p>}
        </form>
      </div>
    </Card>
  );
}
