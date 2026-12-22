'use strict';
/*
 * Kemo Mesh relay server.
 *  - Never sees message content: everything it forwards is end-to-end encrypted by the apps.
 *  - Keeps no database. Usernames and presence live in memory and are rebuilt when the apps reconnect.
 *  - Message delivery is retried by the sender's phone, so a server restart loses nothing.
 */
const http = require('http');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 8080;
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';
const MAX_FRAME = 8 * 1024 * 1024;
const CLAIM_TTL_MS = 7 * 24 * 3600 * 1000;
const MAX_BUFFERED = 32 * 1024 * 1024;
const SPKI_X25519_PREFIX = Buffer.from('302a300506032b656e032100', 'hex');
const USER_RE = /^[a-z0-9_.]{3,20}$/;
const ID_RE = /^[0-9a-f]{32}$/;

const online = new Map();    // idHex -> client
const profiles = new Map();  // idHex -> { id, pub(b64), name, user, lastSeen }
const byUser = new Map();    // username -> { id, email, lastSeen }
const watchers = new Map();  // idHex -> Set<client>

function idOf(pub) {
  return crypto.createHash('sha256').update(pub).digest().subarray(0, 16);
}

function send(c, obj) {
  if (c && c.ws.readyState === 1) c.ws.send(JSON.stringify(obj));
}

function safeEq(a, b) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

async function verifyGoogle(token) {
  if (!GOOGLE_CLIENT_ID || !token) return null;
  try {
    const r = await fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(String(token)), {
      signal: AbortSignal.timeout(6000),
    });
    if (!r.ok) return null;
    const j = await r.json();
    if (j.aud !== GOOGLE_CLIENT_ID) return null;
    if (j.email_verified !== 'true' && j.email_verified !== true) return null;
    return String(j.email || '').toLowerCase() || null;
  } catch (e) {
    return null;
  }
}

function notifyPresence(idHex, on) {
  const set = watchers.get(idHex);
  if (!set) return;
  for (const w of set) send(w, { t: 'presence', id: idHex, on });
}

function setWatch(c, ids) {
  for (const old of c.watch) {
    const s = watchers.get(old);
    if (s) {
      s.delete(c);
      if (s.size === 0) watchers.delete(old);
    }
  }
  c.watch = new Set(ids.filter((x) => typeof x === 'string' && ID_RE.test(x)).slice(0, 2000));
  for (const id of c.watch) {
    if (!watchers.has(id)) watchers.set(id, new Set());
    watchers.get(id).add(c);
    send(c, { t: 'presence', id, on: online.has(id) });
  }
}

function fail(c, reason) {
  send(c, { t: 'hello_err', reason });
}

async function hello(c, m) {
  if (c.authed || c.helloBusy) return;
  c.helloBusy = true;
  try {
    let pub;
    try {
      pub = Buffer.from(String(m.pub), 'base64');
    } catch (e) {
      return fail(c, 'bad_key');
    }
    if (pub.length !== 32) return fail(c, 'bad_key');

    let shared;
    try {
      const clientKey = crypto.createPublicKey({
        key: Buffer.concat([SPKI_X25519_PREFIX, pub]),
        format: 'der',
        type: 'spki',
      });
      shared = crypto.diffieHellman({ privateKey: c.kp.privateKey, publicKey: clientKey });
    } catch (e) {
      return fail(c, 'bad_key');
    }
    const expect = crypto.createHmac('sha256', shared).update('kemo-auth|' + c.nonce).digest('hex');
    if (!safeEq(expect, String(m.tag || ''))) return fail(c, 'bad_auth');

    const user = String(m.user || '').toLowerCase();
    if (!USER_RE.test(user)) return fail(c, 'bad_username');
    const name = String(m.name || '').replace(/[\r\n|]/g, ' ').slice(0, 30);

    const idBuf = idOf(pub);
    const idHex = idBuf.toString('hex');
    const email = await verifyGoogle(m.idToken);
    const now = Date.now();

    const claim = byUser.get(user);
    if (claim && claim.id !== idHex) {
      const stale = !online.has(claim.id) && now - claim.lastSeen > CLAIM_TTL_MS;
      const sameEmail = email && claim.email && claim.email === email;
      if (!stale && !sameEmail) return fail(c, 'username_taken');
    }

    const prof = profiles.get(idHex);
    if (prof && prof.user !== user) {
      const old = byUser.get(prof.user);
      if (old && old.id === idHex) byUser.delete(prof.user);
    }
    const keepEmail = claim && claim.id === idHex ? claim.email : null;
    byUser.set(user, { id: idHex, email: email || keepEmail, lastSeen: now });
    profiles.set(idHex, { id: idHex, pub: pub.toString('base64'), name, user, lastSeen: now });

    const prev = online.get(idHex);
    c.id = idBuf;
    c.idHex = idHex;
    c.authed = true;
    online.set(idHex, c);
    if (prev && prev !== c) {
      send(prev, { t: 'kicked' });
      prev.ws.close();
    }
    send(c, { t: 'hello_ok', id: idHex, verified: !!email });
    notifyPresence(idHex, true);
  } finally {
    c.helloBusy = false;
  }
}

