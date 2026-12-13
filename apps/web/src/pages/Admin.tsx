import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Navigate } from 'react-router-dom';
import { EfiConsole } from '../components/billing/EfiConsole';
import { GoogleConsole } from '../components/billing/GoogleConsole';
import { VerificationConsole } from '../components/billing/VerificationConsole';
import { Badge, Card, PageHeader, Select } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import type { Tenant } from '../lib/types';

export default function AdminPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const tenants = useQuery({ enabled: !!user?.isSuperAdmin, queryKey: ['admin-tenants'], queryFn: () => api<(Tenant & { instances: number; createdAt: string })[]>('/admin/tenants') });
  const patch = useMutation({ mutationFn: ({ id, body }: { id: string; body: Record<string, string> }) => api(`/admin/tenants/${id}`, { method: 'PATCH', body }), onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-tenants'] }) });
  if (!user?.isSuperAdmin) return <Navigate to="/" replace />;
  return (
    <>
      <PageHeader title="Admin do SaaS" subtitle={`${tenants.data?.length ?? 0} empresas clientes`} />
      <Card>
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase text-zinc-500"><tr><th className="pb-2">Empresa</th><th>Criada</th><th>WhatsApps</th><th>Plano</th><th>Status</th></tr></thead>
          <tbody className="divide-y divide-zinc-100">
            {tenants.data?.map((t) => (
              <tr key={t.id}>
                <td className="py-2"><div className="font-medium">{t.name}</div><div className="text-xs text-zinc-500">{t.slug}</div></td>
                <td>{new Date(t.createdAt).toLocaleDateString('pt-BR')}</td>
                <td>{t.instances}</td>
                <td>
                  <Select aria-label={`Plano de ${t.name}`} value={t.plan} onChange={(e) => patch.mutate({ id: t.id, body: { plan: e.target.value } })} className="w-36">
                    {['trial', 'starter', 'pro', 'business', 'enterprise'].map((p) => <option key={p}>{p}</option>)}
                  </Select>
                </td>
                <td>
                  <div className="flex items-center gap-2">
                    <Badge color={t.status === 'active' ? 'green' : t.status === 'past_due' ? 'yellow' : 'red'}>{t.status}</Badge>
                    <Select aria-label={`Situação de ${t.name}`} value={t.status} onChange={(e) => patch.mutate({ id: t.id, body: { status: e.target.value } })} className="w-32">
                      {['active', 'past_due', 'suspended', 'cancelled'].map((s) => <option key={s}>{s}</option>)}
                    </Select>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <div className="mt-6"><EfiConsole /></div>
      <div className="mt-6"><VerificationConsole /></div>
      <div className="mt-6"><GoogleConsole /></div>
    </>
  );
}
