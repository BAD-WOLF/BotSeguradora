// Confere se um node_modules serve para este projeto, sem precisar reinstalar.
//   node infra/dev/check-modules.mjs <pasta>   versões instaladas = versões do package-lock.json
//   node infra/dev/check-modules.mjs --nativo  os binários nativos carregam neste sistema (Linux do container)
// Sai com 0 se serve e 1 (com o motivo) se não serve.
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const arg = process.argv[2];
const root = resolve(import.meta.dirname, '../..');
const fail = (why) => {
  console.error(`[deps] ${why}`);
  process.exit(1);
};

if (arg === '--nativo') {
  const require = createRequire(join(root, 'package.json'));
  const has = (p) => existsSync(join(root, 'node_modules', p, 'package.json'));
  const checks = {
    esbuild: () => require('esbuild').transformSync('let a = 1'),
    sharp: () => require('sharp'),
    lightningcss: () => require('lightningcss').transform({ filename: 'a.css', code: Buffer.from('a{color:red}') }),
    '@tailwindcss/oxide': () => require('@tailwindcss/oxide'),
    rolldown: () => require('rolldown/experimental'),
  };
  for (const [name, check] of Object.entries(checks)) {
    if (!has(name)) continue;
    try {
      check();
    } catch (e) {
      fail(`o pacote nativo ${name} não carrega neste sistema (${String(e.message).split('\n')[0]})`);
    }
  }
  process.exit(0);
}

const dir = resolve(arg ?? join(root, 'node_modules'));
const hiddenFile = join(dir, '.package-lock.json');
if (!existsSync(hiddenFile)) fail(`${dir} não foi instalado pelo npm (falta .package-lock.json)`);
const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')).packages;
const installed = JSON.parse(readFileSync(hiddenFile, 'utf8')).packages ?? {};
let missing = 0;
let example = '';
for (const [key, meta] of Object.entries(lock)) {
  // só o node_modules da raiz; pacotes opcionais de outros sistemas (ex.: binário do macOS) podem faltar
  if (!key.startsWith('node_modules/') || meta.optional) continue;
  const got = installed[key];
  const ok = meta.link ? got?.link && got.resolved === meta.resolved : got?.version === meta.version;
  if (!ok) {
    missing++;
    example ||= `${key.slice(13)} ${meta.version ?? meta.resolved} (instalado: ${got?.version ?? 'nenhum'})`;
  }
}
if (missing) fail(`${missing} pacote(s) diferentes do package-lock.json, ex.: ${example}`);
