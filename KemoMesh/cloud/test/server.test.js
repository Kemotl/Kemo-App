import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, Phone, newKey, befriend, fakeGoogle, fakeService, frame } from './harness.js';

let server, google, n = 0;
const vars = () => ({ GOOGLE_CLIENT_ID: 'test-client', GOOGLE_JWKS_URL: google.url, MAX_ACCOUNTS_PER_IP_PER_DAY: '1000' });
// a real sign-in carries the key of the phone that asked for it
const token = (phone, claims, how) => google.token({ nonce: phone.key.pub, ...claims }, how);
const name = (s) => `${s}_${++n}`;
const pair = async () => {
  const a = await new Phone(server).register(name('ann'));
  const b = await new Phone(server).register(name('ben'));
  await befriend(a, b);
  return [a, b];
};
before(async () => { google = await fakeGoogle(); server = await startServer({ vars: vars() }); });
after(async () => {
  if (process.env.SERVER_LOG) (await import('node:fs')).writeFileSync(process.env.SERVER_LOG, server.log());
  await server.stop(); google.close(); });

// ---------- accounts ----------
test('a phone that cannot prove its key is refused and disconnected', async () => {
  const p = new Phone(server);
  const r = await p.login((tag) => tag.replace(/./, (c) => (c === '0' ? '1' : '0')));
  assert.equal(r.code, 'bad_auth');
  assert.equal(await p.cutOff(), true);
});
test('nothing works before signing in', async () => {
  const p = await new Phone(server).open();
  await p.next('challenge');
  p.send({ t: 'find', username: 'anyone' });
  assert.equal((await p.next('error')).code, 'login_first');
});
test('a username keeps its capital letters, with spaces as underscores', async () => {
  const p = new Phone(server);
  assert.equal((await p.login()).t, 'new');
  p.send({ t: 'register', username: 'Ali Hassan', name: 'Ali', color: '#0f7f8c', proof: { kind: 'device' } });
  const { me } = await p.next('welcome');
  assert.deepEqual([me.username, me.name, me.color], ['Ali_Hassan', 'Ali', '#0f7f8c']);
});
test('a username belongs to one person, whatever the letter case', async () => {
  const u = name('omar');
  await new Phone(server).register(u);
  const p = new Phone(server);
  await p.login();
  p.send({ t: 'check', username: u.toUpperCase() });
  assert.equal((await p.next('check')).free, false);
  p.send({ t: 'register', username: u.toUpperCase(), name: '', color: '#0f7f8c', proof: { kind: 'device' } });
  assert.equal((await p.next('error')).code, 'username_taken');
});
test('unusable usernames, names and colors are refused', async () => {
  const p = new Phone(server);
  await p.login();
  for (const username of ['ab', 'a'.repeat(21), 'عمر', 'a|b|c', '', null, 7]) {
    p.send({ t: 'register', username, name: 'x', color: '#0f7f8c', proof: { kind: 'device' } });
    assert.equal((await p.next('error')).code, 'bad_username', String(username));
  }
  p.send({ t: 'register', username: name('ok'), name: 'x', color: 'red;}', proof: { kind: 'device' } });
  assert.equal((await p.next('error')).code, 'bad_color');
  p.send({ t: 'register', username: name('ok'), name: 'x'.repeat(31), color: '#0f7f8c', proof: { kind: 'device' } });
  assert.equal((await p.next('error')).code, 'bad_name');
});
test('the same phone comes back to its account', async () => {
  const a = await new Phone(server).register(name('sara'));
  await a.close();
  const again = await new Phone(server, a.key).login();
  assert.equal(again.t, 'welcome');
  assert.equal(again.me.username, a.me.username);
});
test('only a genuine, current Google sign-in for this app is accepted', async () => {
  const p = new Phone(server);
  await p.login();
  const old = Math.floor(Date.now() / 1000) - 10;
  const bad = {
    forged: token(p, {}, { forged: true }), unsigned: token(p, {}, { alg: 'none' }), expired: token(p, { exp: old }),
    otherApp: token(p, { aud: 'another-app' }), otherIssuer: token(p, { iss: 'https://evil.example' }), stolenFromAnotherPhone: token(new Phone(server)), garbage: 'a.b.c', missing: undefined,
  };
  for (const [why, token] of Object.entries(bad)) {
    p.send({ t: 'register', username: name('goo'), name: 'G', color: '#0f7f8c', proof: { kind: 'google', token } });
    assert.equal((await p.next('error')).code, 'bad_proof', why);
  }
  p.send({ t: 'register', username: name('goo'), name: 'G', color: '#0f7f8c', proof: { kind: 'google', token: token(p, { sub: 'fine' }) } });
  assert.ok((await p.next('welcome')).me.id);
});
test('a Google account moves to a new phone, keeps its friends, and friends are told the key changed', async () => {
  const friend = await new Phone(server).register(name('fay'));
  const old = new Phone(server);
  await old.register(name('gina'), { kind: 'google', token: token(old, { sub: 'mover' }) });
  await befriend(old, friend);
  const phone2 = new Phone(server);
  await phone2.login();
  phone2.send({ t: 'register', username: name('other'), name: '', color: '#0f7f8c', proof: { kind: 'google', token: token(phone2, { sub: 'mover' }) } });
  assert.equal((await phone2.next('exists')).username, old.me.username);
  phone2.send({ t: 'recover', proof: { kind: 'google', token: token(phone2, { sub: 'mover' }) } });
  const w = await phone2.next('welcome');
  assert.equal(w.me.id, old.me.id);
  assert.equal(w.friends[0].id, friend.me.id);
  const k = await friend.next('key_changed');
  assert.deepEqual([k.id, k.pub], [old.me.id, phone2.key.pub]);
  await old.next('replaced');
  assert.equal((await new Phone(server, old.key).login()).t, 'new');
});
// ---------- Google in the browser ----------
test('the Google page asks for a token tied to this phone, and hands it only to Buzz', async () => {
  const at = `http://127.0.0.1:${server.port}`;
  const key = newKey().pub;
  const state = 'ab'.repeat(16);
  const go = await fetch(`${at}/google/start?key=${encodeURIComponent(key)}&state=${state}`, { redirect: 'manual' });
  const to = new URL(go.headers.get('location'));
  assert.equal(to.origin, 'https://accounts.google.com');
  assert.deepEqual([to.searchParams.get('nonce'), to.searchParams.get('state'), to.searchParams.get('client_id')], [key, state, 'test-client']);
  assert.equal((await fetch(`${at}/google/start?key=x`, { redirect: 'manual' })).status, 400);
  const back = (id_token) => fetch(`${at}/google/done`, { method: 'POST', body: new URLSearchParams({ id_token, state }) });
  assert.match(await (await back('aa.bb.cc')).text(), /intent:\/\/google#Intent;scheme=buzzchat;package=app\.kemo\.mesh;S\.token=aa\.bb\.cc;S\.state=(ab){16};end/);
  const bad = await back('a.b."><script>alert(1)</script>');
  assert.equal(bad.status, 400);
  assert.doesNotMatch(await bad.text(), /alert/);
});
test('an existing account can add Google, and one Google account opens one Buzz account', async () => {
  const a = await new Phone(server).register(name('gg'), { kind: 'email', email: mail(), auth: auth('a'), vault }); // this server no longer takes accounts without a login
  assert.equal(a.welcome.google, false);
  a.send({ t: 'set_google', token: token(a, { sub: 'linked' }) });
  await a.next('google_set');
  const b = await new Phone(server).register(name('gh'), { kind: 'email', email: mail(), auth: auth('a'), vault });
  b.send({ t: 'set_google', token: token(b, { sub: 'linked' }) });
  assert.equal((await b.next('error')).code, 'google_taken');
  b.send({ t: 'set_google', token: token(a, { sub: 'other' }) }); // made for another phone
  assert.equal((await b.next('error')).code, 'bad_proof');
  const c = new Phone(server);
  await c.login();
  c.send({ t: 'recover', proof: { kind: 'google', token: token(c, { sub: 'linked' }) } });
  const w = await c.next('welcome');
  assert.deepEqual([w.me.username, w.google], [a.me.username, true]);
});
test('a device account cannot be recovered by someone else', async () => {
  const p = new Phone(server);
  await p.login();
  p.send({ t: 'recover', proof: { kind: 'device' } });
  assert.equal((await p.next('error')).code, 'bad_proof');
});

// ---------- email login ----------
const auth = (c) => c.repeat(64);
const vault = Buffer.from('sealed key').toString('base64');
const mail = () => `${name('mail')}@example.com`;
test('an email account signs in on a new phone and gets its sealed key back', async () => {
  const email = mail();
  const a = await new Phone(server).register(name('Em'), { kind: 'email', email: email.toUpperCase(), auth: auth('a'), vault });
  assert.equal(a.welcome.login, email);
  const b = new Phone(server);
  await b.login();
  b.send({ t: 'login', email, auth: auth('b') });
  assert.equal((await b.next('error')).code, 'bad_login');
  b.send({ t: 'login', email: 'nobody@example.com', auth: auth('a') });
  assert.equal((await b.next('error')).code, 'bad_login');
  b.send({ t: 'login', email, auth: auth('a') });
  assert.deepEqual(await b.next('vault'), { t: 'vault', vault });
});
test('one email belongs to one account, and a bad email or proof is refused', async () => {
  const email = mail();
  await new Phone(server).register(name('own'), { kind: 'email', email, auth: auth('a'), vault });
  const p = new Phone(server);
  await p.login();
  const tryWith = async (proof) => { p.send({ t: 'register', username: name('two'), name: '', color: '#0f7f8c', proof }); return (await p.next('error')).code; };
  assert.equal(await tryWith({ kind: 'email', email, auth: auth('c'), vault }), 'email_taken');
  assert.equal(await tryWith({ kind: 'email', email: 'nope', auth: auth('c'), vault }), 'bad_email');
  assert.equal(await tryWith({ kind: 'email', email: mail(), auth: 'short', vault }), 'bad_proof');
  assert.equal(await tryWith({ kind: 'email', email: mail(), auth: auth('c'), vault: 'x'.repeat(5000) }), 'bad_proof');
});
test('an account from the first version can add an email, and change its password', async () => {
  const email = mail();
  const a = await new Phone(server).register(name('old'));
  assert.equal(a.welcome.login, null);
  a.send({ t: 'set_login', email, auth: auth('a'), vault });
  assert.equal((await a.next('login_set')).email, email);
  a.send({ t: 'set_login', email, auth: auth('d'), vault });
  await a.next('login_set');
  const b = new Phone(server);
  await b.login();
  b.send({ t: 'login', email, auth: auth('a') });
  assert.equal((await b.next('error')).code, 'bad_login');
  b.send({ t: 'login', email, auth: auth('d') });
  await b.next('vault');
  const c = await new Phone(server).register(name('thief'));
  c.send({ t: 'set_login', email, auth: auth('e'), vault });
  assert.equal((await c.next('error')).code, 'email_taken');
});
test('password guessing is stopped', async () => {
  const email = mail();
  await new Phone(server).register(name('safe'), { kind: 'email', email, auth: auth('a'), vault });
  const b = new Phone(server);
  await b.login();
  for (let i = 0; i < 10; i++) { b.send({ t: 'login', email, auth: auth('b') }); assert.equal((await b.next('error')).code, 'bad_login'); }
  b.send({ t: 'login', email, auth: auth('a') });
  assert.equal((await b.next('error')).code, 'too_many_tries');
});
test('a QR handoff works once, and only with its id', async () => {
  const a = await new Phone(server).register(name('qr'));
  a.send({ t: 'handoff_put', id: 'h'.repeat(32), blob: vault });
  await a.next('handoff_ready');
  const b = new Phone(server);
  await b.login();
  b.send({ t: 'handoff_get', id: 'x'.repeat(32) });
  assert.equal((await b.next('error')).code, 'not_found');
  b.send({ t: 'handoff_get', id: 'h'.repeat(32) });
  assert.equal((await b.next('handoff')).blob, vault);
  b.send({ t: 'handoff_get', id: 'h'.repeat(32) });
  assert.equal((await b.next('error')).code, 'not_found');
});
test('a chat backup is stored in parts, replaced as a whole, and private', async () => {
  const a = await new Phone(server).register(name('back'));
  const parts = [Buffer.alloc(200_000, 1), Buffer.alloc(200_000, 2), Buffer.from('end')];
  parts.forEach((p, i) => a.frame(3, { i, n: 3 }, p));
  assert.equal((await a.next('backup_saved')).size, 400_003);
  a.send({ t: 'restore' });
  for (let i = 0; i < 3; i++) { const p = await a.next('part'); assert.deepEqual([p.i, p.n, Buffer.compare(p.payload, parts[i])], [i, 3, 0]); }
  a.frame(3, { i: 0, n: 1 }, Buffer.from('newer'));
  await a.next('backup_saved');
  a.send({ t: 'restore' });
  assert.equal(String((await a.next('part')).payload), 'newer');
  assert.ok(await a.nothing('part'));
  const c = await new Phone(server).register(name('other'));
  c.send({ t: 'restore' });
  assert.equal((await c.next('error')).code, 'no_backup');
  c.frame(3, { i: 40, n: 41 }, Buffer.from('x'));
  assert.equal((await c.next('error')).code, 'too_big');
});

// ---------- profile ----------
test('a profile photo reaches friends, and changes are announced', async () => {
  const [a, b] = await pair();
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2000, 7)]);
  a.frame(4, {}, jpg);
  const { user } = await b.next('profile');
  assert.equal(user.id, a.me.id);
  const got = await fetch(`http://127.0.0.1:${server.port}/photo/${user.photo}`);
  assert.deepEqual([got.status, got.headers.get('content-type'), Buffer.compare(Buffer.from(await got.arrayBuffer()), jpg)], [200, 'image/jpeg', 0]);
  assert.equal((await fetch(`http://127.0.0.1:${server.port}/photo/${'0'.repeat(32)}`)).status, 404);
  a.frame(4, {}, Buffer.from('<svg onload=alert(1)>'));
  assert.equal((await a.next('error')).code, 'bad_photo');
  a.frame(4, {}, Buffer.concat([jpg, Buffer.alloc(100_000)]));
  assert.equal((await a.next('error')).code, 'bad_photo');
  a.send({ t: 'set_profile', name: 'New Name', color: '#a4561c' });
  assert.equal((await b.next('profile')).user.name, 'New Name');
  a.send({ t: 'set_profile', name: 'x'.repeat(31), color: '#a4561c' });
  assert.equal((await a.next('error')).code, 'bad_name');
});

