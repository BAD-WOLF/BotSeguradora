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
restore:        ## make restore FILE=backups/daily/sempraberto-XXXX.sql.gz
	gunzip -c $(FILE) | $(COMPOSE) exec -T postgres psql -U sempraberto sempraberto
