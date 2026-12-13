/** Catálogo de planos (sem banco: usado também nos testes). */
export type PlanId = 'trial' | 'starter' | 'pro' | 'business' | 'enterprise';

/** Recursos que ligam/desligam por plano. */
export type Feature = 'images' | 'reminders' | 'forms' | 'googleCalendar' | 'apiAccess' | 'webhooks';

export interface PlanLimits {
  name: string;
  /** para quem é, em uma linha (aparece no card do plano) */
  audience: string;
  priceCents: number;
  /** preço cobrado no ano. Anual = 10 mensalidades (2 meses grátis). */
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
  // cada plano custa cerca de um quarto a mais que o de baixo: perto o bastante para valer a pena subir
  starter: { name: 'Essencial', audience: 'Para quem atende sozinho e quer parar de responder "tem horário?"', priceCents: 4990, yearlyCents: yearly(4990), instances: 1, resources: 2, users: 1, flows: 1, monthlyMessages: 1500, storageMb: 20, images: false, reminders: false, forms: false, googleCalendar: false, apiAccess: false, webhooks: false },
  pro: { name: 'Profissional', audience: 'Para negócios que querem menos faltas e o robô mostrando fotos', priceCents: 6290, yearlyCents: yearly(6290), recommended: true, instances: 1, resources: 5, users: 3, flows: 3, monthlyMessages: 4000, storageMb: 300, images: true, reminders: true, forms: true, googleCalendar: true, apiAccess: false, webhooks: false },
  business: { name: 'Equipe', audience: 'Para quem tem mais de um WhatsApp e uma equipe usando o painel', priceCents: 7990, yearlyCents: yearly(7990), instances: 3, resources: 12, users: 8, flows: 6, monthlyMessages: 8000, storageMb: 1000, images: true, reminders: true, forms: true, googleCalendar: true, apiAccess: false, webhooks: false },
  enterprise: { name: 'Rede', audience: 'Para várias unidades e para quem tem sistema próprio', priceCents: 9990, yearlyCents: yearly(9990), instances: 10, resources: 40, users: 25, flows: 20, monthlyMessages: 20000, storageMb: 3000, images: true, reminders: true, forms: true, googleCalendar: true, apiAccess: true, webhooks: true },
};
