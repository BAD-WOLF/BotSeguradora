# Escala e monitoramento

> **Para quem:** quem opera o servidor e está crescendo, ou quer ser avisado quando algo cair.  
> **Antes, leia:** [Arquitetura](Arquitetura)

## Monitoramento

Instale (ou rode de novo) com `MONITORING=true`:

```bash
MONITORING=true sh infra/instalar.sh
```

Grafana em `https://SEU_DOMINIO/grafana` (usuário admin, senha mostrada no fim da instalação e gravada em
`GRAFANA_PASSWORD`), com o Prometheus já configurado como fonte. O Prometheus lê as métricas pela rede interna (API
`:9100`, gateway `:9101`, worker `:9102`). Alertas sugeridos: `sempraberto_wa_instances{status="connected"}` caindo,
taxa de 5xx, fila `webhooks` crescendo.

## Escalar

- **API / worker**: aumente `deploy.replicas` no compose.
- **Gateway**: cada réplica é um shard. Para 3 shards, duplique o serviço `gateway` como `gateway-0`, `gateway-1`,
  `gateway-2` com `GATEWAY_SHARD_INDEX=0/1/2` e `GATEWAY_SHARD_COUNT=3` em **todos** os serviços (api e worker também
  precisam saber o total para rotear comandos). Mudar o total redistribui os números entre os shards: faça numa janela de
  manutenção. Referência: ~300–500 números por shard com 1 vCPU / 1,5 GB.
- Postgres e Redis gerenciados (RDS, Cloud SQL, Upstash, etc.) são o próximo passo quando sair de uma VPS.
- Kubernetes: api/worker como Deployment + HPA; gateway como StatefulSet (índice do pod = shard).

```mermaid
flowchart LR
  traefik["Traefik"] --> api1["api"] & api2["api"] & api3["api ..."]
  api1 & api2 & api3 --> redis[("Redis")]
  redis --> g0["gateway-0<br/>GATEWAY_SHARD_INDEX=0"] & g1["gateway-1<br/>GATEWAY_SHARD_INDEX=1"] & g2["gateway-2<br/>GATEWAY_SHARD_INDEX=2"]
  redis --> w1["worker"] & w2["worker ..."]
  g0 & g1 & g2 & api1 & w1 --> pg[("Postgres")]
```

Todos com `GATEWAY_SHARD_COUNT=3`.
- Com mais de uma réplica da API atrás de outro balanceador, ajuste `TRUST_PROXY_HOPS` ao número de proxies.

---

**Trilha 5. Produção** · Anterior: [Atualização e CI/CD](Atualizacao-e-CI-CD) · Próximo: [Planos e cobrança (trilha 6)](Planos-e-cobranca)
