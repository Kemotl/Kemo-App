# Storage layers: backups move from Cloudflare to Backblaze to Google Drive

Status: Kemo agreed to the layers, the two triggers and the admin settings, and likes the admin pictures. Steps 2 and 3 are built and tested on the computer. The server is live. Waiting for Kemo: the Backblaze and Google accounts.

## Why
The server keeps everything in one SQLite Durable Object. The free plan gives 5 GB per account, and Cloudflare's own page says both 1 GB and 10 GB for one object, so plan for 1 GB. Encrypted backups (up to about 10 MB each) take the most room. This does not raise the daily request and write limits.

## What Kemo decided
- Layer 1 Cloudflare, layer 2 Backblaze B2, layer 3 Google Drive, room for a layer 4 or 5 (MEGA was named).
- A move happens when a layer reaches 80 %, or after a week. The admin can change both, and can move at any time.
- The admin can manage what each layer holds.
- **Never two copies.** Each account has one current backup, in exactly one layer. No dated or repeated copies.
- People notice nothing: a backup opens the same wherever it is.
- **No card, on any platform, ever.** If Backblaze or any other service asks for one, stop and choose another free service.
- When the last layer that works reaches 90 %, whatever its number, the admin gets a notification by itself. Nothing more moves into it until there is room or a new layer. Moves between the layers before it go on.
- On the screen the bar has its own line under the text, full width: name on one side, numbers on the other.

## Rules
- Only finished backups move. Waiting messages, accounts, keys and profile photos stay in layer 1. Large media is never on the server.
- "A week" means a week since that backup last changed. Active people upload new ones often, always to layer 1.
- One object per account, always the same name. A short overlap exists only while moving: copy, check size and SHA-256, switch the location in one transaction, then delete the source. A failed delete is kept in a list and tried again, so no copy is forgotten.
- A new backup replaces the old one wherever it is: once the new one is complete in layer 1, the old object is deleted from its layer.
- A new backup arriving during a move wins; the moved copy is thrown away.
- Deleting or moving an account also deletes its object.
- If a layer is unreachable or full: nothing is deleted, moving waits, the admin sees why. Restoring from it answers "try again later", never "no backup".
- Objects stay encrypted with the person's own key, as now. Object names are random, with no username or email.

## Parts
- `backups` gets a location table: account, layer, object name, size, hash, changed, moved. Migration with a test on a database in the old shape.
- One small adapter per layer: `put`, `get`, `remove`, `usage`. Adding a layer means adding an adapter.
- Settings in the database: threshold, days, automatic on/off, each layer on/off and its size limit. Checked on the server.
- The existing alarm does the moves in small batches, inside the free limits for requests and time.
- Usage counts live bytes, because the database file does not always shrink after deleting.
- Keys only as Cloudflare secrets, set by Kemo. Never in the app, the repository or the chat. B2: private bucket, key limited to that bucket. Drive: `drive.file` access only, a separate Google account, and the consent screen published, because in test mode access ends after 7 days.

## Admin screen
Inside the app, in the existing admin area, for the admin account only. Every command passes `mustBeAdmin` on the server. No website: it would be a second door to protect.
Shows: how full each layer is, move now, bring back up, pause a layer, threshold and days, automatic on/off, last moves and errors.

## MEGA
No official way to connect a free account from a server was found. `megajs` is unofficial, and whether it runs on Cloudflare Workers is not known. Try it in a throwaway test after layer 3. If it fails, offer another service for layer 4.

## Order
1. Picture of the admin screen, then Kemo's yes.
2. Location table, settings, adapter for Cloudflare and Backblaze, tests first.
3. Admin screen.
4. Real test with Kemo's bucket: back up, move, restore on a new phone, compare.
5. Google Drive.
6. MEGA test.

## Needed from Kemo
A new Gmail for Buzz, a Backblaze B2 account with a private bucket and a key limited to it. Exact commands for the secrets come when step 2 is ready.

## Done means
- A backup in any layer restores exactly on a new phone.
- Stopping at any point in a move loses nothing and leaves one copy after the next run.
- Only the admin can see or change any of this.
- Older app versions keep working.

## Built so far (live on the server since 1 January 2027; the app's screen is not published)
- Google Drive is the third layer. Its key reaches only the files Buzz puts there. Tested against a local stand-in, never yet against Google.
- `cloud/tools/keys.mjs` takes the keys from Kemo, tries them with a tiny file, and hands them to Cloudflare as secrets. Claude never sees them.
- The Google project must be set to "In production", not "Testing": in Testing, Google ends the key after 7 days.
- The warning: once for each crossing (it ends only 3 points below the line, so it does not come and go), also on the storage screen, and for each layer stuck behind a full one. An admin who is away hears it at the next connection. The 90 % can be changed from 50 to 99. These details are Claude's choice.
- With moving switched off, a layer that fills up warns too.
- Steps 2 and 3: `cloud/src/storage.js`, `cloud/test/storage.test.js`, `design/mockup/layers.js`, `check_admin.py`. Tested against a stand-in for Backblaze, never yet against the real one.
- A week counts from the later of "last changed" and "last moved", so a backup spends a week in each layer and one that was brought back does not leave again at once.
- Every move uses a new random name instead of always the same one: overwriting would mix two copies while one is being read. There is still only one copy.
- B2 keeps old versions of a file, so deleting names the exact version; otherwise it would only be hidden and still take room.
- Secrets for step 4: `B2_ENDPOINT` (like s3.us-west-004.backblazeb2.com), `B2_BUCKET`, `B2_KEY_ID`, `B2_KEY`.
