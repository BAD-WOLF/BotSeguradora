import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';

/**
 * Faixa fixa no topo enquanto o Admin do SaaS está dentro da conta de um cliente ("Entrar na conta").
 * Deixa claro de quem é a conta e leva de volta para o Admin.
 */
export function ImpersonationBar() {
  const { impersonatedBy, tenant, user, stopImpersonation } = useAuth();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  if (!impersonatedBy) return null;
  const back = async () => {
    setBusy(true);
    const tenantId = tenant?.id;
    try {
      await stopImpersonation();
      qc.clear();
      navigate(tenantId ? `/admin/empresas/${tenantId}` : '/admin', { replace: true });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div role="region" aria-label="Você está na conta de um cliente" className="z-50 flex shrink-0 flex-wrap items-center justify-center gap-x-4 gap-y-1 bg-amber-400 px-4 py-2 text-sm font-medium text-amber-950" data-testid="faixa-conta-cliente">
      <span>
        Você está na conta de <b>{tenant?.name}</b> (como {user?.name}). Tudo o que fizer aqui fica no histórico com o seu nome.
      </span>
      <button onClick={() => void back()} disabled={busy} className="rounded-md bg-amber-950 px-3 py-1 text-xs font-semibold text-white hover:bg-black disabled:opacity-60">
        {busy ? 'Voltando…' : 'Voltar para o Admin'}
      </button>
    </div>
  );
}
