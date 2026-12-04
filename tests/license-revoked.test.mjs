import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LICENSE_REVOKED_MESSAGE, TERMS_VERSION, sha256DeviceId, warningMessageKind } from '../core/license.mjs';
import { LicenseService } from '../electron/license.mjs';
import { Store } from '../core/store.mjs';
import { Runtime } from '../core/runtime.mjs';
import { loadKnowledge } from '../core/knowledge.mjs';

const HOUR = 60 * 60 * 1000;
const makeToken = claims => {
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(claims)}.test-signature`;
};

async function activated(t, reply) {
  const directory = await mkdtemp(join(tmpdir(), 'license-revoked-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  let now = Date.parse('2026-12-05T12:00:00Z');
  const installId = 'revoked-install';
  const deviceHash = await sha256DeviceId(installId);
  const emailHash = createHash('sha256').update('buyer@example.com', 'utf8').digest('hex');
  const tokenFor = at => makeToken({ email_hash: emailHash, device_hash: deviceHash, exp: Math.floor(at / 1000) + 30 * 86400,
    terms_version: TERMS_VERSION, accepted_at: '2026-12-05T12:00:00Z', iat: Math.floor(at / 1000) });
  const calls = [];
  const store = { installId: () => installId, token: '', getLicense: async () => store.token, setLicense: async value => { store.token = value; } };
  const service = new LicenseService({ store, userData: directory, appVersion: '1.15.6', now: () => now,
    apiUrl: 'http://127.0.0.1:8787', fetchImpl: async (url, options) => {
      calls.push(url);
      if (url.endsWith('/license/activate')) {
        const token = tokenFor(now);
        return new Response(JSON.stringify({ ok: true, code: 'activated', token, expires_at: new Date((Math.floor(now / 1000) + 30 * 86400) * 1000).toISOString() }));
      }
      return reply({ now, tokenFor });
    } });
  const status = await service.activateLicense({ email: 'buyer@example.com', accepted: true, termsVersion: TERMS_VERSION, acceptedAt: '2026-12-05T12:00:00Z' });
  assert.equal(status.activated, true);
  return { service, store, calls, advance: ms => { now += ms; } };
}

test('conferência diária bloqueia o app quando o servidor diz que a licença foi cancelada', async t => {
  const { service, store, calls, advance } = await activated(t, () => new Response(JSON.stringify({ ok: false, code: 'license_revoked' })));
  advance(23 * HOUR);
  assert.equal((await service.status()).activated, true);
  assert.equal(calls.length, 1, 'antes de 24 h não chama o servidor');
  advance(2 * HOUR);
  const status = await service.status();
  assert.equal(calls.at(-1), 'http://127.0.0.1:8787/license/revalidate');
  assert.equal(status.activated, false);
  assert.equal(status.code, 'license_revoked');
  assert.equal(warningMessageKind(status), 'license_revoked');
  assert.equal(store.token, '');
  assert.equal(await service.isRevoked(), true);
});

test('sem internet ou com outra recusa na conferência diária, o app segue liberado e sem aviso novo', async t => {
  let mode = 'offline';
  const { service, advance } = await activated(t, () => {
    if (mode === 'offline') throw new Error('sem rede');
    return new Response(JSON.stringify({ ok: false, code: 'revalidation_failed' }));
  });
  advance(25 * HOUR);
  let status = await service.status();
  assert.equal(status.activated, true);
  assert.equal(warningMessageKind(status), null);
  mode = 'refused';
  advance(2 * HOUR);
  status = await service.status();
  assert.equal(status.activated, true);
  assert.equal(warningMessageKind(status), null);
  assert.equal(await service.isRevoked(), false);
});

test('conferência diária com compra paga renova o token e marca a data da conferência', async t => {
  const { service, store, advance } = await activated(t, ({ now, tokenFor }) => new Response(JSON.stringify({ ok: true, code: 'revalidated', token: tokenFor(now), expires_at: new Date((Math.floor(now / 1000) + 30 * 86400) * 1000).toISOString() })));
  const before = store.token;
  advance(25 * HOUR);
  const status = await service.status();
  assert.equal(status.activated, true);
  assert.notEqual(store.token, before);
});

test('com a licença cancelada o runtime recusa criar e publicar, mas abre o app', async t => {
  const root = await mkdtemp(join(tmpdir(), 'license-gate-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const store = await new Store(join(root, 'lib')).init();
  const runtime = new Runtime({ store, knowledge: loadKnowledge(),
    codex: { status: { account: { connected: false } }, cancel: async () => {}, run: async () => { throw new Error('não deve rodar'); } },
    dialogs: { normalizeFiles: async files => files, render: { fonts: {}, png: async () => Buffer.alloc(0) } } });
  let revoked = true;
  runtime.licenseGate = async () => revoked;
  await assert.rejects(runtime.request('createProject', { topic: 'teste' }), { message: LICENSE_REVOKED_MESSAGE });
  await assert.rejects(runtime.request('publishDue'), { message: LICENSE_REVOKED_MESSAGE });
  assert.ok(await runtime.request('bootstrap'));
  revoked = false;
  await assert.doesNotReject(runtime.request('createProject', { topic: 'teste' }).catch(error => { if (error.message === LICENSE_REVOKED_MESSAGE) throw error; }));
});