// ---------- friends ----------
test('people are found only by their exact username', async () => {
  const [a, b] = [await new Phone(server).register(name('find')), await new Phone(server).register(name('hidden'))];
  a.send({ t: 'find', username: b.me.username });
  assert.equal((await a.next('found')).user.id, b.me.id);
  a.send({ t: 'find', username: b.me.username.slice(0, -1) });
  assert.equal((await a.next('found')).user, null);
});
test('strangers cannot message, even if they know the id', async () => {
  const [a, b] = [await new Phone(server).register(name('str')), await new Phone(server).register(name('victim'))];
  a.message(b.me.id, 'm1', 'hi');
  assert.equal((await a.next('send_error')).code, 'not_friends');
  a.relay(b.me.id, 'r1', 'ring');
  assert.equal((await a.next('relay_error')).code, 'not_friends');
  assert.ok(await b.nothing('msg'));
});
test('accepting a request makes both friends and shares both keys', async () => {
  const [a, b] = [await new Phone(server).register(name('req')), await new Phone(server).register(name('acc'))];
  a.send({ t: 'request', username: b.me.username });
  await a.next('requested');
  assert.equal((await b.next('request')).user.username, a.me.username);
  b.send({ t: 'accept', id: a.me.id });
  assert.equal((await a.next('friend')).user.pub, b.key.pub);
  assert.equal((await b.next('friend')).user.pub, a.key.pub);
});
test('nobody can accept a request that was never sent', async () => {
  const [a, b] = [await new Phone(server).register(name('fake')), await new Phone(server).register(name('target'))];
  a.send({ t: 'accept', id: b.me.id });
  assert.equal((await a.next('error')).code, 'no_request');
  a.message(b.me.id, 'm', 'x');
  assert.equal((await a.next('send_error')).code, 'not_friends');
});
test('a request waits for someone who is offline', async () => {
  const b = await new Phone(server).register(name('sleepy'));
  await b.close();
  const a = await new Phone(server).register(name('early'));
  a.send({ t: 'request', username: b.me.username });
  await a.next('requested');
  assert.equal((await new Phone(server, b.key).login()).requests[0].id, a.me.id);
});
test('two people who request each other become friends', async () => {
  const [a, b] = [await new Phone(server).register(name('x')) , await new Phone(server).register(name('yyy'))].slice(0);
  a.send({ t: 'request', username: b.me.username });
  await b.next('request');
  b.send({ t: 'request', username: a.me.username });
  await Promise.all([a.next('friend'), b.next('friend')]);
});
test('declining removes the request and does not make friends', async () => {
  const [a, b] = [await new Phone(server).register(name('dec')), await new Phone(server).register(name('nope'))];
  a.send({ t: 'request', username: b.me.username });
  await b.next('request');
  b.send({ t: 'decline', id: a.me.id });
  await b.next('declined');
  b.send({ t: 'accept', id: a.me.id });
  assert.equal((await b.next('error')).code, 'no_request');
});
test('you cannot add yourself or a missing user', async () => {
  const a = await new Phone(server).register(name('solo'));
  a.send({ t: 'request', username: a.me.username });
  assert.equal((await a.next('error')).code, 'thats_you');
  a.send({ t: 'request', username: 'no_such_person' });
  assert.equal((await a.next('error')).code, 'not_found');
});
test('removing a friend stops messages both ways', async () => {
  const [a, b] = await pair();
  a.send({ t: 'remove', id: b.me.id });
  assert.equal((await b.next('removed')).id, a.me.id);
  b.message(a.me.id, 'm', 'x');
  assert.equal((await b.next('send_error')).code, 'not_friends');
});
test('a blocked person cannot message or request, and is not told', async () => {
  const [a, b] = await pair();
  a.send({ t: 'block', id: b.me.id });
  await a.next('blocked');
  await b.next('removed');
  b.send({ t: 'request', username: a.me.username });
  await b.next('requested');
  assert.ok(await a.nothing('request'));
  a.send({ t: 'unblock', id: b.me.id });
  await a.next('unblocked');
  b.send({ t: 'request', username: a.me.username });
  await a.next('request');
});

