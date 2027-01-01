# Chat server (Cloudflare Workers)

One Durable Object with SQLite storage keeps accounts, friendships and messages that wait for offline friends.
Message contents are encrypted by the phones; the server cannot read them. It does see who writes to whom, and when.

## Run and test

    npm install
    npm test

Tests start the real Worker in Cloudflare's local engine and connect to it like phones.

## Put it online

    npx wrangler login
    npm run deploy

The address is printed as `https://chat-cloud.<your-name>.workers.dev`. The app connects to `wss://.../ws`.

## Settings (`wrangler.jsonc`)

| Name | Meaning |
|---|---|
| `GOOGLE_CLIENT_ID` | OAuth web client id. Google sign-in is refused while it is empty. |
| `ALLOW_DEVICE_ACCOUNTS` | `"true"` lets people join without Google. Those accounts are lost with the phone. |
| `MAX_ACCOUNTS_PER_IP_PER_DAY` | Limits mass sign-ups. |

## Rules the app must follow

- Keep every sent message until `delivered` arrives, and send it again after reconnecting. Repeats are stored once.
- Confirm received messages with `ack` in batches (up to 500 ids), not one by one.
- After `key_changed`, warn the user, then encrypt undelivered messages again for the new key.
- Ask Google for a token with `nonce` set to the phone's public key in base64.
- Stay under 100 frames a second; a command counts as 4.

## Buzz AI

Runs on Workers AI inside the free daily allowance (10,000 neurons, shared by everyone, back at midnight UTC). `src/ai.js` holds the
models and the rules; `AI_CHATS_PER_DAY` and `AI_IMAGES_PER_DAY` in `src/index.js` are each person's share. Nothing asked or answered is stored.

## Email codes (off until set up)

1. Make a free account at brevo.com and verify one sender address.
2. Make an API key there, then run these two and paste the values when asked:

```
npx wrangler secret put MAIL_KEY
npx wrangler secret put MAIL_FROM
```

From then on a new email needs its six-digit code. Accounts that already exist keep working without one.

## Google sign-in (off until set up)

1. In Google Cloud Console make an OAuth client of type "Web application" with the redirect address `https://<this server>/google/done`.
2. Put its client id (it is public) in `GOOGLE_CLIENT_ID` in `wrangler.jsonc`, then deploy. The app shows the button by itself.

## Admin

One account can see the accounts, post news and give a lost account back. Name it once, then deploy:

```
npx wrangler secret put ADMIN
npm run deploy
```
