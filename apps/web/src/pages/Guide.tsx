import { useMutation } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { BRAND } from '../brand';
import { PublicFooter, PublicHeader } from '../components/PublicHeader';
import { cx, Modal } from '../components/ui';
import { Icon } from '../components/icons';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { FEATURE_INFO, useAllPlans, usePlan, usePlans, type Feature, type PlanId, type PlanInfo } from '../lib/plans';
import { useUpsell } from '../components/upsell/Upsell';
import type { StoryId } from '../components/upsell/StoryViewer';

interface Step {
  id: string;
  title: string;
  /** passo de um recurso que depende do plano */
  feature?: Feature;
  /** linha "No seu plano" com o limite que importa neste passo */
  note?: (p: PlanInfo) => string;
  /** imagem em public/como-usar (gerada por "npm run prints -w @sempraberto/web") */
  image?: string;
  /** frases do passo; as com `if` só aparecem quando o plano tem o recurso */
  text: (string | { if: Feature; text: string })[];
  tip?: string;
}

/** Conteúdo do guia. As imagens são prints reais do painel, gerados automaticamente. */
export const GUIDE_STEPS: Step[] = [
  {
    id: 'cadastro',
    title: 'Crie sua conta',
    image: '01-cadastro.webp',
    text: [
      'Toque em “Testar grátis”, preencha o nome da empresa, o seu nome, o seu WhatsApp com DDD, o seu e-mail do Gmail (@gmail.com) e uma senha.',
      'Escolha o tipo do seu negócio (barbearia, salão, restaurante, clínica...). Com isso o robô já vem pronto, com as opções mais comuns do seu ramo.',
    ],
    tip: 'Só aceitamos e-mail @gmail.com: é por ele que você confirma a conta e recupera a senha se esquecer.',
  },
  {
    id: 'confirmar',
    title: 'Confirme o seu e-mail',
    image: '01b-confirmar-email.webp',
    text: [
      'Logo depois do cadastro, enviamos um e-mail para você. Abra o Gmail e toque em “Confirmar meu e-mail”.',
      'Não chegou? Olhe em “Promoções” e “Spam”, ou toque em “Reenviar o e-mail”. Esqueceu a senha algum dia? Na tela de entrar, toque em “Esqueci minha senha”.',
    ],
  },
  {
    id: 'whatsapp-numero',
    title: 'Confirme o seu WhatsApp',
    image: '01c-confirmar-whatsapp.webp',
    text: [
      'Depois do e-mail, confirme o seu número: toque em “Receber o código” e digite os 6 números que chegarem no seu WhatsApp (ou por SMS).',
      'É isso que libera o teste grátis. Cada número tem direito a um teste grátis.',
    ],
    tip: 'O código vale por 10 minutos. Não chegou? Espere um minuto e toque em “Reenviar o código”.',
  },
  {
    id: 'inicio',
    title: 'Siga os “Primeiros passos”',
    image: '02-primeiros-passos.webp',
    text: ['Na tela de Início aparece uma lista com o que falta. Siga na ordem: cada cartão tem um botão que leva direto ao lugar certo.'],
    tip: 'Quando tudo estiver feito, a lista some sozinha.',
  },
  {
    id: 'servicos',
    title: 'Cadastre seus serviços',
    image: '03-servicos.webp',
    text: [
      'Vá em “Serviços e equipe” e toque em “+ Serviço”.',
      'Coloque o nome (ex.: Corte), quanto tempo leva e o preço.',
      { if: 'images', text: 'Se quiser, coloque uma foto: ela aparece para o cliente no WhatsApp.' },
    ],
  },
  {
    id: 'equipe',
    title: 'Diga quem atende e em quais horários',
    note: (p) => `até ${p.resources.toLocaleString('pt-BR')} profissionais na agenda e ${p.users} ${p.users === 1 ? 'acesso' : 'acessos'} ao painel.`,
    image: '04-equipe.webp',
    text: [
      'Ainda em “Serviços e equipe”, toque em “+ Profissional” (ou Barbeiro, Mesa, Sala — o nome muda conforme o seu ramo).',
      'Em “Expediente”, marque os dias e horários de trabalho. Para o almoço, crie duas faixas no mesmo dia: 09:00–12:00 e 13:00–18:00.',
    ],
    tip: 'O robô só oferece horários que estão dentro do expediente e que ainda não foram marcados.',
  },
  {
    id: 'robo',
    title: 'Confira o menu do robô',
    note: (p) => `${p.flows === 1 ? '1 robô' : `até ${p.flows} robôs`} e ${p.monthlyMessages.toLocaleString('pt-BR')} mensagens do robô por mês.`,
    image: '05-robo.webp',
    text: [
      'Em “Robô de atendimento” você vê a mensagem de boas-vindas e as opções do menu. É só tocar no texto para mudar.',
      'Ao lado aparece um celular mostrando exatamente o que o cliente vai ver.',
    ],
  },
  {
    id: 'opcao',
    title: 'Adicione ou mude uma opção',
    image: '06-nova-opcao.webp',
    text: [
      'Toque em “Adicionar opção” e escolha o que acontece quando o cliente escolher: agendar, mostrar mais opções, responder uma mensagem, falar com uma pessoa...',
      { if: 'forms', text: 'Também dá para o robô fazer perguntas (um formulário) antes de seguir.' },
      '“Mostrar mais opções” cria um menu dentro do outro, quantos níveis você quiser.',
    ],
  },
  {
    id: 'fotos',
    title: 'Coloque fotos nas opções',
    feature: 'images',
    image: '07-fotos.webp',
    text: [
      'Toque no quadradinho com o ícone de câmera ao lado de uma opção e escolha uma foto do computador ou do celular.',
      'No WhatsApp, cada foto chega com o número da opção na legenda (ex.: “1. Calabresa”), e o cliente responde com o número.',
    ],
  },
  {
    id: 'testar',
    title: 'Teste antes de usar',
    image: '08-testar.webp',
    text: ['Na aba “Testar conversa”, toque em “Oi” e converse como se fosse um cliente. Nada é agendado de verdade no teste.', 'Gostou? Toque em “Salvar”.'],
  },
  {
    id: 'whatsapp',
    title: 'Conecte o seu WhatsApp',
    note: (p) => (p.instances === 1 ? '1 número de WhatsApp.' : `até ${p.instances} números de WhatsApp (um por unidade ou setor).`),
    image: '09-whatsapp.webp',
    text: [
      'Em “Meu WhatsApp”, toque em “Conectar” e depois em “Gerar QR Code”.',
      'No celular: abra o WhatsApp → Configurações (ou os três pontinhos) → Dispositivos conectados → Conectar dispositivo, e aponte a câmera para o código na tela.',
      'Sem câmera? Escolha “Código no celular”, digite seu número e use o código que aparece.',
    ],
    tip: 'Use preferencialmente o WhatsApp Business. Evite mandar mensagens em massa para quem não pediu: isso pode bloquear o número.',
  },
  {
    id: 'conversas',
    title: 'Acompanhe as conversas',
    image: '10-conversas.webp',
    text: [
      'Em “Conversas” você vê tudo o que o robô está falando com os clientes.',
      'Quando alguém pede um atendente, aparece um aviso. Toque em “Assumir conversa” para responder; no final, “Devolver ao robô”.',
    ],
  },
  {
    id: 'agenda',
    title: 'Veja sua agenda',
    image: '11-agenda.webp',
    text: [
      'Em “Agenda” ficam todos os horários marcados pelo robô ou por você.',
      'Toque num horário para confirmar, marcar como concluído, faltou ou cancelar. Para marcar você mesmo, use “+ Agendar”.',
    ],
  },
  {
    id: 'regras',
    title: 'Ajuste as regras da agenda',
    image: '12-configuracoes.webp',
    text: [
      'Em “Configurações”, na aba “Empresa”, escolha com quanta antecedência o cliente pode marcar, até quando pode desmarcar e o horário de funcionamento.',
    ],
  },
  {
    id: 'lembretes',
    title: 'Ligue os lembretes automáticos',
    feature: 'reminders',
    image: '12-configuracoes.webp',
    text: [
      'Ainda em “Configurações”, escolha quando o cliente recebe o lembrete no WhatsApp (ex.: 1 dia antes).',
      'Ele responde 1 para confirmar ou 2 para cancelar, e a agenda atualiza sozinha. Menos cadeira vazia.',
    ],
  },
  {
    id: 'google',
    title: 'Veja tudo no Google Agenda',
    feature: 'googleCalendar',
    image: '13-google-agenda.webp',
    text: ['Na aba “Google Agenda” das Configurações, toque em “Conectar” e entre com a sua conta Google.', 'Cada horário marcado pelo robô aparece sozinho na agenda do seu celular.'],
  },
  {
    id: 'formularios',
    title: 'Receba respostas de formulários',
    feature: 'forms',
    image: '14-respostas.webp',
    text: [
      'No robô, adicione um passo de “Formulário” para fazer perguntas ao cliente (nome, CPF, placa do carro, tamanho...).',
      'As respostas chegam prontas em “Respostas recebidas”, uma linha por cliente.',
    ],
  },
  {
    id: 'integracoes',
    title: 'Ligue ao seu sistema (para programadores)',
    feature: 'apiAccess',
    image: '15-integracoes.webp',
    text: [
      'Na aba “Integrações” das Configurações, crie uma chave de API e cadastre os endereços que recebem avisos (webhooks) de cada agendamento.',
      'A documentação completa fica em /api/docs.',
    ],
  },
  {
    id: 'plano',
    title: 'Assine e pague pelo painel',
    image: '16-fatura.webp',
    text: [
      'Em “Planos”, escolha o plano e informe em nome de quem sai a fatura (uma vez só). Pague com Pix (QR Code ou copia e cola) ou boleto.',
      'O Pix é confirmado em segundos e a tela libera o plano sozinha. As faturas ficam em Configurações, aba “Plano”.',
    ],
    tip: 'Mudou de ideia? Subir de plano cobra só a diferença dos dias que faltam; descer vale a partir da próxima renovação.',
  },
];