test('deleting an account removes it everywhere and frees the username', async () => {
  const [a, b] = await pair();
  a.message(b.me.id, 'last', 'x');
  await a.next('stored');
  a.send({ t: 'delete_account', username: b.me.username });
  assert.equal((await a.next('error')).code, 'confirm_username');
  a.send({ t: 'delete_account', username: a.me.username });
  await a.next('deleted');
  assert.equal((await b.next('removed')).id, a.me.id);
  assert.equal(await a.cutOff(), true);
  b.send({ t: 'find', username: a.me.username });
  assert.equal((await b.next('found')).user, null);
  assert.equal((await new Phone(server, a.key).login()).t, 'new');
});

// ---------- messages ----------
test('a message arrives byte for byte, and ticks follow it', async () => {
  const [a, b] = await pair();
  const secret = Buffer.from([0, 255, 1, 128, 10, 13, 34]);
  a.message(b.me.id, 'm1', secret);
  assert.equal((await a.next('stored')).id, 'm1');
  const m = await b.next('msg');
  assert.deepEqual([m.from, m.id, Buffer.compare(m.payload, secret)], [a.me.id, 'm1', 0]);
  assert.ok(await a.nothing('delivered', 200));
  b.send({ t: 'ack', from: a.me.id, ids: ['m1'] });
  assert.deepEqual(await a.next('delivered'), { t: 'delivered', to: b.me.id, id: 'm1' });
});
test('messages wait for an offline friend, in order, until confirmed', async () => {
  const [a, b] = await pair();
  await b.close();
  for (let i = 0; i < 5; i++) a.message(b.me.id, 'q' + i, 'text ' + i);
  for (let i = 0; i < 5; i++) await a.next('stored');
  let back = new Phone(server, b.key);
  await back.login();
  const ids = [];
  for (let i = 0; i < 5; i++) ids.push((await back.next('msg')).id);
  assert.deepEqual(ids, ['q0', 'q1', 'q2', 'q3', 'q4']);
  back.send({ t: 'ack', from: a.me.id, ids: ['q0'] });
  await a.next('delivered');
  await back.close(); // connection lost before confirming the other four
  back = new Phone(server, b.key);
  await back.login();
  assert.equal((await back.next('msg')).id, 'q1');
});
test('a phone that was away confirms a long backlog in one go', async () => {
  const [a, b] = await pair();
  await b.close();
  const ids = Array.from({ length: 150 }, (_, i) => 'long' + i);
  for (const id of ids) a.message(b.me.id, id, 'x');
  for (const _ of ids) await a.next('stored');
  const back = new Phone(server, b.key);
  await back.login();
  for (const _ of ids) await back.next('msg');
  back.send({ t: 'ack', from: a.me.id, ids });
  for (const _ of ids) await a.next('delivered');
  await back.close();
  const later = new Phone(server, b.key);
  await later.login();
  assert.ok(await later.nothing('msg'));
});
test('a malformed confirmation is refused', async () => {
  const [a] = await pair();
  for (const ids of [undefined, 'm1', [], [7], Array(501).fill('x')]) {
    a.send({ t: 'ack', from: a.me.id, ids });
    assert.equal((await a.next('error')).code, 'bad_request');
  }
});
test('sending the same message twice stores it once', async () => {
  const [a, b] = await pair();
  await b.close();
  a.message(b.me.id, 'same', 'x');
  a.message(b.me.id, 'same', 'x');
  await a.next('stored');
  await a.next('stored');
  const back = new Phone(server, b.key);
  await back.login();
  await back.next('msg');
  assert.ok(await back.nothing('msg'));
});
test('nobody can pretend to be another sender', async () => {
  const [a, b] = await pair();
  const c = await new Phone(server).register(name('spoofed'));
  a.message(b.me.id, 'sp', 'x', { from: c.me.id });
  assert.equal((await b.next('msg')).from, a.me.id);
});
test("one person cannot confirm away another person's message", async () => {
  const [a, b] = await pair();
  await b.close();
  a.message(b.me.id, 'keep', 'x');
  await a.next('stored');
  const c = await new Phone(server).register(name('thief'));
  c.send({ t: 'ack', from: a.me.id, ids: ['keep'] });
  assert.ok(await a.nothing('delivered'));
  const back = new Phone(server, b.key);
  await back.login();
  assert.equal((await back.next('msg')).id, 'keep');
});
test('an oversized message is refused with a reason', async () => {
  const [a, b] = await pair();
  a.message(b.me.id, 'big', Buffer.alloc(256 * 1024 + 1));
  assert.equal((await a.next('send_error')).code, 'too_big');
  a.message(b.me.id, 'edge', Buffer.alloc(256 * 1024));
  await a.next('stored');
  assert.equal((await b.next('msg')).payload.length, 256 * 1024);
});
test('a full mailbox refuses more instead of losing messages', async () => {
  const [a, b] = await pair();
  await b.close();
  const part = Buffer.alloc(256 * 1024);
  for (let i = 0; i < 80; i++) a.message(b.me.id, 'f' + i, part);
  for (let i = 0; i < 80; i++) await a.next('stored', undefined, 8000);
  a.message(b.me.id, 'over', 'x');
  assert.equal((await a.next('send_error')).code, 'mailbox_full');
});
test('live data such as calls passes through and is never stored', async () => {
  const [a, b] = await pair();
  a.relay(b.me.id, 'c1', 'offer');
  assert.equal(String((await b.next('relay')).payload), 'offer');
  await b.close();
  await a.next('presence', (m) => !m.on);
  a.relay(b.me.id, 'c2', 'offer');
  assert.equal((await a.next('relay_error')).code, 'offline');
  const back = new Phone(server, b.key);
  await back.login();
  assert.ok(await back.nothing('relay'));
});
test('only friends see when you are online', async () => {
  const [a, b] = await pair();
  const c = await new Phone(server).register(name('nosy'));
  await b.close();
  assert.equal((await a.next('presence', (m) => !m.on)).id, b.me.id);
  assert.ok(await c.nothing('presence'));
  const back = new Phone(server, b.key);
  const w = await back.login();
  assert.equal(w.friends[0].on, true);
  assert.equal((await a.next('presence', (m) => m.on)).id, b.me.id);
});
test('opening the account again replaces the old connection without going offline', async () => {
  const [a, b] = await pair();
  const again = new Phone(server, b.key);
  await again.login();
  await b.next('replaced');
  assert.ok(await a.nothing('presence'));
  a.message(b.me.id, 'new', 'x');
  assert.equal((await again.next('msg')).id, 'new');
});

