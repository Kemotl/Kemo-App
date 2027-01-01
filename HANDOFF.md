# Buzz: handoff for the next Claude

**In short:** Buzz is an Android chat app (Kotlin + a WebView screen) with its own server on Cloudflare Workers. It has email accounts, friends, groups, end-to-end encrypted chat online and over a hotspot, files, stories with music, calls and group calls, Buzz AI (free models on the server), live games between phones, home screen widgets, 36 styles, a bottom menu the user shapes, and in-app updates from GitHub releases.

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

## Newer parts
| Path in `design/mockup/` | What |
|---|---|
| `dock.js` | Navigation and the bottom menu (one canvas; the user's choice is `S.dock`) |
| `ai.js`, `story.js`, `more.js` | Buzz AI, the story editor and music, email codes, Google, widgets row |
| `arena.js` | Live games: `party` connects the phones (WebRTC data channels, one host), the list `GAMES3`, the choices `PICKS`, `startGame`, Tanks, Hockey |
| `kit3.js` | The 3D workshop all games share: models, skies, light, smoke, music |
| `strike.js`, `play3.js`, `play4.js` | Shooter; Sky Rider and Labyrinth; karts, penalties, tower, snakes, Ludo, Fruit Slash |
| `together.js` | Invitations in chats (`play` inside a text message), voice while playing (`talk`), weekly scores, showing the screen in a call (`cast`, with `ScreenCast.kt`) |
| `Brain.kt` | The AI without internet: downloads one of two models and runs it in the process `:brain`. A newer model file may need a newer `litertlm-android`: test it with the Python package of the same version first |
| `check_fixes.py touch/rules/speed`, `check_story.py`, `check_ai.py` | The faults players reported, with real touches; songs on stories and faces in groups; the offline AI |
| `check_solo.py`, `check_hockey.py`, `check_monkey.py` | Every game alone from start to end, the puck never stuck, random taps |
| `check_games.py <dir> fight/move/board/together`, `check_speed.py`, `shots.py` | Two phones playing, speed on a weak phone, pictures of any screen |

`assets/three/three.js` is a bundle of only the parts of three.js the shooter uses (MIT licence beside it).
Publishing: update the notes in `build.yml`, then push to the `release` branch. It is released only after every test passes.

## Not done yet
- Email codes and Google sign-in are built but wait for the owner's own keys: see `cloud/README.md`.
- News search is weak: only open sources (Wikipedia, GDELT) are used, and GDELT often refuses.
- Spotify songs play in Spotify's own player (usually a preview). Anghami has no player for other apps, so it opens there.
- One account works on one phone at a time. Backups skip files over 180 KB. No forward secrecy.
- The live server runs the newest code (deployed 1 January 2027, checked with `live.mjs`). Email codes, Backblaze and Google Drive stay off until their keys are set.
- Rehearsed: the live code, then the new code on the same data, then the live code again. Accounts, friends, backups, email login and waiting messages survive in both directions. To go back: first bring every backup back to Cloudflare from the storage screen (the older code cannot read the other places), then `npx wrangler rollback d1e7c0aa-5739-47ad-ab4d-193b46588598`.
- Only keys are missing. `node KemoMesh/cloud/tools/keys.mjs backblaze` and `... drive <file>` take them from Kemo; nobody else should see them. Mail needs `MAIL_KEY` and `MAIL_FROM` as secrets.
- Mutation testing has not been run.
- Never tried on a real phone by Claude: the large offline model (2.5 GB), screen sharing between two phones, voice in games.
- In a packet between phones `g` always means a group. In a request from the page `n` is its number. Use other names for anything new.
