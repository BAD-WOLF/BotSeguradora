/** Catálogo de planos (sem banco: usado também nos testes). */
export type PlanId = 'trial' | 'starter' | 'pro' | 'business' | 'enterprise';

/** Recursos que ligam/desligam por plano. */
export type Feature = 'images' | 'reminders' | 'forms' | 'googleCalendar' | 'apiAccess' | 'webhooks';

export interface PlanLimits {
  name: string;
  /** para quem é, em uma linha (aparece no card do plano) */
  audience: string;
  priceCents: number;
  /** preço cobrado no ano (0 = sob consulta). Anual = 10 mensalidades (2 meses grátis). */
  yearlyCents: number;
  /** plano indicado na página de preços */
  recommended?: boolean;
  instances: number;
  resources: number;
  users: number;
  flows: number;
  /** mensagens enviadas pelo bot/sistema por mês */
  monthlyMessages: number;
  /** espaço para imagens (MB) */
  storageMb: number;
  /** fotos no menu do robô e nos serviços */
  images: boolean;
  /** lembrete automático antes do horário, com confirmação 1/2 */
  reminders: boolean;
  /** formulários: o robô faz perguntas e guarda as respostas */
  forms: boolean;
  googleCalendar: boolean;
  apiAccess: boolean;
  webhooks: boolean;
}

const yearly = (monthlyCents: number) => monthlyCents * 10;

/** Ajuste preços e limites à sua estratégia comercial. Os ids são internos; os nomes são o que o cliente vê. */
export const PLANS: Record<PlanId, PlanLimits> = {
  // o teste grátis mostra o produto completo (nível Profissional) para o cliente sentir o valor
  trial: { name: 'Teste grátis', audience: 'Tudo do Profissional por alguns dias', priceCents: 0, yearlyCents: 0, instances: 1, resources: 5, users: 3, flows: 3, monthlyMessages: 1000, storageMb: 100, images: true, reminders: true, forms: true, googleCalendar: true, apiAccess: false, webhooks: false },
  starter: { name: 'Essencial', audience: 'Para quem atende sozinho e quer parar de responder "tem horário?"', priceCents: 4990, yearlyCents: yearly(4990), instances: 1, resources: 2, users: 1, flows: 1, monthlyMessages: 1500, storageMb: 20, images: false, reminders: false, forms: false, googleCalendar: false, apiAccess: false, webhooks: false },
  pro: { name: 'Profissional', audience: 'Para negócios com equipe que querem menos faltas e agenda cheia', priceCents: 9990, yearlyCents: yearly(9990), recommended: true, instances: 1, resources: 6, users: 3, flows: 3, monthlyMessages: 6000, storageMb: 500, images: true, reminders: true, forms: true, googleCalendar: true, apiAccess: false, webhooks: false },
  business: { name: 'Equipe', audience: 'Para quem tem mais de um WhatsApp, várias unidades ou sistema próprio', priceCents: 19990, yearlyCents: yearly(19990), instances: 3, resources: 25, users: 10, flows: 10, monthlyMessages: 30000, storageMb: 2000, images: true, reminders: true, forms: true, googleCalendar: true, apiAccess: true, webhooks: true },
  enterprise: { name: 'Rede', audience: 'Franquias e redes: volume, contrato e atendimento dedicado', priceCents: 0, yearlyCents: 0, instances: 1000, resources: 10000, users: 1000, flows: 1000, monthlyMessages: 10_000_000, storageMb: 100000, images: true, reminders: true, forms: true, googleCalendar: true, apiAccess: true, webhooks: true },
};
