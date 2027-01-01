// Where the encrypted chat backups live. Every account has one backup, in exactly one layer: Cloudflare first, then Backblaze,
// later more. They move down when a layer fills up or when they have not changed for a while. What moves stays locked with the
// person's own key, under a random name.
//
// The order of every move: note the new name, copy, read it back and compare, switch in one transaction, delete the old copy.
// Whatever stops halfway leaves a name in "leftovers", which is deleted later, so a stray copy is never forgotten.
import { AwsClient } from 'aws4fetch';

const MB = 1024 * 1024;
const DAY = 24 * 3600_000;
const HOUR = 3600_000;
const PART = 240 * 1024; // the phones put the parts together again, whatever their size
const BATCH = 8; // moves at a time: each needs a few requests, and the free plan allows 50 in one go
const LAST_MOVES = 30;
const CALM = 3; // a warning ends only this many points below its line, so it does not come and go
const START = { auto: true, share: 80, days: 7, stop: 90, limits: {}, off: [] };

const SCHEMA = `
CREATE TABLE IF NOT EXISTS stored (
  account TEXT PRIMARY KEY REFERENCES accounts(id), layer INTEGER NOT NULL, name TEXT NOT NULL, version TEXT NOT NULL, size INTEGER NOT NULL,
  hash TEXT NOT NULL, changed INTEGER NOT NULL, moved INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS stored_layer ON stored(layer, size);
CREATE TABLE IF NOT EXISTS leftovers (layer INTEGER NOT NULL, name TEXT NOT NULL, version TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (layer, name)) STRICT;
CREATE TABLE IF NOT EXISTS storage_rules (k TEXT PRIMARY KEY, v TEXT NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS storage_moves (seq INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, source INTEGER NOT NULL, target INTEGER NOT NULL, n INTEGER NOT NULL, error TEXT) STRICT;
`;

const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const digest = async (bytes) => hex(await crypto.subtle.digest('SHA-256', bytes));

/** The layer did not answer, or not with what was put there. "why" is a word the admin's screen knows. */
export class Away extends Error {
  constructor(why, detail = '') { super(`${why} ${detail}`); this.why = why; }
}

/** Backblaze B2 through its S3 address. It keeps old versions, so a file is really gone only when its version is named. */
export function backblaze(env) {
  const site = /^https?:/.test(env.B2_ENDPOINT ?? '') ? env.B2_ENDPOINT : `https://${env.B2_ENDPOINT}`;
  const region = env.B2_REGION || /s3\.([a-z0-9-]+)\./.exec(site)?.[1];
  const aws = () => new AwsClient({ accessKeyId: env.B2_KEY_ID, secretAccessKey: env.B2_KEY, service: 's3', region, retries: 0 });
  const call = async (method, name, { body, version } = {}) => {
    let r;
    try {
      r = await aws().fetch(`${site}/${env.B2_BUCKET}/${name}${version ? `?versionId=${encodeURIComponent(version)}` : ''}`, { method, body, signal: AbortSignal.timeout(25_000) });
    } catch (e) { throw new Away('away', e.message); }
    if (r.status === 401 || r.status === 403) throw new Away('refused', r.status);
    if (!r.ok && r.status !== 404) throw new Away('away', r.status);
    return r;
  };
  return {
    ready: !!(env.B2_ENDPOINT && region && env.B2_BUCKET && env.B2_KEY_ID && env.B2_KEY),
    async put(name, bytes) {
      const r = await call('PUT', name, { body: bytes });
      if (!r.ok) throw new Away('away', r.status);
      return r.headers.get('x-amz-version-id') ?? '';
    },
    async get(name, version) {
      const r = await call('GET', name, { version });
      if (!r.ok) throw new Away('missing', r.status);
      return new Uint8Array(await r.arrayBuffer());
    },
    async remove(name, version) {
      const v = version || (await call('HEAD', name)).headers.get('x-amz-version-id');
      if (v) await call('DELETE', name, { version: v });
    },
  };
}

