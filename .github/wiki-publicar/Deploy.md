# Produção: roteiro

> **Para quem:** quem vai colocar o Sempraberto no ar para clientes de verdade. Siga as etapas na ordem; cada uma tem a sua página.  
> **Antes, leia:** [Glossário](Glossario). Não precisa ter rodado o projeto no computador antes

## As etapas

```mermaid
flowchart TB
  e1["1. Servidor e domínio<br/>VPS, DNS, firewall"] --> e2["2. E-mail<br/>senha de app do Gmail"]
  e2 --> e3["3. Instalar<br/>um comando"]
  e3 --> e4["4. Primeiro acesso<br/>login do super admin"]
  e4 --> e5["5. Google Agenda e Efí Bank<br/>pelo painel"]
  e5 --> e6["6. Backup fora do servidor"]
  e6 --> e7["7. Monitoramento"]
  e7 --> e8["8. Checklist de lançamento"]
  e8 -.-> dia["no dia a dia: atualizar,<br/>escalar, restaurar"]
```

| Etapa | O que fazer | Onde | Tempo |
|---|---|---|---|
| 1 | VPS Linux, domínio apontando para ela, portas 80 e 443 abertas | [Instalação](Instalacao#1-servidor-e-domínio) | 30 min |
| 2 | criar a senha de app do Gmail que envia os e-mails | [Instalação](Instalacao#2-e-mail-que-envia-as-mensagens) | 5 min |
| 3 | rodar o instalador | [Instalação](Instalacao#3-instalar) | 10 min |
| 4 | entrar como super admin e guardar as chaves | [Instalação](Instalacao#4-primeiro-acesso) | 5 min |
| 5 | liberar Google Agenda e cobrança pela Efí | [Serviços externos](Servicos-externos) | 1 h (a verificação do Google leva semanas: comece cedo) |
| 6 | mandar os backups criptografados para fora do servidor | [Backup e restauração](Backup-e-restauracao#envio-para-fora-do-servidor) | 15 min |
| 7 | Grafana e alertas | [Escala e monitoramento](Escala-e-monitoramento#monitoramento) | 15 min |
| 8 | revisar o lançamento (termos, LGPD, testes) | [Comercial e LGPD](Comercial-e-LGPD#checklist-de-lançamento) | |

Depois de no ar: [atualizar](Atualizacao-e-CI-CD), [escalar](Escala-e-monitoramento), [restaurar um
backup](Backup-e-restauracao#restaurar) e [segurança do servidor](Seguranca#para-quem-opera-o-servidor).

---

**Trilha 5. Produção** · Anterior: [Tempo real e webhooks](Tempo-real-e-webhooks) · Próximo: [Instalação](Instalacao)
