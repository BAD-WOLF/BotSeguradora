import { useMutation, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Icon } from '../components/icons';
import { cx } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useBusinessInfo } from '../lib/business';
import type { Instance, Resource, Service } from '../lib/types';

/** Lista guiada do primeiro acesso. Some sozinha quando tudo estiver feito. */
export function FirstSteps() {
  const { tenant, reload } = useAuth();
  const services = useQuery({ queryKey: ['services'], queryFn: () => api<Service[]>('/services') });
  const resources = useQuery({ queryKey: ['resources'], queryFn: () => api<Resource[]>('/resources') });
  const flows = useQuery({ queryKey: ['flows'], queryFn: () => api<{ id: string }[]>('/flows') });
  const instances = useQuery({ queryKey: ['instances'], queryFn: () => api<Instance[]>('/instances') });
  const biz = useBusinessInfo();
  const dismiss = useMutation({ mutationFn: () => api('/tenant', { method: 'PATCH', body: { settings: { onboardingDismissed: true } } }), onSuccess: () => reload() });

  if (tenant?.settings.onboardingDismissed) return null;
  if (!services.data || !resources.data || !flows.data || !instances.data || !biz.data) return null;

  const who = (tenant?.settings.resourceLabel ?? 'Profissional').toLowerCase();
  const steps = [
    { done: services.data.some((s) => s.active), title: 'Cadastre o que você oferece', desc: 'Ex.: Corte R$ 40 (30 min). O robô mostra essa lista para o cliente.', to: '/catalog', cta: 'Cadastrar serviços' },
    { done: resources.data.some((r) => r.active && r.availability.length > 0), title: `Diga quem atende e em quais horários`, desc: `Cadastre cada ${who} e os dias/horários de trabalho. Só aparecem horários livres.`, to: '/catalog', cta: 'Definir horários' },
    // só conta como feito quando o robô não tem mais nenhum texto de exemplo (endereço inventado, link de exemplo)
    {
      done: flows.data.length > 0 && biz.data.sampleTextIn.length === 0,
      title: 'Confira o seu robô de atendimento',
      desc: biz.data.sampleTextIn.length ? 'O robô ainda tem texto de exemplo (como um endereço inventado). Troque pelos seus dados com um clique.' : 'Já criamos um menu pronto para o seu ramo. Mude os textos e as opções se quiser.',
      to: '/flows',
      cta: biz.data.sampleTextIn.length ? 'Consertar o robô' : 'Ver o robô',
    },
    { done: instances.data.some((i) => i.status === 'connected'), title: 'Conecte o seu WhatsApp', desc: 'Aponte a câmera do celular para o código na tela. Pronto, o robô começa a responder.', to: '/connections', cta: 'Conectar WhatsApp' },
  ];
  const doneCount = steps.filter((s) => s.done).length;
  const next = steps.findIndex((s) => !s.done);
  if (doneCount === steps.length) return null;

  return (
    <section className="mb-6 rounded-2xl border border-brand-500/40 bg-surface p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold"><Icon name="rocket" className="h-5 w-5 text-brand-700" /> Primeiros passos</h2>
          <p className="text-sm text-zinc-600">Faltam {steps.length - doneCount} de {steps.length} para seu atendimento automático funcionar.</p>
          {!tenant?.settings.setupDone && (
            <Link to="/comecar" className="mt-1 inline-block text-sm font-medium text-brand-700 underline">
              Prefere fazer tudo de uma vez? Configure em 3 telas
            </Link>
          )}
        </div>
        <div className="flex items-center gap-3">
          <div className="h-2 w-40 rounded-full bg-zinc-200" role="progressbar" aria-label="Primeiros passos" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={doneCount}><div className="h-2 rounded-full bg-brand-600 transition-all" style={{ width: `${(doneCount / steps.length) * 100}%` }} /></div>
          <button onClick={() => dismiss.mutate()} className="text-xs text-zinc-600 underline hover:text-zinc-800">esconder</button>
        </div>
      </div>
      <ol className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {steps.map((s, i) => (
          <li key={s.title} className={cx('flex flex-col rounded-xl border p-4', s.done ? 'border-emerald-200 bg-emerald-50' : i === next ? 'border-brand-500 shadow-sm' : 'border-zinc-200')}>
            <div className="mb-2 flex items-center gap-2">
              <span className={cx('grid h-7 w-7 place-items-center rounded-full text-sm font-semibold', s.done ? 'bg-emerald-600 text-white' : i === next ? 'bg-brand-600 text-white' : 'bg-zinc-200 text-zinc-600')}>
                {s.done ? <Icon name="check" className="h-4 w-4" /> : i + 1}
              </span>
              <span className="font-medium">{s.title}</span>
            </div>
            <p className="flex-1 text-sm text-zinc-600">{s.desc}</p>
            {!s.done && (
              <Link to={s.to} className={cx('mt-3 inline-flex items-center justify-center rounded-lg px-3 py-2 text-sm font-medium', i === next ? 'bg-brand-solid text-white hover:bg-brand-solid-hover' : 'border border-zinc-300 text-zinc-700 hover:bg-zinc-100')}>
                {s.cta} →
              </Link>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
