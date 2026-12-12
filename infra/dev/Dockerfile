# Imagem única do ambiente de desenvolvimento (make dev). O código não entra na imagem: ele é montado do seu repositório,
# então editar um arquivo recarrega a API e o painel na hora. Debian (glibc), e não Alpine, para que o node_modules
# instalado no seu Linux/WSL sirva aqui dentro sem reinstalar.
FROM node:24-bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates openssl git postgresql-client \
 && rm -rf /var/lib/apt/lists/*

# pontos de montagem dos volumes nomeados: criados com o usuário 1000 para o volume já nascer com esse dono
RUN mkdir -p /app/node_modules /data/uploads && chown -R 1000:1000 /app /data

WORKDIR /app
ENV HOME=/tmp \
    NPM_CONFIG_UPDATE_NOTIFIER=false \
    NPM_CONFIG_FUND=false \
    NPM_CONFIG_AUDIT=false
