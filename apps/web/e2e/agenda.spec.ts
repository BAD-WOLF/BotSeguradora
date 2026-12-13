import { expect, test, type APIRequestContext } from '@playwright/test';
import { login } from './helpers';

/** Cria um agendamento pela API (como faria um sistema de fora): nasce "novo" e acende a bolinha da Agenda. */
async function bookingFromOutside(request: APIRequestContext, name: string) {
  const { accessToken } = (await (await request.post('/api/auth/login', { data: { email: 'admin@sempraberto.local', password: 'admin12345' } })).json()) as { accessToken: string };
  const auth = { authorization: `Bearer ${accessToken}` };
  const key = (await (await request.post('/api/api-keys', { headers: auth, data: { name: 'teste da agenda' } })).json()) as { id: string; key: string };
  const svc = ((await (await request.get('/api/services', { headers: auth })).json()) as { id: string; active: boolean }[]).find((s) => s.active)!;
  const dates = (await (await request.get(`/api/availability/dates?serviceId=${svc.id}&days=20`, { headers: auth })).json()) as { date: string }[];
  const slot = ((await (await request.get(`/api/availability/slots?serviceId=${svc.id}&date=${dates[0]!.date}`, { headers: auth })).json()) as { start: string; resourceId: string }[])[0]!;
  const r = await request.post('/api/appointments', {
    headers: { 'x-api-key': key.key },
    data: { serviceId: svc.id, resourceId: slot.resourceId, start: slot.start, customerName: name },
  });
  expect(r.status()).toBe(201);
  await request.delete(`/api/api-keys/${key.id}`, { headers: auth });
  return slot.start;
}

test('agendamento novo acende a bolinha da Agenda, aparece marcado no mês e apaga ao ver', async ({ page, request }) => {
  // contexto separado do navegador: não deixa sessão aberta antes do login pela tela
  const name = `Cliente ${Date.now()}`;
  const start = await bookingFromOutside(request, name);
  await login(page);
  const side = page.getByRole('complementary').getByRole('link', { name: /^Agenda/ });
  await expect(side.getByTestId('bolinha')).toBeVisible();
  await expect(side).toHaveAccessibleName(/agendamentos? novos?/);

  // o link leva ao dia do agendamento, no mês inteiro
  const day = new Date(start).toLocaleDateString('sv-SE');
  await page.goto(`/agenda?dia=${day}`);
  await expect(page.getByTestId('agenda-mes')).toBeVisible();
  const monthName = new Date(start).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  await expect(page.getByRole('heading', { level: 2, name: new RegExp(monthName, 'i') })).toBeVisible();
  // a grade tem a semana inteira de cada linha: 28 a 42 dias
  const cells = await page.getByTestId('agenda-mes').getByRole('button', { name: /agendamento/ }).count();
  expect(cells).toBeGreaterThanOrEqual(28);
  const item = page.getByRole('region', { name: /./ }).getByRole('button', { name: new RegExp(name) });
  await expect(item).toBeVisible();
  await expect(item.getByText('novo')).toBeVisible();
  // visto: a bolinha some
  await expect(side.getByTestId('bolinha')).toHaveCount(0);

  // navegação entre meses
  await page.getByRole('button', { name: 'Próximo mês' }).click();
  await page.getByRole('button', { name: 'Hoje' }).click();
  const now = new Date().toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  await expect(page.getByRole('heading', { level: 2, name: new RegExp(now, 'i') })).toBeVisible();
});

test('conversa mostra onde o cliente agendou e a bolinha de mensagens apaga ao abrir', async ({ page }) => {
  await login(page);
  await page.getByRole('complementary').getByRole('link', { name: /^Conversas/ }).click();
  // filtro "Agendaram" e etiqueta na lista
  await page.getByRole('button', { name: 'Agendaram' }).click();
  const conv = page.getByRole('listitem').filter({ hasText: /Agendad|Agendou/ }).first();
  await expect(conv).toBeVisible();
  await conv.getByRole('button').click();
  // marcação no meio das mensagens, com link para a agenda
  const marker = page.getByTestId('marca-agendamento').first();
  await expect(marker).toBeVisible();
  await expect(marker.getByRole('link')).toHaveAttribute('href', /\/agenda\?dia=\d{4}-\d{2}-\d{2}/);
  // conversa aberta: nenhuma conversa com mensagem nova sobrando dela
  await expect(page.getByRole('complementary').getByRole('link', { name: /^Conversas/ }).getByTestId('bolinha')).toHaveCount(0);
});
