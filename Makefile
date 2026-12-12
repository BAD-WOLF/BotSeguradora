COMPOSE = docker compose -f infra/docker-compose.yml --env-file .env

dev-infra:      ## Postgres + Redis locais
	docker compose -f infra/docker-compose.dev.yml up -d
dev:            ## API (api+gateway+worker juntos) e painel
	npx concurrently -n api,web "npm run dev -w @sempraberto/api" "npm run dev:web"
seed:
	npm run seed
test:
	npm test
up:             ## produção
	$(COMPOSE) up -d --build
up-monitoring:
	$(COMPOSE) --profile monitoring up -d
logs:
	$(COMPOSE) logs -f --tail=200 api gateway worker
backup-now:
	$(COMPOSE) exec backup /backup.sh
backup-uploads: ## fotos enviadas (só com STORAGE_DRIVER=local)
	mkdir -p backups/uploads && $(COMPOSE) cp api:/app/uploads/. backups/uploads/
backup-encrypt: ## cópia criptografada do último backup para levar para fora do servidor (BACKUP_PASSPHRASE no ambiente)
	@test -n "$$BACKUP_PASSPHRASE" || (echo "defina BACKUP_PASSPHRASE (guarde em local separado do servidor)"; exit 1)
	@f=$$(ls -t backups/last/*.sql.gz 2>/dev/null | head -1); test -n "$$f" || (echo "nenhum backup em backups/last"; exit 1); \
	mkdir -p backups/encrypted && openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass env:BACKUP_PASSPHRASE -in "$$f" -out "backups/encrypted/$$(basename $$f).enc" && \
	echo "criado backups/encrypted/$$(basename $$f).enc (envie este arquivo para fora: rclone copy backups/encrypted remoto:sempraberto)"
restore:        ## make restore FILE=backups/daily/sempraberto-XXXX.sql.gz
	gunzip -c $(FILE) | $(COMPOSE) exec -T postgres psql -U sempraberto sempraberto
restore-encrypted: ## make restore-encrypted FILE=backups/encrypted/....sql.gz.enc (BACKUP_PASSPHRASE no ambiente)
	openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass env:BACKUP_PASSPHRASE -in $(FILE) | gunzip -c | $(COMPOSE) exec -T postgres psql -U sempraberto sempraberto
