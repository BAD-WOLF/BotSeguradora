# As receitas rodam sempre com /bin/sh, seja qual for o seu shell (bash, zsh, fish...): o make não usa o shell do
# terminal. Por isso todos os comandos daqui funcionam igual em qualquer um.
SHELL := /bin/sh

COMPOSE = docker compose -f infra/docker-compose.yml --env-file .env
# frase dos backups criptografados, lida do .env (gerada pelo infra/instalar.sh)
BACKUP_PASSPHRASE ?= $(shell sed -n 's/^BACKUP_PASSPHRASE=//p' .env 2>/dev/null | tail -1)
export BACKUP_PASSPHRASE

# ---------- desenvolvimento (tudo em containers; só precisa de Docker) ----------
DEV = HOST_UID=$$(id -u) HOST_GID=$$(id -g) docker compose -f infra/docker-compose.dev.yml $(if $(wildcard infra/docker-compose.dev.local.yml),-f infra/docker-compose.dev.local.yml) $(if $(wildcard .env.dev),--env-file .env.dev)

dev:            ## sobe tudo (banco, Redis, e-mails, API, painel) e mostra os logs
	@sh infra/dev/subir.sh
dev-d:          ## o mesmo, mas volta para o terminal
	@DEV_SEM_LOGS=1 sh infra/dev/subir.sh
dev-parar:      ## desliga (os dados ficam)
	$(DEV) --profile ferramentas stop
dev-logs:       ## logs da API, painel e motor de fluxos
	$(DEV) logs -f --tail=100 api web engine
dev-logs-ci:
	@$(DEV) logs --no-color api
dev-status:     ## o que está rodando
	$(DEV) --profile ferramentas ps -a
dev-sh:         ## terminal dentro do container da API (npm, npx tsx, psql $$DATABASE_URL)
	$(DEV) exec api bash
dev-test:       ## testes unitários e typecheck dentro do container
	$(DEV) exec api sh -c "npm test && npm run typecheck"
dev-simular:    ## simula uma conversa de WhatsApp até o agendamento
	$(DEV) exec -w /app/apps/api api npx tsx scripts/simulate-inbound.ts
dev-ferramentas: ## Adminer (banco) em http://localhost:8080
	$(DEV) --profile ferramentas up -d adminer
dev-reinstalar: ## apaga o node_modules do container e instala de novo
	@FORCAR_INSTALL=1 DEV_SEM_LOGS=1 sh infra/dev/subir.sh
dev-modules-fora: ## (substitui o node_modules de fora) copia o node_modules do container para o seu repositório (autocompletar do editor)
	$(DEV) run --rm --no-deps -v "$(CURDIR):/host" deps sh -c 'find /host/node_modules -mindepth 1 -maxdepth 1 -exec rm -rf {} + && cp -a /app/node_modules/. /host/node_modules/ && chown -R $$HOST_UID:$$HOST_GID /host/node_modules'
dev-zerar:      ## APAGA banco, fotos e node_modules do ambiente de desenvolvimento (começa do zero)
	$(DEV) --profile ferramentas down -v --remove-orphans
dev-ajuda:      ## lista estes comandos
	@grep -E '^dev[a-z-]*:.*##' Makefile | sed 's/:.*##/\t/' | expand -t 20

# sem Docker para a API e o painel (precisa de Node 22+ e npm install na sua máquina)
dev-local:      ## Postgres, Redis e Mailpit em containers; API e painel na sua máquina
	$(DEV) up -d --wait postgres redis mailpit
	npm run build -w @sempraberto/flow-engine
	npm run seed
	@echo "E-mails do desenvolvimento: http://localhost:8025 (Mailpit)"
	@SMTP_HOST=localhost SMTP_PORT=1025 DEV_MAILBOX_URL=http://localhost:8025 npm run dev:api & api=$$!; trap 'kill $$api 2>/dev/null' EXIT INT TERM; npm run dev:web
dev-infra:      ## só Postgres, Redis e Mailpit
	$(DEV) up -d --wait postgres redis mailpit
prints:         ## regera os prints do guia "Como usar" (make dev no ar e node_modules no projeto: ver a wiki, Testes)
	npm run seed
	cd apps/api && npx tsx scripts/simulate-inbound.ts
	npm run build -w @sempraberto/web
	@cd apps/web && { npx vite preview --port 4173 --strictPort & p=$$!; trap 'kill $$p 2>/dev/null' EXIT INT TERM; sleep 3; BASE_URL=http://localhost:4173 npm run prints; }
video:          ## regrava o vídeo tutorial do "Como usar" e os vídeos de cada plano (make dev no ar, node_modules no projeto e ffmpeg: ver a wiki, Testes)
	npm run seed
	npm run build -w @sempraberto/web
	@cd apps/web && { npx vite preview --port 4173 --strictPort & p=$$!; trap 'kill $$p 2>/dev/null' EXIT INT TERM; sleep 3; BASE_URL=http://localhost:4173 npm run video; }
seed:
	npm run seed
test:
	npm test

# ---------- produção ----------
instalar:       ## primeira instalação ou reinstalação: DOMAIN=... SUPERADMIN_EMAIL=... SMTP_USER=... SMTP_PASS=... make instalar
	sh infra/instalar.sh
atualizar:      ## puxa o código novo e sobe de novo (mantém o .env e os segredos)
	git pull --ff-only
	sh infra/instalar.sh
up:
	$(COMPOSE) up -d --build
up-monitoring:
	$(COMPOSE) --profile monitoring up -d
logs:
	$(COMPOSE) logs -f --tail=200 api gateway worker

# ---------- backups ----------
backup-now:     ## backup agora (o serviço backup-cripto cria a cópia criptografada em até 1 hora)
	$(COMPOSE) exec backup /backup.sh
backup-uploads: ## fotos enviadas (só com STORAGE_DRIVER=local)
	mkdir -p backups/uploads && $(COMPOSE) cp api:/app/uploads/. backups/uploads/
backup-encrypt: ## cópia criptografada do último backup na hora (o serviço backup-cripto já faz isso sozinho)
	@test -n "$$BACKUP_PASSPHRASE" || (echo "BACKUP_PASSPHRASE não está no .env: rode make instalar"; exit 1)
	@f=$$(ls -t backups/last/*-2*.sql.gz 2>/dev/null | head -1); test -n "$$f" || (echo "nenhum backup em backups/last"; exit 1); \
	mkdir -p backups/encrypted && openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass env:BACKUP_PASSPHRASE -in "$$f" -out "backups/encrypted/$$(basename $$f).enc" && \
	echo "criado backups/encrypted/$$(basename $$f).enc"
restore:        ## make restore FILE=backups/daily/sempraberto-XXXX.sql.gz
	gunzip -c $(FILE) | $(COMPOSE) exec -T postgres psql -U sempraberto sempraberto
restore-encrypted: ## make restore-encrypted FILE=backups/encrypted/....sql.gz.enc (frase lida do .env)
	openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass env:BACKUP_PASSPHRASE -in $(FILE) | gunzip -c | $(COMPOSE) exec -T postgres psql -U sempraberto sempraberto

PHONY_DEV = prints video dev dev-d dev-parar dev-logs dev-logs-ci dev-status dev-sh dev-test dev-simular dev-ferramentas dev-reinstalar dev-modules-fora dev-zerar dev-ajuda dev-local
.PHONY: $(PHONY_DEV) dev-infra seed test instalar atualizar up up-monitoring logs backup-now backup-uploads backup-encrypt restore restore-encrypted
