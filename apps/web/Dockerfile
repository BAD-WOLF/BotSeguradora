# syntax=docker/dockerfile:1.7
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/flow-engine/package.json packages/flow-engine/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN --mount=type=cache,target=/root/.npm npm ci --workspace @sempraberto/web --include-workspace-root
COPY apps/web apps/web
# endereço público do site, para as prévias de links (og:image). Ex.: --build-arg PUBLIC_URL=https://app.seudominio.com.br
ARG PUBLIC_URL=https://sempraberto.com.br
ENV VITE_PUBLIC_URL=$PUBLIC_URL
RUN npm run build -w @sempraberto/web

FROM nginx:1.27-alpine
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY apps/web/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK CMD wget -qO- http://127.0.0.1/ >/dev/null || exit 1
