// Backups that move between Cloudflare and Backblaze. The server and its database are real; Backblaze is a stand-in that
// keeps old versions of a file, as the real one does, so a file that is only hidden counts as still there.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startServer, Phone, frame } from './harness.js';

const MB = 1024 * 1024;
const files = (dir) => fs.readdirSync(dir, { recursive: true }).map((f) => path.join(dir, f)).filter((f) => f.endsWith('.sqlite') && !f.includes('metadata'));

async function fakeB2() {
  const b = { kept: new Map(), down: false, spoil: false, onPut: null, calls: 0 }; // "name version" -> bytes
  const srv = http.createServer(async (req, res) => {
    const parts = [];
    for await (const c of req) parts.push(c);
    const u = new URL(req.url, 'http://x');
    const name = u.pathname.split('/').at(-1);
    b.calls++;
    if (b.down) { res.writeHead(503); return res.end(); }
    if (!/^AWS4-HMAC-SHA256 Credential=id\/\d+\/us-west-004\/s3\/aws4_request/.test(req.headers.authorization ?? '') || !u.pathname.startsWith('/buzz-test/')) { res.writeHead(403); return res.end(); }
    const newest = () => [...b.kept.keys()].filter((k) => k.startsWith(name + ' ')).at(-1);
    if (req.method === 'PUT') {
      const key = `${name} ${crypto.randomUUID()}`;
      const body = Buffer.concat(parts);
      if (b.spoil) body[0] ^= 1;
      b.kept.set(key, body);
      await b.onPut?.();
      res.writeHead(200, { 'x-amz-version-id': key.split(' ')[1] });
      return res.end();
    }
    const key = u.searchParams.get('versionId') ? `${name} ${u.searchParams.get('versionId')}` : newest();
    if (req.method === 'DELETE') {
      if (!u.searchParams.get('versionId')) { res.writeHead(204); return res.end(); } // only hides it
      b.kept.delete(key);
      res.writeHead(204);
      return res.end();
    }
    if (!b.kept.has(key)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'x-amz-version-id': key.split(' ')[1], 'content-length': b.kept.get(key).length });
    res.end(req.method === 'HEAD' ? undefined : b.kept.get(key));
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return Object.assign(b, { vars: { B2_ENDPOINT: `http://127.0.0.1:${srv.address().port}`, B2_REGION: 'us-west-004', B2_BUCKET: 'buzz-test', B2_KEY_ID: 'id', B2_KEY: 'secret' }, close: () => srv.close() });
}

/** Google's token page and Drive: an upload in two steps, files known by id, and the same name allowed twice. */
async function fakeDrive() {
  const g = { kept: new Map(), token: 'first', tokens: 0, revoked: false, cut: false, full: false };
  const srv = http.createServer(async (req, res) => {
    const parts = [];
    for await (const c of req) parts.push(c);
    const body = Buffer.concat(parts), u = new URL(req.url, 'http://x');
    const json = (status, o) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (u.pathname === '/token') {
      const q = new URLSearchParams(body.toString());
      if (q.get('grant_type') === 'authorization_code') {
        const good = q.get('code') === 'yes' && crypto.createHash('sha256').update(q.get('code_verifier')).digest('base64url') === g.challenge;
        return good ? json(200, { access_token: g.token, refresh_token: 'refresh', expires_in: 3600 }) : json(400, { error: 'invalid_grant' });
      }
      if (g.revoked || q.get('refresh_token') !== 'refresh' || q.get('client_id') !== 'cid' || q.get('client_secret') !== 'csecret') return json(400, { error: 'invalid_grant' });
      g.tokens++;
      return json(200, { access_token: g.token, expires_in: 3600 });
    }
    if (req.headers.authorization !== `Bearer ${g.token}`) return json(401, { error: { code: 401 } });
    if (req.method === 'POST' && u.pathname === '/upload/drive/v3/files' && u.searchParams.get('uploadType') === 'resumable') {
      if (g.full) return json(403, { error: { code: 403, errors: [{ reason: 'storageQuotaExceeded' }] } });
      res.writeHead(200, { location: `http://127.0.0.1:${srv.address().port}/put/${JSON.parse(body).name}` });
      return res.end();
    }
    if (req.method === 'PUT' && u.pathname.startsWith('/put/')) {
      const id = crypto.randomUUID();
      g.kept.set(id, { name: u.pathname.slice(5), body });
      if (g.cut) return req.socket.destroy(); // it arrived, but the answer never does
      return json(200, { id });
    }
    if (req.method === 'GET' && u.pathname === '/drive/v3/files') {
      const name = /^name = '([0-9a-f]{32})'/.exec(u.searchParams.get('q'))[1];
      return json(200, { files: [...g.kept].filter(([, f]) => f.name === name).map(([id]) => ({ id })) });
    }
    const id = u.pathname.split('/').at(-1);
    if (!g.kept.has(id)) return json(404, { error: { code: 404 } });
    if (req.method === 'DELETE') { g.kept.delete(id); res.writeHead(204); return res.end(); }
    res.writeHead(200);
    res.end(g.kept.get(id).body);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  return Object.assign(g, { vars: { DRIVE_API: base, DRIVE_TOKEN_URL: `${base}/token`, DRIVE_CLIENT_ID: 'cid', DRIVE_CLIENT_SECRET: 'csecret', DRIVE_REFRESH: 'refresh' }, close: () => srv.close() });
}

const world = async (t, more = {}) => {
  const b2 = await fakeB2();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-cloud-'));
  const w = { b2, dir, on: async (vars = b2.vars) => { w.server = await startServer({ dir, vars: { ADMIN: 'boss', MAX_ACCOUNTS_PER_IP_PER_DAY: '1000', ...vars, ...more } }); return w; } };
  await w.on();
  t.after(async () => { await w.server.stop(); b2.close(); });
  w.boss = await new Phone(w.server).register('boss');
  return w;
};
const admin = async (p, o) => { p.send({ t: 'admin_storage', ...o }); return p.next(['admin_storage', 'admin_backups', 'error'], undefined, 15000); };
const save = async (p, bytes) => {
  const size = 200_000, n = Math.ceil(bytes.length / size);
  for (let i = 0; i < n; i++) p.frame(3, { i, n }, bytes.subarray(i * size, (i + 1) * size));
  return p.next('backup_saved');
};
const load = async (p) => {
  p.send({ t: 'restore' });
  const got = [];
  for (;;) {
    const m = await p.next(['part', 'error'], undefined, 15000);
    if (m.t === 'error') return m.code;
    got[m.i] = m.payload;
    if (got.filter(Boolean).length === m.n) return Buffer.concat(got);
  }
};
const layer = (v, id) => v.layers.find((l) => l.id === id);
/** Opens the server's own database while it is off. */
const edit = (w, f) => { for (const file of files(w.dir)) { const d = new DatabaseSync(file); try { if (d.prepare("SELECT 1 FROM sqlite_master WHERE name = 'backups'").get()) f(d); } finally { d.close(); } } };

test('a backup moves to Backblaze, opens from there, and there is only ever one', async (t) => {
  const w = await world(t);
  const a = await new Phone(w.server).register('mona');
  const one = crypto.randomBytes(1_300_001), two = crypto.randomBytes(500_000);
  await save(a, one);
  let v = await admin(w.boss, { do: 'show' });
  assert.deepEqual([layer(v, 1).used, layer(v, 1).count, layer(v, 2).used, layer(v, 2).ready, layer(v, 3).ready], [one.length, 1, 0, true, false]);

  v = await admin(w.boss, { do: 'move', from: 1, to: 2 });
  assert.deepEqual([layer(v, 1).used, layer(v, 1).count, layer(v, 2).used, layer(v, 2).count, w.b2.kept.size], [0, 0, one.length, 1, 1]);
  assert.ok(![...w.b2.kept.keys()][0].includes('mona'));
  assert.deepEqual(await load(a), one);

  await save(a, two); // a new one always starts in Cloudflare, and the old one goes
  v = await admin(w.boss, { do: 'show' });
  assert.deepEqual([layer(v, 1).used, layer(v, 2).count, w.b2.kept.size], [two.length, 0, 0]);
  assert.deepEqual(await load(a), two);

  await admin(w.boss, { do: 'move', from: 1, to: 2 });
  v = await admin(w.boss, { do: 'move', from: 2, to: 1 }); // and back up again
  assert.deepEqual([layer(v, 1).used, layer(v, 2).count, w.b2.kept.size], [two.length, 0, 0]);
  assert.deepEqual(await load(a), two);

  await admin(w.boss, { do: 'move', from: 1, to: 2 });
  a.send({ t: 'delete_account', username: 'mona' });
  await a.next('deleted');
  v = await admin(w.boss, { do: 'show' });
  assert.deepEqual([layer(v, 2).count, w.b2.kept.size], [0, 0]);
});

test('when Backblaze is away or damages a file, nothing is lost and the admin sees why', async (t) => {
  const w = await world(t);
  const a = await new Phone(w.server).register('karim');
  const data = crypto.randomBytes(700_000);
  await save(a, data);
  w.b2.down = true;
  let v = await admin(w.boss, { do: 'move', from: 1, to: 2 });
  assert.deepEqual([layer(v, 1).count, layer(v, 2).count, v.moves[0].error], [1, 0, 'away']);
  assert.deepEqual(await load(a), data);
  w.b2.down = false;
  w.b2.spoil = true;
  v = await admin(w.boss, { do: 'move', from: 1, to: 2 });
  assert.deepEqual([layer(v, 1).count, v.moves[0].error, w.b2.kept.size], [1, 'damaged', 0]);
  w.b2.spoil = false;
  v = await admin(w.boss, { do: 'move', from: 1, to: 2 });
  assert.equal(layer(v, 2).count, 1);

  w.b2.down = true; // restoring now must not look like "no backup": the phone is cut off and tries again by itself
  a.send({ t: 'restore' });
  assert.equal(await a.cutOff(12000), true);
  assert.equal(await a.nothing('error', 10), true);
  w.b2.down = false;
  const again = new Phone(w.server, a.key);
  await again.login();
  assert.deepEqual(await load(again), data);

  w.b2.down = true; // a new backup while the old copy cannot be deleted: the old one is remembered and goes later
  await save(again, crypto.randomBytes(1000));
  v = await admin(w.boss, { do: 'show' });
  assert.deepEqual([layer(v, 1).used, layer(v, 2).count, w.b2.kept.size, v.leftovers], [1000, 0, 1, 1]);
  w.b2.down = false;
  v = await admin(w.boss, { do: 'show' });
  assert.deepEqual([w.b2.kept.size, v.leftovers], [0, 0]);
});

test('a backup that changes while it is moving wins over the moved copy', async (t) => {
  const w = await world(t);
  const a = await new Phone(w.server).register('salma');
  const newer = crypto.randomBytes(300_000);
  await save(a, crypto.randomBytes(300_000));
  w.b2.onPut = async () => { w.b2.onPut = null; await save(a, newer); };
  const v = await admin(w.boss, { do: 'move', from: 1, to: 2 });
  assert.deepEqual([layer(v, 1).used, layer(v, 2).count, w.b2.kept.size], [300_000, 0, 0]);
  assert.deepEqual(await load(a), newer);
});

test('a full layer and old backups move by themselves, by the rules the admin set', async (t) => {
  const w = await world(t);
  const people = [];
  for (const n of ['p_one', 'p_two', 'p_three']) { const p = await new Phone(w.server).register(n); await save(p, crypto.randomBytes(400_000)); people.push(p); }
  let v = await admin(w.boss, { do: 'rules', rules: { auto: false, share: 50, days: 7, limits: { 1: 2 * MB } } });
  assert.equal(layer(v, 2).count, 0); // switched off
  v = await admin(w.boss, { do: 'rules', rules: { auto: true, share: 50, days: 7, limits: { 1: 2 * MB } } }); // 1.2 MB is over half of 2 MB
  assert.deepEqual([layer(v, 1).count, layer(v, 2).count], [2, 1]);
  assert.equal((await admin(w.boss, { do: 'list', layer: 2 })).list[0].username, 'p_one'); // the one unchanged for longest

  await w.server.stop();
  edit(w, (d) => d.exec("UPDATE stored SET changed = changed - 8 * 86400000, moved = moved - 8 * 86400000 WHERE account = (SELECT id FROM accounts WHERE username = 'p_two')"));
  await w.on();
  const boss = new Phone(w.server, w.boss.key);
  await boss.login();
  v = await admin(boss, { do: 'rules', rules: { auto: true, share: 90, days: 7, limits: { 1: 2 * MB } } });
  assert.deepEqual([layer(v, 1).count, layer(v, 2).count], [1, 2]);

  v = await admin(boss, { do: 'pause', layer: 2, on: false });
  assert.equal(layer(v, 2).on, false);
  assert.equal((await admin(boss, { do: 'move', from: 1, to: 2 })).code, 'layer_off');
  for (const rules of [{ share: 0 }, { share: 101 }, { days: 0 }, { days: 'x' }, { limits: { 1: -5 } }, { limits: { 9: MB } }]) assert.equal((await admin(boss, { do: 'rules', rules: { auto: true, share: 80, days: 7, limits: {}, ...rules } })).code, 'bad_request', JSON.stringify(rules));
});

test('a database from before the layers keeps every backup', async (t) => {
  const w = await world(t);
  const a = await new Phone(w.server).register('oldie');
  const data = crypto.randomBytes(450_000);
  await save(a, data);
  await w.server.stop();
  edit(w, (d) => d.exec('DROP TABLE stored; DROP TABLE leftovers; DROP TABLE storage_rules; DROP TABLE storage_moves'));
  await w.on();
  const again = new Phone(w.server, a.key), boss = new Phone(w.server, w.boss.key);
  await again.login(); await boss.login();
  const v = await admin(boss, { do: 'show' });
  assert.deepEqual([layer(v, 1).count, layer(v, 1).used, layer(v, 2).count], [1, data.length, 0]); // not old at once: its week starts now
  assert.deepEqual(await load(again), data);
});

test('only the admin can see or change any of it, and without keys nothing moves', async (t) => {
  const w = await world(t, { B2_KEY: '' });
  const a = await new Phone(w.server).register('sneaky');
  await save(a, crypto.randomBytes(1000));
  for (const o of [{ do: 'show' }, { do: 'list', layer: 1 }, { do: 'move', from: 1, to: 2 }, { do: 'rules', rules: {} }, { do: 'pause', layer: 2, on: false }]) assert.equal((await admin(a, o)).code, 'not_admin');
  const v = await admin(w.boss, { do: 'show' });
  assert.equal(layer(v, 2).ready, false);
  assert.ok(!JSON.stringify(v).includes('secret'));
  assert.equal((await admin(w.boss, { do: 'move', from: 1, to: 2 })).code, 'layer_off');
  for (const o of [{ do: 'move', from: 1, to: 1 }, { do: 'move', from: 7, to: 2 }, { do: 'zap' }, { do: 'list', layer: 'x' }]) assert.equal((await admin(w.boss, o)).code, 'bad_request', JSON.stringify(o));
  assert.equal(w.b2.calls, 0);
});

test('the last place stops at 90 %, the admin is told once, and the places before it go on', async (t) => {
  const w = await world(t);
  const rules = (o = {}) => admin(w.boss, { do: 'rules', rules: { auto: true, share: 50, days: 7, stop: 90, limits: { 1: 2 * MB, 2: MB }, ...o } });
  const people = [];
  const add = async (n) => { const p = await new Phone(w.server).register(n); await save(p, crypto.randomBytes(480_000)); people.push(p); };
  for (const n of ['l_one', 'l_two', 'l_three']) await add(n);
  let v = await rules(); // 1.44 MB is over half of 2 MB: one moves
  assert.deepEqual([layer(v, 2).count, v.warnings], [1, []]);
  await add('l_four');
  v = await rules(); // the next one takes Backblaze from 46 % to 92 %
  assert.deepEqual([layer(v, 1).count, layer(v, 2).count, v.warnings], [2, 2, [2]]);
  const told = await w.boss.next('admin_warning');
  assert.deepEqual([told.layer, told.name, told.percent], [2, 'Backblaze', 92]);

  await add('l_five');
  v = await rules(); // nothing goes in any more, and nothing is lost
  assert.deepEqual([layer(v, 1).count, layer(v, 2).count, v.warnings, v.moves[0].error], [3, 2, [2], 'full']);
  assert.ok(await w.boss.nothing('admin_warning'), 'told only once');
  await add('l_six'); // now Cloudflare fills behind it: 1.92 of 2 MB
  v = await rules();
  assert.deepEqual(v.warnings, [1, 2]);
  assert.equal((await w.boss.next('admin_warning')).layer, 1);
  for (const p of people) assert.equal((await load(p)).length, 480_000);

  v = await rules({ limits: { 1: 20 * MB, 2: 20 * MB } }); // room again: the warnings go, and a later crossing warns again
  assert.deepEqual(v.warnings, []);
  v = await rules({ limits: { 1: 20 * MB, 2: MB } });
  assert.deepEqual(v.warnings, [2]);
  assert.equal((await w.boss.next('admin_warning')).layer, 2);
  for (const stop of [0, 100, 'x']) assert.equal((await rules({ stop })).code, 'bad_request');
});

test('an admin who was away hears the warning at the next connection', async (t) => {
  const w = await world(t);
  const a = await new Phone(w.server).register('filler');
  await admin(w.boss, { do: 'rules', rules: { auto: false, share: 80, days: 7, stop: 90, limits: { 1: MB } } });
  await w.boss.close();
  await save(a, crypto.randomBytes(1_000_000));
  const boss = new Phone(w.server, w.boss.key);
  await boss.login();
  assert.equal((await boss.next('admin_warning')).layer, 1);
  await boss.close();
  const later = new Phone(w.server, w.boss.key);
  await later.login();
  assert.ok(await later.nothing('admin_warning'));
  assert.ok(await a.nothing('admin_warning', 10), 'nobody else hears it');
});

test('an unfinished new backup never touches the old one, wherever that is', async (t) => {
  const w = await world(t);
  const a = await new Phone(w.server).register('half');
  const old = crypto.randomBytes(500_000);
  await save(a, old);
  await admin(w.boss, { do: 'move', from: 1, to: 2 });
  a.frame(3, { i: 0, n: 3 }, crypto.randomBytes(200_000));
  a.frame(3, { i: 1, n: 3 }, crypto.randomBytes(200_000));
  assert.ok(await a.nothing('backup_saved'));
  await a.close();
  const again = new Phone(w.server, a.key);
  await again.login();
  assert.deepEqual(await load(again), old);
});

test('a backup goes on to Google Drive, opens from there and comes back', async (t) => {
  const g = await fakeDrive();
  t.after(() => g.close());
  const w = await world(t, g.vars);
  const a = await new Phone(w.server).register('driver');
  const data = crypto.randomBytes(6_500_000); // larger than Drive takes in one simple upload
  await save(a, data);
  await admin(w.boss, { do: 'move', from: 1, to: 2 });
  let v = await admin(w.boss, { do: 'move', from: 2, to: 3 });
  assert.deepEqual([layer(v, 2).count, layer(v, 3).count, layer(v, 3).used, w.b2.kept.size, g.kept.size], [0, 1, data.length, 0, 1]);
  assert.match([...g.kept.values()][0].name, /^[0-9a-f]{32}$/);
  assert.equal(g.tokens, 1, 'one key for the whole hour');
  assert.deepEqual(await load(a), data);

  g.token = 'second'; // Google ended the key early: a new one is asked for, and nobody notices
  assert.deepEqual(await load(a), data);
  v = await admin(w.boss, { do: 'move', from: 3, to: 1 });
  assert.deepEqual([layer(v, 1).count, layer(v, 3).count, g.kept.size], [1, 0, 0]);
  assert.deepEqual(await load(a), data);
});

test('Google Drive cut off, full or disconnected loses nothing and leaves nothing behind', async (t) => {
  const g = await fakeDrive();
  t.after(() => g.close());
  const w = await world(t, g.vars);
  const a = await new Phone(w.server).register('cutter');
  const data = crypto.randomBytes(300_000);
  await save(a, data);
  const go = () => admin(w.boss, { do: 'move', from: 1, to: 3 });
  g.cut = true;
  let v = await go();
  assert.deepEqual([layer(v, 1).count, layer(v, 3).count, v.moves[0].error], [1, 0, 'away']);
  g.cut = false;
  v = await admin(w.boss, { do: 'show' });
  assert.deepEqual([g.kept.size, v.leftovers], [0, 0]); // found by its name, because its id never arrived
  g.full = true;
  assert.equal((await go()).moves[0].error, 'full');
  g.full = false;
  g.revoked = true;
  g.token = 'third';
  assert.equal((await go()).moves[0].error, 'refused');
  assert.deepEqual(await load(a), data);
});

test('the key command tries the keys first, and leaves no test file behind', async () => {
  const { backblaze, drive } = await import('../src/storage.js');
  const { tryOut } = await import('../tools/keys.mjs');
  const b = await fakeB2(), g = await fakeDrive();
  try {
    await tryOut(backblaze(b.vars));
    await tryOut(drive(g.vars));
    assert.deepEqual([b.kept.size, g.kept.size], [0, 0]);
    await assert.rejects(tryOut(backblaze({ ...b.vars, B2_KEY_ID: 'wrong' })), (e) => e.why === 'refused');
    await assert.rejects(tryOut(drive({ ...g.vars, DRIVE_REFRESH: 'wrong' })), (e) => e.why === 'refused');
    await assert.rejects(tryOut(backblaze({ ...b.vars, B2_KEY: '' })), /missing/);
  } finally { b.close(); g.close(); }
});

test('the Google page gives a lasting key, and only for the page this computer opened', async () => {
  const { consent } = await import('../tools/keys.mjs');
  const g = await fakeDrive();
  const client = { client_id: 'cid', client_secret: 'csecret' };
  const visit = (change) => (url) => {
    const q = new URL(url).searchParams;
    assert.deepEqual([q.get('scope'), q.get('access_type')], ['https://www.googleapis.com/auth/drive.file', 'offline']);
    g.challenge = q.get('code_challenge');
    fetch(`${q.get('redirect_uri')}/?${new URLSearchParams({ state: q.get('state'), code: 'yes', ...change })}`);
  };
  try {
    assert.equal(await consent(client, { show: visit({}), tokenUrl: g.vars.DRIVE_TOKEN_URL }), 'refresh');
    await assert.rejects(consent(client, { show: visit({ state: 'someone else' }), tokenUrl: g.vars.DRIVE_TOKEN_URL }), /permission/);
    await assert.rejects(consent(client, { show: visit({ code: 'no' }), tokenUrl: g.vars.DRIVE_TOKEN_URL }), /invalid_grant/);
  } finally { g.close(); }
});

test('the keys reach Cloudflare through its own tool, and a refusal is reported', async () => {
  const { hand } = await import('../tools/keys.mjs');
  const seen = [];
  let ok = true;
  const api = http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    seen.push({ method: req.method, url: req.url, body });
    res.writeHead(ok ? 200 : 403, { 'content-type': 'application/json' });
    res.end(JSON.stringify(ok ? { success: true, errors: [], messages: [], result: { bindings: [] } } : { success: false, errors: [{ code: 10000, message: 'Authentication error' }], messages: [], result: null }));
  });
  await new Promise((r) => api.listen(0, '127.0.0.1', r));
  const env = { CLOUDFLARE_API_BASE_URL: `http://127.0.0.1:${api.address().port}/client/v4`, CLOUDFLARE_API_TOKEN: 'none', CLOUDFLARE_ACCOUNT_ID: 'none', WRANGLER_SEND_METRICS: 'false' };
  try {
    await hand({ B2_BUCKET: 'box', B2_KEY: 'hidden-value' }, env);
    const sent = seen.filter((r) => r.method !== 'GET');
    assert.ok(sent.every((r) => r.url.includes('/scripts/chat-cloud/')) && sent.some((r) => r.body.includes('hidden-value') && r.body.includes('B2_BUCKET')), JSON.stringify(seen).slice(0, 600));
    ok = false;
    await assert.rejects(hand({ B2_KEY: 'hidden-value' }, env), (e) => /did not take/.test(e.message) && !e.message.includes('hidden-value'));
  } finally { api.close(); }
});

test('the mail key is tried first: it must work, and the address must be confirmed there', async () => {
  const { mailSecrets } = await import('../tools/keys.mjs');
  const api = http.createServer((req, res) => {
    const good = req.url === '/v3/senders' && req.headers['api-key'] === 'good';
    res.writeHead(good ? 200 : 401, { 'content-type': 'application/json' });
    res.end(JSON.stringify(good ? { senders: [{ email: 'Buzz@example.com', active: true }, { email: 'new@example.com', active: false }] } : { code: 'unauthorized' }));
  });
  await new Promise((r) => api.listen(0, '127.0.0.1', r));
  const at = `http://127.0.0.1:${api.address().port}/v3/senders`;
  try {
    assert.deepEqual(await mailSecrets('good', 'buzz@example.com', at), { MAIL_KEY: 'good', MAIL_FROM: 'buzz@example.com' });
    await assert.rejects(mailSecrets('bad', 'buzz@example.com', at), /refused/);
    await assert.rejects(mailSecrets('good', 'new@example.com', at), /confirm/);
    await assert.rejects(mailSecrets('good', 'other@example.com', at), /confirm/);
  } finally { api.close(); }
});
