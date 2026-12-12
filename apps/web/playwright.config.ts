import { defineConfig, devices } from '@playwright/test';

/**
 * Testes de ponta a ponta do painel. Requer a API rodando (com seed) e o painel servido em BASE_URL.
 *   npm run build && npx vite preview --port 4173   (o preview repassa /api para a API)
 *   BASE_URL=http://localhost:4173 npx playwright test
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: process.env.BASE_URL ?? 'http://localhost:4173',
    locale: 'pt-BR',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // localmente dá para usar o Chrome instalado: PW_CHANNEL=chrome
    channel: process.env.PW_CHANNEL || undefined,
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], channel: process.env.PW_CHANNEL || undefined }, testIgnore: /celular/ },
    { name: 'celular', use: { ...devices['Pixel 7'], channel: process.env.PW_CHANNEL || undefined }, testMatch: /celular/ },
  ],
});
