import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

/**
 * Os mesmos cabeçalhos de segurança do nginx de produção (security-headers.conf), no "vite preview":
 * os testes do painel rodam com a mesma CSP e quebram se algo dela impedir o painel de funcionar.
 */
const securityHeaders = Object.fromEntries(
  [...readFileSync(new URL('./security-headers.conf', import.meta.url), 'utf8').matchAll(/^add_header\s+(\S+)\s+"([^"]*)"/gm)]
    .filter((m) => m[1] !== 'Strict-Transport-Security')
    .map((m) => [m[1]!, m[2]!]),
);

export default defineConfig({
  plugins: [react(), tailwindcss()],
  preview: { headers: securityHeaders },
  server: {
    port: 5173,
    // no make dev com o repositório no disco do Windows (/mnt/c), o Docker não recebe aviso de arquivo alterado
    watch: process.env.VITE_USE_POLLING === 'true' ? { usePolling: true, interval: 300 } : undefined,
    proxy: {
      '/api': { target: process.env.VITE_API_PROXY ?? 'http://localhost:3000', changeOrigin: true, ws: true },
    },
  },
});
