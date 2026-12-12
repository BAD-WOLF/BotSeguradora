import { readFileSync, writeFileSync } from 'node:fs';
import { test } from '@playwright/test';
import sharp from 'sharp';

const PUB = new URL('../public/', import.meta.url).pathname;

/** Imagem de prévia de links (Open Graph, 1200x630) e ícones do site a partir do logo SVG. */
test('gera og.png e ícones', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 630 });
  await page.goto(new URL('./og.html', import.meta.url).href);
  await page.waitForTimeout(300);
  const png = await page.screenshot({ type: 'png' });
  // PNG otimizado: WhatsApp só mostra prévia de imagens pequenas (< ~300 KB)
  await sharp(png).resize(1200, 630).png({ compressionLevel: 9, palette: true, quality: 90 }).toFile(`${PUB}og.png`);

  const svg = readFileSync(`${PUB}favicon.svg`);
  await sharp(svg, { density: 512 }).resize(180, 180).flatten({ background: '#ffffff' }).extend({ top: 0, bottom: 0, left: 0, right: 0 }).png().toFile(`${PUB}apple-touch-icon.png`);
  await sharp(svg, { density: 512 }).resize(192, 192).png().toFile(`${PUB}icon-192.png`);
  await sharp(svg, { density: 512 }).resize(512, 512).png().toFile(`${PUB}icon-512.png`);
  writeFileSync(
    `${PUB}site.webmanifest`,
    JSON.stringify(
      {
        name: 'Sempraberto',
        short_name: 'Sempraberto',
        description: 'Seu WhatsApp atendendo sozinho, a qualquer hora.',
        start_url: '/',
        display: 'standalone',
        background_color: '#fafafa',
        theme_color: '#0f4c52',
        lang: 'pt-BR',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
        ],
      },
      null,
      2,
    ) + '\n',
  );
});
