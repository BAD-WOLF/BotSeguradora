# Atualização e CI/CD

> **Para quem:** quem mantém o servidor em dia e quem publica versões.  
> **Antes, leia:** [Instalação](Instalacao)

## Atualizar o servidor

```bash
cd /opt/sempraberto && make atualizar
```

```mermaid
flowchart LR
  subgraph manual["no servidor"]
    ma(["make atualizar"]) --> pull["git pull"] --> inst["instalar.sh de novo<br/>(mesmos segredos)"]
  end
  subgraph gh["pelo GitHub"]
    tag(["tag v*"]) --> ci["deploy.yml: imagens no GHCR"] --> ssh["SSH no servidor:<br/>login no GHCR com o token da execução,<br/>git checkout da tag, pull das imagens"]
  end
  inst --> mig["API sobe, roda as migrações<br/>e responde /api/health"]
  ssh --> mig
```

## CI/CD

```mermaid
flowchart LR
  push(["push ou PR"]) --> unit["Typecheck, unitários e build<br/>+ testes dos scripts da wiki"]
  unit --> integ["Integração: Postgres e Redis reais,<br/>migrações do zero, API em modo produção<br/>com a Efí de teste, smoke com ataques,<br/>Playwright (computador e celular)"]
  unit --> dev["make dev do zero: painel, API,<br/>Mailpit, recarga, node_modules"]
  unit --> img["build das imagens Docker"]
  push --> audit["auditoria de dependências"]
  push --> wiki{"commit traz<br/>.github/wiki-publicar/?"}
  wiki -->|sim| pub["wiki.yml publica as páginas"]
  tag(["tag v*"]) --> deploy["deploy.yml: imagens no GHCR<br/>e atualização por SSH"]
  bot(["Dependabot, semanal"]) --> push
```

- Secrets do `deploy.yml`: `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY`. O login no GHCR é feito sozinho com o token
  da própria execução. O servidor precisa ter passado pela instalação (seção 1) uma vez.
- `wiki.yml`: ver [Contribuindo](Contribuindo).

## Atualizar o Baileys

O WhatsApp muda o protocolo com frequência; mantenha `baileys` atualizado (o Dependabot abre PR semanal).
Teste em um número de homologação antes de liberar: `npm i baileys@latest -w @sempraberto/api`.

---

**Trilha 5. Produção** · Anterior: [Backup e restauração](Backup-e-restauracao) · Próximo: [Escala e monitoramento](Escala-e-monitoramento)
