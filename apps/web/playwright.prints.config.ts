import { defineConfig } from '@playwright/test';

/**
 * Gera os prints do guia "Como usar" (public/como-usar/*.webp) a partir do painel de verdade.
 * Precisa da API com o seed aplicado e do painel servido em BASE_URL:
 *   npm run seed && (cd apps/api && npx tsx scripts/simulate-inbound.ts)
 *   BASE_URL=http://localhost:4173 npm run prints -w @sempraberto/web
 */
export default defineConfig({
  testDir: './prints',
  timeout: 180_000,
  workers: 1,
  use: {
    baseURL: process.env.BASE_URL ?? 'http://localhost:4173',
    locale: 'pt-BR',
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1.25,
    colorScheme: 'light',
    channel: process.env.PW_CHANNEL || undefined,
  },
});
