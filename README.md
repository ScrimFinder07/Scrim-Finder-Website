# ScrimFinder

Static site (index.html) + Firebase (Google sign-in, Firestore).

- Admin emails: `ADMIN_EMAILS` in index.html and `isAdmin()` in firestore.rules (must match).
- Rules: GitHub > Actions > Publish rules > Run workflow writes firestore.rules to Firebase (by hand: Firebase Console > Firestore > Rules > Publish).
- Hosting: GitHub Pages (Settings > Pages > Deploy from branch `main`, folder `/ (root)`).
- After deploy, add the site domain (e.g. scrimfinder07.github.io) in Firebase Console > Authentication > Settings > Authorized domains.
- First run: sign in as an admin, open Admin and press "Import starter data".

## Notes
- **Discord**: every message is sent by the SF Bot (`bot/discord-bot.mjs`, GitHub Actions, every 5 minutes). Admin > Discord notifications sets a webhook per channel: announcements, site news, scrims, community, management. Site news comes from `bot/news.json`, announcements from `bot/announcements/` or the form in the admin panel.
- **Results** both teams confirm are approved by the SF Bot (`bot/results.mjs`). Disputes, repeated results and unverified teams stay in Admin > Pending scrims. Switch: Admin > Pending scrims > automatic approval.
- **Scrim Night, tournaments, predictions**: teams join, check in and report on the site; the SF Bot draws the pairs, opens the match rooms and moves the winners on (`bot/arena.mjs`).
- **Few reads**: visitors read a summary that the SF Bot writes (`bot/summary.mjs`), not every document. Without it, or when it is older than a day, the page reads the collections itself.
- **Phone notifications**: web push, sent by the SF Bot (`bot/push.mjs`). Its key pair is made on the first run and kept in Firestore (`srv/push`, closed for everybody; `pub/push` holds the public half).
- **Deleting an account**: Profiles page, at the bottom. The SF Bot removes everything two days later (`bot/accounts.mjs`). `privacy.html`, `terms.html` and `delete-account.html` are the public pages that app stores ask for; `screens/` holds the pictures for the install window (`manifest.webmanifest`).
- **Blocking** (`blocks/{uid}`): a blocked person cannot send requests, notes or join requests (rules); their listings and messages are hidden on the site. The installed app asks once for the terms of use.
- **Scrim screenshots** are read in the player's browser with Tesseract.js (loaded from jsdelivr) when the result is submitted; the raw text is stored as `ocrText`. In Admin > Pending scrims the registered players found are listed with editable kills/deaths; Approve adds them to the player's totals (`kills`, `deaths`, `kd`), which drives the player ranking. Deleting the scrim takes them back.
- No Firestore rules changes are needed for these features.
