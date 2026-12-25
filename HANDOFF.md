# Buzz: handoff for the next Claude

**In short:** Buzz is an Android chat app (Kotlin + a WebView screen) with its own server on Cloudflare Workers. It has email and password accounts, friends by username, end-to-end encrypted chat online and over a hotspot, photos, videos, files, voice notes, Arabic stickers, voice and video calls that also work between different networks, notifications with chosen sounds, 24 themes, and in-app updates from GitHub releases. Version 1.0.113 is published. All tests pass on a virtual phone; hotspot, background microphone and camera flip still need checking on real phones.

## The owner
Kemo writes casual English, wants the finished thing rather than questions, and tests on real phones. Show new designs before big visual changes. The interface is in English; stickers are Arabic.

## Where things are
| Path | What |
|---|---|
| `KemoMesh/cloud/` | Server (one Durable Object with SQLite). `src/index.js`, `src/identity.js`. Live at `chat-cloud.kemootak999k.workers.dev`. |
| `KemoMesh/app/src/main/java/app/kemo/mesh/Engine.kt` | The heart of the app: sending, receiving, login, backup, files. One thread owns its state. |
| `Lan.kt` / `Cloud.kt` / `Tunnel.kt` | Hotspot connection / server connection / calls carried through the server. |
| `MainActivity.kt`, `Notifier.kt`, `Sounds.kt`, `App.kt` | Screen host, notifications, ringing, services. |
| `KemoMesh/design/mockup/` | Source of all screens. `app.js` is shared with the browser prototype, `native.js` is the real app only. `assets/index.html` is generated: never edit it. |

## Change something and ship it
1. Screens: edit `design/mockup`, run `py -3 build.py`, then `py -3 check_calls.py <folder>`.
2. Server: `cd KemoMesh/cloud && npm test`, then `npx wrangler deploy`, then `node test/live.mjs wss://chat-cloud.kemootak999k.workers.dev/ws`. Deploy the server before an app that needs it, and keep old apps working.
3. Push. GitHub Actions builds the signed APK and runs every test on a virtual phone. The version code is 100 + the run number.
4. Download `Buzz-APK` from the passing run, rename it `Buzz.apk`, and publish: `gh release create v<version code> Buzz.apk --title "Buzz 1.0.<code>" --notes "What changed"`. Every phone then offers the update. Ask Kemo before publishing.

## Rules that protect people's chats
- Never change the package id `app.kemo.mesh`, the signing key, or the strings `KemoMesh-v1`, `kemo-auth`, `kemo-safety`, `kemo_identity_wrap`, `buzz|`.
- Database changes need a migration in `Db.onUpgrade` and a test like `oldDatabaseIsUpgraded`.
- The signing key is only with Kemo and in the repository secrets. It must never be committed.

## Not done yet
- Groups (the button is hidden). Messages are encrypted per person, so a group can send one copy to each member, but the server must first allow members who are not friends.
- Google sign-in: the server supports it (`GOOGLE_CLIENT_ID`), the app has no button. It needs a Google Cloud OAuth client from Kemo.
- A forgotten password cannot be reset, by design: it also locks the backup. Email addresses are not verified, because no email service is connected.
- One account works on one phone at a time.
- Backups skip files over 180 KB. Received ones are fetched again from the friend's phone.
- No forward secrecy.
- Mutation testing has not been run.
