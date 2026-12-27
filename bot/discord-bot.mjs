// SF Network Discord bot. Runs on GitHub Actions every few minutes (.github/workflows/discord-bot.yml).
// It is the only thing that posts to Discord:
//  - messages queued by admins on the site (approved scrims, verified teams, penalties, events, ...) in the "outbox" collection,
//  - everything that happens by itself: new registrations, new and updated profiles, case drops, reminders,
//    the daily digest, the weekly recap and the season winner,
//  - and texts from this repository: announcements (bot/announcements) and what is new on the site (bot/news.json).
// It also approves results both teams agree on (results.mjs), runs scrim nights, tournaments and predictions (arena.mjs),
// sends notifications to phones (push.mjs) and deletes accounts of people who asked for it (accounts.mjs).
// It writes the summary that visitors read instead of whole collections (summary.mjs).
// It runs about 300 times a day and the free Firebase plan allows 50,000 reads a day: a run where nothing happened must stay around
// 25 reads. So every query asks only for what is new. The last line of the log says how many documents were read.
// Each kind of message goes to its own Discord channel, set in the admin panel.
// Cards (profile, drop, digest, weekly) are drawn by the site itself in a headless browser (index.html?bot=1, window.SFBot).
// "n_<key>" markers in the config collection make sure a message is sent once.
// Needs the repository secret FIREBASE_SA: the Firebase service account key (JSON).
import admin from "firebase-admin";
import fs from "node:fs";
import { results, LIGHT } from "./results.mjs";
import { arena } from "./arena.mjs";
import { pushAll } from "./push.mjs";
import { accounts } from "./accounts.mjs";
import { summary } from "./summary.mjs";

const SITE = process.env.SITE_URL || "https://scrimfinder07.github.io/Scrim-Finder-Website/"; // SITE_URL: only for the test
const LOOK = 60 * 60 * 1000;
const now = Date.now();

// The free Firebase plan has a daily limit for reading. When it is used up nothing can be done until it starts again (midnight in
// California), so the run ends quietly instead of failing: a failed run sends the owner an e-mail, every five minutes.
const stop = e => {
  if (e && (e.code === 8 || /RESOURCE_EXHAUSTED|Quota exceeded/i.test(String(e.message || e)))) { console.log("The daily Firebase limit is used up. The bot goes on when it starts again."); process.exit(0); }
  console.error(e); process.exit(1);
};
process.on("uncaughtException", stop); process.on("unhandledRejection", stop);

if (!process.env.FIREBASE_SA) { console.log("FIREBASE_SA secret is not set: nothing to do."); process.exit(0); }
admin.initializeApp({ credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SA)) });
const db = admin.firestore();
let reads = 0;
for (const C of [db.collection("x").where("a", "==", 1), db.doc("x/y"), db.collection("x").count()].map(Object.getPrototypeOf)) {
  const get = C.get; C.get = async function (...a) { const r = await get.apply(this, a); reads += r.docs ? Math.max(1, r.size) : 1; return r; };
}

