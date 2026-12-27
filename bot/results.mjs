// Scrim results: reads the scoreboards with the AI reader and approves what both teams agree on.
// The page (index.html?bot=1, SFBot.approve) works out what an admin's approval would change; the writes are sent from here.
import { stamp } from "./summary.mjs";

const ALLOWED = ["teams", "players", "scrims", "outbox", "mailq", "adminlog", "scrimSubmissions"];
// What a run needs to know about every waiting result. The screenshots are large, they are only read when a result is dealt with.
export const LIGHT = ["winTag", "loseTag", "score", "ownerId", "tournament", "status", "auto", "own", "nook", "ocrEngine", "aiTry", "createdAt", "at"];

// docs: the waiting results (only the LIGHT fields). Answers with the ids that were approved.
export async function results({ db, site, inbox, docs }) {
  const subs = docs.filter(d => !d.data().tournament), done = new Set();
  if (!subs.length) return done;
  const auto = (await db.doc("config/auto").get()).data();

  // 1. scoreboards that nobody has read yet (needs the Gemini key from the admin panel), five per run
  const unread = subs.filter(d => d.data().ocrEngine !== "ai" && !((d.data().aiTry || 0) >= 3));
  const vis = unread.length ? (await db.doc("config/vision").get()).data() || {} : {};
  if (vis.on && String(vis.key || "").length >= 20) for (const d of unread.slice(0, 5)) {
    const r = (await d.ref.get()).data(); if (!r) continue; if (!r.ss) { await d.ref.update({ aiTry: 3 }).catch(() => {}); continue; }
    try { const t = await (await site()).evaluate(([r, v]) => window.SFBot.read(r, v), [{ ss: r.ss, ssHi: r.ssHi || "" }, { key: vis.key, model: vis.model || "" }]); await d.ref.update({ ocrText: t, ocrEngine: "ai", ocrAt: Date.now() }); }
    catch { await d.ref.update({ aiTry: (r.aiTry || 0) + 1 }).catch(() => {}); }
  }
  if (auto && auto.on === false) return done;

  // 2. results both teams agree on. The teams are only read when there is something to decide.
  let teams = null; const staff = {};
  const load = async () => {
    if (teams) return; teams = {};
    for (const d of (await db.collection("teams").get()).docs) teams[String(d.data().tag || "").toUpperCase()] = { id: d.id, ...d.data() };
    for (const d of (await db.collection("roles").get()).docs) staff[d.id] = d.data().uids || [];
  };
  const people = t => [t.ownerId, ...(staff[t.id] || [])].filter(Boolean), minute = new Date().getMinutes();
  for (const d of subs) {
    const x = d.data(); if (!x.winTag || x.auto) continue;      // already left to the admins
    if (x.own === 0 && (+x.createdAt || 0) < Date.now() - 864e5 && minute > 5) continue;   // after a day without an answer once an hour is enough
    const c = (await db.doc("confirmations/" + d.id).get()).data() || {}, vote = c.vote === "ok" && x.nook !== (c.at || 1);
    if (x.own !== undefined && !vote) continue;                 // looked at before, and the other team has not said yes
    await load();
    const r = { id: d.id, ...(await d.ref.get()).data() }, W = teams[String(r.winTag || "").toUpperCase()], L = teams[String(r.loseTag || "").toUpperCase()];
    if (!r.winTag || r.auto) continue;                          // gone in the meantime
    const two = W && L && W.id !== L.id, wp = two ? people(W) : [], lp = two ? people(L) : [];
    const own = two && lp.includes(r.ownerId) && !wp.includes(r.ownerId);   // the losing team reported it itself
    const said = two && vote && c.fromUid === r.ownerId && wp.includes(r.ownerId) && lp.includes(c.toUid) && c.winTag === r.winTag && c.loseTag === r.loseTag && c.score === r.score;
    if (!own && !said) { await d.ref.update({ own: 0, ...(vote ? { nook: c.at || 1 } : {}) }).catch(() => {}); continue; }
    let a = wp.some(u => lp.includes(u)) ? { why: "owner" } : null;
    if (!a) a = await (await site()).evaluate(r => window.SFBot.approve(r), r);
    if (a.why) { await d.ref.update({ auto: a.why }); console.log("result left to the admins:", a.why); continue; }
    // all or nothing for the numbers; it fails when an admin took the request out in the meantime. The Discord cards are large, so they go one by one.
    const b = db.batch(), cards = a.writes.filter(w => w.col === "outbox" || w.col === "mailq");
    for (const w of a.writes) {
      if (!ALLOWED.includes(w.col) || cards.includes(w) || (w.col === "scrimSubmissions" && w.id !== d.id)) continue;
      const ref = db.collection(w.col).doc(w.id);
      if (w.op === "delete") b.delete(ref, { exists: true }); else if (w.op === "update") b.update(ref, stamp(w.col, w.d)); else b.set(ref, stamp(w.col, w.d));
    }
    try { await b.commit(); } catch (e) { console.log("result was changed in the meantime:", String(e.code || e).slice(0, 80)); continue; }
    for (const w of cards) await db.collection(w.col).doc(w.id).set(w.d).catch(() => {});
    const s = (a.writes.find(w => w.col === "scrims") || {}).d || {}, line = "Result approved: " + s.winTag + " beat " + s.loseTag + " " + s.score + ". ";
    for (const u of wp) await inbox(u, line + "+" + (s.winDelta || 0) + " points.");
    for (const u of lp) await inbox(u, line + "-" + (s.loseDelta || 0) + " points.");
    for (const m of (await db.collection("matches").where("fromUid", "in", [W.ownerId, L.ownerId]).get()).docs) {
      const x = m.data(), t = [String((x.from || {}).tag || "").toUpperCase(), String((x.to || {}).tag || "").toUpperCase()];
      if (x.status === "accepted" && !x.tid && t.includes(String(W.tag).toUpperCase()) && t.includes(String(L.tag).toUpperCase())) await m.ref.update({ status: "closed" }).catch(() => {});
    }
    console.log("result approved automatically"); done.add(d.id);
    teams[String(W.tag).toUpperCase()] = { ...W, ...(await db.doc("teams/" + W.id).get()).data() };
    await (await site()).evaluate(() => new Promise(ok => setTimeout(ok, 1500)));   // the page sees the new totals before the next result
  }
  return done;
}
