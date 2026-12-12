import { Emitter } from '@socket.io/redis-emitter';
import { newRedis } from '../lib/redis.js';

/** Qualquer processo (gateway, worker, api) publica eventos para o painel via Redis. */
export const emitter = new Emitter(newRedis());

export type RealtimeEvent =
  | 'wa:status'
  | 'wa:qr'
  | 'wa:pairing_code'
  | 'message:new'
  | 'conversation:update'
  | 'appointment:update'
  | 'handoff:requested';

export function emitToTenant(tenantId: string, event: RealtimeEvent, payload: unknown) {
  emitter.to(`tenant:${tenantId}`).emit(event, payload);
}
