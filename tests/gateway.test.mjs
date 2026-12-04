import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSecretStore } from '../core/secrets-store.mjs';
import { GatewayClient, AiRouter, gatewayBase } from '../core/gateway.mjs';
import { Store } from '../core/store.mjs';
import { Runtime } from '../core/runtime.mjs';
import { loadKnowledge } from '../core/knowledge.mjs';

const KEY = 'sk-or-chave-sintetica-123456';
const encryption = { isEncryptionAvailable: () => true, encryptString: v => Buffer.from([...v].reverse().join('')), decryptString: b => [...b.toString()].reverse().join('') };
// PNG 1x1 válido.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const SCHEMA = { type: 'object', additionalProperties: false, required: ['title'], properties: { title: { type: 'string' } } };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

async function setup(t, reply) {
  const root = await mkdtemp(join(tmpdir(), 'carrossell-gateway-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const secrets = createSecretStore(root, encryption);
  const calls = [];
  const gateway = new GatewayClient({ secrets, fetch: async (url, init = {}) => {
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : init.body;
    calls.push({ url, auth: init.headers?.Authorization, headers: init.headers, body });
    return reply({ url, body, n: calls.length });
  } });
  const codexCalls = [];
  const codex = { status: { account: { connected: true, label: 'ChatGPT · plus' }, models: [] }, opening: null, run: async o => { codexCalls.push(o); return { text: '', images: [PNG], model: 'gpt-chatgpt' }; }, cancel: async () => {}, connect: async () => {}, disconnect: async () => {}, stop() {} };
  return { root, secrets, gateway, calls, codex, codexCalls, router: new AiRouter({ codex, gateway }) };
}

test('URL base aceita OpenRouter, OpenCode e local; recusa http externo e corta /chat/completions', () => {
  assert.equal(gatewayBase('https://openrouter.ai/api/v1/'), 'https://openrouter.ai/api/v1');
  assert.equal(gatewayBase('https://opencode.ai/zen/go/v1/chat/completions'), 'https://opencode.ai/zen/go/v1');
  assert.equal(gatewayBase('http://localhost:4000/v1'), 'http://localhost:4000/v1');
  assert.throws(() => gatewayBase('http://exemplo.com/v1'), /https/);
  assert.throws(() => gatewayBase('https://u:p@exemplo.com/v1'), /sem usuário/);
});

test('ChatGPT continua padrão até ligar o gateway; a chave fica cifrada e fora do estado', async t => {
  const { root, secrets, gateway, router, calls } = await setup(t, () => json({ choices: [{ message: { content: '{"title":"ok"}' } }] }));
  assert.equal(router.status.account.label, 'ChatGPT · plus');
  assert.equal(router.status.gateway.enabled, false);
  await gateway.save({ url: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4.1', key: KEY });
  const file = await readFile(join(root, 'integrations.json'), 'utf8');
  assert.doesNotMatch(file, new RegExp(KEY));
  assert.equal(secrets.getGatewayKey(), KEY);
  const status = router.status;
  assert.equal(status.account.label, 'Gateway próprio · openrouter.ai');
  assert.equal(status.chatgpt.label, 'ChatGPT · plus');
  assert.doesNotMatch(JSON.stringify(status), new RegExp(KEY));
  const out = await router.run({ prompt: 'Escreva', outputSchema: SCHEMA });
  assert.equal(out.text, '{"title":"ok"}');
  assert.equal(calls[0].url, 'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(calls[0].auth, `Bearer ${KEY}`);
  assert.equal(calls[0].body.model, 'openai/gpt-4.1');
  assert.equal(calls[0].body.response_format.type, 'json_schema');
  await gateway.setEnabled(false);
  assert.equal(router.status.account.label, 'ChatGPT · plus');
  await gateway.remove();
  assert.equal(secrets.hasGatewayKey(), false);
});

test('modelo sem json_schema: repete pedindo JSON pelo texto e limpa <think>', async t => {
  const { gateway } = await setup(t, ({ body }) => body.response_format
    ? json({ error: { message: 'response_format not supported' } }, 400)
    : json({ choices: [{ message: { content: '<think>pensando</think>{"title":"ok"}' } }] }));
  await gateway.save({ url: 'https://opencode.ai/zen/go/v1', model: 'glm-5', key: KEY });
  const out = await gateway.run({ prompt: 'Escreva', outputSchema: SCHEMA });
  assert.equal(out.text, '{"title":"ok"}');
});

test('gateway só de texto (plano OpenCode Go): as artes vão para a conta ChatGPT', async t => {
  const { gateway, router, codexCalls, calls } = await setup(t, () => json({ choices: [{ message: { content: '{}' } }] }));
  await gateway.save({ url: 'https://opencode.ai/zen/go/v1', model: 'kimi-k2', key: KEY });
  const out = await router.run({ prompt: 'Gere UMA imagem com image_gen' });
  assert.equal(out.model, 'gpt-chatgpt');
  assert.equal(codexCalls.length, 1);
  assert.equal(calls.length, 0);
});

test('imagem pelo endpoint de imagens e, sem ele (OpenRouter), pelo chat com modalities', async t => {
  const b64 = PNG.toString('base64');
  const { gateway } = await setup(t, ({ url }) => url.endsWith('/images/generations')
    ? json({ error: { message: 'not found' } }, 404)
    : json({ choices: [{ message: { content: '', images: [{ type: 'image_url', image_url: { url: `data:image/png;base64,${b64}` } }] } }] }));
  await gateway.save({ url: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4.1', imageModel: 'google/gemini-2.5-flash-image', key: KEY });
  const out = await gateway.run({ prompt: 'Gere UMA imagem' });
  assert.equal(out.images.length, 1);
  assert.ok(Buffer.from(out.images[0]).equals(PNG));
  assert.equal(out.model, 'google/gemini-2.5-flash-image');
});

test('erros nunca mostram a chave', async t => {
  const { gateway } = await setup(t, ({ n }) => n === 1
    ? json({ error: { message: `invalid request for key ${KEY}` } }, 500)
    : json({ error: { message: 'bad key' } }, 401));
  await gateway.save({ url: 'https://openrouter.ai/api/v1', model: 'm', key: KEY });
  await assert.rejects(gateway.run({ prompt: 'x', outputSchema: SCHEMA }), error => { assert.doesNotMatch(error.message, new RegExp(KEY)); assert.match(error.message, /erro 500/); return true; });
  await assert.rejects(gateway.run({ prompt: 'x', outputSchema: SCHEMA }), /recusou a chave/);
});

test('cancelar interrompe a chamada ao gateway', async t => {
  const { gateway } = await setup(t, () => new Promise(() => {}));
  gateway.fetch = (url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted'))));
  await gateway.save({ url: 'https://openrouter.ai/api/v1', model: 'm', key: KEY });
  const running = gateway.run({ prompt: 'x', outputSchema: SCHEMA });
  await gateway.cancel();
  await assert.rejects(running, /cancelada/);
});

test('runtime salva, testa e desliga o gateway sem devolver a chave', async t => {
  const { root, router } = await setup(t, () => json({ choices: [{ message: { content: '{"ok":true}' } }] }));
  const store = await new Store(join(root, 'lib')).init();
  const runtime = new Runtime({ store, knowledge: loadKnowledge(), codex: router });
  const saved = await runtime.request('saveGateway', { url: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4.1', key: KEY });
  assert.equal(saved.gateway.enabled, true);
  assert.doesNotMatch(JSON.stringify(saved), new RegExp(KEY));
  assert.deepEqual(await runtime.request('testGateway', {}), { ok: true, model: 'openai/gpt-4.1' });
  const off = await runtime.request('useGateway', { enabled: false });
  assert.equal(off.gateway.enabled, false);
  assert.equal(off.account.label, 'ChatGPT · plus');
});

test('OpenCode: cada pedido leva x-opencode-session e o nome do app no User-Agent', async t => {
  const { gateway, calls } = await setup(t, () => json({ choices: [{ message: { content: '{"title":"ok"}' } }] }));
  await gateway.save({ url: 'https://opencode.ai/inference/go/openai/v1', model: 'deepseek-v4.1-flash', key: KEY });
  await gateway.run({ prompt: 'Escreva', outputSchema: SCHEMA });
  await gateway.run({ prompt: 'Escreva', outputSchema: SCHEMA });
  assert.equal(calls[0].url, 'https://opencode.ai/inference/go/openai/v1/chat/completions');
  assert.match(calls[0].headers['x-opencode-session'], /^ses_[0-9a-f]{32}$/);
  assert.equal(calls[0].headers['User-Agent'], 'Carrossell');
  assert.notEqual(calls[0].headers['x-opencode-session'], calls[1].headers['x-opencode-session']);
});
