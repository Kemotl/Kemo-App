// Runs the real Worker in Cloudflare's local engine (workerd, with its real SQLite storage) and talks to it like a phone.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import WebSocket from 'ws';

const root = path.resolve(import.meta.dirname, '..');
const PREFIX = Buffer.from('302a300506032b656e032100', 'hex');

const freePort = () => new Promise((done) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => {
    const { port } = s.address();
    s.close(() => done(port));
  });
});

export async function startServer({ dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-cloud-')), vars = {} } = {}) {
  const port = await freePort();
  const inspector = await freePort();
  const args = [path.join(root, 'node_modules/wrangler/bin/wrangler.js'), 'dev', '--local', '--ip', '127.0.0.1', '--port', String(port), '--inspector-port', String(inspector), '--persist-to', dir, '--show-interactive-dev-session=false'];
  for (const [k, v] of Object.entries(vars)) args.push('--var', `${k}:${v}`);
  const child = spawn(process.execPath, args, { cwd: root, windowsHide: true, env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' } });
  let log = '';
  child.stdout.on('data', (d) => { log += d; });
  child.stderr.on('data', (d) => { log += d; });
  const until = Date.now() + 40000;
  for (;;) {
    if (child.exitCode !== null || Date.now() > until) throw new Error('server did not start:\n' + log);
    try {
      if ((await fetch(`http://127.0.0.1:${port}/`)).ok) break;
    } catch { /* still starting */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  return {
    port, dir, log: () => log,
    stop: () => new Promise((done) => {
      child.once('exit', done);
      // wrangler starts workerd as a child process; end both
      if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true });
      else child.kill('SIGTERM');
    }),
  };
}

export const newKey = () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('x25519');
  return { privateKey, pub: publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('base64') };
};

export const frame = (type, header, payload = Buffer.alloc(0)) => {
  const h = Buffer.from(JSON.stringify(header));
  const head = Buffer.alloc(3);
  head[0] = type;
  head.writeUInt16BE(h.length, 1);
  return Buffer.concat([head, h, payload]);
};

export class Phone {
  constructor(server, key = newKey()) {
    this.server = server;
    this.key = key;
    this.inbox = [];
    this.waiters = [];
  }

  async open() {
    this.closed = false;
    this.ws = new WebSocket(this.server.url ?? `ws://127.0.0.1:${this.server.port}/ws`);
    this.ws.on('message', (data, binary) => {
      let m;
      if (binary) {
        const n = data.readUInt16BE(1);
        m = { t: { 1: 'msg', 2: 'relay', 3: 'part', 5: 'ai' }[data[0]], ...JSON.parse(data.subarray(3, 3 + n)), payload: data.subarray(3 + n) };
      } else m = JSON.parse(data);
      const i = this.waiters.findIndex((w) => w.match(m));
      if (i >= 0) this.waiters.splice(i, 1)[0].done(m);
      else this.inbox.push(m);
    });
    this.ws.on('close', () => { this.closed = true; });
    this.ws.on('error', () => {});
    await new Promise((done, fail) => { this.ws.once('open', done); this.ws.once('error', fail); });
    return this;
  }

  next(t, also = () => true, ms = 4000) {
    const match = (m) => [t].flat().includes(m.t) && also(m);
    const i = this.inbox.findIndex(match);
    if (i >= 0) return Promise.resolve(this.inbox.splice(i, 1)[0]);
    return new Promise((done, fail) => {
      const w = { match, done: (m) => { clearTimeout(timer); done(m); } };
      const timer = setTimeout(() => {
        this.waiters.splice(this.waiters.indexOf(w), 1);
        fail(new Error(`no "${t}" arrived; got ${JSON.stringify(this.inbox.map((m) => ({ ...m, payload: undefined })))}`));
      }, ms);
      this.waiters.push(w);
    });
  }

  async nothing(t, ms = 350) {
    await new Promise((r) => setTimeout(r, ms));
    return !this.inbox.some((m) => m.t === t);
  }

  frame(type, header, payload) { this.ws.send(frame(type, header, payload)); }
  send(o) { this.ws.send(JSON.stringify(o)); }
  message(to, id, payload, extra = {}) { this.ws.send(frame(1, { to, id, ...extra }, Buffer.from(payload))); }
  /** Asks Buzz AI. Resolves to { error } or { text, sources, prompt, image, left }. */
  async ai(question) {
    const id = crypto.randomUUID();
    this.frame(5, { id }, Buffer.from(JSON.stringify(question)));
    const m = await this.next('ai', (a) => a.id === id, 8000);
    return m.error ? { error: m.error } : { ...JSON.parse(m.payload.subarray(0, m.words)), image: m.payload.subarray(m.words), left: m.left };
  }
  relay(to, id, payload) { this.ws.send(frame(2, { to, id }, Buffer.from(payload))); }

  /** Opens and proves ownership of the key. Resolves to "welcome" or "new". */
  async login(tamper = (tag) => tag, extra = {}) {
    await this.open();
    const c = await this.next('challenge');
    const shared = crypto.diffieHellman({
      privateKey: this.key.privateKey,
      publicKey: crypto.createPublicKey({ key: Buffer.concat([PREFIX, Buffer.from(c.spub, 'base64')]), format: 'der', type: 'spki' }),
    });
    const tag = crypto.createHmac('sha256', shared).update('kemo-auth|' + c.nonce).digest('hex');
    this.send({ t: 'hello', pub: this.key.pub, tag: tamper(tag), ...extra });
    const r = await this.next(['welcome', 'new', 'error']);
    if (r.t === 'welcome') this.me = r.me;
    return r;
  }

  async register(username, proof = { kind: 'device' }) {
    await this.login();
    this.send({ t: 'register', username, name: username, color: '#5b3df5', proof });
    const w = await this.next('welcome');
    this.me = w.me;
    this.welcome = w;
    return this;
  }

  /** True once the server has disconnected this phone, false if it never does. */
  async cutOff(ms = 4000) {
    for (const end = Date.now() + ms; !this.closed && Date.now() < end;) await new Promise((r) => setTimeout(r, 25));
    return this.closed;
  }

  async close() {
    if (this.closed) return;
    await new Promise((done) => { this.ws.once('close', done); this.ws.close(); });
  }
}

export async function befriend(a, b) {
  a.send({ t: 'request', username: b.me.username });
  await a.next('requested');
  await b.next('request');
  b.send({ t: 'accept', id: a.me.id });
  await Promise.all([a.next('friend'), b.next('friend')]);
}

/** A stand-in for Google's public key page, with a real RSA key, so real signature checks run. */
export async function fakeGoogle() {
  const good = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const evil = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...good.publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
  const srv = http.createServer((_, res) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ keys: [jwk] })); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return {
    url: `http://127.0.0.1:${srv.address().port}/certs`,
    close: () => srv.close(),
    token(claims = {}, { forged = false, alg = 'RS256' } = {}) {
      const now = Math.floor(Date.now() / 1000);
      const body = b64({ alg, kid: 'k1', typ: 'JWT' }) + '.' + b64({ iss: 'https://accounts.google.com', aud: 'test-client', sub: 'google-1', iat: now, exp: now + 3600, ...claims });
      const sig = alg === 'none' ? '' : crypto.sign('RSA-SHA256', Buffer.from(body), (forged ? evil : good).privateKey).toString('base64url');
      return body + '.' + sig;
    },
  };
}

/** A web address that remembers what it was sent and answers what the test wants. */
export async function fakeService(reply) {
  const got = [];
  const srv = http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    const m = JSON.parse(body);
    got.push(m);
    const [status, answer] = reply(m);
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(answer));
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${srv.address().port}/`, got, close: () => srv.close() };
}
