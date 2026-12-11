import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { getToken, onTokenChange } from './api';

let socket: Socket | null = null;
const subs = new Set<(s: Socket | null) => void>();

function connect(): Socket | null {
  socket?.disconnect();
  const token = getToken();
  socket = token ? io({ path: '/api/socket.io', auth: { token }, transports: ['websocket', 'polling'] }) : null;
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
