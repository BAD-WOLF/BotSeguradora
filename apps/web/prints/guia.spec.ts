import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import sharp from 'sharp';

// Rode num banco recém-criado com seed (o cadastro de exemplo usa barbeariadoze@gmail.com).

const OUT = new URL('../public/como-usar/', import.meta.url).pathname;
const FIX = (f: string) => new URL(`../e2e/fixtures/${f}`, import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

async function shot(page: Page, name: string) {
  await page.waitForTimeout(500);
  const png = await page.screenshot();
  await sharp(png).webp({ quality: 80 }).toFile(`${OUT}${name}.webp`);
}

test('gera os prints do guia', async ({ page, request }) => {
  // 1. cadastro (visitante)
  await page.goto('/register');
  await page.getByLabel('Nome da empresa').fill('Barbearia do Zé');
  await page.getByLabel('Seu nome').fill('José Silva');
  await page.getByLabel('E-mail').fill('barbeariadoze@gmail.com');
  await page.getByLabel(/Senha/).fill('minhasenha123');
  await shot(page, '01-cadastro');

  // 1b. confirmar e-mail (conta nova de verdade)
  await page.getByRole('button', { name: /Começar teste grátis/ }).click();
  await expect(page.getByRole('heading', { name: /Confirme o seu e-mail/ })).toBeVisible();
  await shot(page, '01b-confirmar-email');
  await page.getByRole('button', { name: /Sair e criar a conta de novo/ }).click();

  // login do demo
  await page.goto('/login');
  await page.getByLabel('E-mail').fill('admin@vagalu.local');
  await page.getByLabel('Senha').fill('admin12345');
  await page.getByRole('button', { name: 'Entrar' }).click();
  // primeiro acesso: o painel leva para o guia; conclui para seguir
  const home = page.getByRole('heading', { name: /Olá/ });
  const guide = page.getByRole('button', { name: /Entendi, vamos começar/ });
  await expect(home.or(guide)).toBeVisible();
  if (await guide.isVisible()) await guide.click();
  await expect(home).toBeVisible();

  // token para preparar dados pela API
  const token = await page.evaluate(async () => (await (await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })).json()).accessToken as string);
  await page.reload();
  const H = { authorization: `Bearer ${token}` };
  const up = async (f: string) => (await (await request.post('/api/media', { headers: H, multipart: { file: { name: f, mimeType: 'image/jpeg', buffer: (await import('node:fs')).readFileSync(FIX(f)) } } })).json()).ref as string;
  const [corte, barba, fachada] = [await up('corte.jpg'), await up('barba.jpg'), await up('fachada.jpg')];
  const services = await (await request.get('/api/services', { headers: H })).json();
  await request.patch(`/api/services/${services[0].id}`, { headers: H, data: { image: corte } });
  await request.patch(`/api/services/${services[1].id}`, { headers: H, data: { image: barba } });
  // fotos no robô
  const flows = await (await request.get('/api/flows', { headers: H })).json();
  const flow = await (await request.get(`/api/flows/${flows[0].id}`, { headers: H })).json();
  const src = JSON.parse(flow.source);
  src.menu.image = fachada;
  src.menu.options[0].image = corte;
  await request.put(`/api/flows/${flow.id}`, { headers: H, data: { name: flow.name, source: JSON.stringify(src), format: 'builder' } });
  // alguns agendamentos para a agenda não ficar vazia
  const names = ['Rafael Souza', 'Marcos Lima', 'Bruno Alves', 'Diego Rocha'];
  const dates = await (await request.get(`/api/availability/dates?serviceId=${services[0].id}&days=5`, { headers: H })).json();
  for (const [i, d] of dates.slice(0, 3).entries()) {
    const slots = await (await request.get(`/api/availability/slots?serviceId=${services[0].id}&date=${d.date}`, { headers: H })).json();
    for (const s of [slots[1], slots[4]].filter(Boolean)) {
      await request.post('/api/appointments', { headers: H, data: { serviceId: services[(i % 3)].id, resourceId: s.resourceId, start: s.start, customerName: names[(i * 2 + (s === slots[1] ? 0 : 1)) % names.length] } });
    }
  }

  // 2. início com primeiros passos
  await page.goto('/');
  await expect(page.getByText('Primeiros passos')).toBeVisible();
  await shot(page, '02-primeiros-passos');

  // 3. serviço
  await page.getByRole('link', { name: 'Serviços e equipe', exact: true }).click();
  await page.getByRole('button', { name: '+ Serviço' }).click();
  await page.getByLabel('Nome', { exact: true }).fill('Corte degradê');
  await page.getByLabel('Preço (R$)').fill('45,00');
  await shot(page, '03-servicos');
  await page.keyboard.press('Escape');
  await page.goto('/catalog');

  // 4. equipe e horários
  await page.getByRole('button', { name: 'Editar' }).nth(services.length).click();
  await expect(page.getByText('Expediente')).toBeVisible();
  await shot(page, '04-equipe');

  // 5. robô
  await page.goto('/flows');
  await expect(page.getByText('2. Menu de opções')).toBeVisible();
  await page.waitForTimeout(800);
  await shot(page, '05-robo');

  // 6. nova opção
  await page.getByRole('button', { name: /Adicionar opção/ }).click();
  await expect(page.getByText('O que acontece quando o cliente escolher esta opção?')).toBeVisible();
  await shot(page, '06-nova-opcao');
  await page.getByRole('button', { name: 'Fechar' }).click();

  // 7. fotos
  await page.getByRole('button', { name: /Adicionar foto|Trocar foto/ }).nth(2).click();
  await expect(page.getByText('Escolher foto')).toBeVisible();
  await shot(page, '07-fotos');
  await page.getByRole('button', { name: 'Fechar' }).click();

  // 8. testar
  await page.getByRole('button', { name: 'Testar conversa' }).click();
  await page.getByRole('button', { name: 'Oi', exact: true }).click();
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: '1', exact: true }).click();
  await page.waitForTimeout(1500);
  await shot(page, '08-testar');

  // 9. WhatsApp
  await page.goto('/connections');
  await page.getByRole('button', { name: 'Conectar' }).first().click();
  await expect(page.getByText(/Conectar “/)).toBeVisible();
  await shot(page, '09-whatsapp');

  // 10. conversas
  await page.goto('/inbox');
  await page.getByRole('button', { name: /Carlos/ }).first().click();
  await page.waitForTimeout(1000);
  await shot(page, '10-conversas');

  // 11. agenda
  await page.goto('/agenda');
  await page.waitForTimeout(1000);
  await shot(page, '11-agenda');

  // 12. configurações
  await page.goto('/settings');
  await expect(page.getByText('Lembrete automático no WhatsApp')).toBeVisible();
  await shot(page, '12-configuracoes');
});
