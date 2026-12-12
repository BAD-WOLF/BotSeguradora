import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { getToken, onTokenChange, refresh } from './api';

let socket: Socket | null = null;
const subs = new Set<(s: Socket | null) => void>();

function connect(): Socket | null {
  socket?.disconnect();
  socket = getToken()
    ? io({
        path: '/api/socket.io',
        // a cada (re)conexão manda o token atual, não o da primeira conexão
        auth: (cb) => cb({ token: getToken() }),
        transports: ['websocket', 'polling'],
      })
    : null;
  if (socket) {
    const s = socket;
    // o servidor fecha a conexão quando o token vence ou a sessão é encerrada: renova e volta
    s.on('disconnect', (reason) => {
      if (reason === 'io server disconnect') void refresh().then((ok) => ok && s === socket && s.connect());
    });
    s.on('connect_error', (err) => {
      if (err.message === 'unauthorized') void refresh().then((ok) => ok && s === socket && s.connect());
    });
  }
  subs.forEach((fn) => fn(socket));
  return socket;
}
onTokenChange(() => connect());

function useSocket(): Socket | null {
  const [s, setS] = useState<Socket | null>(() => socket ?? connect());
  useEffect(() => {
    subs.add(setS);
    return () => void subs.delete(setS);
  }, []);
  return s;
}

/** Assina um evento em tempo real (QR Code, status, mensagens, agenda). */
export function useRealtime<T = unknown>(event: string, handler: (payload: T) => void) {
  const ref = useRef(handler);
  ref.current = handler;
  const s = useSocket();
  useEffect(() => {
    if (!s) return;
    const h = (p: T) => ref.current(p);
    s.on(event, h);
    return () => void s.off(event, h);
  }, [s, event]);
}