function handleBinary(c, data) {
  // [flag 1][seq 4][to 16][payload]
  if (data.length < 22) return;
  const seq = data.readUInt32BE(1);
  const to = data.subarray(5, 21).toString('hex');
  const dest = online.get(to);
  let ok = false;
  if (dest && dest.authed && dest.ws.readyState === 1 && dest.ws.bufferedAmount < MAX_BUFFERED) {
    dest.ws.send(Buffer.concat([c.id, data.subarray(21)]), { binary: true });
    ok = true;
  }
  send(c, { t: 'r', s: seq, ok });
}

function handleText(c, m) {
  switch (m.t) {
    case 'hello':
      hello(c, m).catch(() => fail(c, 'error'));
      break;
    case 'watch':
      if (c.authed && Array.isArray(m.ids)) setWatch(c, m.ids);
      break;
    case 'find': {
      if (!c.authed) return;
      const user = String(m.user || '').toLowerCase().replace(/^@/, '');
      const claim = byUser.get(user);
      const p = claim && profiles.get(claim.id);
      if (p) {
        send(c, { t: 'found', rid: m.rid, ok: true, id: p.id, pub: p.pub, name: p.name, user: p.user, on: online.has(p.id) });
      } else {
        send(c, { t: 'found', rid: m.rid, ok: false });
      }
      break;
    }
    default:
      break;
  }
}

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Kemo Mesh relay OK\nonline: ' + online.size + '\n');
});

const wss = new WebSocketServer({ server, maxPayload: MAX_FRAME });

wss.on('connection', (ws) => {
  const kp = crypto.generateKeyPairSync('x25519');
  const spub = kp.publicKey.export({ type: 'spki', format: 'der' }).subarray(-32);
  const c = {
    ws,
    kp,
    nonce: crypto.randomBytes(16).toString('hex'),
    authed: false,
    helloBusy: false,
    id: null,
    idHex: null,
    watch: new Set(),
    alive: true,
    frames: 0,
  };
  send(c, { t: 'challenge', spub: spub.toString('base64'), nonce: c.nonce });

  const timer = setTimeout(() => {
    if (!c.authed) ws.close();
  }, 20000);

  ws.on('pong', () => {
    c.alive = true;
  });

  ws.on('message', (data, isBinary) => {
    c.frames++;
    if (c.frames > 1000) {
      ws.close();
      return;
    }
    if (isBinary) {
      if (c.authed) handleBinary(c, data);
      return;
    }
    let m;
    try {
      m = JSON.parse(data.toString());
    } catch (e) {
      return;
    }
    if (m && typeof m === 'object') handleText(c, m);
  });

  ws.on('error', () => {});

  ws.on('close', () => {
    clearTimeout(timer);
    setWatch(c, []);
    if (c.idHex && online.get(c.idHex) === c) {
      online.delete(c.idHex);
      const p = profiles.get(c.idHex);
      const now = Date.now();
      if (p) {
        p.lastSeen = now;
        const claim = byUser.get(p.user);
        if (claim && claim.id === c.idHex) claim.lastSeen = now;
      }
      notifyPresence(c.idHex, false);
    }
  });
});

setInterval(() => {
  for (const c of online.values()) {
    if (!c.alive) {
      c.ws.terminate();
      continue;
    }
    c.alive = false;
    try {
      c.ws.ping();
    } catch (e) {
      // ignore
    }
  }
}, 30000);

setInterval(() => {
  for (const c of online.values()) c.frames = 0;
}, 1000);

server.listen(PORT, () => {
  console.log('Kemo Mesh relay listening on ' + PORT + (GOOGLE_CLIENT_ID ? ' (google on)' : ' (google off)'));
});
