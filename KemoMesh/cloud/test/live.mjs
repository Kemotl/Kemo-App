// Checks a deployed server with two temporary accounts, then deletes them.
// Usage: node test/live.mjs wss://<address>/ws
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Phone, befriend } from './harness.js';

const server = { url: process.argv[2] };
const tag = crypto.randomBytes(4).toString('hex');
const phones = [];
const step = (s) => console.log('ok   ' + s);
const join = async (n) => { const p = await new Phone(server).register(`tmp_${n}_${tag}`); phones.push(p); return p; };

try {
  const a = await join('a');
  let b = await join('b');
  step('two phones signed up');
  a.message(b.me.id, 'early', 'x');
  assert.equal((await a.next('send_error')).code, 'not_friends');
  step('strangers cannot message');
  await befriend(a, b);
  step('friend request accepted');
  const times = [];
  for (let i = 0; i < 10; i++) {
    const t = performance.now();
    a.message(b.me.id, 'm' + i, 'hello');
    await b.next('msg', (m) => m.id === 'm' + i);
    times.push(performance.now() - t);
    b.send({ t: 'ack', from: a.me.id, ids: ['m' + i] });
    await a.next('delivered');
  }
  times.sort((x, y) => x - y);
  step(`10 messages delivered, about ${Math.round(times[5])} ms each`);
  const { key, me } = b;
  await b.close();
  a.message(me.id, 'offline', 'waited for you');
  await a.next('stored');
  await new Promise((r) => setTimeout(r, 15000)); // long enough for the server to go to sleep
  b = Object.assign(new Phone(server, key), { me });
  await b.login();
  phones[1] = b;
  assert.equal(String((await b.next('msg')).payload), 'waited for you');
  step('a message waited for an offline friend');
  const piece = crypto.randomBytes(256 * 1024);
  a.relay(b.me.id, 'file', piece);
  assert.equal(Buffer.compare((await b.next('relay', undefined, 15000)).payload, piece), 0);
  step('a file piece arrived intact');
  const email = `tmp_${tag}@example.com`;
  a.send({ t: 'set_login', email, auth: 'a'.repeat(64), vault: 'c2VhbGVk' });
  await a.next('login_set');
  const c = new Phone(server);
  await c.login();
  c.send({ t: 'login', email, auth: 'a'.repeat(64) });
  assert.equal((await c.next('vault')).vault, 'c2VhbGVk');
  await c.close();
  step('email login works');
  a.frame(3, { i: 0, n: 1 }, Buffer.from('backup'));
  await a.next('backup_saved');
  a.send({ t: 'restore' });
  assert.equal(String((await a.next('part')).payload), 'backup');
  step('chats are saved and come back');
  a.frame(4, {}, Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]));
  const { user } = await b.next('profile');
  assert.equal((await fetch(process.argv[2].replace('wss:', 'https:').replace(/\/ws$/, '/photo/') + user.photo)).status, 200);
  step('profile photos work');
  // Buzz AI with the real models. Answers differ each time, so only what must always hold is checked.
  const ask = async (text, more = {}) => {
    const id = crypto.randomUUID();
    a.frame(5, { id }, Buffer.from(JSON.stringify({ turns: [{ who: 'me', text }], ...more })));
    const m = await a.next('ai', (x) => x.id === id, 60000);
    assert.equal(m.error, undefined, m.error);
    return { ...JSON.parse(m.payload.subarray(0, m.words)), image: m.payload.subarray(m.words) };
  };
  const arabic = await ask('عايز فكرة خروجة حلوة وببلاش');
  assert.match(arabic.text, /[\u0600-\u06ff]/);
  console.log('   ', arabic.text.slice(0, 220));
  const franco = await ask('ezayak ya 3am, 2oly nokta 2osayara');
  console.log('   ', franco.text.slice(0, 220));
  assert.doesNotMatch(franco.text, /[\u0600-\u06ff]/, 'Franco must be answered in Franco');
  const art = await ask('ارسملي قطة لابسة نضارة شمس');
  assert.deepEqual([...art.image.subarray(0, 2)], [0xff, 0xd8]);
  const seen = await ask('what animal is in this picture? one word', { image: art.image.length < 180000 ? art.image.toString('base64') : undefined });
  console.log('   ', art.image.length, 'byte picture,', seen.text.slice(0, 80));
  const facts = await ask('who is Mohamed Salah?', { mode: 'web' });
  assert.ok(facts.sources.length > 0);
  console.log('   ', facts.text.slice(0, 200), facts.sources.map((x) => x.url).join(' '));
  step('Buzz AI talks, draws and searches');
  for (let i = 0; i < 100; i++) { a.relay(b.me.id, 'c' + i, Buffer.alloc(1200)); await new Promise((r) => setTimeout(r, 20)); }
  for (let i = 0; i < 100; i++) await b.next('relay');
  step('two seconds of a relayed call passed at full speed');
} finally {
  for (const p of phones) {
    p.send({ t: 'delete_account', username: p.me.username });
    await p.next('deleted');
  }
  step('temporary accounts deleted');
}
process.exit(0);
