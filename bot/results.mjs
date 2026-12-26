// Scrim results: reads the scoreboards with the AI reader and approves what both teams agree on.
// The page (index.html?bot=1, SFBot.approve) works out what an admin's approval would change; the writes are sent from here.
const ALLOWED = ["teams", "players", "scrims", "outbox", "mailq", "adminlog", "scrimSubmissions"];

export async function results({ db, site, inbox }) {
  const subs = (await db.collection("scrimSubmissions").get()).docs.filter(d => !d.data().tournament);
  if (!subs.length) return;
  const auto = (await db.doc("config/auto").get()).data(), vis = (await db.doc("config/vision").get()).data() || {};

  // 1. scoreboards that nobody has read yet (needs the Gemini key from the admin panel), five per run
  let reads = 0;
  if (vis.on && String(vis.key || "").length >= 20) for (const d of subs) {
    const r = d.data(); if (r.ocrEngine === "ai" || (r.aiTry || 0) >= 3 || reads >= 5 || !r.ss) continue; reads++;
    try { const t = await (await site()).evaluate(([r, v]) => window.SFBot.read(r, v), [{ ss: r.ss, ssHi: r.ssHi || "" }, { key: vis.key, model: vis.model || "" }]); await d.ref.update({ ocrText: t, ocrEngine: "ai", ocrAt: Date.now() }); }
    catch { await d.ref.update({ aiTry: (r.aiTry || 0) + 1 }).catch(() => {}); }
  }
  if (auto && auto.on === false) return;

  // 2. results both teams agree on
  const teams = {}, staff = {};
  for (const d of (await db.collection("teams").get()).docs) teams[String(d.data().tag || "").toUpperCase()] = { id: d.id, ...d.data() };
  for (const d of (await db.collection("roles").get()).docs) staff[d.id] = d.data().uids || [];
  const people = t => [t.ownerId, ...(staff[t.id] || [])].filter(Boolean);
  for (const d of subs) {
    const r = { id: d.id, ...(await d.ref.get()).data() }, W = teams[String(r.winTag || "").toUpperCase()], L = teams[String(r.loseTag || "").toUpperCase()];
    if (!r.winTag || r.auto) continue;                       // gone, or already left to the admins
    if (!W || !L || W.id === L.id) continue;
    const c = (await db.doc("confirmations/" + d.id).get()).data() || {}, wp = people(W), lp = people(L);
    const own = lp.includes(r.ownerId) && !wp.includes(r.ownerId);   // the losing team reported it itself
    const said = c.vote === "ok" && c.fromUid === r.ownerId && wp.includes(r.ownerId) && lp.includes(c.toUid) && c.winTag === r.winTag && c.loseTag === r.loseTag && c.score === r.score;
    if (!own && !said) continue;
    let a = wp.some(u => lp.includes(u)) ? { why: "owner" } : null;
    if (!a) a = await (await site()).evaluate(r => window.SFBot.approve(r), r);
    if (a.why) { await d.ref.update({ auto: a.why }); console.log("result left to the admins:", a.why); continue; }
    // all or nothing for the numbers; it fails when an admin took the request out in the meantime. The Discord cards are large, so they go one by one.
    const b = db.batch(), cards = a.writes.filter(w => w.col === "outbox" || w.col === "mailq");
    for (const w of a.writes) {
      if (!ALLOWED.includes(w.col) || cards.includes(w) || (w.col === "scrimSubmissions" && w.id !== d.id)) continue;
      const ref = db.collection(w.col).doc(w.id);
      if (w.op === "delete") b.delete(ref, { exists: true }); else if (w.op === "update") b.update(ref, w.d); else b.set(ref, w.d);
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
    console.log("result approved automatically");
    teams[String(W.tag).toUpperCase()] = { ...W, ...(await db.doc("teams/" + W.id).get()).data() };
    await (await site()).evaluate(() => new Promise(ok => setTimeout(ok, 1500)));   // the page sees the new totals before the next result
  }
}
