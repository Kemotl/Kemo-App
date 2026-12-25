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
} finally {
  for (const p of phones) {
    p.send({ t: 'delete_account', username: p.me.username });
    await p.next('deleted');
  }
  step('temporary accounts deleted');
}
process.exit(0);
