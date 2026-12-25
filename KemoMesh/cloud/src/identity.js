// Who is on the other end: proof of a phone's private key, and proof of a Google account.

const text = new TextEncoder();
export const toB64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
export const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const fromB64Url = (s) => fromB64(s.replace(/-/g, '+').replace(/_/g, '/'));

export async function newChallenge() {
  const pair = await crypto.subtle.generateKey({ name: 'X25519' }, true, ['deriveBits']);
  const nonce = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
  return {
    nonce,
    spub: toB64(await crypto.subtle.exportKey('raw', pair.publicKey)),
    spriv: toB64(await crypto.subtle.exportKey('pkcs8', pair.privateKey)),
  };
}

/** The phone answers HMAC(DH(its private key, our one-time key), nonce). Only the key's owner can. */
export async function ownsKey(pub, tag, { nonce, spriv }) {
  if (typeof pub !== 'string' || typeof tag !== 'string' || !/^[0-9a-f]{64}$/.test(tag)) return false;
  try {
    const raw = fromB64(pub);
    if (raw.length !== 32 || toB64(raw) !== pub) return false;
    const mine = await crypto.subtle.importKey('pkcs8', fromB64(spriv), { name: 'X25519' }, false, ['deriveBits']);
    const theirs = await crypto.subtle.importKey('raw', raw, { name: 'X25519' }, false, []);
    const shared = await crypto.subtle.deriveBits({ name: 'X25519', public: theirs }, mine, 256);
    const key = await crypto.subtle.importKey('raw', shared, { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
    return await crypto.subtle.verify('HMAC', key, Uint8Array.from(tag.match(/../g), (h) => parseInt(h, 16)), text.encode('kemo-auth|' + nonce));
  } catch {
    return false; // malformed key material is the same as a wrong key
  }
}

let keys = { at: 0, byId: new Map() };

async function googleKey(kid, url) {
  const age = Date.now() - keys.at;
  if (age > 3600_000 || (!keys.byId.has(kid) && age > 60_000)) {
    const r = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw new Error('Google keys answered ' + r.status);
    keys = { at: Date.now(), byId: new Map((await r.json()).keys.map((k) => [k.kid, k])) };
  }
  return keys.byId.get(kid);
}

/** Returns the Google account id, or null if the token is not a genuine, current one made for this app and this phone. */
export async function googleAccount(token, pub, env) {
  if (!env.GOOGLE_CLIENT_ID || typeof token !== 'string' || token.length > 4096) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  let head, claims, sig;
  try {
    [head, claims] = parts.slice(0, 2).map((p) => JSON.parse(new TextDecoder().decode(fromB64Url(p))));
    sig = fromB64Url(parts[2]);
  } catch {
    return null;
  }
  if (head?.alg !== 'RS256' || typeof head.kid !== 'string') return null;
  const jwk = await googleKey(head.kid, env.GOOGLE_JWKS_URL);
  if (!jwk) return null;
  const alg = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
  const key = await crypto.subtle.importKey('jwk', { kty: 'RSA', n: jwk.n, e: jwk.e }, alg, false, ['verify']);
  if (!(await crypto.subtle.verify(alg, key, sig, text.encode(parts[0] + '.' + parts[1])))) return null;
  const good = ['https://accounts.google.com', 'accounts.google.com'].includes(claims.iss)
    && claims.aud === env.GOOGLE_CLIENT_ID && claims.exp * 1000 > Date.now() && claims.nonce === pub && typeof claims.sub === 'string';
  return good ? claims.sub : null;
}
