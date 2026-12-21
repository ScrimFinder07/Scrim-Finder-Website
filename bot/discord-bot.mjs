// SF Network Discord bot. Runs on GitHub Actions every few minutes (.github/workflows/discord-bot.yml),
// so Discord messages go out even when no admin has the site open.
// It posts the same messages the admin browsers post and uses the same "n_<key>" markers in the config
// collection, so a message is never sent twice (whichever of the bot or an admin browser claims it first sends it).
// Needs the repository secret FIREBASE_SA: the Firebase service account key (JSON).
import admin from "firebase-admin";
import fs from "node:fs";

const SITE = "https://toska49.github.io/Scrim-Finder-Website/";
const LOOK = 60 * 60 * 1000;            // look back one hour (scheduled runs can be late)
const now = Date.now();

if (!process.env.FIREBASE_SA) { console.log("FIREBASE_SA secret is not set: nothing to do."); process.exit(0); }
admin.initializeApp({ credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SA)) });
const db = admin.firestore();

const clean = s => String(s || "").replace(/[*_`~|>@]/g, "").replace(/\s+/g, " ").trim();
const cfg = (await db.doc("config/discord").get()).data() || {};
const hook = String(cfg.url || "").trim();
if (!cfg.on || !/^https:\/\/(canary\.|ptb\.)?(discord|discordapp)\.com\/api\/webhooks\/\d+\/[\w-]+/.test(hook)) {
  console.log("Discord notifications are off or the webhook is missing."); await db.doc("config/bot").set({ at: now, note: "off" }); process.exit(0);
}

async function post(text) {
  for (let tries = 0; tries < 3; tries++) {
    const r = await fetch(hook + "?wait=true", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "ScrimFinder", content: String(text).slice(0, 1800), allowed_mentions: { parse: [] } }) });
    if (r.ok) return true;
    if (r.status === 429) { let j = {}; try { j = await r.json(); } catch {} await new Promise(ok => setTimeout(ok, Math.min(10000, Math.ceil((+j.retry_after || 1) * 1000)))); continue; }
    console.log("Discord answered", r.status); return false;
  }
  return false;
}
let sent = 0;
async function announce(key, text) {
  const ref = db.doc("config/n_" + String(key).replace(/[^\w-]/g, "").slice(0, 60));
  try { await ref.create({ at: Date.now(), by: "SF Bot" }); } catch { return; }      // someone already sent it
  if (await post(text)) { sent++; await new Promise(ok => setTimeout(ok, 700)); }
  else await ref.delete().catch(() => {});                                          // let the next run try again
}

// ---- skin names, built from the same tables the site uses
const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
const grab = n => Function("return " + html.match(new RegExp("var " + n + "=(\\[\\[.*?\\]\\]);"))[1])();
const SK = grab("SK"), WB = grab("WB"), KB = grab("KB"), GB = grab("GB");
const RAR = ["Common", "Uncommon", "Rare", "Epic", "Legendary"], NAMES = {};
const add = (list, pick, n) => list.forEach((b, i) => { for (let k = 0; k < n; k++) { const s = SK[pick(i, k)]; NAMES[b[0] + "." + s[0]] = [b[1] + " | " + s[1], s[5]]; } });
add(WB, (i, k) => (i * 2 + k * 2) % SK.length, 6); add(KB, (i, k) => (i + k * 2) % 9 + 2, 5); add(GB, (i, k) => (i + k) % 9 + 2, 5);
const itemName = id => { const st = /~s$/.test(id), x = NAMES[String(id).replace(/~s$/, "")]; return x ? [(st ? "StatTrak " : "") + x[0], x[1]] : null; };

// ---- new registrations waiting for review
const recent = x => (+x.createdAt || +x.at || 0) > now - 2 * 60 * 60 * 1000;
for (const [col, kind, fmt] of [
  ["submissions", "t", x => "\uD83D\uDCE5 New team registration: **" + clean(x.name).slice(0, 40) + "** [" + clean(x.tag).slice(0, 5) + "]"],
  ["playerSubmissions", "p", x => "\uD83D\uDCE5 New player request: **" + clean(x.name).slice(0, 30) + "**"],
  ["scrimSubmissions", "s", x => "\uD83D\uDCE5 New scrim result to review: **" + clean(x.winTag) + "** beat **" + (clean(x.loseTag) || "—") + "** " + clean(x.score)],
]) {
  const snap = await db.collection(col).get();
  for (const d of snap.docs) { const x = d.data(); if ((x.status || "pending") === "pending" && recent(x)) await announce(kind + "_" + d.id, fmt(x)); }
}

// ---- new and updated profiles (same key as the site: one message per profile per 20 minutes)
const seenRef = db.doc("config/botseen"), seen = (await seenRef.get()).data() || {};
const first = !seen.ready, known = seen.ids || {};
const profs = await db.collection("profiles").get();
for (const d of profs.docs) {
  const x = d.data(), u = +x.updatedAt || 0, fresh = !known[d.id];
  known[d.id] = 1;
  if (first || !u || u < now - LOOK) continue;
  await announce("pf_" + d.id + "_" + Math.floor(u / 12e5), (fresh ? "**New player profile**: " : "**Profile updated**: ") + clean(x.name || "Player").slice(0, 30) + "\n" + SITE + "#profile/" + encodeURIComponent(d.id));
}
await seenRef.set({ ready: true, ids: known });

// ---- Rare+ case drops queued by players
const drops = await db.collection("drops").get();
for (const d of drops.docs) {
  const x = d.data(), it = itemName(x.item);
  if (it && (+x.at || 0) > now - 24 * 60 * 60 * 1000)
    await announce("drop_" + d.id, "Case drop: **" + (clean(x.nick) || "A player") + "** opened a case and got **" + it[0] + "** (" + RAR[it[1]] + ")");
  await d.ref.delete().catch(() => {});
}

// ---- reminders 35 minutes before events and tournaments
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

await db.doc("config/bot").set({ at: now, sent });
console.log("done, messages sent:", sent);
process.exit(0);