// ---------- attacks ----------
test('broken input does not hurt the connection', async () => {
  const [a, b] = await pair();
  for (const x of ['not json', '[]', 'null', '7', '{"t":"constructor"}', '{"t":"__proto__"}', '{}']) a.ws.send(x);
  a.ws.send(Buffer.from([1]));
  a.ws.send(Buffer.from([1, 255, 255, 1]));
  a.ws.send(Buffer.concat([Buffer.from([1, 0, 4]), Buffer.from('nope')]));
  a.ws.send(frame(9, { to: b.me.id, id: 'x' }));
  a.message(b.me.id, "'; DROP TABLE accounts;--", 'x');
  a.message(b.me.id, 'after', 'x');
  assert.equal((await b.next('msg', (m) => m.id === 'after')).id, 'after');
});
test('one person cannot spray friend requests', async () => {
  const a = await new Phone(server).register(name('spray'));
  const targets = [];
  for (let i = 0; i < 51; i++) targets.push(await new Phone(server).register(name('tgt')));
  for (const t of targets) a.send({ t: 'request', username: t.me.username });
  assert.equal((await a.next('error', undefined, 5000)).code, 'too_many_requests');
  for (const t of targets) t.ws.close();
});
test('a flood is cut off', async () => {
  const a = await new Phone(server).register(name('flood'));
  for (let i = 0; i < 400; i++) a.send({ t: 'find', username: 'user_' + i });
  assert.equal(await a.cutOff(10000), true);
  assert.ok(a.inbox.filter((m) => m.t === 'found').length < 200, 'most of the flood was not answered');
});
test('everything survives a server restart', async () => {
  const [a, b] = await pair();
  await b.close();
  a.message(b.me.id, 'survivor', 'still here');
  await a.next('stored');
  await a.close();
  await new Promise((r) => setTimeout(r, 300));
  await server.stop();
  server = await startServer({ dir: server.dir, vars: { ...vars(), ALLOW_DEVICE_ACCOUNTS: 'false', MAX_ACCOUNTS_PER_IP_PER_DAY: '1' } });
  const back = new Phone(server, b.key);
  const w = await back.login();
  assert.equal(w.me.username, b.me.username);
  assert.equal(w.friends[0].id, a.me.id);
  assert.equal(String((await back.next('msg')).payload), 'still here');
});
test('accounts without Google can be switched off', async () => {
  const p = new Phone(server, newKey());
  await p.login();
  p.send({ t: 'register', username: name('late'), name: '', color: '#0f7f8c', proof: { kind: 'device' } });
  assert.equal((await p.next('error')).code, 'login_required');
});
test('one network cannot create endless accounts', async () => {
  const p = new Phone(server, newKey());
  await p.login();
  p.send({ t: 'register', username: name('mass'), name: '', color: '#0f7f8c', proof: { kind: 'google', token: token(p, { sub: 'mass' }) } });
  assert.equal((await p.next('error')).code, 'too_many_accounts');
});

