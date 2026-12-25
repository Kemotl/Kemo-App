# Buzz

Encrypted chat for Android that works online from anywhere, and over a hotspot or Wi-Fi without internet.

| Folder | What it is |
|---|---|
| `app/` | The Android app. `Engine.kt` runs everything; `MainActivity.kt` shows the page in `assets/index.html`. |
| `cloud/` | The online server (Cloudflare Workers). |
| `design/mockup/` | The source of the app's screens. `py build.py` writes the app page and the browser prototype. |

## Change the look

Edit `design/mockup` (never `assets/index.html`, which is generated), run `py -3 design/mockup/build.py`, then
`check.py` and `check_calls.py`.

## Build and test

GitHub Actions builds the signed APK and runs every test on a virtual phone (`.github/workflows/build.yml`).
The signing key lives in the repository secrets `BUZZ_KEY` and `BUZZ_KEY_PASSWORD`.

## Publish an update

Create a GitHub release tagged `v<versionCode>` (the number at the end of the version, for example `v109`), write what
changed, and attach the APK. The app offers it to everyone with a lower version.

## Limits

See "Not done yet" in [HANDOFF.md](../HANDOFF.md). The server sees who writes to whom and when, and profile photos, but never
messages, files or calls. Fonts in `assets/fonts` are from Google Fonts under the SIL Open Font License. Stickers and sounds
were made for this project.
