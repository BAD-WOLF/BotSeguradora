# syntax=docker/dockerfile:1.7
# Imagem única da API: o papel (api | gateway | worker) é escolhido pelo comando.
FROM node:22-alpine AS build
WORKDIR /app
RUN apk add --no-cache git
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/flow-engine/package.json packages/flow-engine/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN --mount=type=cache,target=/root/.npm npm ci --workspace @sempraberto/flow-engine --workspace @sempraberto/api --include-workspace-root
COPY packages/flow-engine packages/flow-engine
COPY apps/api apps/api
RUN npm run build -w @sempraberto/flow-engine && npm run build -w @sempraberto/api
RUN npm prune --omit=dev --workspace @sempraberto/flow-engine --workspace @sempraberto/api --include-workspace-root

FROM node:22-alpine AS runtime
RUN apk add --no-cache tini openssl
ENV NODE_ENV=production \
    FLOW_TEMPLATES_DIR=/app/examples/flows
WORKDIR /app
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/packages/flow-engine/package.json ./packages/flow-engine/package.json
COPY --from=build --chown=node:node /app/packages/flow-engine/dist ./packages/flow-engine/dist
COPY --from=build --chown=node:node /app/apps/api/package.json ./apps/api/package.json
COPY --from=build --chown=node:node /app/apps/api/dist ./apps/api/dist
COPY --from=build --chown=node:node /app/apps/api/drizzle ./apps/api/drizzle
COPY --chown=node:node examples/flows ./examples/flows
# imagens enviadas (quando STORAGE_DRIVER=local); em produção é um volume compartilhado api/gateway
RUN mkdir -p /app/uploads && chown node:node /app/uploads
ENV UPLOADS_DIR=/app/uploads
USER node
WORKDIR /app/apps/api
EXPOSE 3000 9101 9102
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD wget -qO- http://127.0.0.1:3000/api/health || wget -qO- http://127.0.0.1:9101/health || wget -qO- http://127.0.0.1:9102/health || exit 1
ENTRYPOINT ["/sbin/tini", "--", "node", "dist/main.js"]
CMD ["api"]