test('only the admin sees the accounts, posts news and gives a lost account back', async () => {
  const boss = name('boss');
  const own = await startServer({ vars: { ...vars(), ADMIN: boss } });
  try {
    const a = await new Phone(own).register(boss);
    const lost = name('lost'), fresh = name('fresh');
    const b = await new Phone(own).register(lost);
    await befriend(a, b);
    b.send({ t: 'admin_list' });
    assert.equal((await b.next('error')).code, 'not_admin');
    a.send({ t: 'admin_list' });
    assert.equal((await a.next('admin_list')).count, 2);
    a.send({ t: 'admin_news', text: 'hello all' });
    assert.equal((await b.next('news')).text, 'hello all');
    await a.next('admin_done');
    const c = await new Phone(own).register(fresh);
    a.send({ t: 'admin_move', lost, fresh });
    await a.next('admin_done');
    assert.equal((await a.next('key_changed')).pub, c.key.pub);
    const again = new Phone(own, c.key);
    const w = await again.login();
    assert.equal(w.me.username, lost);
    assert.equal(w.friends.length, 1);
    assert.equal((await new Phone(own, b.key).login()).t, 'new');
  } finally { await own.stop(); }
});

// ---------- Buzz AI ----------
const said = (content, tool) => [200, { choices: [{ message: tool ? { content: null, tool_calls: [{ function: { name: tool[0], arguments: JSON.stringify(tool[1]) } }] } : { content } }] }];
const me = (text) => ({ turns: [{ who: 'me', text }] });

