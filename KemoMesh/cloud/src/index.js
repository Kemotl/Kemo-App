// Online chat server for Cloudflare Workers.
// It knows usernames, friendships and who is online. Message contents arrive already encrypted by the phones.
//
// Text frames are JSON commands. Binary frames are [type][header length, 2 bytes][header JSON][encrypted payload]:
//   type 1  message: stored until the receiver confirms it
//   type 2  live data (call setup, typing, file pieces): passed on now or refused, never stored
import { DurableObject } from 'cloudflare:workers';
import { newChallenge, ownsKey, googleAccount } from './identity.js';

const MESSAGE = 1;
const LIVE = 2;
const MAX_PAYLOAD = 256 * 1024;
const MAX_COMMAND = 16 * 1024;
const MAILBOX_BYTES = 20 * 1024 * 1024;
const MAX_FRIENDS = 2000;
const MAX_OPEN_REQUESTS = 50;
const DAY = 24 * 3600_000;
const KEEP_MESSAGES = 30 * DAY;
const LOGIN_WINDOW = 30_000;
// Each connection has a budget. A message or file piece costs 1, a command costs 4.
const BUDGET = 240;
const BUDGET_PER_SECOND = 50;
const COMMAND_COST = 4;
const MAX_ACKS = 500;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY, pub TEXT NOT NULL UNIQUE, username TEXT NOT NULL UNIQUE, name TEXT NOT NULL, color TEXT NOT NULL,
  google TEXT UNIQUE, created INTEGER NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS friends (
  owner TEXT NOT NULL REFERENCES accounts(id), friend TEXT NOT NULL REFERENCES accounts(id), since INTEGER NOT NULL,
  PRIMARY KEY (owner, friend), CHECK (owner <> friend)
) STRICT;
CREATE TABLE IF NOT EXISTS requests (
  sender TEXT NOT NULL REFERENCES accounts(id), receiver TEXT NOT NULL REFERENCES accounts(id), at INTEGER NOT NULL,
  PRIMARY KEY (sender, receiver)
) STRICT;
CREATE INDEX IF NOT EXISTS requests_receiver ON requests(receiver);
CREATE TABLE IF NOT EXISTS blocks (
  owner TEXT NOT NULL REFERENCES accounts(id), blocked TEXT NOT NULL REFERENCES accounts(id), PRIMARY KEY (owner, blocked)
) STRICT;
CREATE TABLE IF NOT EXISTS mailbox (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, receiver TEXT NOT NULL REFERENCES accounts(id), sender TEXT NOT NULL REFERENCES accounts(id),
  id TEXT NOT NULL, payload BLOB NOT NULL, size INTEGER NOT NULL, at INTEGER NOT NULL, UNIQUE (receiver, sender, id)
) STRICT;
CREATE TABLE IF NOT EXISTS signups (ip TEXT NOT NULL, at INTEGER NOT NULL) STRICT;
CREATE INDEX IF NOT EXISTS signups_ip ON signups(ip, at);
`;

const normal = (u) => (typeof u === 'string' ? u.trim().toLowerCase().replace(/\s+/g, '_') : '');
const validUsername = (u) => /^[a-z0-9_.]{3,20}$/.test(u);
const validId = (id) => typeof id === 'string' && /^[\w-]{1,64}$/.test(id);
const person = ({ id, username, name, color, pub }) => ({ id, username, name, color, pub });

class Refused extends Error {
  constructor(code) { super(code); this.code = code; }
}

function readFrame(buf) {
  const b = new Uint8Array(buf);
  if (b.length < 3) return null;
  const n = (b[1] << 8) | b[2];
  if (b.length < 3 + n) return null;
  try {
    const h = JSON.parse(new TextDecoder().decode(b.subarray(3, 3 + n)));
    return h && typeof h === 'object' ? { type: b[0], to: h.to, id: h.id, payload: b.slice(3 + n) } : null;
  } catch {
    return null;
  }
}

function writeFrame(type, header, payload) {
  const h = new TextEncoder().encode(JSON.stringify(header));
  const out = new Uint8Array(3 + h.length + payload.byteLength);
  out.set([type, h.length >> 8, h.length & 255]);
  out.set(h, 3);
  out.set(new Uint8Array(payload), 3 + h.length);
  return out;
}

export class Hub extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(SCHEMA);
    this.online = new Map(); // account id -> socket
    this.budget = new WeakMap(); // socket -> { left, at }
    this.busy = new WeakSet(); // sockets in the middle of signing in
    for (const ws of ctx.getWebSockets()) { // the object may have slept while phones stayed connected
      const { id } = ws.deserializeAttachment() ?? {};
      if (id) this.online.set(id, ws);
    }
  }

  all(q, ...args) { return this.sql.exec(q, ...args).toArray(); }
  one(q, ...args) { return this.all(q, ...args)[0]; }

  // ---------- connections ----------
  async fetch(request) {
    const { 0: client, 1: ws } = new WebSocketPair();
    const c = await newChallenge();
    this.ctx.acceptWebSocket(ws);
    ws.serializeAttachment({ at: Date.now(), ip: request.headers.get('CF-Connecting-IP') ?? 'unknown', nonce: c.nonce, spriv: c.spriv });
    this.say(ws, { t: 'challenge', spub: c.spub, nonce: c.nonce });
    const alarm = await this.ctx.storage.getAlarm();
    if (alarm === null || alarm > Date.now() + LOGIN_WINDOW) await this.ctx.storage.setAlarm(Date.now() + LOGIN_WINDOW);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, data) {
    if (ws.readyState !== WebSocket.OPEN) return; // already cut off; drop what was still on its way
    if (!this.spend(ws, typeof data === 'string' ? COMMAND_COST : 1)) return ws.close(1008, 'too fast');
    const s = ws.deserializeAttachment();
    try {
      if (typeof data !== 'string') return s.id ? this.onFrame(s.id, ws, data) : this.say(ws, { t: 'error', code: 'login_first' });
      if (data.length > MAX_COMMAND) return ws.close(1009, 'too big');
      let m;
      try { m = JSON.parse(data); } catch { throw new Refused('bad_request'); }
      await this.onCommand(ws, s, m);
    } catch (e) {
      if (!(e instanceof Refused)) console.error('command failed', e.stack);
      this.say(ws, { t: 'error', code: e instanceof Refused ? e.code : 'server_error' });
    }
  }

  webSocketClose(ws) {
    ws.close(); // completes the goodbye; without it the phone waits for a timeout
    this.left(ws);
  }
  webSocketError(ws) { this.left(ws); }

  left(ws) {
    const { id } = ws.deserializeAttachment() ?? {};
    if (!id || this.online.get(id) !== ws) return;
    this.online.delete(id);
    this.tellFriends(id, { t: 'presence', id, on: false });
  }

  async alarm() {
    const now = Date.now();
    let waiting = false;
    for (const ws of this.ctx.getWebSockets()) {
      const s = ws.deserializeAttachment();
      if (s.id) continue;
      if (now - s.at >= LOGIN_WINDOW) ws.close(1008, 'sign in first');
      else waiting = true;
    }
    this.sql.exec('DELETE FROM mailbox WHERE at < ?', now - KEEP_MESSAGES);
    this.sql.exec('DELETE FROM signups WHERE at < ?', now - DAY);
    await this.ctx.storage.setAlarm(now + (waiting ? LOGIN_WINDOW : DAY / 4));
  }

  spend(ws, cost) {
    const now = Date.now();
    const b = this.budget.get(ws) ?? { left: BUDGET, at: now };
    b.left = Math.min(BUDGET, b.left + ((now - b.at) / 1000) * BUDGET_PER_SECOND) - cost;
    b.at = now;
    this.budget.set(ws, b);
    return b.left >= 0;
  }

  say(ws, o) {
    if (ws?.readyState === WebSocket.OPEN) ws.send(typeof o === 'object' && !(o instanceof Uint8Array) ? JSON.stringify(o) : o);
  }
  tell(id, o) { this.say(this.online.get(id), o); }
  tellFriends(id, o) { for (const { friend } of this.all('SELECT friend FROM friends WHERE owner = ?', id)) this.tell(friend, o); }

  // ---------- commands ----------
  async onCommand(ws, s, m) {
    const before = { hello: this.hello, check: this.check, register: this.register, recover: this.recover };
    const after = {
      check: this.check, find: this.find, request: this.request, accept: this.accept, decline: this.decline,
      remove: this.remove, block: this.block, unblock: this.unblock, ack: this.ack, delete_account: this.deleteAccount,
    };
    const t = m && typeof m === 'object' ? m.t : undefined;
    if (s.id) {
      if (!Object.hasOwn(after, t)) throw new Refused('bad_request');
      return after[t].call(this, ws, s, m);
    }
    if (!Object.hasOwn(before, t) || (t !== 'hello' && !s.pub)) throw new Refused(Object.hasOwn(after, t) ? 'login_first' : 'bad_request');
    if (this.busy.has(ws)) throw new Refused('busy');
    this.busy.add(ws);
    try { await before[t].call(this, ws, s, m); } finally { this.busy.delete(ws); }
  }

  async hello(ws, s, m) {
    if (s.pub) throw new Refused('bad_request');
    if (!(await ownsKey(m.pub, m.tag, s))) {
      this.say(ws, { t: 'error', code: 'bad_auth' });
      return ws.close(1008, 'bad_auth');
    }
    const next = { at: s.at, ip: s.ip, pub: m.pub };
    ws.serializeAttachment(next);
    const a = this.one('SELECT id FROM accounts WHERE pub = ?', m.pub);
    if (a) this.welcome(ws, next, a.id);
    else this.say(ws, { t: 'new' });
  }

  check(ws, s, m) {
    const u = normal(m.username);
    this.say(ws, { t: 'check', username: u, free: validUsername(u) && !this.one('SELECT 1 FROM accounts WHERE username = ?', u) });
  }

  /** Returns the Google id, or null for a device-only account. */
  async proof(p, s) {
    if (p?.kind === 'google') {
      const id = await googleAccount(p.token, s.pub, this.env);
      if (!id) throw new Refused('bad_proof');
      return id;
    }
    if (p?.kind !== 'device') throw new Refused('bad_proof');
    if (this.env.ALLOW_DEVICE_ACCOUNTS !== 'true') throw new Refused('google_required');
    return null;
  }

  async register(ws, s, m) {
    const username = normal(m.username);
    if (!validUsername(username)) throw new Refused('bad_username');
    const name = typeof m.name === 'string' ? m.name.trim() : '';
    if (name.length > 30 || /\p{Cc}/u.test(name)) throw new Refused('bad_name');
    if (typeof m.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(m.color)) throw new Refused('bad_color');
    const google = await this.proof(m.proof, s);
    // From here to the insert nothing waits, so two phones cannot take the same name.
    const mine = google && this.one('SELECT username FROM accounts WHERE google = ?', google);
    if (mine) return this.say(ws, { t: 'exists', username: mine.username });
    if (this.one('SELECT 1 FROM accounts WHERE username = ?', username)) throw new Refused('username_taken');
    const now = Date.now();
    const { n } = this.one('SELECT COUNT(*) AS n FROM signups WHERE ip = ? AND at > ?', s.ip, now - DAY);
    if (n >= Number(this.env.MAX_ACCOUNTS_PER_IP_PER_DAY)) throw new Refused('too_many_accounts');
    const id = crypto.randomUUID();
    this.ctx.storage.transactionSync(() => {
      this.sql.exec('INSERT INTO accounts (id, pub, username, name, color, google, created) VALUES (?, ?, ?, ?, ?, ?, ?)', id, s.pub, username, name || username, m.color, google, now);
      this.sql.exec('INSERT INTO signups (ip, at) VALUES (?, ?)', s.ip, now);
    });
    this.welcome(ws, s, id);
  }

  /** Moves a Google account to this phone. Waiting messages were encrypted for the old key, so friends must send them again. */
  async recover(ws, s, m) {
    if (m.proof?.kind !== 'google') throw new Refused('bad_proof');
    const google = await this.proof(m.proof, s);
    const a = this.one('SELECT id FROM accounts WHERE google = ?', google);
    if (!a) throw new Refused('not_found');
    this.ctx.storage.transactionSync(() => {
      this.sql.exec('UPDATE accounts SET pub = ? WHERE id = ?', s.pub, a.id);
      this.sql.exec('DELETE FROM mailbox WHERE receiver = ?', a.id);
    });
    this.tellFriends(a.id, { t: 'key_changed', id: a.id, pub: s.pub });
    this.welcome(ws, s, a.id);
  }

  welcome(ws, s, id) {
    const old = this.online.get(id);
    this.online.set(id, ws);
    ws.serializeAttachment({ ...s, id });
    if (old) {
      this.say(old, { t: 'replaced' });
      old.close(1000, 'replaced');
    } else this.tellFriends(id, { t: 'presence', id, on: true });
    const friends = this.all('SELECT a.* FROM friends f JOIN accounts a ON a.id = f.friend WHERE f.owner = ? ORDER BY f.since', id);
    this.say(ws, {
      t: 'welcome',
      me: person(this.one('SELECT * FROM accounts WHERE id = ?', id)),
      friends: friends.map((f) => ({ ...person(f), on: this.online.has(f.id) })),
      requests: this.all('SELECT a.* FROM requests r JOIN accounts a ON a.id = r.sender WHERE r.receiver = ? ORDER BY r.at', id).map(person),
    });
    for (const r of this.sql.exec('SELECT sender, id, at, payload FROM mailbox WHERE receiver = ? ORDER BY seq', id)) {
      this.say(ws, writeFrame(MESSAGE, { from: r.sender, id: r.id, at: r.at }, r.payload));
    }
  }

  /** The username must be repeated, so a slip in the app cannot delete an account. */
  deleteAccount(ws, s, m) {
    if (normal(m.username) !== this.one('SELECT username FROM accounts WHERE id = ?', s.id).username) throw new Refused('confirm_username');
    this.tellFriends(s.id, { t: 'removed', id: s.id });
    this.ctx.storage.transactionSync(() => {
      this.sql.exec('DELETE FROM friends WHERE owner = ? OR friend = ?', s.id, s.id);
      this.sql.exec('DELETE FROM requests WHERE sender = ? OR receiver = ?', s.id, s.id);
      this.sql.exec('DELETE FROM blocks WHERE owner = ? OR blocked = ?', s.id, s.id);
      this.sql.exec('DELETE FROM mailbox WHERE sender = ? OR receiver = ?', s.id, s.id);
      this.sql.exec('DELETE FROM accounts WHERE id = ?', s.id);
    });
    this.online.delete(s.id);
    this.say(ws, { t: 'deleted' });
    ws.close(1000, 'deleted');
  }

  // ---------- friends ----------
  areFriends(a, b) { return typeof b === 'string' && !!this.one('SELECT 1 FROM friends WHERE owner = ? AND friend = ?', a, b); }
  byName(username) { return this.one('SELECT * FROM accounts WHERE username = ?', normal(username)); }

  find(ws, s, m) {
    const u = this.byName(m.username);
    this.say(ws, { t: 'found', username: normal(m.username), user: u ? person(u) : null });
  }

  request(ws, s, m) {
    const u = this.byName(m.username);
    if (!u) throw new Refused('not_found');
    if (u.id === s.id) throw new Refused('thats_you');
    if (this.areFriends(s.id, u.id)) throw new Refused('already_friends');
    if (this.one('SELECT 1 FROM requests WHERE sender = ? AND receiver = ?', u.id, s.id)) return this.join(s.id, u.id);
    if (this.one('SELECT COUNT(*) AS n FROM requests WHERE sender = ?', s.id).n >= MAX_OPEN_REQUESTS) throw new Refused('too_many_requests');
    // A blocked person gets the normal answer, so blocking stays private.
    if (!this.one('SELECT 1 FROM blocks WHERE owner = ? AND blocked = ?', u.id, s.id)) {
      const isNew = this.sql.exec('INSERT OR IGNORE INTO requests (sender, receiver, at) VALUES (?, ?, ?)', s.id, u.id, Date.now()).rowsWritten > 0;
      if (isNew) this.tell(u.id, { t: 'request', user: person(this.one('SELECT * FROM accounts WHERE id = ?', s.id)) });
    }
    this.say(ws, { t: 'requested', user: person(u) });
  }

  accept(ws, s, m) {
    if (typeof m.id !== 'string' || !this.one('SELECT 1 FROM requests WHERE sender = ? AND receiver = ?', m.id, s.id)) throw new Refused('no_request');
    this.join(s.id, m.id);
  }

  join(a, b) {
    for (const x of [a, b]) if (this.one('SELECT COUNT(*) AS n FROM friends WHERE owner = ?', x).n >= MAX_FRIENDS) throw new Refused('too_many_friends');
    this.ctx.storage.transactionSync(() => {
      const now = Date.now();
      this.sql.exec('DELETE FROM requests WHERE (sender = ? AND receiver = ?) OR (sender = ? AND receiver = ?)', a, b, b, a);
      this.sql.exec('INSERT OR IGNORE INTO friends (owner, friend, since) VALUES (?, ?, ?), (?, ?, ?)', a, b, now, b, a, now);
    });
    for (const [x, y] of [[a, b], [b, a]]) this.tell(x, { t: 'friend', user: { ...person(this.one('SELECT * FROM accounts WHERE id = ?', y)), on: this.online.has(y) } });
  }

  decline(ws, s, m) {
    if (typeof m.id !== 'string') throw new Refused('bad_request');
    this.sql.exec('DELETE FROM requests WHERE sender = ? AND receiver = ?', m.id, s.id);
    this.say(ws, { t: 'declined', id: m.id });
  }

  part(a, b) {
    const were = this.areFriends(a, b);
    this.ctx.storage.transactionSync(() => {
      for (const [x, y] of [[a, b], [b, a]]) {
        this.sql.exec('DELETE FROM friends WHERE owner = ? AND friend = ?', x, y);
        this.sql.exec('DELETE FROM requests WHERE sender = ? AND receiver = ?', x, y);
        this.sql.exec('DELETE FROM mailbox WHERE receiver = ? AND sender = ?', x, y);
      }
    });
    if (were) {
      this.tell(a, { t: 'removed', id: b });
      this.tell(b, { t: 'removed', id: a });
    }
  }

  remove(ws, s, m) {
    if (!this.areFriends(s.id, m.id)) throw new Refused('not_friends');
    this.part(s.id, m.id);
  }

  block(ws, s, m) {
    if (typeof m.id !== 'string' || m.id === s.id || !this.one('SELECT 1 FROM accounts WHERE id = ?', m.id)) throw new Refused('not_found');
    this.sql.exec('INSERT OR IGNORE INTO blocks (owner, blocked) VALUES (?, ?)', s.id, m.id);
    this.part(s.id, m.id);
    this.say(ws, { t: 'blocked', id: m.id });
  }

  unblock(ws, s, m) {
    if (typeof m.id !== 'string') throw new Refused('bad_request');
    this.sql.exec('DELETE FROM blocks WHERE owner = ? AND blocked = ?', s.id, m.id);
    this.say(ws, { t: 'unblocked', id: m.id });
  }

  // ---------- messages ----------
  onFrame(me, ws, data) {
    const f = readFrame(data);
    if (!f || (f.type !== MESSAGE && f.type !== LIVE)) throw new Refused('bad_request');
    const refuse = (code) => this.say(ws, { t: f.type === MESSAGE ? 'send_error' : 'relay_error', to: String(f.to).slice(0, 64), id: String(f.id).slice(0, 64), code });
    if (!validId(f.id)) return refuse('bad_id');
    if (!this.areFriends(me, f.to)) return refuse('not_friends');
    if (f.payload.byteLength > MAX_PAYLOAD) return refuse('too_big');
    if (f.type === LIVE) {
      if (!this.online.has(f.to)) return refuse('offline');
      return this.tell(f.to, writeFrame(LIVE, { from: me, id: f.id }, f.payload));
    }
    if (!this.one('SELECT 1 FROM mailbox WHERE receiver = ? AND sender = ? AND id = ?', f.to, me, f.id)) {
      const { used } = this.one('SELECT COALESCE(SUM(size), 0) AS used FROM mailbox WHERE receiver = ?', f.to);
      if (used + f.payload.byteLength > MAILBOX_BYTES) return refuse('mailbox_full');
      const at = Date.now();
      this.sql.exec('INSERT INTO mailbox (receiver, sender, id, payload, size, at) VALUES (?, ?, ?, ?, ?, ?)', f.to, me, f.id, f.payload.buffer, f.payload.byteLength, at);
      this.tell(f.to, writeFrame(MESSAGE, { from: me, id: f.id, at }, f.payload));
    }
    this.say(ws, { t: 'stored', to: f.to, id: f.id });
  }

  ack(ws, s, m) {
    if (typeof m.from !== 'string' || !Array.isArray(m.ids) || !m.ids.length || m.ids.length > MAX_ACKS || !m.ids.every(validId)) throw new Refused('bad_request');
    for (const id of m.ids) {
      const gone = this.sql.exec('DELETE FROM mailbox WHERE receiver = ? AND sender = ? AND id = ?', s.id, m.from, id);
      if (gone.rowsWritten > 0) this.tell(m.from, { t: 'delivered', to: s.id, id });
    }
  }
}

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== '/ws') return new Response('Chat server is running\n');
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('This address is for the app\n', { status: 426 });
    return env.HUB.get(env.HUB.idFromName('main')).fetch(request);
  },
};
