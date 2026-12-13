import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { api } from './api';

export interface NotificationCounts {
  /** agendamentos novos que ninguém do painel viu ainda */
  agenda: number;
  /** conversas com mensagens novas */
  conversas: number;
}

/** Contadores das bolinhas vermelhas. Os eventos em tempo real atualizam na hora; o intervalo cobre quedas de conexão. */
export function useNotifications() {
  const q = useQuery({
    queryKey: ['notifications'],
    queryFn: () => api<NotificationCounts>('/notifications'),
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });
  const total = (q.data?.agenda ?? 0) + (q.data?.conversas ?? 0);
  // o número também aparece no título da aba, para quem está em outra janela
  useEffect(() => {
    const base = document.title.replace(/^\(\d+\+?\) /, '');
    document.title = total > 0 ? `(${total > 99 ? '99+' : total}) ${base}` : base;
  }, [total]);
  return q.data ?? { agenda: 0, conversas: 0 };
}

/** Texto para leitores de tela. */
export function countLabel(key: keyof NotificationCounts, n: number) {
  if (key === 'agenda') return n === 1 ? '1 agendamento novo' : `${n} agendamentos novos`;
  return n === 1 ? '1 conversa com mensagem nova' : `${n} conversas com mensagens novas`;
}
