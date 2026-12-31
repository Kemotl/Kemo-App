// Sends the six-digit code that proves an email address is really yours. Off until the owner adds a Brevo key:
//   npx wrangler secret put MAIL_KEY     (from brevo.com, free, no card)
//   npx wrangler secret put MAIL_FROM    (the address verified there)
export const mailReady = (env) => !!(env.MAIL_KEY && env.MAIL_FROM);

export async function sendCode(env, email, code) {
  const r = await fetch(env.MAIL_URL || 'https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': env.MAIL_KEY, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(10_000),
    body: JSON.stringify({
      sender: { name: 'Buzz', email: env.MAIL_FROM },
      to: [{ email }],
      subject: `${code} is your Buzz code`,
      textContent: `Your Buzz code is ${code}\n\nType it in the app to finish. It works for 15 minutes.\nIf you did not ask for it, ignore this email.`,
    }),
  });
  if (!r.ok) throw new Error(`mail answered ${r.status}: ${(await r.text()).slice(0, 200)}`);
}
