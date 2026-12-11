import type { Server as HttpServer } from 'node:http';
import { createAdapter } from '@socket.io/redis-adapter';
import { Server } from 'socket.io';
import { env } from '../config/env.js';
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
      socket.data.tenantId = claims.tid;
      socket.data.userId = claims.sub;
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    void socket.join(`tenant:${socket.data.tenantId}`);
  });
  return io;
}