test('Buzz AI hears a voice: the words become the question, and the phone is told what was heard', async () => {
  const ai = await fakeService(({ model, input }) => {
    if (model.includes('whisper')) return [200, { text: { AAAA: ' draw a cat ', BBBB: ' ezayak ' }[input.audio] ?? '  ' }];
    if (model.includes('flux')) return [200, { image: '/9j/' }];
    const text = input.messages.findLast((m) => m.role === 'user').content;
    return text.includes('draw') ? said(null, ['make_image', { prompt: text }]) : said(`heard ${text}`);
  });
  const own = await startServer({ vars: { ...vars(), AI_TEST_URL: ai.url } });
  try {
    const p = await new Phone(own).register(name('talker'));
    const a = await p.ai({ ...me(''), voice: 'BBBB' });
    assert.deepEqual([a.text, a.heard, a.left.chats], ['heard ezayak', 'ezayak', 79]);
    const pic = await p.ai({ ...me(''), voice: 'AAAA' });
    assert.deepEqual([pic.heard, pic.image.length], ['draw a cat', 3]);
    const calls = ai.got.length;
    assert.deepEqual(await p.ai({ ...me(''), voice: 'CCCC' }), { error: 'ai_unheard' }); // silence is not a question
    assert.equal(ai.got.length, calls + 1);
    for (const voice of ['"><script>', 5, '']) assert.deepEqual(await p.ai({ ...me(''), voice }), { error: 'bad_request' });
    assert.equal((await p.ai(me('typed'))).heard, undefined);
  } finally { await own.stop(); ai.close(); }
});

