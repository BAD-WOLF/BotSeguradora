import type { Server as HttpServer } from 'node:http';
import { createAdapter } from '@socket.io/redis-adapter';
import { Server } from 'socket.io';
import { env } from '../config/env.js';
import { sessionFromClaims } from '../http/auth.js';
import { verifyAccessToken } from '../http/tokens.js';
import { newRedis } from '../lib/redis.js';

export function attachSocket(server: HttpServer) {
  const io = new Server(server, {
    path: '/api/socket.io',
    cors: { origin: env.CORS_ORIGINS.split(','), credentials: true },
    adapter: createAdapter(newRedis(), newRedis()),
  });

  io.use(async (socket, next) => {
    try {
      const token = String(socket.handshake.auth?.token ?? '');
      const claims = await verifyAccessToken(token);
      const { state } = await sessionFromClaims(claims);
      if (!state.emailVerified) throw new Error('email_not_verified');
      socket.data.tenantId = claims.tid;
      socket.data.userId = claims.sub;
      socket.data.exp = claims.exp ?? 0;
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    void socket.join(`tenant:${socket.data.tenantId}`);
    // sala por usuário: desativar ou trocar a senha derruba as conexões abertas (revokeUserSessions)
    void socket.join(`user:${socket.data.userId}`);
    // a conexão não sobrevive ao token: quando ele vence, o painel reconecta com o token novo
    const ms = Number(socket.data.exp) * 1000 - Date.now();
    const timer = setTimeout(() => socket.disconnect(true), Math.max(0, ms));
    socket.on('disconnect', () => clearTimeout(timer));
  });
  return io;
}