function Shot({ src, alt, onOpen }: { src?: string; alt: string; onOpen: () => void }) {
  const [ok, setOk] = useState(true);
  if (!src || !ok) return null;
  return (
    <button type="button" onClick={onOpen} className="group block w-full overflow-hidden rounded-xl border border-zinc-200 bg-zinc-100 shadow-sm" title="Toque para ampliar">
      <img src={`/como-usar/${src}`} alt={alt} loading="lazy" onError={() => setOk(false)} className="w-full transition group-hover:scale-[1.01]" />
    </button>
  );
}

/**
 * Guia "Como usar": aberto para todos (antes do login) e dentro do painel.
 * No primeiro acesso a pessoa é levada para cá e só sai ao concluir.
 */
export default function GuidePage() {
  const { user, reload } = useAuth();
  const navigate = useNavigate();
  const [zoom, setZoom] = useState<Step | null>(null);
  const inApp = !!user;
  const firstTime = inApp && !user?.guideSeenAt;
  const done = useMutation({
    mutationFn: () => api('/auth/guide-seen', { method: 'POST' }),
    onSuccess: async () => {
      await reload();
      navigate('/');
    },
  });

  // o guia abre no plano da conta (teste grátis, Essencial, Profissional, Equipe ou Rede); as abas mostram os outros.
  // Sem login (página pública), abre no plano recomendado.
  const plans = usePlans();
  const allPlans = useAllPlans();
  const current = usePlan(inApp);
  const { open: openStory } = useUpsell();
  const [params, setParams] = useSearchParams();
  const ownPlan: PlanId | null = inApp && current.data ? current.plan : null;
  const fromUrl = params.get('plano') as PlanId | null;
  const validUrl = fromUrl && (allPlans.data ?? []).some((p) => p.id === fromUrl) ? fromUrl : null;
  const [picked, setPicked] = useState<PlanId | null>(validUrl);
  useEffect(() => {
    if (validUrl) setPicked(validUrl);
  }, [validUrl]);
  const recommended = plans.data?.find((p) => p.recommended)?.id ?? 'pro';
  const planId: PlanId = picked ?? ownPlan ?? recommended;
  const ownInfo = ownPlan ? allPlans.data?.find((p) => p.id === ownPlan) : undefined;
  const paid = (plans.data ?? []).filter((p) => p.priceCents > 0);
  // teste grátis e Rede não estão à venda nas abas: o plano da conta entra como a primeira aba
  const tabs = ownInfo && !paid.some((p) => p.id === ownInfo.id) ? [ownInfo, ...paid] : paid;
  const plan: PlanInfo | undefined = allPlans.data?.find((p) => p.id === planId);
  const has = (f: Feature) => !plan || plan[f];
  const visible = useMemo(() => GUIDE_STEPS.filter((s) => !s.feature || has(s.feature)), [plan]); // eslint-disable-line react-hooks/exhaustive-deps
  const locked = useMemo(() => GUIDE_STEPS.filter((s) => s.feature && !has(s.feature)), [plan]); // eslint-disable-line react-hooks/exhaustive-deps
  const minPlan = (f: Feature) => plans.data?.find((p) => p.priceCents > 0 && p[f]);
  const isOwn = !!ownPlan && planId === ownPlan;
  const pick = (id: PlanId) => {
    setPicked(id);
    setParams((prev) => {
      const n = new URLSearchParams(prev);
      n.set('plano', id);
      return n;
    }, { replace: true });
  };

  const content = (
    <div className={cx('mx-auto', inApp ? 'max-w-4xl' : 'max-w-4xl px-4 py-10')}>
      {firstTime && (
        <div className="mb-6 rounded-2xl border-2 border-accent-500 bg-surface p-5">
          <div className="flex items-center gap-2 text-lg font-bold"><Icon name="sparkles" className="h-5 w-5 text-accent-600" /> Bem-vindo(a) ao {BRAND.name}!</div>
          <p className="mt-1 text-zinc-600">Antes de começar, dê uma olhada neste passo a passo (leva uns 3 minutos). No final, toque em <b>“Entendi, vamos começar”</b>.</p>
        </div>
      )}
      <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">Como usar o {BRAND.name}</h1>
      <p className="mt-2 text-lg text-zinc-600">Em poucos minutos o seu WhatsApp está atendendo e marcando horários sozinho. Siga os passos abaixo.</p>

      <TutorialVideo />

      {tabs.length > 0 && (
        <div className="mt-6 rounded-2xl border border-zinc-200 bg-surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm">
              <span className="text-zinc-500">Passo a passo do plano </span>
              <b data-testid="guia-plano">{plan?.name ?? ''}</b>
              {isOwn && <span className="text-zinc-500">{current.plan === 'trial' ? ' (o seu plano agora: tem os recursos do Profissional)' : ' (o seu plano)'}</span>}
              {!isOwn && ownInfo && <span className="text-zinc-500"> (o seu é o {ownInfo.name})</span>}
            </div>
            <div role="tablist" aria-label="Plano do guia" className="flex rounded-xl bg-zinc-100 p-1 text-sm">
              {tabs.map((p) => (
                <button
                  key={p.id}
                  role="tab"
                  type="button"
                  aria-selected={p.id === planId}
                  onClick={() => pick(p.id)}
                  className={cx('rounded-lg px-3 py-1.5 font-medium', p.id === planId ? 'bg-surface shadow-sm text-zinc-900' : 'text-zinc-600 hover:text-zinc-900')}
                >
                  {p.name}
                  {p.id === ownPlan && <span className="ml-1 text-xs font-normal text-brand-700">seu plano</span>}
                </button>
              ))}
            </div>
          </div>
          {plan && (
            <p className="mt-2 text-sm text-zinc-600">
              {plan.instances === 1 ? '1 número de WhatsApp' : `${plan.instances} números de WhatsApp`} · até {plan.resources} profissionais · {plan.flows === 1 ? '1 robô' : `${plan.flows} robôs`} · {plan.monthlyMessages.toLocaleString('pt-BR')} mensagens/mês
              {locked.length > 0 && <> · <a href="#outros-planos" className="font-medium text-brand-700 underline underline-offset-2">o que fica para os planos de cima</a></>}
            </p>
          )}
        </div>
      )}

      <nav className="mt-6 flex flex-wrap gap-2" aria-label="Passos">
        {visible.map((s, i) => (
          <a key={s.id} href={`#${s.id}`} className="rounded-full border border-zinc-200 bg-surface px-3 py-1 text-sm text-zinc-700 hover:border-brand-500">
            {i + 1}. {s.title}
          </a>
        ))}
      </nav>

      <ol className="mt-10 space-y-12" data-testid="guia-passos">
        {visible.map((s, i) => (
          <li key={s.id} id={s.id} className="scroll-mt-24">
            <div className="flex items-start gap-4">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-brand-solid text-lg font-bold text-white">{i + 1}</span>
              <div className="min-w-0 flex-1 space-y-3">
                <h2 className="pt-1 text-xl font-bold">{s.title}</h2>
                {s.text
                  .filter((t) => typeof t === 'string' || has(t.if))
                  .map((t) => (typeof t === 'string' ? t : t.text))
                  .map((t) => (
                    <p key={t} className="text-zinc-700">{t}</p>
                  ))}
                {s.note && plan && (
                  <p className="flex gap-2 text-sm text-zinc-600">
                    <Icon name="crown" className="mt-0.5 h-4 w-4 shrink-0 text-accent-600" />
                    <span>No {plan.name}: {s.note(plan)}</span>
                  </p>
                )}
                {s.tip && (
                  <p className="flex gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
                    <Icon name="tip" className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{s.tip}</span>
                  </p>
                )}
                <Shot src={s.image} alt={s.title} onOpen={() => setZoom(s)} />
              </div>
            </div>
          </li>
        ))}
      </ol>

      {locked.length > 0 && (
        <section id="outros-planos" className="mt-14 scroll-mt-24" data-testid="guia-bloqueados">
          <h2 className="text-xl font-bold">Nos planos de cima</h2>
          <p className="mt-1 text-zinc-600">O {plan?.name} não inclui estes recursos. Veja o que cada um faz e em qual plano ele vem.</p>
          <ul className="mt-4 grid gap-3 sm:grid-cols-2">
            {locked.map((s) => {
              const f = s.feature!;
              const target = minPlan(f);
              return (
                <li key={s.id} className="flex flex-col gap-2 rounded-2xl border border-zinc-200 bg-surface p-4">
                  <div className="flex items-center gap-2 font-semibold">
                    <Icon name="lock" className="h-4 w-4 text-zinc-400" /> {FEATURE_INFO[f].label}
                    {target && <span className="ml-auto rounded-full bg-accent-50 px-2 py-0.5 text-xs font-semibold text-accent-700">{target.name}</span>}
                  </div>
                  <p className="text-sm text-zinc-600">{FEATURE_INFO[f].benefit}</p>
                  <div className="mt-auto flex gap-3 pt-1 text-sm font-semibold">
                    {target && (
                      <button type="button" onClick={() => pick(target.id)} className="text-brand-700 underline underline-offset-2">Ver o passo a passo do {target.name}</button>
                    )}
                    {inApp && (
                      <button type="button" onClick={() => openStory(f as StoryId)} className="text-accent-600 hover:underline">Ver em ação</button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <div className="mt-14 rounded-3xl bg-gradient-to-br from-brand-solid to-brand-500 p-8 text-center text-white">
        <Icon name="checkCircle" className="mx-auto mb-2 h-10 w-10" />
        <div className="text-2xl font-bold">Pronto!</div>
        <p className="mt-2 opacity-90">Agora é só seguir os “Primeiros passos” na tela de Início. Você pode voltar a este guia quando quiser, pelo menu “Como usar”.</p>
        <div className="mt-6">
          {inApp ? (
            <button onClick={() => done.mutate()} disabled={done.isPending} className="rounded-xl bg-white px-6 py-3 font-semibold text-[#0f4c52] hover:bg-zinc-100">
              Entendi, vamos começar →
            </button>
          ) : (
            <Link to="/register" className="rounded-xl bg-white px-6 py-3 font-semibold text-[#0f4c52] hover:bg-zinc-100">
              Criar minha conta grátis →
            </Link>
          )}
        </div>
      </div>

      <Modal open={!!zoom} onClose={() => setZoom(null)} title={zoom?.title ?? ''} wide>
        {zoom?.image && <img src={`/como-usar/${zoom.image}`} alt={zoom.title} className="w-full rounded-lg" />}
      </Modal>
    </div>
  );

  if (inApp) return content;
  return (
    <div className="min-h-full bg-zinc-50">
      <PublicHeader />
      {content}
      <PublicFooter />
    </div>
  );
}

/**
 * Vídeo do começo ao fim (cadastro, assistente, teste do robô, agenda e QR Code), gravado no painel de verdade
 * por "npm run video -w @sempraberto/web". Legendas na imagem e também em arquivo, para leitores de tela.
 */
function TutorialVideo() {
  return (
    <section aria-labelledby="video-tutorial" className="mt-6 overflow-hidden rounded-2xl border border-zinc-200 bg-surface">
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 pt-4">
        <h2 id="video-tutorial" className="flex items-center gap-2 text-lg font-bold">
          <Icon name="play" className="h-5 w-5 text-brand-700" /> Assista: do cadastro ao robô funcionando
        </h2>
        <span className="text-sm text-zinc-600">2 minutos · com legendas</span>
      </div>
      <p className="px-5 pb-3 pt-1 text-sm text-zinc-600">Prefere ver antes de fazer? O vídeo mostra cada tela, na ordem. Os mesmos passos estão escritos logo abaixo.</p>
      <video
        data-testid="video-tutorial"
        controls
        preload="metadata"
        playsInline
        poster="/como-usar/tutorial.jpg"
        className="block aspect-[16/10] w-full bg-zinc-900"
      >
        <source src="/como-usar/tutorial.mp4" type="video/mp4" />
        <track kind="captions" src="/como-usar/tutorial.vtt" srcLang="pt-BR" label="Português" />
        Seu navegador não mostra vídeos. <a href="/como-usar/tutorial.mp4">Baixe o vídeo</a>.
      </video>
    </section>
  );
}
