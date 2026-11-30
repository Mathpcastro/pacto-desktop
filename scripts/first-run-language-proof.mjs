import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron, expect } from '@playwright/test';
import { createServer } from 'vite';

// Prova no Electron: instalação nova com o sistema em espanhol abre a tela e o carrossel em espanhol;
// sistema em português abre como sempre; biblioteca já existente não muda mesmo com o sistema em espanhol.
// No Linux o idioma do sistema vem de LANGUAGE/LANG.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ok = (name) => console.log('✔', name);
const folders = [];

async function open(userData, lang) {
  const vite = await createServer({ root, logLevel: 'error', server: { host: '127.0.0.1', port: 0 } });
  await vite.listen();
  const dev = `http://127.0.0.1:${vite.httpServer.address().port}`;
  const env = { ...process.env, PACTO_USER_DATA: userData, PACTO_AUTOPILOT_NO_TASKS: '1', PACTO_DEV_URL: dev, LANG: `${lang}.UTF-8`, LANGUAGE: lang, LC_ALL: `${lang}.UTF-8` };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await _electron.launch({ args: ['.'], cwd: root, env });
  const page = await app.firstWindow();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.waitForFunction(() => window.pacto);
  const close = async () => {
    const proc = app.process();
    await Promise.race([app.close().catch(() => {}), new Promise((done) => setTimeout(done, 8000))]);
    if (proc.exitCode === null) proc.kill();
    await vite.close();
  };
  return { app, page, errors, close };
}

async function check(userData, lang, expected) {
  const run = await open(userData, lang);
  try {
    const { page } = run;
    const state = await page.evaluate(() => window.pacto.request('bootstrap'));
    assert.equal(state.settings.language, expected.language);
    // Primeira tela de uma instalação nova: o pedido de licença, já no idioma certo.
    await expect(page.getByRole('heading', { name: expected.license, exact: true })).toBeVisible({ timeout: 30000 });
    await expect(page.locator('html')).toHaveAttribute('lang', expected.language);
    const project = await page.evaluate(() => window.pacto.request('createProject', { title: '', brief: 'agenda online para clínicas' }));
    assert.equal(project.language, expected.content);
    assert.equal(project.title, expected.title);
    assert.deepEqual(run.errors, []);
  } finally { await run.close(); }
}

try {
  const fresh = async () => { const dir = await mkdtemp(join(tmpdir(), 'carrossell-first-run-')); folders.push(dir); return dir; };
  await check(await fresh(), 'es_MX', { language: 'es', license: 'Activa tu licencia', content: 'es', title: 'Nuevo carrusel' });
  ok('instalação nova com sistema es_MX: tela e carrossel em espanhol');
  const pt = await fresh();
  await check(pt, 'pt_BR', { language: 'pt-BR', license: 'Ative sua licença', content: 'pt-BR', title: 'Novo carrossel' });
  ok('instalação nova com sistema pt_BR: tudo em português, como antes');
  await check(pt, 'es_MX', { language: 'pt-BR', license: 'Ative sua licença', content: 'pt-BR', title: 'Novo carrossel' });
  ok('quem já usa em português continua em português mesmo com o sistema em espanhol');
  await check(await fresh(), 'en_US', { language: 'pt-BR', license: 'Ative sua licença', content: 'pt-BR', title: 'Novo carrossel' });
  ok('sistema em outro idioma: padrão em português, como antes');
} finally {
  for (const dir of folders) await rm(dir, { recursive: true, force: true }).catch(() => {});
}
