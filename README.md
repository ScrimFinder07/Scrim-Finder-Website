# ScrimFinder

Static site (index.html) + Firebase (Google sign-in, Firestore).

- Admin emails: `ADMIN_EMAILS` in index.html and `isAdmin()` in firestore.rules (must match).
- Rules: GitHub > Actions > Publish rules > Run workflow writes firestore.rules to Firebase (by hand: Firebase Console > Firestore > Rules > Publish).
- Hosting: GitHub Pages (Settings > Pages > Deploy from branch `main`, folder `/ (root)`).
- After deploy, add the site domain (e.g. scrimfinder07.github.io) in Firebase Console > Authentication > Settings > Authorized domains.
- First run: sign in as an admin, open Admin and press "Import starter data".

## Notes
- **Discord**: every message is sent by the SF Bot (`bot/discord-bot.mjs`, GitHub Actions, every 5 minutes). Admin > Discord notifications sets a webhook per channel: announcements, site news, scrims, community, management. Site news comes from `bot/news.json`, announcements from `bot/announcements/` or the form in the admin panel.
- **Scrim screenshots** are read in the player's browser with Tesseract.js (loaded from jsdelivr) when the result is submitted; the raw text is stored as `ocrText`. In Admin > Pending scrims the registered players found are listed with editable kills/deaths; Approve adds them to the player's totals (`kills`, `deaths`, `kd`), which drives the player ranking. Deleting the scrim takes them back.
- No Firestore rules changes are needed for these features.