/** Google Drive, with a key that reaches only the files Buzz itself put there. A file is known by its id, kept as its "version". */
export function drive(env) {
  const api = env.DRIVE_API || 'https://www.googleapis.com';
  let token = null;
  const reach = async (url, init) => {
    try { return await fetch(url, { ...init, signal: AbortSignal.timeout(25_000) }); } catch (e) { throw new Away('away', e.message); }
  };
  const fresh = async () => {
    const r = await reach(env.DRIVE_TOKEN_URL || 'https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: env.DRIVE_REFRESH, client_id: env.DRIVE_CLIENT_ID, client_secret: env.DRIVE_CLIENT_SECRET }) });
    if (r.status >= 500 || r.status === 429) throw new Away('away', r.status);
    if (!r.ok) throw new Away('refused', r.status); // the permission was taken back, or the keys are wrong
    const t = await r.json();
    token = { key: t.access_token, until: Date.now() + (t.expires_in - 120) * 1000 };
  };
  const call = async (url, init = {}, again = true) => {
    if (!token || token.until < Date.now()) await fresh();
    const r = await reach(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${token.key}` } });
    if (r.status === 401 && again) { token = null; return call(url, init, false); } // ended early
    if (r.ok || r.status === 404) return r;
    const why = r.status === 403 ? await r.text() : '';
    if (/storageQuotaExceeded/.test(why)) throw new Away('full');
    throw new Away(r.status === 401 || (r.status === 403 && !/rateLimit/i.test(why)) ? 'refused' : 'away', r.status);
  };
  return {
    ready: !!(env.DRIVE_CLIENT_ID && env.DRIVE_CLIENT_SECRET && env.DRIVE_REFRESH),
    async put(name, bytes) {
      const start = await call(`${api}/upload/drive/v3/files?uploadType=resumable&fields=id`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Upload-Content-Type': 'application/octet-stream', 'X-Upload-Content-Length': String(bytes.length) }, body: JSON.stringify({ name }) });
      const to = start.headers.get('location');
      if (!to) throw new Away('away', start.status);
      const r = await call(to, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: bytes });
      if (!r.ok) throw new Away('away', r.status);
      return (await r.json()).id;
    },
    async get(name, id) {
      const r = await call(`${api}/drive/v3/files/${encodeURIComponent(id)}?alt=media`);
      if (!r.ok) throw new Away('missing', r.status);
      return new Uint8Array(await r.arrayBuffer());
    },
    async remove(name, id) {
      // an upload whose answer got lost is found by its name
      const ids = id ? [id] : (await (await call(`${api}/drive/v3/files?q=${encodeURIComponent(`name = '${name}' and trashed = false`)}&fields=files(id)`)).json()).files.map((f) => f.id);
      for (const x of ids) await call(`${api}/drive/v3/files/${encodeURIComponent(x)}`, { method: 'DELETE' }); // for good, past the bin
    },
  };
}

export class Storage {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.sql = ctx.storage.sql;
    this.layers = [
      { id: 1, name: 'Cloudflare', size: 1000 * 1e6, ready: true },
      { id: 2, name: 'Backblaze', size: 10_000 * 1e6, ...backblaze(env) },
      { id: 3, name: 'Google Drive', size: 15_000 * 1e6, ...drive(env) },
    ];
    this.sql.exec(SCHEMA);
    // backups from before this table existed: their week starts now
    this.sql.exec(`INSERT INTO stored (account, layer, name, version, size, hash, changed, moved)
      SELECT account, 1, '', '', SUM(LENGTH(part)), '', ?, 0 FROM backups WHERE draft = 0 AND account NOT IN (SELECT account FROM stored) GROUP BY account`, Date.now());
  }

  all(q, ...a) { return this.sql.exec(q, ...a).toArray(); }
  one(q, ...a) { return this.all(q, ...a)[0]; }
  layer(id) { return this.layers.find((l) => l.id === id); }
  get rules() { return { ...START, ...JSON.parse(this.one("SELECT v FROM storage_rules WHERE k = 'rules'")?.v ?? '{}') }; }
  keep(k, v) { this.sql.exec('INSERT OR REPLACE INTO storage_rules VALUES (?, ?)', k, JSON.stringify(v)); }
  kept(k) { const r = this.one('SELECT v FROM storage_rules WHERE k = ?', k); return r ? JSON.parse(r.v) : null; }
  usable(l) { return !!l?.ready && !this.rules.off.includes(l.id); }
  limit(l) { return this.rules.limits[l.id] ?? l.size; }
  percent(l) { return this.used(l.id) / this.limit(l) * 100; }
  /** The last place that works, whatever its number. After it there is nowhere to go, so it is not filled to the brim. */
  isLast(l) { return !this.layers.some((x) => x.id > l.id && this.usable(x)); }
  hasRoom(l, size) { return this.used(l.id) + size <= this.limit(l) && !(this.isLast(l) && this.percent(l) >= this.rules.stop); }
  used(id) { return this.one('SELECT COALESCE(SUM(size), 0) AS n FROM stored WHERE layer = ?', id).n; }

  // ---------- called inside the caller's transaction ----------
  /** A finished new backup is in Cloudflare; the copy it replaces goes, wherever it was. */
  saved(account, size) {
    this.forget(account);
    this.sql.exec("INSERT INTO stored (account, layer, name, version, size, hash, changed, moved) VALUES (?, 1, '', '', ?, '', ?, 0)", account, size, Date.now());
  }

  forget(account) {
    this.sql.exec('INSERT OR REPLACE INTO leftovers SELECT layer, name, version, ? FROM stored WHERE account = ? AND layer > 1', Date.now(), account);
    this.sql.exec('DELETE FROM stored WHERE account = ?', account);
  }

  // ---------- reading ----------
  async bytes(row) {
    if (row.layer === 1) {
      const out = new Uint8Array(row.size);
      let at = 0;
      for (const { part } of this.sql.exec('SELECT part FROM backups WHERE account = ? AND draft = 0 ORDER BY i', row.account)) { out.set(new Uint8Array(part), at); at += part.byteLength; }
      return out;
    }
    const b = await this.layer(row.layer).get(row.name, row.version);
    if (b.length !== row.size || await digest(b) !== row.hash) throw new Away('damaged');
    return b;
  }

  /** The backup in parts, or null when there is none. Throws Away when its layer does not answer. */
  async parts(account) {
    const row = this.one('SELECT * FROM stored WHERE account = ?', account);
    if (!row) return null;
    if (row.layer === 1) return this.all('SELECT part FROM backups WHERE account = ? AND draft = 0 ORDER BY i', account).map((r) => r.part); // as the phone sent them
    const b = await this.bytes(row);
    const n = Math.max(1, Math.ceil(b.length / PART));
    return Array.from({ length: n }, (_, i) => b.subarray(i * PART, (i + 1) * PART));
  }

  // ---------- moving ----------
  /** True when it moved, false when the backup changed meanwhile and the copy was thrown away. */
  async move(account, to) {
    const row = this.one('SELECT * FROM stored WHERE account = ?', account);
    if (!row || row.layer === to) return false;
    const bytes = await this.bytes(row);
    const hash = row.hash || await digest(bytes);
    const name = to === 1 ? '' : crypto.randomUUID().replaceAll('-', '');
    let version = '';
    if (to > 1) {
      const l = this.layer(to);
      this.sql.exec('INSERT INTO leftovers VALUES (?, ?, ?, ?)', to, name, '', Date.now());
      version = await l.put(name, bytes);
      this.sql.exec('UPDATE leftovers SET version = ? WHERE layer = ? AND name = ?', version, to, name);
      const back = await l.get(name, version);
      if (back.length !== bytes.length || await digest(back) !== hash) throw new Away('damaged');
    }
    return this.ctx.storage.transactionSync(() => {
      const now = this.one('SELECT layer, name, changed FROM stored WHERE account = ?', account);
      if (!now || now.layer !== row.layer || now.name !== row.name || now.changed !== row.changed) return false;
      if (row.layer === 1) this.sql.exec('DELETE FROM backups WHERE account = ? AND draft = 0', account);
      else this.sql.exec('INSERT OR REPLACE INTO leftovers VALUES (?, ?, ?, ?)', row.layer, row.name, row.version, Date.now());
      if (to === 1) {
        const n = Math.max(1, Math.ceil(bytes.length / PART));
        for (let i = 0; i < n; i++) this.sql.exec('INSERT INTO backups (account, draft, i, n, part) VALUES (?, 0, ?, ?, ?)', account, i, n, bytes.slice(i * PART, (i + 1) * PART).buffer);
      } else this.sql.exec('DELETE FROM leftovers WHERE layer = ? AND name = ?', to, name);
      this.sql.exec('UPDATE stored SET layer = ?, name = ?, version = ?, hash = ?, moved = ? WHERE account = ?', to, name, version, hash, Date.now(), account);
      return true;
    });
  }

  /** Deletes copies nobody needs. What cannot be deleted now stays on the list. */
  async tidy() {
    for (const f of this.all('SELECT * FROM leftovers ORDER BY at LIMIT ?', BATCH)) {
      const l = this.layer(f.layer);
      if (!l?.ready) continue;
      try {
        await l.remove(f.name, f.version);
        this.sql.exec('DELETE FROM leftovers WHERE layer = ? AND name = ?', f.layer, f.name);
      } catch (e) {
        if (!(e instanceof Away)) throw e;
        return; // this layer is away: the rest would fail too
      }
    }
  }

  note(from, to, n, error = null) {
    this.sql.exec('INSERT INTO storage_moves (at, source, target, n, error) VALUES (?, ?, ?, ?, ?)', Date.now(), from, to, n, error);
    this.sql.exec('DELETE FROM storage_moves WHERE seq <= (SELECT MAX(seq) FROM storage_moves) - ?', LAST_MOVES);
  }

  /** Moves these accounts, as far as there is room. The first layer that fails ends it; nothing is deleted then. */
  async moveAll(accounts, from, to) {
    let n = 0, error = null;
    for (const { account, size } of accounts) {
      if (!this.hasRoom(this.layer(to), size)) { error = 'full'; break; }
      try { if (await this.move(account, to)) n++; }
      catch (e) {
        if (!(e instanceof Away)) throw e;
        console.error('backup move', from, to, e.message);
        error = e.why;
        break;
      }
    }
    if (n || error) this.note(from, to, n, error);
    return { n, error };
  }

  /** What the rules want moved out of a layer: backups unchanged and unmoved for long, and the oldest ones while it is too full. */
  due(from) {
    const { share, days } = this.rules;
    const old = Date.now() - days * DAY;
    let over = this.used(from.id) - this.limit(from) * share / 100;
    const list = [];
    for (const r of this.all('SELECT account, size, MAX(changed, moved) AS at FROM stored WHERE layer = ? ORDER BY at LIMIT ?', from.id, BATCH)) {
      if (r.at > old && over <= 0) break;
      list.push(r);
      over -= r.size;
    }
    return list;
  }

  /** One round of the work. Resolves to the milliseconds until the next one is wanted, or null when there is no hurry. */
  async work() {
    if (this.working) return null; // the round that is running looks at the newest rules itself
    this.working = true;
    try {
      await this.tidy();
      const job = this.kept('job');
      if (job) {
        const list = this.all('SELECT account, size FROM stored WHERE layer = ? AND moved < ? ORDER BY changed LIMIT ?', job.from, job.at, BATCH);
        const { error } = list.length ? await this.moveAll(list, job.from, job.to) : {};
        const left = this.one('SELECT COUNT(*) AS n FROM stored WHERE layer = ? AND moved < ?', job.from, job.at).n;
        if (error || !left || !list.length) this.sql.exec("DELETE FROM storage_rules WHERE k = 'job'");
        await this.tidy();
        return !error && left ? 30_000 : null;
      }
      if (!this.rules.auto || Date.now() < (this.kept('wait') ?? 0)) return null;
      let more = false;
      for (const from of this.layers) {
        const to = this.layers.find((l) => l.id > from.id && this.usable(l));
        const list = to && this.usable(from) ? this.due(from) : [];
        if (!list.length) continue;
        const { error } = await this.moveAll(list, from.id, to.id);
        if (error) { this.keep('wait', Date.now() + HOUR); break; }
        more ||= this.due(from).length > 0;
      }
      await this.tidy();
      return more ? 60_000 : null;
    } finally { this.working = false; }
  }

  // ---------- warnings ----------
  /** The places that are nearly full and cannot empty themselves: the last one, and each one stuck behind it. */
  warnings() {
    const was = this.kept('warned') ?? {}, now = {};
    for (const l of this.layers.filter((x) => this.usable(x)).reverse()) {
      const next = this.layers.find((x) => x.id > l.id && this.usable(x));
      const line = this.rules.stop - (was[l.id] ? CALM : 0);
      if (this.percent(l) >= line && (!next || now[next.id] || !this.rules.auto)) now[l.id] = was[l.id] ?? { told: false };
    }
    if (JSON.stringify(now) !== JSON.stringify(was)) this.keep('warned', now);
    return now;
  }

  /** Warnings the admin has not been sent yet. */
  untold() {
    return Object.entries(this.warnings()).filter(([, w]) => !w.told).map(([id]) => { const l = this.layer(Number(id)); return { layer: l.id, name: l.name, percent: Math.round(this.percent(l)) }; });
  }

  told(id) { this.keep('warned', { ...this.kept('warned'), [id]: { told: true } }); }

  // ---------- for the admin ----------
  view() {
    const { off, limits, ...rules } = this.rules;
    return {
      layers: this.layers.map((l) => ({ id: l.id, name: l.name, ready: l.ready, on: !off.includes(l.id), limit: this.limit(l), used: this.used(l.id), count: this.one('SELECT COUNT(*) AS n FROM stored WHERE layer = ?', l.id).n })),
      rules, job: this.kept('job'), warnings: Object.keys(this.warnings()).map(Number),
      moves: this.all('SELECT at, source, target, n, error FROM storage_moves ORDER BY seq DESC LIMIT 10'),
      leftovers: this.one('SELECT COUNT(*) AS n FROM leftovers').n,
    };
  }

  list(layer, after) {
    return this.all('SELECT a.username, a.shown, s.size, s.changed FROM stored s JOIN accounts a ON a.id = s.account WHERE s.layer = ? ORDER BY s.size DESC, s.changed, a.id LIMIT 30 OFFSET ?', layer, after)
      .map((r) => ({ username: r.shown ?? r.username, size: r.size, changed: r.changed }));
  }

  /** Returns false when a value makes no sense, and then changes nothing. */
  setRules(r) {
    const whole = (n, a, b) => Number.isInteger(n) && n >= a && n <= b;
    if (!r || typeof r.auto !== 'boolean' || !whole(r.share, 10, 95) || !whole(r.days, 1, 365) || !whole(r.stop ?? this.rules.stop, 50, 99) || typeof (r.limits ?? {}) !== 'object') return false;
    const limits = { ...this.rules.limits };
    for (const [id, n] of Object.entries(r.limits ?? {})) {
      if (!this.layer(Number(id)) || !whole(n, MB, 1e13)) return false;
      limits[id] = n;
    }
    this.keep('rules', { ...this.rules, auto: r.auto, share: r.share, days: r.days, stop: r.stop ?? this.rules.stop, limits });
    this.sql.exec("DELETE FROM storage_rules WHERE k = 'wait'");
    return true;
  }

  setOn(id, on) {
    this.keep('rules', { ...this.rules, off: [...this.rules.off.filter((x) => x !== id), ...(on ? [] : [id])] });
  }

  start(from, to) { this.keep('job', { from, to, at: Date.now() }); }
}
