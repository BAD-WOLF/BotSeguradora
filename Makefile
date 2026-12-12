COMPOSE = docker compose -f infra/docker-compose.yml --env-file .env
# frase dos backups criptografados, lida do .env (gerada pelo infra/instalar.sh)
BACKUP_PASSPHRASE ?= $(shell sed -n 's/^BACKUP_PASSPHRASE=//p' .env 2>/dev/null | tail -1)
export BACKUP_PASSPHRASE

# ---------- desenvolvimento ----------
dev:            ## tudo de uma vez: Postgres + Redis, build do motor, migrações + dados de exemplo, API e painel
	docker compose -f infra/docker-compose.dev.yml up -d --wait
	npm run build -w @sempraberto/flow-engine
	npm run seed
	@echo "Painel: http://localhost:5173  (login admin@sempraberto.local / admin12345). Ctrl+C encerra tudo."
	@npm run dev:api & api=$$!; trap 'kill $$api 2>/dev/null' EXIT INT TERM; npm run dev:web
dev-infra:      ## só Postgres + Redis locais
	docker compose -f infra/docker-compose.dev.yml up -d --wait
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

.PHONY: dev dev-infra seed test instalar atualizar up up-monitoring logs backup-now backup-uploads backup-encrypt restore restore-encrypted
