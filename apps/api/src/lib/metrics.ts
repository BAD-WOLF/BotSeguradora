import client from 'prom-client';

export const registry = new client.Registry();
client.collectDefaultMetrics({ register: registry, prefix: 'sempraberto_' });

export const waInstancesGauge = new client.Gauge({
  name: 'sempraberto_wa_instances',
  help: 'Instâncias WhatsApp por status neste processo',
  labelNames: ['status'],
  registers: [registry],
});
export const waMessagesCounter = new client.Counter({
  name: 'sempraberto_wa_messages_total',
  help: 'Mensagens WhatsApp processadas',
  labelNames: ['direction'],
  registers: [registry],
});
export const httpDuration = new client.Histogram({
  name: 'sempraberto_http_request_duration_seconds',
  help: 'Duração das requisições HTTP',
  labelNames: ['method', 'route', 'status'],
  buckets: [0.01, 0.05, 0.1, 0.3, 1, 3],
  registers: [registry],
});
export const appointmentsCounter = new client.Counter({
  name: 'sempraberto_appointments_total',
  help: 'Agendamentos criados',
  labelNames: ['source'],
  registers: [registry],
});
