// Gives the server the keys of a storage place. Run by Kemo only:
//   node tools/keys.mjs backblaze
//   node tools/keys.mjs drive <the JSON file downloaded from Google>
//   node tools/keys.mjs mail        (Brevo, for the code at login)
// Keys are typed here or read from that file, tried once with a tiny file, and handed to Cloudflare as secrets.
// They are never shown, never written to a file, and never sent anywhere else.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import readline from 'node:readline';
import { backblaze, drive } from '../src/storage.js';

const root = path.resolve(import.meta.dirname, '..');

/** Asks one question. A hidden answer shows nothing while it is typed or pasted. */
function ask(question, hidden = false) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  if (hidden) { const say = rl._writeToOutput.bind(rl); rl._writeToOutput = (s) => { if (s.includes(question)) say(question); }; }
  return new Promise((done) => rl.question(question, (a) => { rl.close(); if (hidden) process.stdout.write('\n'); done(a.trim()); }));
}

export async function tryOut(place) {
  if (!place.ready) throw new Error('One of the answers is missing or not complete.');
  const name = crypto.randomUUID().replaceAll('-', ''), sent = crypto.randomBytes(2000);
  const ref = await place.put(name, sent);
  const back = Buffer.from(await place.get(name, ref));
  await place.remove(name, ref);
  if (!back.equals(sent)) throw new Error('The test file came back changed.');
}

export function hand(secrets, env = {}) {
  return new Promise((done, fail) => {
    const p = spawn(process.execPath, [path.join(root, 'node_modules/wrangler/bin/wrangler.js'), 'secret', 'bulk'], { cwd: root, windowsHide: true, env: { ...process.env, ...env }, stdio: ['pipe', 'ignore', 'pipe'] });
    let bad = '';
    p.stderr.on('data', (d) => { bad += d; });
    p.on('exit', (c) => (c ? fail(new Error('Cloudflare did not take the keys. ' + bad.replace(/[^\x20-\x7e\n]/g, '').slice(0, 300))) : done()));
    p.stdin.end(JSON.stringify(secrets));
  });
}

/** Google's consent page in the browser; its answer comes back to this computer only. */
export async function consent({ client_id, client_secret }, { show = (url) => console.log('\nOpen this page and choose the Buzz Gmail:\n\n' + url + '\n'), tokenUrl = 'https://oauth2.googleapis.com/token' } = {}) {
  const state = crypto.randomBytes(16).toString('hex'), verifier = crypto.randomBytes(32).toString('base64url');
  let got;
  const answer = new Promise((done, fail) => { got = { done, fail }; });
  const srv = http.createServer((req, res) => {
    const q = new URL(req.url, 'http://x').searchParams;
    if (!q.has('state')) { res.writeHead(404); return res.end(); }
    const good = q.get('state') === state && q.has('code');
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(`<h1>${good ? 'Done. You can close this page.' : 'That did not work. Run the command again.'}</h1>`);
    good ? got.done(q.get('code')) : got.fail(new Error('Google did not give permission.'));
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const redirect_uri = `http://127.0.0.1:${srv.address().port}`;
  const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({ client_id, redirect_uri, response_type: 'code', scope: 'https://www.googleapis.com/auth/drive.file', access_type: 'offline', prompt: 'consent', state, code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' });
  try {
    show(url);
    const code = await answer;
    const r = await fetch(tokenUrl, { method: 'POST', body: new URLSearchParams({ client_id, client_secret, code, code_verifier: verifier, redirect_uri, grant_type: 'authorization_code' }) });
    const t = await r.json();
    if (!t.refresh_token) throw new Error('Google gave no lasting key: ' + (t.error ?? r.status));
    return t.refresh_token;
  } finally { srv.close(); }
}

export async function mailSecrets(key, from, url = 'https://api.brevo.com/v3/senders') {
  const r = await fetch(url, { headers: { 'api-key': key } });
  if (!r.ok) throw new Error(r.status === 401 ? 'The key was refused.' : `Brevo did not answer (${r.status}).`);
  const { senders } = await r.json();
  if (!senders.some((x) => x.active && x.email.toLowerCase() === from.toLowerCase())) throw new Error('Brevo does not know that address yet. Add it under Senders and confirm it from its inbox.');
  return { MAIL_KEY: key, MAIL_FROM: from };
}

async function main([what, file]) {
  if (what === 'mail') {
    await hand(await mailSecrets(await ask('API key (stays hidden): ', true), await ask('The address that sends the codes: ')));
    return console.log('Done. Tell Claude: ready.');
  }
  let secrets, place;
  if (what === 'backblaze') {
    secrets = { B2_ENDPOINT: (await ask('Endpoint (on the bucket, like s3.us-west-004.backblazeb2.com): ')).replace(/^https?:\/\//, '').replace(/\/$/, ''), B2_BUCKET: await ask('Bucket name: '), B2_KEY_ID: await ask('keyID: '), B2_KEY: await ask('applicationKey (stays hidden): ', true) };
    place = backblaze(secrets);
  } else if (what === 'drive' && file) {
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    const c = j.installed;
    if (!c?.client_id || !c.client_secret) throw new Error('That is not the JSON file of a "Desktop app" client.');
    secrets = { DRIVE_CLIENT_ID: c.client_id, DRIVE_CLIENT_SECRET: c.client_secret, DRIVE_REFRESH: await consent(c) };
    place = drive(secrets);
  } else throw new Error('Say which one: backblaze, mail, or drive with its JSON file.');
  console.log('Trying the keys with a small test file...');
  await tryOut(place);
  console.log('They work. Giving them to the server...');
  await hand(secrets);
  console.log('Done. Tell Claude: ready.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) main(process.argv.slice(2)).catch((e) => { console.error('\n' + ({ refused: 'The keys were refused. Check them, and that the key belongs to this bucket with read and write.', away: 'No answer. Check the endpoint and the internet.', missing: 'The test file could not be read back.', full: 'That account is full.' }[e.why] ?? e.message)); process.exit(1); });
