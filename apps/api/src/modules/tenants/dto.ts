import type { schema } from '../../db/client.js';

/**
 * O que o painel recebe da empresa. Fica de fora o que é só da cobrança (dados do pagador,
 * criptografados, e identificadores do provedor): atendente nenhum precisa disso.
 */
export function publicTenant(t: typeof schema.tenants.$inferSelect) {
  const { billingProfile: _p, billingCustomerId: _c, billingExempt: _e, trialPhone: _t, ...rest } = t;
  return rest;
}
