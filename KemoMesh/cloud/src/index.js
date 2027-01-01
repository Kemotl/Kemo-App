// Online chat server for Cloudflare Workers.
// It knows usernames, friendships and who is online. Message contents arrive already encrypted by the phones.
//
// Text frames are JSON commands. Binary frames are [type][header length, 2 bytes][header JSON][encrypted payload]:
//   type 1  message: stored until the receiver confirms it
//   type 2  live data (calls, typing, file pieces): passed on now or refused, never stored
//   type 3  one part of the owner's encrypted chat backup
//   type 4  the owner's profile photo (JPEG, visible to anyone who gets its address)
//   type 5  a question for Buzz AI, and its answer
import { DurableObject } from 'cloudflare:workers';
import { newChallenge, ownsKey, googleAccount } from './identity.js';
import { googlePage } from './google.js';
import { AiError, readQuestion, answer, hear } from './ai.js';
import { mailReady, sendCode } from './mail.js';
import { Storage, Away } from './storage.js';

const MESSAGE = 1;
const LIVE = 2;
const BACKUP = 3;
const PHOTO = 4;
const AI = 5;
// The free allowance is shared by everyone, so each person gets a fair part of it. Days are UTC, like the allowance.
const AI_CHATS_PER_DAY = 80;
const AI_IMAGES_PER_DAY = 12;
const MAX_AI_ANSWER = 900 * 1024;
const CODE_LIFE = 15 * 60_000;
const CODES_PER_HOUR = 5;
const TRIES_PER_CODE = 5;
const MAX_PARTS = 40;
const MAX_PHOTO = 60 * 1024;
const HOUR = 3600_000;
const HANDOFF_LIFE = 3 * 60_000;
const TRIES_PER_EMAIL = 10;
const TRIES_PER_IP = 60;
const MAX_PAYLOAD = 256 * 1024;
const MAX_COMMAND = 16 * 1024;
const MAILBOX_BYTES = 20 * 1024 * 1024;
const MAX_FRIENDS = 2000;
const MAX_OPEN_REQUESTS = 50;
const DAY = 24 * 3600_000;
const KEEP_MESSAGES = 30 * DAY;
const LOGIN_WINDOW = 30_000;
// Each connection has a budget. A message or file piece costs 1, a command costs 4.
const BUDGET = 400;
const BUDGET_PER_SECOND = 100; // a relayed call needs about 50 frames a second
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
CREATE TABLE IF NOT EXISTS logins (
  account TEXT PRIMARY KEY REFERENCES accounts(id), email TEXT NOT NULL UNIQUE, auth TEXT NOT NULL, vault TEXT NOT NULL, at INTEGER NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS tries (who TEXT NOT NULL, at INTEGER NOT NULL) STRICT;
CREATE INDEX IF NOT EXISTS tries_who ON tries(who, at);
CREATE TABLE IF NOT EXISTS handoffs (id TEXT PRIMARY KEY, blob TEXT NOT NULL, at INTEGER NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS backups (
  account TEXT NOT NULL REFERENCES accounts(id), draft INTEGER NOT NULL, i INTEGER NOT NULL, n INTEGER NOT NULL, part BLOB NOT NULL,
  PRIMARY KEY (account, draft, i)
) STRICT;
CREATE TABLE IF NOT EXISTS ai_use (account TEXT NOT NULL REFERENCES accounts(id), day INTEGER NOT NULL, chats INTEGER NOT NULL, images INTEGER NOT NULL, PRIMARY KEY (account, day)) STRICT;
CREATE TABLE IF NOT EXISTS codes (email TEXT NOT NULL, pub TEXT NOT NULL, code TEXT NOT NULL, tries INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, pub)) STRICT;
CREATE TABLE IF NOT EXISTS news (seq INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT NOT NULL, at INTEGER NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS photos (id TEXT PRIMARY KEY, account TEXT NOT NULL UNIQUE REFERENCES accounts(id), jpg BLOB NOT NULL) STRICT;
`;

const PHONE = 1, PC = 2;
const slot = (id, pc) => (pc ? id + '#pc' : id);
const normal = (u) => (typeof u === 'string' ? u.trim().toLowerCase().replace(/\s+/g, '_') : '');
const validUsername = (u) => /^[a-z0-9_.]{3,20}$/.test(u);
const validId = (id) => typeof id === 'string' && /^[\w-]{1,64}$/.test(id);
// The one account that may see the others, post news and give a lost account back. Set with: wrangler secret put ADMIN
let admin = '';
const person = ({ id, username, shown, name, color, pub, photo }) => ({ id, username: shown ?? username, name, color, pub, photo, ...(username === admin && { verified: true }) });
const normalEmail = (e) => (typeof e === 'string' ? e.trim().toLowerCase() : '');
const validEmail = (e) => e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);
const validAuth = (a) => typeof a === 'string' && /^[0-9a-f]{64}$/.test(a);
const validBlob = (b) => typeof b === 'string' && b.length > 0 && b.length <= 4096 && /^[A-Za-z0-9+/=]+$/.test(b);
const sha256 = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');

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
    return h && typeof h === 'object' ? { type: b[0], to: h.to, id: h.id, i: h.i, n: h.n, payload: b.slice(3 + n) } : null;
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
    admin = normal(env.ADMIN);
    this.sql = ctx.storage.sql;
    this.sql.exec(SCHEMA);
    const have = new Set(this.all('PRAGMA table_info(accounts)').map((c) => c.name));
    if (!have.has('shown')) this.sql.exec('ALTER TABLE accounts ADD COLUMN shown TEXT'); // the username as typed, with capitals
    if (!have.has('photo')) this.sql.exec('ALTER TABLE accounts ADD COLUMN photo TEXT');
    if (!have.has('pc')) this.sql.exec('ALTER TABLE accounts ADD COLUMN pc INTEGER'); // when a PC last signed in
    if (!this.all('PRAGMA table_info(mailbox)').some((c) => c.name === 'need')) this.sql.exec('ALTER TABLE mailbox ADD COLUMN need INTEGER NOT NULL DEFAULT 1'); // devices still to get it
    this.storage = new Storage(ctx, env);
    this.online = new Map(); // account id (the phone) or id#pc (the PC) -> socket
    this.budget = new WeakMap(); // socket -> { left, at }
    this.busy = new WeakSet(); // sockets in the middle of signing in
    const newest = new Map();
    for (const ws of ctx.getWebSockets()) { // the object may have slept while phones stayed connected
      const { id: account, pc, since = 0 } = ws.deserializeAttachment() ?? {};
      const id = account && slot(account, pc);
      // A socket that was replaced or is closing must not take the place of the live one.
      if (!id || ws.readyState !== WebSocket.OPEN || since < newest.get(id)) continue;
      newest.set(id, since);
      this.online.set(id, ws);
    }
  }

  all(q, ...args) { return this.sql.exec(q, ...args).toArray(); }
  one(q, ...args) { return this.all(q, ...args)[0]; }

  // ---------- connections ----------
  async fetch(request) {
    const photo = /^\/photo\/([0-9a-f]{32})$/.exec(new URL(request.url).pathname);
    if (photo) {
      const row = this.one('SELECT jpg FROM photos WHERE id = ?', photo[1]);
      if (!row) return new Response('Not found\n', { status: 404 });
      return new Response(row.jpg, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' } });
    }
    const { 0: client, 1: ws } = new WebSocketPair();
    const c = await newChallenge();
    this.ctx.acceptWebSocket(ws);
    ws.serializeAttachment({ at: Date.now(), ip: request.headers.get('CF-Connecting-IP') ?? 'unknown', nonce: c.nonce, spriv: c.spriv });
    this.say(ws, { t: 'challenge', spub: c.spub, nonce: c.nonce, mail: mailReady(this.env), google: this.env.GOOGLE_CLIENT_ID || undefined });
    const alarm = await this.ctx.storage.getAlarm();
    if (alarm === null || alarm > Date.now() + LOGIN_WINDOW) await this.ctx.storage.setAlarm(Date.now() + LOGIN_WINDOW);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, data) {
    if (ws.readyState !== WebSocket.OPEN) return; // already cut off; drop what was still on its way
    if (!this.spend(ws, typeof data === 'string' ? COMMAND_COST : 1)) return ws.close(1008, 'too fast');
    const s = ws.deserializeAttachment();
    try {
      if (typeof data !== 'string') return s.id ? await this.onFrame(s.id, ws, data) : this.say(ws, { t: 'error', code: 'login_first' });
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
    const { id, pc } = ws.deserializeAttachment() ?? {};
    if (!id || this.online.get(slot(id, pc)) !== ws) return;
    this.online.delete(slot(id, pc));
    if (!this.isOn(id)) this.tellFriends(id, { t: 'presence', id, on: false });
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
    this.sql.exec('DELETE FROM tries WHERE at < ?', now - HOUR);
    this.sql.exec('DELETE FROM handoffs WHERE at < ?', now - HANDOFF_LIFE);
    this.sql.exec('DELETE FROM codes WHERE at < ?', now - HOUR);
    this.sql.exec('DELETE FROM ai_use WHERE day < ?', Math.floor(now / DAY) - 1);
    let soon = null;
    try { soon = await this.storage.work(); } catch (e) { console.error('storage work failed', e.stack); } // the other chores must go on
    this.warnAdmin();
    await this.ctx.storage.setAlarm(Date.now() + Math.min(waiting ? LOGIN_WINDOW : DAY / 4, soon ?? Infinity));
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
  socketsOf(id) { return [this.online.get(id), this.online.get(slot(id, true))].filter(Boolean); }
  isOn(id) { return this.socketsOf(id).length > 0; }
  tell(id, o) { for (const ws of this.socketsOf(id)) this.say(ws, o); }
  tellFriends(id, o) { for (const { friend } of this.all('SELECT friend FROM friends WHERE owner = ?', id)) this.tell(friend, o); }

  // ---------- commands ----------
  async onCommand(ws, s, m) {
    const before = { hello: this.hello, check: this.check, register: this.register, recover: this.recover, login: this.login, handoff_get: this.handoffGet, mail_code: this.mailCode };
    const after = {
      check: this.check, find: this.find, request: this.request, accept: this.accept, decline: this.decline,
      remove: this.remove, block: this.block, unblock: this.unblock, ack: this.ack, delete_account: this.deleteAccount,
      admin_list: this.adminList, admin_news: this.adminNews, admin_move: this.adminMove, admin_storage: this.adminStorage,
      set_login: this.setLogin, set_profile: this.setProfile, handoff_put: this.handoffPut, restore: this.restore, mail_code: this.mailCode, set_google: this.setGoogle,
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
    const next = { at: s.at, ip: s.ip, pub: m.pub, ...(m.pc === true && { pc: true }) };
    ws.serializeAttachment(next);
    const a = this.one('SELECT id FROM accounts WHERE pub = ?', m.pub);
    if (a) this.welcome(ws, next, a.id);
    else this.say(ws, { t: 'new' });
  }

  check(ws, s, m) {
    const u = normal(m.username);
    this.say(ws, { t: 'check', username: u, free: validUsername(u) && !this.one('SELECT 1 FROM accounts WHERE username = ?', u) });
  }

  /** Checks who may own the account. Returns { google } or { login }, either may be missing for a device-only account. */
  async proof(p, s) {
    if (p?.kind === 'email') {
      const login = await this.loginOf(p);
      await this.checkCode(login.email, s.pub, p.code);
      return { login };
    }
    if (p?.kind === 'google') {
      const id = await googleAccount(p.token, s.pub, this.env);
      if (!id) throw new Refused('bad_proof');
      return { google: id };
    }
    if (p?.kind !== 'device') throw new Refused('bad_proof');
    if (this.env.ALLOW_DEVICE_ACCOUNTS !== 'true') throw new Refused('login_required');
    return {};
  }

  /** Emails a code to prove the address is real. Accounts that already exist never need one. */
  async mailCode(ws, s, m) {
    const email = normalEmail(m.email);
    if (!validEmail(email)) throw new Refused('bad_email');
    if (!mailReady(this.env)) return this.say(ws, { t: 'code_sent', needed: false });
    const owner = this.one('SELECT account FROM logins WHERE email = ?', email);
    if (owner && owner.account !== s.id) throw new Refused('email_taken');
    await this.emailCode(s, email);
    this.say(ws, { t: 'code_sent', needed: true });
  }

  async emailCode(s, email) {
    const pub = s.pub ?? this.one('SELECT pub FROM accounts WHERE id = ?', s.id).pub;
    const since = Date.now() - HOUR;
    for (const who of ['m:' + email, 'n:' + s.ip]) if (this.one('SELECT COUNT(*) AS n FROM tries WHERE who = ? AND at > ?', who, since).n >= CODES_PER_HOUR * (who[0] === 'n' ? 4 : 1)) throw new Refused('too_many_codes');
    this.sql.exec('INSERT INTO tries (who, at) VALUES (?, ?), (?, ?)', 'm:' + email, Date.now(), 'n:' + s.ip, Date.now());
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0');
    this.sql.exec('INSERT OR REPLACE INTO codes (email, pub, code, tries, at) VALUES (?, ?, ?, 0, ?)', email, pub, await sha256(email + code), Date.now());
    try { await sendCode(this.env, email, code); } catch (e) {
      console.error('could not send the code', e.message);
      throw new Refused('mail_failed');
    }
  }

  async checkCode(email, pub, code) {
    if (!mailReady(this.env)) return;
    const given = await sha256(email + (typeof code === 'string' ? code.trim() : ''));
    const row = this.one('SELECT code, tries FROM codes WHERE email = ? AND pub = ? AND at > ?', email, pub, Date.now() - CODE_LIFE);
    if (!code || !row) throw new Refused('code_needed');
    if (row.tries >= TRIES_PER_CODE) throw new Refused('code_needed');
    if (row.code !== given) {
      this.sql.exec('UPDATE codes SET tries = tries + 1 WHERE email = ? AND pub = ?', email, pub);
      throw new Refused('bad_code');
    }
  }

  /** The phone sends a value derived from the password, never the password. The vault is the account's key, sealed by the same password. */
  async loginOf(p) {
    const email = normalEmail(p.email);
    if (!validEmail(email)) throw new Refused('bad_email');
    if (!validAuth(p.auth) || !validBlob(p.vault)) throw new Refused('bad_proof');
    return { email, auth: await sha256(email + p.auth), vault: p.vault };
  }

  async login(ws, s, m) {
    const email = normalEmail(m.email);
    if (!validEmail(email) || !validAuth(m.auth)) throw new Refused('bad_login');
    const auth = await sha256(email + m.auth);
    const since = Date.now() - HOUR;
    const tries = (who) => this.one('SELECT COUNT(*) AS n FROM tries WHERE who = ? AND at > ?', who, since).n;
    if (tries('e:' + email) >= TRIES_PER_EMAIL || tries('i:' + s.ip) >= TRIES_PER_IP) throw new Refused('too_many_tries');
    const row = this.one('SELECT vault FROM logins WHERE email = ? AND auth = ?', email, auth);
    if (!row) {
      this.sql.exec('INSERT INTO tries (who, at) VALUES (?, ?), (?, ?)', 'e:' + email, Date.now(), 'i:' + s.ip, Date.now());
      throw new Refused('bad_login'); // the same answer whether the email or the password is wrong
    }
    if (mailReady(this.env)) { // the password alone is not enough: the mailbox must be theirs too
      if (!m.code) {
        await this.emailCode(s, email);
        throw new Refused('code_needed');
      }
      await this.checkCode(email, s.pub, m.code);
      this.sql.exec('DELETE FROM codes WHERE email = ? AND pub = ?', email, s.pub);
    }
    this.say(ws, { t: 'vault', vault: row.vault });
  }

  async setLogin(ws, s, m) {
    const l = await this.loginOf(m);
    const now = this.one('SELECT email FROM logins WHERE account = ?', s.id)?.email;
    if (now !== l.email) await this.checkCode(l.email, this.one('SELECT pub FROM accounts WHERE id = ?', s.id).pub, m.code); // a new password for the same email needs no code
    this.saveLogin(s.id, l);
    this.say(ws, { t: 'login_set', email: l.email });
  }

  /** An account that already exists can also be opened with Google from now on. */
  async setGoogle(ws, s, m) {
    const { pub } = this.one('SELECT pub FROM accounts WHERE id = ?', s.id);
    const google = await googleAccount(m.token, pub, this.env);
    if (!google) throw new Refused('bad_proof');
    const owner = this.one('SELECT id FROM accounts WHERE google = ?', google);
    if (owner && owner.id !== s.id) throw new Refused('google_taken');
    this.sql.exec('UPDATE accounts SET google = ? WHERE id = ?', google, s.id);
    this.say(ws, { t: 'google_set' });
  }

  saveLogin(id, l) {
    const owner = this.one('SELECT account FROM logins WHERE email = ?', l.email);
    if (owner && owner.account !== id) throw new Refused('email_taken');
    this.sql.exec('INSERT OR REPLACE INTO logins (account, email, auth, vault, at) VALUES (?, ?, ?, ?, ?)', id, l.email, l.auth, l.vault, Date.now());
  }

  /** Signing in by QR: the old phone leaves its key here, sealed with a secret that is only in the QR code. One use, three minutes. */
  handoffPut(ws, s, m) {
    if (!validId(m.id) || m.id.length < 32 || !validBlob(m.blob)) throw new Refused('bad_request');
    this.sql.exec('DELETE FROM handoffs WHERE at < ?', Date.now() - HANDOFF_LIFE);
    this.sql.exec('INSERT OR REPLACE INTO handoffs (id, blob, at) VALUES (?, ?, ?)', m.id, m.blob, Date.now());
    this.say(ws, { t: 'handoff_ready' });
  }

  handoffGet(ws, s, m) {
    const row = validId(m.id) && this.one('SELECT blob FROM handoffs WHERE id = ? AND at > ?', m.id, Date.now() - HANDOFF_LIFE);
    if (!row) throw new Refused('not_found');
    this.sql.exec('DELETE FROM handoffs WHERE id = ?', m.id);
    this.say(ws, { t: 'handoff', blob: row.blob });
  }

  async register(ws, s, m) {
    const username = normal(m.username);
    if (!validUsername(username)) throw new Refused('bad_username');
    const shown = m.username.trim().replace(/\s+/g, '_');
    const name = this.checkProfile(m);
    const { google = null, login } = await this.proof(m.proof, s);
    // From here to the insert nothing waits, so two phones cannot take the same name.
    const mine = google && this.one('SELECT username FROM accounts WHERE google = ?', google);
    if (mine) return this.say(ws, { t: 'exists', username: mine.username });
    if (this.one('SELECT 1 FROM accounts WHERE username = ?', username)) throw new Refused('username_taken');
    if (login && this.one('SELECT 1 FROM logins WHERE email = ?', login.email)) throw new Refused('email_taken');
    const now = Date.now();
    const { n } = this.one('SELECT COUNT(*) AS n FROM signups WHERE ip = ? AND at > ?', s.ip, now - DAY);
    if (n >= Number(this.env.MAX_ACCOUNTS_PER_IP_PER_DAY)) throw new Refused('too_many_accounts');
    const id = crypto.randomUUID();
    this.ctx.storage.transactionSync(() => {
      this.sql.exec('INSERT INTO accounts (id, pub, username, shown, name, color, google, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', id, s.pub, username, shown, name || shown, m.color, google, now);
      if (login) this.saveLogin(id, login);
      this.sql.exec('INSERT INTO signups (ip, at) VALUES (?, ?)', s.ip, now);
    });
    this.welcome(ws, s, id);
  }

  /** Moves a Google account to this phone. Waiting messages were encrypted for the old key, so friends must send them again. */
  async recover(ws, s, m) {
    if (m.proof?.kind !== 'google') throw new Refused('bad_proof');
    const { google } = await this.proof(m.proof, s);
    const a = this.one('SELECT id FROM accounts WHERE google = ?', google);
    if (!a) throw new Refused('not_found');
    this.ctx.storage.transactionSync(() => {
      this.sql.exec('UPDATE accounts SET pub = ? WHERE id = ?', s.pub, a.id);
      this.sql.exec('DELETE FROM mailbox WHERE receiver = ?', a.id);
    });
    this.online.get(slot(a.id, true))?.close(1000, 'moved');
    this.online.delete(slot(a.id, true));
    this.tellFriends(a.id, { t: 'key_changed', id: a.id, pub: s.pub });
    this.welcome(ws, s, a.id);
  }

  welcome(ws, s, id) {
    const key = slot(id, s.pc);
    const old = this.online.get(key);
    const wasOn = this.isOn(id);
    this.online.set(key, ws);
    if (s.pc) this.sql.exec('UPDATE accounts SET pc = ? WHERE id = ?', Date.now(), id);
    ws.serializeAttachment({ ...s, id, since: Date.now() });
    if (old) {
      this.say(old, { t: 'replaced' });
      old.close(1000, 'replaced');
    } else if (!wasOn) this.tellFriends(id, { t: 'presence', id, on: true });
    const friends = this.all('SELECT a.* FROM friends f JOIN accounts a ON a.id = f.friend WHERE f.owner = ? ORDER BY f.since', id);
    this.say(ws, {
      t: 'welcome',
      me: person(this.one('SELECT * FROM accounts WHERE id = ?', id)),
      login: this.one('SELECT email FROM logins WHERE account = ?', id)?.email ?? null,
      google: !!this.one('SELECT google FROM accounts WHERE id = ?', id).google,
      friends: friends.map((f) => ({ ...person(f), on: this.isOn(f.id) })),
      requests: this.all('SELECT a.* FROM requests r JOIN accounts a ON a.id = r.sender WHERE r.receiver = ? ORDER BY r.at', id).map(person),
    });
    for (const r of this.sql.exec('SELECT sender, id, at, payload FROM mailbox WHERE receiver = ? AND need & ? ORDER BY seq', id, s.pc ? PC : PHONE)) {
      this.say(ws, writeFrame(MESSAGE, { from: r.sender, id: r.id, at: r.at }, r.payload));
    }
    for (const n of this.all('SELECT seq, text, at FROM news WHERE at > ? ORDER BY seq DESC LIMIT 3', Date.now() - KEEP_MESSAGES).reverse()) this.say(ws, { t: 'news', ...n });
    if (admin && this.one('SELECT username FROM accounts WHERE id = ?', id).username === admin) this.warnAdmin();
  }

  // ---------- admin ----------
  mustBeAdmin(id) {
    if (!admin || this.one('SELECT username FROM accounts WHERE id = ?', id).username !== admin) throw new Refused('not_admin');
  }

  adminList(ws, s) {
    this.mustBeAdmin(s.id);
    const { n } = this.one('SELECT COUNT(*) AS n FROM accounts');
    const users = this.all('SELECT id, username, shown, name, created FROM accounts ORDER BY created DESC LIMIT 500')
      .map((a) => ({ username: a.shown ?? a.username, name: a.name, created: a.created, on: this.isOn(a.id) }));
    this.say(ws, { t: 'admin_list', count: n, users });
  }

  /** Where the backups are, the rules for moving them, and moving them by hand. Sizes and dates only: the backups are locked. */
  async adminStorage(ws, s, m) {
    this.mustBeAdmin(s.id);
    const st = this.storage;
    if (m.do === 'list') {
      if (!st.layer(m.layer) || !Number.isInteger(m.after ?? 0) || m.after < 0) throw new Refused('bad_request');
      return this.say(ws, { t: 'admin_backups', layer: m.layer, list: st.list(m.layer, m.after ?? 0) });
    }
    if (m.do === 'show') await st.tidy();
    else if (m.do === 'rules') { if (!st.setRules(m.rules)) throw new Refused('bad_request'); } else if (m.do === 'pause') {
      if (!st.layer(m.layer) || m.layer === 1 || typeof m.on !== 'boolean') throw new Refused('bad_request');
      st.setOn(m.layer, m.on);
    } else if (m.do === 'move') {
      if (!st.layer(m.from) || !st.layer(m.to) || m.from === m.to) throw new Refused('bad_request');
      // taking backups out of a paused layer is allowed: that is how it is emptied
      if (!st.layer(m.from).ready || !st.usable(st.layer(m.to))) throw new Refused('layer_off');
      if (m.username === undefined) st.start(m.from, m.to);
      else {
        const who = this.byName(m.username);
        if (!who) throw new Refused('not_found');
        await st.moveAll(st.all('SELECT account, size FROM stored WHERE account = ? AND layer = ?', who.id, m.from), m.from, m.to);
        await st.tidy();
      }
    } else throw new Refused('bad_request');
    if (m.do === 'rules' || (m.do === 'move' && m.username === undefined)) {
      const soon = await st.work();
      if (soon) await this.ctx.storage.setAlarm(Date.now() + soon);
    }
    this.say(ws, { t: 'admin_storage', ...st.view() });
    this.warnAdmin();
  }

  /** Tells the admin once about each place that is nearly full. Someone who is away hears it at the next connection. */
  warnAdmin() {
    const boss = admin && this.one('SELECT id FROM accounts WHERE username = ?', admin);
    if (!boss || !this.isOn(boss.id)) return;
    for (const w of this.storage.untold()) {
      this.tell(boss.id, { t: 'admin_warning', ...w });
      this.storage.told(w.layer);
    }
  }

  adminNews(ws, s, m) {
    this.mustBeAdmin(s.id);
    const text = typeof m.text === 'string' ? m.text.trim() : '';
    if (!text || text.length > 500) throw new Refused('bad_request');
    const at = Date.now();
    const { seq } = this.one('INSERT INTO news (text, at) VALUES (?, ?) RETURNING seq', text, at);
    for (const to of this.online.values()) this.say(to, { t: 'news', seq, text, at });
    this.say(ws, { t: 'admin_done' });
  }

  /**
   * A friend lost their phone and password: they make a new account, and the old one moves to that phone.
   * The username and friends stay. The old chat backup was sealed with the lost key, so it goes.
   */
  adminMove(ws, s, m) {
    this.mustBeAdmin(s.id);
    const lost = this.byName(m.lost);
    const fresh = this.byName(m.fresh);
    if (!lost || !fresh) throw new Refused('not_found');
    if (lost.id === fresh.id || lost.id === s.id || fresh.id === s.id) throw new Refused('bad_request');
    const open = [lost.id, fresh.id].flatMap((id) => this.socketsOf(id));
    this.tellFriends(fresh.id, { t: 'removed', id: fresh.id });
    this.ctx.storage.transactionSync(() => {
      this.sql.exec('DELETE FROM friends WHERE owner = ? OR friend = ?', fresh.id, fresh.id);
      this.sql.exec('DELETE FROM requests WHERE sender = ? OR receiver = ?', fresh.id, fresh.id);
      this.sql.exec('DELETE FROM blocks WHERE owner = ? OR blocked = ?', fresh.id, fresh.id);
      this.sql.exec('DELETE FROM mailbox WHERE sender = ? OR receiver IN (?, ?)', fresh.id, fresh.id, lost.id);
      for (const id of [lost.id, fresh.id]) this.storage.forget(id);
      for (const t of ['logins', 'backups']) this.sql.exec(`DELETE FROM ${t} WHERE account = ?`, lost.id);
      // the new phone's email and password open this account from now on
      this.sql.exec('UPDATE logins SET account = ? WHERE account = ?', lost.id, fresh.id);
      for (const t of ['backups', 'photos', 'ai_use']) this.sql.exec(`DELETE FROM ${t} WHERE account = ?`, fresh.id);
      this.sql.exec('DELETE FROM accounts WHERE id = ?', fresh.id);
      this.sql.exec('UPDATE accounts SET pub = ?, google = NULL WHERE id = ?', fresh.pub, lost.id);
    });
    for (const id of [lost.id, fresh.id]) for (const pc of [false, true]) this.online.delete(slot(id, pc));
    for (const device of open) device.close(1000, 'moved'); // the new phone signs in again, as the old account
    this.tellFriends(lost.id, { t: 'key_changed', id: lost.id, pub: fresh.pub });
    this.say(ws, { t: 'admin_done' });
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
      this.storage.forget(s.id);
      for (const t of ['logins', 'backups', 'photos', 'ai_use']) this.sql.exec(`DELETE FROM ${t} WHERE account = ?`, s.id);
      this.sql.exec('DELETE FROM accounts WHERE id = ?', s.id);
    });
    for (const other of this.socketsOf(s.id)) if (other !== ws) other.close(1000, 'deleted');
    for (const pc of [false, true]) this.online.delete(slot(s.id, pc));
    this.say(ws, { t: 'deleted' });
    ws.close(1000, 'deleted');
  }

  // ---------- profile and backup ----------
  checkProfile(m) {
    const name = typeof m.name === 'string' ? m.name.trim() : '';
    if (name.length > 30 || /\p{Cc}/u.test(name)) throw new Refused('bad_name');
    if (typeof m.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(m.color)) throw new Refused('bad_color');
    return name;
  }

  announce(id) {
    const user = person(this.one('SELECT * FROM accounts WHERE id = ?', id));
    this.tell(id, { t: 'my_profile', user });
    this.tellFriends(id, { t: 'profile', user });
  }

  setProfile(ws, s, m) {
    const name = this.checkProfile(m);
    this.sql.exec('UPDATE accounts SET name = COALESCE(NULLIF(?, \'\'), shown, username), color = ? WHERE id = ?', name, m.color, s.id);
    this.announce(s.id);
  }

  setPhoto(me, jpg) {
    if (jpg.byteLength > MAX_PHOTO || jpg[0] !== 0xff || jpg[1] !== 0xd8 || jpg[2] !== 0xff) throw new Refused('bad_photo');
    const id = crypto.randomUUID().replaceAll('-', '');
    this.ctx.storage.transactionSync(() => {
      this.sql.exec('DELETE FROM photos WHERE account = ?', me);
      this.sql.exec('INSERT INTO photos (id, account, jpg) VALUES (?, ?, ?)', id, me, jpg.buffer);
      this.sql.exec('UPDATE accounts SET photo = ? WHERE id = ?', id, me);
    });
    this.announce(me);
  }

  /** Parts collect as a draft and replace the old backup only when all have arrived. */
  async saveBackup(me, ws, f) {
    if (!Number.isInteger(f.i) || !Number.isInteger(f.n) || f.i < 0 || f.i >= f.n) throw new Refused('bad_request');
    if (f.n > MAX_PARTS || f.payload.byteLength > MAX_PAYLOAD) throw new Refused('too_big');
    if (f.i === 0) this.sql.exec('DELETE FROM backups WHERE account = ? AND draft = 1', me);
    this.sql.exec('INSERT OR REPLACE INTO backups (account, draft, i, n, part) VALUES (?, 1, ?, ?, ?)', me, f.i, f.n, f.payload.buffer);
    const { c, size } = this.one('SELECT COUNT(*) AS c, SUM(LENGTH(part)) AS size FROM backups WHERE account = ? AND draft = 1 AND n = ?', me, f.n);
    if (c < f.n) return;
    this.ctx.storage.transactionSync(() => {
      this.sql.exec('DELETE FROM backups WHERE account = ? AND draft = 0', me);
      this.sql.exec('UPDATE backups SET draft = 0 WHERE account = ?', me);
      this.storage.saved(me, size);
    });
    this.say(ws, { t: 'backup_saved', size });
    await this.storage.tidy(); // an older copy in another layer goes now
    this.warnAdmin();
  }

  async restore(ws, s) {
    let parts;
    try { parts = await this.storage.parts(s.id); } catch (e) {
      if (!(e instanceof Away)) throw e;
      console.error('restore', e.message);
      return ws.close(1013, 'later'); // never "no backup": the phone connects again by itself and asks again
    }
    if (!parts) throw new Refused('no_backup');
    parts.forEach((part, i) => this.say(ws, writeFrame(BACKUP, { i, n: parts.length }, part)));
  }

  // ---------- Buzz AI ----------
  aiLeft(me) {
    const u = this.one('SELECT chats, images FROM ai_use WHERE account = ? AND day = ?', me, Math.floor(Date.now() / DAY)) ?? { chats: 0, images: 0 };
    return { chats: AI_CHATS_PER_DAY - u.chats, images: AI_IMAGES_PER_DAY - u.images };
  }

  aiSpend(me, kind) {
    if (this.aiLeft(me)[kind] <= 0) throw new AiError(kind === 'images' ? 'ai_no_images' : 'ai_no_chats');
    this.sql.exec(`INSERT INTO ai_use (account, day, chats, images) VALUES (?, ?, ?, ?) ON CONFLICT (account, day) DO UPDATE SET ${kind} = ${kind} + 1`, me, Math.floor(Date.now() / DAY), kind === 'chats' ? 1 : 0, kind === 'images' ? 1 : 0);
  }

  /** The answer comes back with the id of its question. The question and answer are never stored or logged. */
  async ask(me, ws, f) {
    if (!validId(f.id)) throw new Refused('bad_id');
    const say = (head, body = new Uint8Array()) => this.say(ws, writeFrame(AI, { id: f.id, ...head }, body));
    this.asking ??= new Set();
    if (this.asking.has(me)) return say({ error: 'ai_busy' });
    this.asking.add(me);
    try {
      if (f.payload.byteLength > MAX_PAYLOAD) throw new AiError('too_big');
      const q = readQuestion(f.payload);
      this.aiSpend(me, 'chats');
      if (q.voice) q.turns.at(-1).text = await hear(this.env, q.voice);
      const a = await answer(this.env, q, () => this.aiSpend(me, 'images'));
      const image = a.image ?? new Uint8Array();
      if (image.byteLength > MAX_AI_ANSWER) throw new Error('the picture is too large');
      const words = new TextEncoder().encode(JSON.stringify({ text: a.text, sources: a.sources, prompt: a.prompt, heard: q.voice ? q.turns.at(-1).text : undefined }));
      const body = new Uint8Array(words.length + image.byteLength);
      body.set(words);
      body.set(image, words.length);
      say({ words: words.length, left: this.aiLeft(me) }, body);
    } catch (e) {
      if (!(e instanceof AiError)) console.error('ai failed', String(e).slice(0, 300));
      say({ error: e instanceof AiError ? e.code : 'ai_failed' });
    } finally {
      this.asking.delete(me);
    }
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
    for (const [x, y] of [[a, b], [b, a]]) this.tell(x, { t: 'friend', user: { ...person(this.one('SELECT * FROM accounts WHERE id = ?', y)), on: this.isOn(y) } });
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
    if (f?.type === BACKUP) return this.saveBackup(me, ws, f);
    if (f?.type === PHOTO) return this.setPhoto(me, f.payload);
    if (f?.type === AI) return this.ask(me, ws, f);
    if (!f || (f.type !== MESSAGE && f.type !== LIVE)) throw new Refused('bad_request');
    const refuse = (code) => this.say(ws, { t: f.type === MESSAGE ? 'send_error' : 'relay_error', to: String(f.to).slice(0, 64), id: String(f.id).slice(0, 64), code });
    if (!validId(f.id)) return refuse('bad_id');
    const self = f.to === me; // what one of your devices sends reaches the other
    const mine = ws.deserializeAttachment().pc ? PC : PHONE;
    if (!self && !this.areFriends(me, f.to)) return refuse('not_friends');
    const targets = self ? [this.online.get(slot(me, mine === PHONE))].filter(Boolean) : this.socketsOf(f.to);
    if (f.payload.byteLength > MAX_PAYLOAD) return refuse('too_big');
    if (f.type === LIVE) {
      if (!targets.length) return refuse('offline');
      const out = writeFrame(LIVE, { from: me, id: f.id }, f.payload);
      for (const to of targets) this.say(to, out);
      return;
    }
    if (!this.one('SELECT 1 FROM mailbox WHERE receiver = ? AND sender = ? AND id = ?', f.to, me, f.id)) {
      const { used } = this.one('SELECT COALESCE(SUM(size), 0) AS used FROM mailbox WHERE receiver = ?', f.to);
      if (used + f.payload.byteLength > MAILBOX_BYTES) return refuse('mailbox_full');
      const at = Date.now();
      this.sql.exec('INSERT INTO mailbox (receiver, sender, id, payload, size, at, need) VALUES (?, ?, ?, ?, ?, ?, ?)', f.to, me, f.id, f.payload.buffer, f.payload.byteLength, at, self ? PHONE + PC - mine : this.needs(f.to, at));
      const out = writeFrame(MESSAGE, { from: me, id: f.id, at }, f.payload);
      for (const to of targets) this.say(to, out);
    }
    this.say(ws, { t: 'stored', to: f.to, id: f.id });
  }

  /** A PC gets a copy only if it was used lately, so phone-only accounts keep nothing extra. */
  needs(id, now) {
    const { pc } = this.one('SELECT pc FROM accounts WHERE id = ?', id);
    return PHONE + (pc > now - KEEP_MESSAGES || this.online.has(slot(id, true)) ? PC : 0);
  }

  ack(ws, s, m) {
    if (typeof m.from !== 'string' || !Array.isArray(m.ids) || !m.ids.length || m.ids.length > MAX_ACKS || !m.ids.every(validId)) throw new Refused('bad_request');
    for (const id of m.ids) {
      const got = this.sql.exec('UPDATE mailbox SET need = need & ~? WHERE receiver = ? AND sender = ? AND id = ?', s.pc ? PC : PHONE, s.id, m.from, id);
      if (got.rowsWritten > 0) {
        this.sql.exec('DELETE FROM mailbox WHERE receiver = ? AND sender = ? AND id = ? AND need = 0', s.id, m.from, id);
        if (m.from !== s.id) this.tell(m.from, { t: 'delivered', to: s.id, id });
      }
    }
  }
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith('/google/')) return googlePage(request, env);
    const photo = pathname.startsWith('/photo/');
    if (pathname !== '/ws' && !photo) return new Response('Chat server is running\n');
    if (!photo && request.headers.get('Upgrade') !== 'websocket') return new Response('This address is for the app\n', { status: 426 });
    return env.HUB.get(env.HUB.idFromName('main')).fetch(request);
  },
};
