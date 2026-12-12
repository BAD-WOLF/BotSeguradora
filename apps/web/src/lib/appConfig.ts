import { useQuery } from '@tanstack/react-query';
import { api } from './api';

export interface AppConfig {
  /** caixa de e-mails de teste (Mailpit), só no ambiente de desenvolvimento */
  devMailbox: string | null;
}

/** Configuração pública do painel, lida uma vez da API. */
export function useAppConfig() {
  return useQuery({
    queryKey: ['app-config'],
    queryFn: () => api<AppConfig>('/app-config'),
    staleTime: Infinity,
    retry: false,
  });
}
