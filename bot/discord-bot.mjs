// SF Network Discord bot. Runs on GitHub Actions every few minutes (.github/workflows/discord-bot.yml).
// It is the only thing that posts to Discord:
//  - messages queued by admins on the site (approved scrims, verified teams, penalties, events, ...) in the "outbox" collection,
//  - and everything that happens by itself: new registrations, new and updated profiles, case drops, reminders,
//    the daily digest, the weekly recap and the season winner.
// Cards (profile, drop, digest, weekly) are drawn by the site itself in a headless browser (index.html?bot=1, window.SFBot).
// "n_<key>" markers in the config collection make sure a message is sent once.
// Needs the repository secret FIREBASE_SA: the Firebase service account key (JSON).
import admin from "firebase-admin";
import fs from "node:fs";

const SITE = "https://scrimfinder07.github.io/Scrim-Finder-Website/";
const LOOK = 60 * 60 * 1000;
const now = Date.now();

if (!process.env.FIREBASE_SA) { console.log("FIREBASE_SA secret is not set: nothing to do."); process.exit(0); }
admin.initializeApp({ credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SA)) });
const db = admin.firestore();

const clean = s => String(s || "").replace(/[*_`~|>@]/g, "").replace(/\s+/g, " ").trim();
const cfg = (await db.doc("config/discord").get()).data() || {};
const hook = String(cfg.url || "").trim().split("?")[0];
// Role mentioned at the start of every message (admin panel: Discord notifications, "Role to mention").
const role = (String(cfg.role || "").match(/\d{17,20}/) || [""])[0];
console.log("role to mention:", role ? "set" : "not set");
if (!cfg.on || !/^https:\/\/(canary\.|ptb\.)?(discord|discordapp)\.com\/api\/webhooks\/\d+\/[\w-]+$/.test(hook)) {
  console.log("Discord notifications are off or the webhook is missing.");
  await db.doc("config/bot").set({ at: now, note: "off" });
  process.exit(0);
}

// ---------- Discord
function dataToBlob(d) {
  const m = /^data:(image\/(?:png|jpe?g|webp));base64,(.+)$/.exec(String(d || ""));
  return m ? new Blob([Buffer.from(m[2], "base64")], { type: m[1] }) : null;
}
// user: a Discord user ID. Such a message mentions only that person, not the role.
// embed: a Discord embed (title, description, color, ...); the picture goes inside it.
async function post(text, img, user, embed) {
  const blob = dataToBlob(img), name = blob && /jpe?g/.test(blob.type) ? "card.jpg" : "card.png";
  const pj = {
    username: "ScrimFinder",
    content: (user ? "<@" + user + "> " : role ? "<@&" + role + "> " : "") + String(text).slice(0, 1800),
    allowed_mentions: user ? { parse: [], users: [user] } : role ? { parse: [], roles: [role] } : { parse: [] }
  };
  if (embed) pj.embeds = [blob ? { ...embed, image: { url: "attachment://" + name } } : embed];
  for (let tries = 0; tries < 3; tries++) {
    let req;
    if (blob) {
      const fd = new FormData();
      fd.append("payload_json", JSON.stringify(pj));
      fd.append("files[0]", blob, name);
      req = { method: "POST", body: fd };
    } else req = { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pj) };
    const r = await fetch(hook + "?wait=true", req);
    if (r.ok) { await new Promise(ok => setTimeout(ok, 800)); return true; }
    if (r.status === 429) { let j = {}; try { j = await r.json(); } catch {} await new Promise(ok => setTimeout(ok, Math.min(15000, Math.ceil((+j.retry_after || 1) * 1000)))); continue; }
    console.log("Discord answered", r.status, (await r.text()).slice(0, 200));
    return false;
  }
  return false;
}
let sent = 0;
const markerRef = key => db.doc("config/n_" + String(key).replace(/[^\w-]/g, "").slice(0, 60));
async function claim(key) { try { await markerRef(key).create({ at: Date.now(), by: "SF Bot" }); return true; } catch { return false; } }
async function announce(key, text, imgFn, user, embed) {
  if (!(await claim(key))) return;
  let img = "";
  if (imgFn) { try { img = await imgFn(); } catch (e) { console.log("card failed:", key, String(e).slice(0, 120)); } }
  if (await post(text, img, user, embed)) sent++;
  else await markerRef(key).delete().catch(() => {});
}

// ---------- the site in a headless browser, only started when a card is needed
let page = null, browser = null;
async function site() {
  if (page) return page;
  const { chromium } = await import("playwright");
  browser = await chromium.launch();
  const ctx = await browser.newContext({ timezoneId: "Europe/Istanbul", locale: "tr-TR", viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript(() => { try { localStorage.setItem("sf-lang", "en"); localStorage.setItem("sf-welcome", "1"); } catch {} });
  page = await ctx.newPage();
  await page.goto(SITE + "index.html?bot=1#home", { waitUntil: "load", timeout: 60000 });
  await page.waitForFunction(() => window.SFBot, null, { timeout: 30000 });
  console.log("site data:", JSON.stringify(await page.evaluate(() => window.SFBot.ready())));
  return page;
}
const card = (fn, ...args) => async () => (await site()).evaluate(([f, a]) => window.SFBot[f](...a), [fn, args]);

// ---------- 0. announcements written in the repository: bot/announcements/<name>.json = { id, at, text, embed, image }
// Each is sent once, by the first run after "at" (never more than a day late). They must carry the role mention, so they wait while no role is set.
const annDir = new URL("./announcements/", import.meta.url);
for (const f of fs.existsSync(annDir) ? fs.readdirSync(annDir).filter(f => f.endsWith(".json")) : []) {
  try {
    const a = JSON.parse(fs.readFileSync(new URL(f, annDir), "utf8")), at = Date.parse(a.at);
    if (!(at <= now && at > now - 864e5)) continue;
    if (!role) { console.log("announcement waits, no role to mention:", a.id); continue; }
    const img = a.image ? "data:image/" + (/\.png$/.test(a.image) ? "png" : "jpeg") + ";base64," + fs.readFileSync(new URL(a.image, annDir)).toString("base64") : "";
    const n = sent;
    await announce("ann_" + a.id, a.text, async () => img, "", a.embed);
    if (sent > n) console.log("announcement sent:", a.id);
  } catch (e) { console.log("announcement failed:", f, String(e).slice(0, 160)); }
}

// ---------- 1. messages queued by admins on the site
const out = await db.collection("outbox").orderBy("at").limit(40).get();
for (const d of out.docs) {
  const x = d.data();
  if ((+x.at || 0) < now - 24 * 60 * 60 * 1000 || (await post(x.text || "", x.img || ""))) { await d.ref.delete(); sent++; }
}

// ---------- 2. new registrations waiting for review
const recent = x => (+x.createdAt || +x.at || 0) > now - 2 * 60 * 60 * 1000;
const waiting = { t: 0, p: 0, s: 0 };
for (const [col, kind, fmt] of [
  ["submissions", "t", x => "\uD83D\uDCE5 New team registration: **" + clean(x.name).slice(0, 40) + "** [" + clean(x.tag).slice(0, 5) + "]"],
  ["playerSubmissions", "p", x => "\uD83D\uDCE5 New player request: **" + clean(x.name).slice(0, 30) + "**"],
  ["scrimSubmissions", "s", x => "\uD83D\uDCE5 New scrim result to review: **" + clean(x.winTag) + "** beat **" + (clean(x.loseTag) || "—") + "** " + clean(x.score)],
]) {
  const snap = await db.collection(col).get();
  for (const d of snap.docs) {
    const x = d.data();
    if ((x.status || "pending") !== "pending") continue;
    waiting[kind]++;
    if (!recent(x)) continue;
    const shot = kind === "s" ? (/^data:image\//.test(String(x.ssHi || "")) ? x.ssHi : x.ss) : "";
    await announce(kind + "_" + d.id, fmt(x), shot ? async () => shot : null);
  }
}

// ---------- 3. new and updated profiles (one message per profile per 20 minutes)
const seenRef = db.doc("config/botseen"), seen = (await seenRef.get()).data() || {};
const first = !seen.ready, known = seen.ids || {};
for (const d of (await db.collection("profiles").get()).docs) {
  const x = d.data(), u = +x.updatedAt || 0, fresh = !known[d.id];
  known[d.id] = 1;
  if (first || !u || u < now - LOOK) continue;
  await announce("pf_" + d.id + "_" + Math.floor(u / 12e5),
    (fresh ? "**New player profile**: " : "**Profile updated**: ") + clean(x.name || "Player").slice(0, 30) + "\n" + SITE + "#profile/" + encodeURIComponent(d.id),
    card("profileCard", d.id, fresh));
}
await seenRef.set({ ready: true, ids: known });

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
    await announce("drop_" + d.id, "Case drop: **" + (clean(x.nick) || "A player") + "** opened a case and got **" + name + "** (" + RAR[base[1]] + ")", card("dropCard", id, clean(x.nick) || "A player"));
  }
  await d.ref.delete().catch(() => {});
}

// ---------- 5. reminders 35 minutes before events and tournaments
for (const d of (await db.collection("events").get()).docs) {
  const e = d.data(), left = (+e.at || 0) - now;
  if (left > 0 && left <= 35 * 6e4) {
    const link = /^https:\/\/\S+$/i.test(String(e.link || "").trim()) ? "\n" + String(e.link).trim().slice(0, 300) : "";
    await announce("rem_ev_" + d.id, "\u23F0 Starting in about " + Math.max(1, Math.round(left / 6e4)) + " minutes: **" + clean(e.title) + "**" + link);
  }
}
for (const d of (await db.collection("tournaments").get()).docs) {
  const t = d.data(), left = (+t.at || 0) - now;
  if (left > 0 && left <= 35 * 6e4) await announce("rem_tn_" + d.id, "\u23F0 Tournament starts in about " + Math.max(1, Math.round(left / 6e4)) + " minutes: **" + clean(t.name) + "**");
}

// ---------- 5a. scrim requests: mention the player who added a Discord ID on the site (dcids, private)
const dcids = {};
async function discordId(uid) {
  if (!(uid in dcids)) { const d = (await db.collection("dcids").doc(String(uid || "-")).get()).data(); dcids[uid] = d && /^\d{17,20}$/.test(String(d.id || "")) ? String(d.id) : ""; }
  return dcids[uid];
}
const team = t => "[" + clean(t && t.tag).slice(0, 5) + "] " + clean(t && t.teamName).slice(0, 40);
for (const d of (await db.collection("matches").where("createdAt", ">", now - 30 * 6e4).get()).docs) {
  const m = d.data(), left = Math.floor(((+m.createdAt || 0) + 30 * 6e4 - now) / 6e4);
  if (m.status !== "pending" || left < 2) continue;
  const id = await discordId(m.toUid);
  if (id) await announce("req_" + d.id, "**" + team(m.from) + "** sent you a scrim request. You have about " + left + " minutes to answer: " + SITE + "#my-scrims", null, id);
}
for (const d of (await db.collection("matches").where("acAt", ">", now - 30 * 6e4).get()).docs) {
  const m = d.data();
  if (m.status !== "accepted") continue;
  const id = await discordId(m.fromUid);
  if (id) await announce("acc_" + d.id, "**" + team(m.to) + "** accepted your scrim request. Open the match room: " + SITE + "#match/" + encodeURIComponent(d.id), null, id);
}

// ---------- 5b. teams that pressed "Ready to play now" in the Scrim Finder
for (const d of (await db.collection("lfs").get()).docs) {
  const l = d.data(), at = +l.now || 0;
  if (at > now - 30 * 6e4 && at <= now + 6e4) {
    const tag = clean(l.tag).slice(0, 5), team = clean(l.teamName).slice(0, 40);
    await announce("ready_" + d.id.slice(0, 28) + "_" + Math.floor(at / 6e4),
      "**Ready to scrim now**: " + (tag ? "[" + tag + "] " : "") + (team || "A team") + " is looking for an opponent right now.\nSend them a request: " + SITE + "#scrim-finder");
  }
}

// ---------- 5c. live matches and the player/match of the week
for (const d of (await db.collection("live").get()).docs) {
  const l = d.data(), at = +l.at || 0;
  if (at > now - 30 * 6e4 && at <= now + 6e4)
    await announce("live_" + d.id.slice(0, 40), "**Live now**: [" + clean(l.ta).slice(0, 8) + "] vs [" + clean(l.tb).slice(0, 8) + "]" + (l.map ? " on " + clean(l.map).slice(0, 20) : "") + "\n" + SITE + "#home");
  else if (at < now - 6 * 36e5) await d.ref.delete().catch(() => {});
}
for (const d of (await db.collection("potw").get()).docs) {
  const w = d.data();
  if ((+w.at || 0) > now - 2 * 864e5) {
    const lines = ["**Player and match of the week**"];
    if (w.pid) lines.push("Player of the week: **" + (clean(w.pname) || "Player") + "**" + (w.pwhy ? " - " + clean(w.pwhy).slice(0, 120) : ""));
    if (w.sid) lines.push("Match of the week: " + (w.swhy ? clean(w.swhy).slice(0, 120) : "see the site"));
    lines.push(SITE + (w.pid ? "#player/" + encodeURIComponent(w.pid) : "#home"));
    await announce("potw_" + d.id + "_" + Math.floor((+w.at || 0) / 6e4), lines.join("\n"), w.pid ? card("potwCard", w.pid) : null);
  }
}

// ---------- 6. daily digest (after midnight Istanbul time), weekly recap (Sunday from 18:00), season winner (new month)
const ist = new Date(new Date().toLocaleString("en-US", { timeZone: "Europe/Istanbul" }));
const y = new Date(ist.getTime() - 864e5), dkey = "digest_" + y.getFullYear() + "-" + String(y.getMonth() + 1).padStart(2, "0") + "-" + String(y.getDate()).padStart(2, "0");
const wkey = ist.getDay() === 0 && ist.getHours() >= 18;
const pm = new Date(ist.getFullYear(), ist.getMonth() - 1, 1), skey = "season_" + pm.getFullYear() + "-" + String(pm.getMonth() + 1).padStart(2, "0");
const exists = async k => (await markerRef(k).get()).exists;
if (!(await exists(dkey))) {
  const r = await (await site()).evaluate(w => window.SFBot.digest(w), waiting);
  if (r) await announce(r.key, r.text, async () => r.img); else await claim(dkey);
}
if (wkey) {
  const r = await (await site()).evaluate(() => window.SFBot.weekly());
  if (r && !(await exists(r.key))) await announce(r.key, r.text, async () => r.img);
}
if (cfg.lastSeason !== skey.slice(7) && !(await exists(skey))) {
  const r = await (await site()).evaluate(() => window.SFBot.season());
  if (r) { await announce(r.key, r.text); await db.doc("config/discord").set({ lastSeason: skey.slice(7) }, { merge: true }); }
  else await claim(skey);
}

if (browser) await browser.close();
await db.doc("config/bot").set({ at: now, sent });
console.log("done, messages sent:", sent);
process.exit(0);
