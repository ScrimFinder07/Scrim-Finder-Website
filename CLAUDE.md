# ScrimFinder website: notes for Claude

Static site: `index.html` (page, styles and script), translations in `i18n.js`, Firestore rules in `firestore.rules`, Discord bot in `bot/`. Talk to the owner in Turkish.

The bot (`bot/discord-bot.mjs`, GitHub Actions, every 5 minutes) does more than post: `results.mjs` approves results both teams agree on (switch in the admin panel, `config/auto`), `arena.mjs` runs scrim nights, tournaments with `v: 2` and predictions, `push.mjs` sends phone notifications, `accounts.mjs` deletes accounts of people who pressed "Delete my account" (`delreq/{uid}`, two days later). Features that need rules which are not published yet stay hidden: the site reads a probe (`packv1/probe`, `roomv1/probe`, ...) first.

## Read as little as possible

Firebase is on the free plan: 50,000 document reads a day (new at midnight in California, 11:00 in Istanbul) and 10 GB of traffic a month. On 27 December 2026 the limit was used up and the site was empty for a night. So:

- Visitors never read whole public collections. The bot writes a summary (`bot/summary.mjs`, `pub/sum`), the page reads it and listens only for what changed since. `SUM` in `index.html` and in `bot/summary.mjs` is the same list (a test compares them): collection and the field with the time of the last change. A new public collection that a page needs goes into both. The page's own `db` calls set `u` by themselves; in the bot use `stamp(col, data)`.
- Pictures are stored inside the documents and are large. In the summary they are only named (`pic:teams/<id>/logoId/<hash>`): put them into `src` with `logoUrl()` or `picSrc()`, into a canvas with `cardImg()`, get the data with `claude.pic()`. Never copy such a name into a document.
- The bot runs about 300 times a day. A query asks only for what is new (`where` with a time), teams and roles are read when something happens. The last line of a run says how many documents were read: about 30 when nothing happened.
- What only admins need is loaded with the admin page (`admStart`), with a limit, never on every page.
- `?full=1` makes the page read the whole collections, to compare.

## Every update of the site gets a Discord post

The owner wants the SF Bot to post what is new in the **Website News** channel by itself. So when a change is something players can notice (new feature, changed behaviour, a fix people were waiting for), add an entry to the end of `bot/news.json` **in the same commit**. The bot writes the post, draws its card and sends it within about 5 minutes, once per `id`.

```json
{ "id": "short-unique-name", "at": "2026-12-24T21:41:00+03:00",
  "en": { "title": "Match Room", "items": ["What a player can do now, one sentence each."] },
  "tr": { "title": "Maç Odası", "items": ["Aynı cümleler Türkçe."] } }
```

- `at` is the time of the update (Istanbul time). Entries older than 14 days are not sent.
- `"after": "packv1"` holds an entry back until the Firestore rules it needs are published (the bot checks whether `packv1/probe` can be read).
- Titles: at most about 28 characters. Each language: title and items together under 1000 characters.
- Plain words for players, no emojis, no technical details, nothing that is not live yet.
- No entry for invisible work (tests, bot, admin panel, small text or layout fixes).

Announcements the owner asks for (New Year, tournaments, ...) go to **Website Announcement**: one file per message in `bot/announcements/`, see the comment at section 0 of `bot/discord-bot.mjs`. Show the owner the text before it is sent, because it mentions the community role.

## Before publishing

- After editing `i18n.js` run `node tools/i18n-build.js`. Every visible text needs English, Turkish and Russian.
- Raise `V` in `sw.js`.
- `firestore.rules` and the bot: test with `tools/rules-test` (GitHub Actions, emulators only: rules, a match in four browsers, the bot, results / night / tournament / phone notifications). Publishing to the live project: the workflow "Publish rules", only when the owner says so.
- New collection or field with somebody's user id: add it to `bot/accounts.mjs` (and to `tools/rules-test/accounts-test.mjs`). New kind of personal data or outside service: change `privacy.html` in all three languages.
- Webhook links, keys and e-mail addresses never go into this repository: it is public. Webhook links live in the admin-only `config/discord` document.
