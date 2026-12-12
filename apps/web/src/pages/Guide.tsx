import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BRAND } from '../brand';
import { PublicFooter, PublicHeader } from '../components/PublicHeader';
import { cx, Modal } from '../components/ui';
import { Icon } from '../components/icons';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';

interface Step {
  id: string;
  title: string;
  /** imagem em public/como-usar (gerada por "npm run prints -w @marcai/web") */
  image?: string;
  text: string[];
  tip?: string;
}

/** Conteúdo do guia. As imagens são prints reais do painel, gerados automaticamente. */
export const GUIDE_STEPS: Step[] = [
  {
    id: 'cadastro',
    title: 'Crie sua conta',
    image: '01-cadastro.webp',
    text: [
      'Toque em “Testar grátis”, preencha o nome da empresa, o seu nome, o seu e-mail do Gmail (@gmail.com) e uma senha.',
      'Escolha o tipo do seu negócio (barbearia, salão, restaurante...). Com isso o robô já vem pronto, com as opções mais comuns do seu ramo.',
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
      'Coloque o nome (ex.: Corte), quanto tempo leva e o preço. Se quiser, coloque uma foto: ela aparece para o cliente no WhatsApp.',
    ],
  },
  {
    id: 'equipe',
    title: 'Diga quem atende e em quais horários',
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
      'Toque em “Adicionar opção” e escolha o que acontece quando o cliente escolher: agendar, mostrar mais opções, responder uma mensagem, fazer perguntas, falar com uma pessoa...',
      '“Mostrar mais opções” cria um menu dentro do outro, quantos níveis você quiser.',
    ],
  },
  {
    id: 'fotos',
    title: 'Coloque fotos nas opções',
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
    id: 'lembretes',
    title: 'Ajuste lembretes e regras',
    image: '12-configuracoes.webp',
    text: [
      'Em “Configurações” escolha quando o cliente recebe o lembrete (ex.: 1 dia antes), com quanta antecedência ele pode marcar e até quando.',
      'Na aba “Google Agenda”, conecte sua conta para ver os horários também no Google.',
    ],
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

  const content = (
    <div className={cx('mx-auto', inApp ? 'max-w-4xl' : 'max-w-4xl px-4 py-10')}>
      {firstTime && (
        <div className="mb-6 rounded-2xl border-2 border-accent-500 bg-surface p-5">
          <div className="flex items-center gap-2 text-lg font-bold"><Icon name="sparkles" className="h-5 w-5 text-accent-600" /> Bem-vindo(a) ao {BRAND.name}!</div>
          <p className="mt-1 text-zinc-600">Antes de começar, dê uma olhada neste passo a passo (leva uns 3 minutos). No final, toque em <b>“Entendi, vamos começar”</b>.</p>
        </div>
      )}
      <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">Como usar o {BRAND.name}</h1>
      <p className="mt-2 text-lg text-zinc-600">Em poucos minutos o seu WhatsApp está marcando horários sozinho. Siga os passos abaixo.</p>

      <nav className="mt-6 flex flex-wrap gap-2" aria-label="Passos">
        {GUIDE_STEPS.map((s, i) => (
          <a key={s.id} href={`#${s.id}`} className="rounded-full border border-zinc-200 bg-surface px-3 py-1 text-sm text-zinc-700 hover:border-brand-500">
            {i + 1}. {s.title}
          </a>
        ))}
      </nav>

      <ol className="mt-10 space-y-12">
        {GUIDE_STEPS.map((s, i) => (
          <li key={s.id} id={s.id} className="scroll-mt-24">
            <div className="flex items-start gap-4">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-brand-solid text-lg font-bold text-white">{i + 1}</span>
              <div className="min-w-0 flex-1 space-y-3">
                <h2 className="pt-1 text-xl font-bold">{s.title}</h2>
                {s.text.map((t) => (
                  <p key={t} className="text-zinc-700">{t}</p>
                ))}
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

      <div className="mt-14 rounded-3xl bg-gradient-to-br from-brand-solid to-brand-500 p-8 text-center text-white">
        <Icon name="checkCircle" className="mx-auto mb-2 h-10 w-10" />
        <div className="text-2xl font-bold">Pronto!</div>
        <p className="mt-2 opacity-90">Agora é só seguir os “Primeiros passos” na tela de Início. Você pode voltar a este guia quando quiser, pelo menu “Como usar”.</p>
        <div className="mt-6">
          {inApp ? (
            <button onClick={() => done.mutate()} disabled={done.isPending} className="rounded-xl bg-white px-6 py-3 font-semibold text-[#0f766e] hover:bg-zinc-100">
              Entendi, vamos começar →
            </button>
          ) : (
            <Link to="/register" className="rounded-xl bg-white px-6 py-3 font-semibold text-[#0f766e] hover:bg-zinc-100">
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
