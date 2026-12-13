import { useQuery } from '@tanstack/react-query';
import { api } from './api';

export interface BusinessInfo {
  /** o que o robô mostra em {{servicos}}, {{endereco}} e {{horario}} */
  vars: { servicos: string; endereco: string; horario: string };
  /** robôs que ainda têm texto de exemplo (endereço inventado, link de exemplo) */
  sampleTextIn: { id: string; name: string }[];
}

export function useBusinessInfo(enabled = true) {
  return useQuery({ enabled, queryKey: ['business-info'], queryFn: () => api<BusinessInfo>('/business/info'), staleTime: 10_000 });
}