const clean = s => String(s || "").replace(/[*_`~|>@]/g, "").replace(/\s+/g, " ").trim();
const cfg = (await db.doc("config/discord").get()).data() || {};
const hookUrl = u => { u = String(u || "").trim().split("?")[0]; return /^https:\/\/(canary\.|ptb\.)?(discord|discordapp)\.com\/api\/webhooks\/\d+\/[\w-]+$/.test(u) ? u : ""; };
const main = hookUrl(cfg.url);
// Role to mention (admin panel). Every channel has its own switch for it.
const role = (String(cfg.role || "").match(/\d{17,20}/) || [""])[0];
// Channels (admin panel, config/discord.chan): { key: { u: [webhook links], t: mention the role? } }. The site has the same keys (DCH in index.html).
//   ann   announcements, events and tournaments, weekly recap, player of the week, season champion
//   news  what is new on the site (bot/news.json)
//   scrim scrim requests, ready teams, live matches, approved results, daily digest
//   com   verified teams and players, profiles, K/D changes, case drops
//   adm   registrations and results waiting for review
// Without a link the main webhook is used. Site news waits for a link of its own.
const KEYS = ["ann", "news", "scrim", "com", "adm"];
function channel(k) {
  const c = (KEYS.includes(k) && cfg.chan && cfg.chan[k]) || {}, own = (Array.isArray(c.u) ? c.u : []).map(hookUrl).filter(Boolean).slice(0, 5);
  return { urls: own.length ? own : main && k !== "news" ? [main] : [], tag: c.t === undefined ? k === "ann" : !!c.t };
}
const mute = !cfg.on || !KEYS.some(k => channel(k).urls.length);
if (mute) console.log("Discord notifications are off or the webhook is missing.");
else console.log("role to mention:", role ? "set" : "not set", "| own channels:", KEYS.filter(k => cfg.chan && cfg.chan[k] && channel(k).urls.length && channel(k).urls[0] !== main).join(", ") || "none");

// ---------- Discord
function dataToBlob(d) {
  const m = /^data:(image\/(?:png|jpe?g|webp));base64,(.+)$/.exec(String(d || ""));
  return m ? new Blob([Buffer.from(m[2], "base64")], { type: m[1] }) : null;
}
const errs = {}, fine = {};
async function send(url, pj, blob, name) {
  for (let tries = 0; tries < 3; tries++) {
    let req;
    if (blob) {
      const fd = new FormData();
      fd.append("payload_json", JSON.stringify(pj));
      fd.append("files[0]", blob, name);
      req = { method: "POST", body: fd };
    } else req = { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pj) };
    let r;
    try { r = await fetch(url + "?wait=true", req); } catch (e) { return "no answer"; }
    if (r.ok) { await new Promise(ok => setTimeout(ok, 800)); return ""; }
    if (r.status === 429) { let j = {}; try { j = await r.json(); } catch {} await new Promise(ok => setTimeout(ok, Math.min(15000, Math.ceil((+j.retry_after || 1) * 1000)))); continue; }
    console.log("Discord answered", r.status, (await r.text()).slice(0, 200));
    return String(r.status);
  }
  return "429";
}
// ch: channel key. user: a Discord user ID, such a message mentions only that person. embed: a Discord embed, the picture goes inside it.
// users: Discord user IDs that the text itself mentions. quiet: without the role mention. A second link of a channel (for example on another server) gets the message without mentions.
async function post(text, img, { ch, user, users, embed, quiet } = {}) {
  const c = channel(ch), blob = dataToBlob(img), name = blob && /jpe?g/.test(blob.type) ? "card.jpg" : "card.png";
  let ok = false, bad = "";
  for (const [i, url] of (user ? c.urls.slice(0, 1) : c.urls).entries()) {
    const at = user || i || quiet || !c.tag ? "" : role;
    const pj = {
      username: "ScrimFinder",
      content: (user ? "<@" + user + "> " : at ? "<@&" + at + "> " : "") + String(text).slice(0, 1800),
      allowed_mentions: user ? { parse: [], users: [user] } : { parse: [], ...(at ? { roles: [at] } : {}), ...(users && users.length && !i ? { users: users.slice(0, 90) } : {}) }
    };
    if (embed) pj.embeds = [blob ? { ...embed, image: { url: "attachment://" + name } } : embed];
    const e = await send(url, pj, blob, name);
    if (e) bad = e; else ok = true;
  }
  const k = KEYS.includes(ch) && cfg.chan && cfg.chan[ch] && channel(ch).urls[0] !== main ? ch : "main";
  if (bad) errs[k] = bad; else if (ok) fine[k] = 1;
  return ok;
}
let sent = 0;
// srv/bot is the bot's own note book (no rule opens it): the last markers, so that a run need not ask for each of them again, and the errors of the channels
const book = (await db.doc("srv/bot").get()).data() || {}, went = book.went || {};
const markerId = key => "n_" + String(key).replace(/[^\w-]/g, "").slice(0, 60), markerRef = key => db.doc("config/" + markerId(key));
const known = key => { const k = markerId(key); if (!(k in went)) return false; went[k] = now; return true; };   // a day after the last question it leaves the note book
async function claim(key) {
  if (known(key)) return false;
  try { await markerRef(key).create({ at: Date.now(), by: "SF Bot" }); went[markerId(key)] = now; return true; }
  catch (e) { if (e.code === 6) went[markerId(key)] = now; return false; }   // 6: it exists already
}
const exists = async key => { if (!known(key) && (await markerRef(key).get()).exists) went[markerId(key)] = now; return known(key); };
async function announce(key, text, imgFn, opt) {
  if (!(await claim(key))) return;
  let img = "";
  if (imgFn) { try { img = await imgFn(); } catch (e) { console.log("card failed:", key, String(e).slice(0, 120)); } }
  if (await post(text, img, opt)) sent++;
  else { delete went[markerId(key)]; await markerRef(key).delete().catch(() => {}); }
}

// ---------- the site in a headless browser, only started when a card is needed
let page = null, browser = null;
async function site() {
  if (page) return page;
  if (!browser) browser = await (await import("playwright")).chromium.launch();
  const ctx = await browser.newContext({ timezoneId: "Europe/Istanbul", locale: "tr-TR", viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript(() => { try { localStorage.setItem("sf-lang", "en"); localStorage.setItem("sf-welcome", "1"); } catch {} });
  page = await ctx.newPage();
  await page.goto(SITE + "index.html?bot=1#home", { waitUntil: "load", timeout: 60000 });
  await page.waitForFunction(() => window.SFBot, null, { timeout: 30000 });
  console.log("site data:", JSON.stringify(await page.evaluate(() => window.SFBot.ready())));
  return page;
}
const card = (fn, ...args) => async () => (await site()).evaluate(([f, a]) => window.SFBot[f](...a), [fn, args]);
// the card of a site news post, a tournament or a scrim night (bot/news-card.html draws it; nothing from the internet is needed)
async function eventCard(o) {
  if (!browser) browser = await (await import("playwright")).chromium.launch();
  const p = await browser.newPage({ viewport: { width: 1600, height: 700 } });
  try {
    await p.goto(new URL("./news-card.html", import.meta.url).href);
    await p.evaluate(a => window.draw(a), o);
    return "data:image/jpeg;base64," + (await p.screenshot({ type: "jpeg", quality: 92 })).toString("base64");
  } finally { await p.close(); }
}
const newsCard = n => eventCard({ title: n.en.title, second: n.tr.title, day: new Date(n.at).toLocaleDateString("en-GB", { timeZone: "Europe/Istanbul", day: "numeric", month: "long", year: "numeric" }) });
// a line in somebody's inbox on the site; push.mjs also sends it to their phone
const inbox = (uid, text) => uid ? db.collection("notifs").add({ toUid: String(uid), text: String(text).slice(0, 600), createdAt: Date.now(), read: false, from: "bot" }) : null;

// Discord IDs that players saved on the site (private)
const dcids = {};
async function discordId(uid) {
  if (!(uid in dcids)) { const d = (await db.collection("dcids").doc(String(uid || "-")).get()).data(); dcids[uid] = d && /^\d{17,20}$/.test(String(d.id || "")) ? String(d.id) : ""; }
  return dcids[uid];
}
// one part failing must not stop the others
const part = async (name, fn) => { try { return await fn(); } catch (e) { console.log(name + " failed:", String((e && e.stack) || e).slice(0, 400)); return false; } };
// Scrim nights, tournaments, predictions and phone notifications. While an evening is running the bot stays and looks again every
// half minute, until shortly before the next scheduled run takes over.
async function evening(out) {
  const turn = async () => {
    const t = Date.now(), x = { db, now: t, SITE, claim, known, inbox, discordId, card: o => () => eventCard(o), ...out };
    const b = await part("arena", () => arena(x)); await part("phone notifications", () => pushAll(x)); return b;
  };
  let running = await turn();
  while (running && !process.env.BOT_ONCE && Date.now() < now + 4 * 6e4) { await new Promise(ok => setTimeout(ok, 25000)); running = await turn(); }
}
// ---------- the summary for visitors: when something changed, at least every half hour
const sums = async (force, clean) => { const r = await part("summary", () => summary({ db, force, clean })); if (r) console.log("summary:", r); };
await sums();
// scrim results: read the scoreboards, approve what both teams agree on (its Discord cards go out in step 1)
const waitingScrims = (await db.collection("scrimSubmissions").select(...LIGHT).get()).docs;
const approved = await part("results", () => results({ db, site, inbox, docs: waitingScrims })) || new Set();
async function finish(b) {
  if (approved.size) await sums("new");
  if (await part("accounts", () => accounts({ db, auth: admin.auth(), now }))) await sums("all", true);
  if (browser) await browser.close();
  for (const k of Object.keys(went)) if (went[k] < now - 864e5) delete went[k];
  await db.doc("srv/bot").set({ went, err: b.err || {} });
  await db.doc("config/bot").set({ at: now, ...b });
  console.log("done, messages sent: " + sent + ", documents read: " + reads);
  process.exit(0);
}
if (mute) {   // everything that is not Discord goes on
  await evening({ announce: async () => {}, post: async () => true });
  await finish({ note: "off" });
}

// ---------- 0. texts written in the repository. Each is sent once, by the first run after "at".
const here = f => new URL("./" + f, import.meta.url);
const picture = f => "data:image/" + (/\.png$/.test(f) ? "png" : "jpeg") + ";base64," + fs.readFileSync(here(f)).toString("base64");
const BRAND = { color: 0x7A35FF, author: { name: "Scrim Finder Network", url: SITE, icon_url: SITE + "icon-192.png" } };
// Announcements: bot/announcements/<name>.json = { id, at, text, embed, image }, never more than a day late. With the role switched on they wait until a role is set.
for (const f of fs.existsSync(here("announcements")) ? fs.readdirSync(here("announcements")).filter(f => f.endsWith(".json")) : []) {
  try {
    const a = JSON.parse(fs.readFileSync(here("announcements/" + f), "utf8")), at = Date.parse(a.at), n = sent;
    if (!(at <= now && at > now - 864e5)) continue;
    if (channel("ann").tag && !role) { console.log("announcement waits, no role to mention:", a.id); continue; }
    await announce("ann_" + a.id, a.text, async () => a.image ? picture("announcements/" + a.image) : "", { ch: "ann", embed: a.embed });
    if (sent > n) console.log("announcement sent:", a.id);
  } catch (e) { console.log("announcement failed:", f, String(e).slice(0, 160)); }
}
// Site news: bot/news.json = [{ id, at, en: { title, items: [...] }, tr: { title, items: [...] } }]. Every update of the site adds an entry; the bot writes the post and draws its card.
// "after": "packv1" holds an entry back until the Firestore rules it needs are live (visitors can read packv1/probe).
const live = async p => {
  const host = process.env.FIRESTORE_EMULATOR_HOST ? "http://" + process.env.FIRESTORE_EMULATOR_HOST : "https://firestore.googleapis.com";
  try { return [200, 404].includes((await fetch(host + "/v1/projects/" + JSON.parse(process.env.FIREBASE_SA).project_id + "/databases/(default)/documents/" + p + "/probe")).status); } catch { return false; }
};
if (channel("news").urls.length) {
  try {
    const due = JSON.parse(fs.readFileSync(here("news.json"), "utf8")).filter(n => Date.parse(n.at) <= now && Date.parse(n.at) > now - 14 * 864e5).sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).slice(-5);
    for (const n of due) {
      if (known("news_" + n.id)) continue;
      if (n.after && !(await live(n.after))) { console.log("site news waits for new Firestore rules:", n.id); continue; }
      const part = l => ("**" + n[l].title + "**\n" + n[l].items.map(t => "- " + t).join("\n")).slice(0, 1024), was = sent;
      await announce("news_" + n.id, "**New on Scrim Finder: " + n.en.title + "**\n<" + SITE + ">", () => newsCard(n), { ch: "news", embed: { ...BRAND, fields: [{ name: "English", value: part("en") }, { name: "T\u00FCrk\u00E7e", value: part("tr") }] } });
      if (sent > was) console.log("news sent:", n.id);
    }
  } catch (e) { console.log("site news failed:", String(e).slice(0, 160)); }
} else console.log("site news waits: no webhook link for that channel yet");

// ---------- 1. messages queued by admins on the site
const out = await db.collection("outbox").orderBy("at").limit(40).get();
for (const d of out.docs) {
  const x = d.data();
  // "by" ends with the channel: "Nick|scrim", with a "-" at the end for a message without the role mention
  const to = /\|([a-z]*)(-?)$/.exec(String(x.by || "")) || ["", "", ""];
  if ((+x.at || 0) < now - 24 * 60 * 60 * 1000 || (await post(x.text || "", x.img || "", { ch: to[1], quiet: !!to[2] }))) { await d.ref.delete(); sent++; }
}

// ---------- 2. new registrations waiting for review
const recent = now - 2 * 60 * 60 * 1000;
for (const [col, kind, fmt] of [
  ["submissions", "t", x => "\uD83D\uDCE5 New team registration: **" + clean(x.name).slice(0, 40) + "** [" + clean(x.tag).slice(0, 5) + "]"],
  ["playerSubmissions", "p", x => "\uD83D\uDCE5 New player request: **" + clean(x.name).slice(0, 30) + "**"],
  ["scrimSubmissions", "s", x => "\uD83D\uDCE5 New scrim result to review: **" + clean(x.winTag) + "** beat **" + (clean(x.loseTag) || "—") + "** " + clean(x.score)],
]) {
  for (const d of kind === "s" ? waitingScrims.filter(d => !approved.has(d.id) && +d.data().createdAt > recent) : (await db.collection(col).where("createdAt", ">", recent).get()).docs) {
    const x = d.data();
    if ((x.status || "pending") !== "pending") continue;
    const shot = kind === "s" ? async () => { const f = (await d.ref.get()).data() || {}; return /^data:image\//.test(String(f.ssHi || "")) ? f.ssHi : f.ss || ""; } : null;
    await announce(kind + "_" + d.id, fmt(x), shot, { ch: "adm" });
  }
}

// ---------- 3. new and updated profiles (one message per profile per 20 minutes)
const changed = (await db.collection("profiles").where("updatedAt", ">", now - LOOK).get()).docs;
if (changed.length) {
  const seenRef = db.doc("config/botseen"), seen = (await seenRef.get()).data() || {}, ids = seen.ids || {}, had = Object.keys(ids).length;
  if (!seen.ready) for (const d of (await db.collection("profiles").select().get()).docs) ids[d.id] = 1;   // the very first run: nobody is new
  for (const d of changed) {
    const x = d.data(), u = +x.updatedAt || 0, fresh = !ids[d.id];
    ids[d.id] = 1;
    if (!seen.ready) continue;
    await announce("pf_" + d.id + "_" + Math.floor(u / 12e5),
      (fresh ? "**New player profile**: " : "**Profile updated**: ") + clean(x.name || "Player").slice(0, 30) + "\n" + SITE + "#profile/" + encodeURIComponent(d.id),
      card("profileCard", d.id, fresh), { ch: "com" });
  }
  if (!seen.ready || Object.keys(ids).length !== had) await seenRef.set({ ready: true, ids });
}

// ---------- 4. Rare+ case drops queued by players
const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
const grab = n => Function("return " + html.match(new RegExp("var " + n + "=(\\[\\[.*?\\]\\]);"))[1])();
const SK = grab("SK"), WB = grab("WB"), KB = grab("KB"), GB = grab("GB");
const RAR = ["Common", "Uncommon", "Rare", "Epic", "Legendary"], NAMES = {};
const add = (list, pick, n) => list.forEach((b, i) => { for (let k = 0; k < n; k++) { const s = SK[pick(i, k)]; NAMES[b[0] + "." + s[0]] = [b[1] + " | " + s[1], s[5]]; } });
add(WB, (i, k) => (i * 2 + k * 2) % SK.length, 6); add(KB, (i, k) => (i + k * 2) % 9 + 2, 5); add(GB, (i, k) => (i + k) % 9 + 2, 5);
for (const d of (await db.collection("drops").get()).docs) {
  const x = d.data(), id = String(x.item || ""), base = NAMES[id.replace(/~s$/, "")];
  if (base && (+x.at || 0) > now - 24 * 60 * 60 * 1000) {
    const name = (/~s$/.test(id) ? "StatTrak " : "") + base[0];
    await announce("drop_" + d.id, "Case drop: **" + (clean(x.nick) || "A player") + "** opened a case and got **" + name + "** (" + RAR[base[1]] + ")", card("dropCard", id, clean(x.nick) || "A player"), { ch: "com" });
  }
  await d.ref.delete().catch(() => {});
}

// ---------- 5. reminders 35 minutes before events and tournaments
const soon = async col => (await db.collection(col).where("at", ">", now).where("at", "<=", now + 35 * 6e4).get()).docs;
for (const d of await soon("events")) {
  const e = d.data(), left = (+e.at || 0) - now;
  if (left > 0 && left <= 35 * 6e4) {
    const link = /^https:\/\/\S+$/i.test(String(e.link || "").trim()) ? "\n" + String(e.link).trim().slice(0, 300) : "";
    await announce("rem_ev_" + d.id, "\u23F0 Starting in about " + Math.max(1, Math.round(left / 6e4)) + " minutes: **" + clean(e.title) + "**" + link, null, { ch: "ann" });
  }
}
for (const d of await soon("tournaments")) {
  const t = d.data(), left = (+t.at || 0) - now;
  if (t.v !== 2 && left > 0 && left <= 35 * 6e4) await announce("rem_tn_" + d.id, "\u23F0 Tournament starts in about " + Math.max(1, Math.round(left / 6e4)) + " minutes: **" + clean(t.name) + "**", null, { ch: "ann" });
}

// ---------- 5a. scrim requests: mention the player who added a Discord ID on the site (dcids, private)
const team = t => "[" + clean(t && t.tag).slice(0, 5) + "] " + clean(t && t.teamName).slice(0, 40);
for (const d of (await db.collection("matches").where("createdAt", ">", now - 30 * 6e4).get()).docs) {
  const m = d.data(), left = Math.floor(((+m.createdAt || 0) + 30 * 6e4 - now) / 6e4), later = String((m.to || {}).day || "") > new Date(now + 36e5).toISOString().slice(0, 10);
  if (m.status !== "pending" || left < 2) continue;
  const id = await discordId(m.toUid);
  if (id) await announce("req_" + d.id, "**" + team(m.from) + "** sent you a scrim request. You have " + (later ? "up to 12 hours" : "about " + left + " minutes") + " to answer: " + SITE + "#my-scrims", null, { ch: "scrim", user: id });
}
for (const d of (await db.collection("matches").where("acAt", ">", now - 30 * 6e4).get()).docs) {
  const m = d.data();
  if (m.status !== "accepted") continue;
  const id = await discordId(m.fromUid);
  if (id) await announce("acc_" + d.id, "**" + team(m.to) + "** accepted your scrim request. Open the match room: " + SITE + "#match/" + encodeURIComponent(d.id), null, { ch: "scrim", user: id });
}

// ---------- 5b. teams that pressed "Ready to play now" in the Scrim Finder
for (const d of (await db.collection("lfs").where("now", ">", now - 30 * 6e4).get()).docs) {
  const l = d.data(), at = +l.now || 0;
  if (at > now - 30 * 6e4 && at <= now + 6e4) {
    const tag = clean(l.tag).slice(0, 5), team = clean(l.teamName).slice(0, 40);
    await announce("ready_" + d.id.slice(0, 28) + "_" + Math.floor(at / 6e4),
      "**Ready to scrim now**: " + (tag ? "[" + tag + "] " : "") + (team || "A team") + " is looking for an opponent right now.\nSend them a request: " + SITE + "#scrim-finder", null, { ch: "scrim" });
  }
}

// ---------- 5c. live matches and the player/match of the week
for (const d of (await db.collection("live").where("at", ">", now - 30 * 6e4).get()).docs) {
  const l = d.data(), at = +l.at || 0;
  if (l.by !== "bot" && at <= now + 6e4)
    await announce("live_" + d.id.slice(0, 40), "**Live now**: [" + clean(l.ta).slice(0, 8) + "] vs [" + clean(l.tb).slice(0, 8) + "]" + (l.map ? " on " + clean(l.map).slice(0, 20) : "") + "\n" + SITE + "#home", null, { ch: "scrim" });
}
if (await claim("tidy_" + Math.floor(now / 216e5))) for (const d of (await db.collection("live").where("at", "<", now - 6 * 36e5).get()).docs) await d.ref.delete().catch(() => {});
for (const d of (await db.collection("potw").where("at", ">", now - 2 * 864e5).get()).docs) {
  const w = d.data(), lines = ["**Player and match of the week**"];
  if (w.pid) lines.push("Player of the week: **" + (clean(w.pname) || "Player") + "**" + (w.pwhy ? " - " + clean(w.pwhy).slice(0, 120) : ""));
  if (w.sid) lines.push("Match of the week: " + (w.swhy ? clean(w.swhy).slice(0, 120) : "see the site"));
  lines.push(SITE + (w.pid ? "#player/" + encodeURIComponent(w.pid) : "#home"));
  await announce("potw_" + d.id + "_" + Math.floor((+w.at || 0) / 6e4), lines.join("\n"), w.pid ? card("potwCard", w.pid) : null, { ch: "ann" });
}

// ---------- 6. daily digest (after midnight Istanbul time), weekly recap (Sunday from 18:00), season winner (new month)
const ist = new Date(new Date().toLocaleString("en-US", { timeZone: "Europe/Istanbul" }));
const y = new Date(ist.getTime() - 864e5), dkey = "digest_" + y.getFullYear() + "-" + String(y.getMonth() + 1).padStart(2, "0") + "-" + String(y.getDate()).padStart(2, "0");
const week = d => { const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7)); return t.getUTCFullYear() + "-W" + Math.ceil(((t - Date.UTC(t.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7); };   // the same as isoWeek in index.html
const wkey = ist.getDay() === 0 && ist.getHours() >= 18 ? "weekly_" + week(ist) : "";
const pm = new Date(ist.getFullYear(), ist.getMonth() - 1, 1), skey = "season_" + pm.getFullYear() + "-" + String(pm.getMonth() + 1).padStart(2, "0");
if (!(await exists(dkey))) {
  const left = async col => (await db.collection(col).get()).docs.filter(d => (d.data().status || "pending") === "pending").length;
  const waiting = { t: await left("submissions"), p: await left("playerSubmissions"), s: waitingScrims.filter(d => !approved.has(d.id) && (d.data().status || "pending") === "pending").length };
  const r = await (await site()).evaluate(w => window.SFBot.digest(w), waiting);
  if (r) await announce(dkey, r.text, async () => r.img, { ch: "scrim" }); else await claim(dkey);
}
if (wkey && !(await exists(wkey))) {
  const r = await (await site()).evaluate(() => window.SFBot.weekly());
  if (r) await announce(wkey, r.text, async () => r.img, { ch: "ann" }); else await claim(wkey);
}
if (cfg.lastSeason !== skey.slice(7) && !(await exists(skey))) {
  const r = await (await site()).evaluate(() => window.SFBot.season());
  if (r) { await announce(skey, r.text, null, { ch: "ann" }); await db.doc("config/discord").set({ lastSeason: skey.slice(7) }, { merge: true }); }
  else await claim(skey);
}

// ---------- 7. scrim night, tournaments, predictions and phone notifications
await evening({ announce, post });

// markers of messages that went out more than 40 days ago (once a day)
if (await claim("sweep_" + dkey)) {
  for (const d of (await db.collection("config").where("at", "<", now - 40 * 864e5).get()).docs) if (/^n_/.test(d.id)) await d.ref.delete().catch(() => {});
  for (const d of (await db.collection("nights").where("status", "==", "done").get()).docs) if (+d.data().at < now - 60 * 864e5) await d.ref.delete().catch(() => {});
  for (const d of (await db.collection("feed").where("at", "<", now - 7 * 864e5).get()).docs) await d.ref.delete().catch(() => {});   // the home page shows the latest eight
  for (const d of (await db.collection("promos").where("by", "==", "bot").get()).docs) if ((+d.data().used || 0) >= (+d.data().max || 1) || d.data().exp < now) await d.ref.delete().catch(() => {});   // prediction gifts that were taken or ran out
}

// accounts that people asked to have deleted two days ago, the summary, the note book
const err = { ...(book.err || {}), ...errs };
for (const k of Object.keys(fine)) if (!errs[k]) delete err[k];
await finish({ sent, err });
