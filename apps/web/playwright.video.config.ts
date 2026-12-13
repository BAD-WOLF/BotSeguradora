import { defineConfig } from '@playwright/test';

/**
 * Grava o vídeo tutorial do "Como usar" (public/como-usar/tutorial.mp4, .vtt e .jpg) usando o painel de verdade.
 * Precisa do ffmpeg instalado, da API num banco recém-criado com seed e do painel servido em BASE_URL:
 *   npm run seed
 *   BASE_URL=http://localhost:4173 npm run video -w @sempraberto/web
 */
export default defineConfig({
  testDir: './video',
  timeout: 600_000,
  workers: 1,
  use: {
    baseURL: process.env.BASE_URL ?? 'http://localhost:4173',
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    // 720 px de painel + 80 px de faixa de legenda embaixo
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
    colorScheme: 'light',
    channel: process.env.PW_CHANNEL || undefined,
    // campos de data e hora no formato brasileiro (13/12/2026, 09:00)
    launchOptions: { args: ['--lang=pt-BR'], env: { ...process.env, LANG: 'pt_BR.UTF-8', LANGUAGE: 'pt_BR' } },
  },
});