test('Buzz AI answers, draws, sees pictures, and refuses what it should', async () => {
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]);
  const ai = await fakeService(({ model, input }) => {
    if (model.includes('flux')) return input.prompt.includes('FULL') ? [500, 'AiError: 4006: you have used up your daily free allocation of 10,000 neurons'] : [200, { image: jpg.toString('base64') }];
    const last = input.messages.findLast((m) => m.role === 'user').content;
    const text = typeof last === 'string' ? last : last[0].text;
    if (text.includes('draw')) return said(null, ['make_image', { prompt: text }]);
    return said(`heard ${text}${typeof last === 'string' ? '' : ' with ' + last[1].image_url.url.slice(0, 27)}`);
  });
  const own = await startServer({ vars: { ...vars(), AI_TEST_URL: ai.url } });
  try {
    const p = await new Phone(own).register(name('asker'));
    const a = await p.ai({ turns: [{ who: 'me', text: 'one' }, { who: 'ai', text: 'two' }, { who: 'me', text: 'ezayak' }] });
    assert.equal(a.text, 'heard ezayak');
    assert.deepEqual(ai.got[0].input.messages.map((m) => m.role), ['system', 'user', 'assistant', 'user']);
    assert.deepEqual(a.left, { chats: 79, images: 12 });

    const pic = await p.ai({ ...me('draw a cat'), style: 'anime' });
    assert.deepEqual(pic.image, jpg);
    assert.match(ai.got.at(-1).input.prompt, /^draw a cat\. anime/);
    assert.equal(pic.left.images, 11);
    assert.match((await p.ai({ ...me('what is it'), image: 'AAAA' })).text, /with data:image\/jpeg;base64,AAAA/);
    assert.deepEqual(await p.ai(me('draw FULL')), { error: 'ai_resting' });

    for (const bad of [{}, { turns: [] }, { turns: [{ who: 'ai', text: 'x' }] }, { turns: [{ who: 'system', text: 'x' }] }, me('  '), { ...me('x'), image: '"><script>' }]) assert.deepEqual(await p.ai(bad), { error: 'bad_request' }, JSON.stringify(bad));
    const both = [p.ai(me('first')), p.ai(me('second'))];
    assert.deepEqual((await Promise.all(both)).map((r) => r.error ?? r.text), ['heard first', 'ai_busy']);

    const calls = ai.got.length;
    for (let i = (await p.ai({ ...me('draw it') })).left.images; i > 0; i--) await p.ai(me('draw it'));
    assert.deepEqual(await p.ai(me('draw one more')), { error: 'ai_no_images' });
    assert.ok(ai.got.length > calls);
    assert.equal((await p.ai(me('still talking'))).text, 'heard still talking'); // no pictures left does not stop the chat
  } finally { await own.stop(); ai.close(); }
});
test('Buzz AI is only for people with an account', async () => {
  const p = new Phone(server);
  await p.login();
  p.frame(5, { id: 'x' }, Buffer.from(JSON.stringify(me('hi'))));
  assert.equal((await p.next('error')).code, 'login_first');
});

