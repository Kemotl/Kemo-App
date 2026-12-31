// Signing in with Google in the phone's browser, so it also works on phones without Google services (Huawei).
// The token Google makes is tied to the phone's own key (nonce), so it is useless to anyone else who sees it.
const PACKAGE = 'app.kemo.mesh';
const page = (body, status = 200) => new Response(`<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Buzz</title><style>body{background:#0b0818;color:#f3f0ff;font:18px/1.5 system-ui;display:grid;place-content:center;min-height:90vh;text-align:center;padding:24px}a{display:inline-block;margin-top:16px;padding:16px 28px;border-radius:99px;background:#c9f73a;color:#14141f;font-weight:700;text-decoration:none}</style>${body}</html>`, {
  status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' },
});

export async function googlePage(request, env) {
  const url = new URL(request.url);
  if (!env.GOOGLE_CLIENT_ID) return page('<h1>Google sign-in is not set up yet</h1>', 404);
  if (url.pathname === '/google/start') {
    const key = url.searchParams.get('key') ?? '';
    const state = url.searchParams.get('state') ?? '';
    if (!/^[A-Za-z0-9+/]{43}=$/.test(key) || !/^[0-9a-f]{32}$/.test(state)) return page('<h1>Open this from Buzz</h1>', 400);
    const to = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    for (const [k, v] of Object.entries({ client_id: env.GOOGLE_CLIENT_ID, redirect_uri: `${url.origin}/google/done`, response_type: 'id_token', response_mode: 'form_post', scope: 'openid', nonce: key, state, prompt: 'select_account' })) to.searchParams.set(k, v);
    return Response.redirect(to.href, 302);
  }
  if (url.pathname === '/google/done' && request.method === 'POST') {
    const form = await request.formData();
    const token = form.get('id_token'), state = form.get('state');
    if (typeof token !== 'string' || token.length > 4096 || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token) || !/^[0-9a-f]{32}$/.test(state ?? '')) return page('<h1>Google sign-in was cancelled</h1><p>Go back to Buzz and try again.</p>', 400);
    const back = `intent://google#Intent;scheme=buzzchat;package=${PACKAGE};S.token=${token};S.state=${state};end`;
    return page(`<h1>Almost done</h1><p>Go back to Buzz to finish.</p><p><a href="${back}">Open Buzz</a></p><script>location.href=${JSON.stringify(back)}</script>`);
  }
  return page('<h1>Nothing here</h1>', 404);
}
