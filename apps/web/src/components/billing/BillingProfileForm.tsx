import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { maskDocument, maskPhone, useBillingProfile, type BillingProfile, type Method } from '../../lib/billing';
import { Icon } from '../icons';
import { Button, ErrorText, Field, Input, cx } from '../ui';

const METHOD_INFO: Record<Method, { title: string; text: string }> = {
  pix: { title: 'Pix', text: 'Paga pelo app do banco com QR Code ou copia e cola. Liberado em segundos.' },
  boleto: { title: 'Boleto', text: 'Paga em qualquer banco ou lotérica (também tem QR Code Pix). Até 3 dias úteis.' },
};

/** Quem paga a assinatura: nome, CPF/CNPJ, e-mail, telefone e Pix ou boleto. */
export function BillingProfileForm({ onSaved, submitLabel = 'Salvar' }: { onSaved?: () => void; submitLabel?: string }) {
  const q = useBillingProfile();
  const qc = useQueryClient();
  const [f, setF] = useState<BillingProfile>({ name: '', document: '', email: '', phone: '', paymentMethod: '' });

  useEffect(() => {
    if (!q.data) return;
    const p = q.data.profile;
    setF({ ...p, document: maskDocument(p.document), phone: maskPhone(p.phone), paymentMethod: p.paymentMethod || q.data.methods[0] || '' });
  }, [q.data]);

  const save = useMutation({
    mutationFn: () => api('/billing/profile', { method: 'PUT', body: { ...f, paymentMethod: f.paymentMethod || null } }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['billing-profile'] });
      onSaved?.();
    },
  });

  if (!q.data) return <div className="text-sm text-zinc-400">Carregando…</div>;
  const methods = q.data.methods;
  const set = (k: keyof BillingProfile) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <Field label="Nome completo ou razão social">
        <Input value={f.name} onChange={set('name')} autoComplete="name" required maxLength={120} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="CPF ou CNPJ">
          <Input value={f.document} onChange={(e) => setF({ ...f, document: maskDocument(e.target.value) })} inputMode="numeric" required placeholder="000.000.000-00" />
        </Field>
        <Field label="Telefone com DDD" hint={f.paymentMethod === 'boleto' ? 'Obrigatório para boleto' : undefined}>
          <Input value={f.phone} onChange={(e) => setF({ ...f, phone: maskPhone(e.target.value) })} inputMode="tel" autoComplete="tel" placeholder="(11) 98888-7777" />
        </Field>
      </div>
      <Field label="E-mail para receber as faturas">
        <Input type="email" value={f.email} onChange={set('email')} autoComplete="email" required />
      </Field>

      {methods.length > 0 && (
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium">Como prefere pagar</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {methods.map((m) => (
              <label
                key={m}
                className={cx(
                  'flex cursor-pointer gap-3 rounded-xl border-2 p-3 text-sm',
                  f.paymentMethod === m ? 'border-brand-600 bg-brand-50' : 'border-zinc-200 hover:border-zinc-300',
                )}
              >
                <input type="radio" name="paymentMethod" className="mt-1 accent-brand-600" checked={f.paymentMethod === m} onChange={() => setF({ ...f, paymentMethod: m })} />
                <span>
                  <span className="block font-semibold">{METHOD_INFO[m].title}</span>
                  <span className="text-zinc-600">{METHOD_INFO[m].text}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      <p className="flex items-start gap-2 text-xs text-zinc-500">
        <Icon name="shield" className="mt-0.5 h-4 w-4 shrink-0" /> Seus dados ficam guardados criptografados e só são usados para emitir as faturas.
      </p>
      <ErrorText error={save.error} />
      <Button type="submit" disabled={save.isPending} className="w-full justify-center sm:w-auto">
        {save.isPending ? 'Salvando…' : submitLabel}
      </Button>
    </form>
  );
}