// ---------- email codes ----------
test('when email is set up, a new email must be proven with its code, and old accounts keep working', async () => {
  const post = await fakeService(() => [201, {}]);
  const own = await startServer({ vars: { ...vars(), MAIL_KEY: 'k', MAIL_FROM: 'buzz@example.com', MAIL_URL: post.url } });
  const codeFor = (email) => /\d{6}/.exec(post.got.findLast((m) => m.to[0].email === email).subject)[0];
  const sign = (p, email, code) => p.send({ t: 'register', username: name('em'), name: '', color: '#0f7f8c', proof: { kind: 'email', email, auth: auth('a'), vault, code } });
  try {
    const p = new Phone(own);
    await p.open();
    assert.equal((await p.next('challenge')).mail, true);
    await p.close();
    await p.login();
    const email = mail();
    sign(p, email);
    assert.equal((await p.next('error')).code, 'code_needed');
    p.send({ t: 'mail_code', email });
    assert.deepEqual(await p.next('code_sent'), { t: 'code_sent', needed: true });
    const right = codeFor(email), wrong = right === '000000' ? '111111' : '000000';
    sign(p, email, wrong);
    assert.equal((await p.next('error')).code, 'bad_code');
    const thief = new Phone(own); // a code only works on the phone that asked for it
    await thief.login();
    sign(thief, email, right);
    assert.equal((await thief.next('error')).code, 'code_needed');
    sign(p, email, right);
    assert.equal((await p.next('welcome')).login, email);

    p.send({ t: 'set_login', email, auth: auth('b'), vault }); // only a new password
    await p.next('login_set');

    const d = new Phone(own); // logging in on another device needs the password and then the code
    await d.login();
    d.send({ t: 'login', email, auth: auth('b') });
    assert.equal((await d.next('error')).code, 'code_needed');
    d.send({ t: 'login', email, auth: auth('b'), code: codeFor(email) });
    assert.equal((await d.next('vault')).vault, vault);
    const other = mail();
    p.send({ t: 'set_login', email: other, auth: auth('b'), vault });
    assert.equal((await p.next('error')).code, 'code_needed');

    const q = new Phone(own);
    await q.login();
    q.send({ t: 'mail_code', email });
    assert.equal((await q.next('error')).code, 'email_taken');
    const third = mail();
    q.send({ t: 'mail_code', email: third });
    await q.next('code_sent');
    const good = codeFor(third), bad = good === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) { sign(q, third, bad); assert.equal((await q.next('error')).code, 'bad_code'); }
    sign(q, third, good);
    assert.equal((await q.next('error')).code, 'code_needed'); // guessing burned it
  } finally { await own.stop(); post.close(); }
});
test('without email set up, nobody is asked for a code', async () => {
  const p = new Phone(server);
  await p.login();
  p.send({ t: 'mail_code', email: mail() });
  assert.deepEqual(await p.next('code_sent'), { t: 'code_sent', needed: false });
});


test('a phone and a PC share one account, and each gets every message', async () => {
  const own = await startServer({ vars: vars() });
  try {
  const make = (p) => new Phone(own).register(name(p), { kind: 'email', email: mail(), auth: auth('a'), vault });
  const a = await make('dual'), b = await make('peer');
  await befriend(a, b);
  const pc = new Phone(own, a.key);
  await pc.login(undefined, { pc: true });
  assert.equal(await a.nothing('replaced'), true);
  b.ws.send(frame(1, { to: a.welcome.me.id, id: 'one' }, Buffer.from('hi')));
  assert.equal((await a.next('msg')).id, 'one');
  assert.equal((await pc.next('msg')).id, 'one');
  a.send({ t: 'ack', from: b.welcome.me.id, ids: ['one'] });
  await b.next('delivered');
  pc.ws.close();
  const pc2 = new Phone(own, a.key);
  await pc2.login(undefined, { pc: true });
  assert.equal((await pc2.next('msg')).id, 'one'); // still waiting for the PC
  pc2.ws.send(frame(1, { to: a.welcome.me.id, id: 'mine' }, Buffer.from('from pc')));
  assert.equal((await a.next('msg')).id, 'mine');
  } finally { await own.stop(); }
});

test('a search source that refuses once is asked again, and one that stays down is left out', async (t) => {
  const { search } = await import('../src/ai.js');
  const real = globalThis.fetch, said = console.error;
  t.after(() => { globalThis.fetch = real; console.error = said; });
  const logs = [];
  console.error = (...a) => logs.push(a.join(' '));
  const wiki = { query: { pages: { 1: { index: 1, title: 'Lima', fullurl: 'https://en.wikipedia.org/wiki/Lima', extract: 'A city.' } } } };
  const calls = { wiki: 0, press: 0 };
  globalThis.fetch = async (url) => {
    if (url.includes('wikipedia')) return ++calls.wiki === 1 ? new Response('slow down', { status: 429 }) : Response.json(wiki);
    calls.press++;
    throw new TypeError('no connection');
  };
  assert.deepEqual((await search('Lima')).map((p) => p.url), ['https://en.wikipedia.org/wiki/Lima']);
  assert.deepEqual(calls, { wiki: 2, press: 2 });
  assert.ok(logs.some((l) => l.includes('wikipedia.org') && l.includes('429')));
  assert.ok(logs.every((l) => !l.includes('Lima')), 'what people search for is not logged');
});
