// Phone notifications while the site is closed (Web Push). People turn them on on the site; their device addresses are in push/.
// Whatever lands in somebody's inbox on the site (notifs) is sent to their devices, plus new chat messages and "your scrim starts soon".
// The signing key is made once and kept in srv/push, which no rule opens to the site. Its public half is in pub/push.
import fs from "node:fs";
import webpush from "web-push";

const MIN = 6e4;

// The site's own translator, one instance per language
const tr = {};
export function translate(lang, text) {
  if (lang !== "tr" && lang !== "ru") return text;
  if (!tr[lang]) {
    const w = { dispatchEvent() {} }, no = () => {}, doc = { readyState: "loading", addEventListener: no, getElementById: () => null, documentElement: {}, title: "", body: null };
    const src = fs.readFileSync(new URL("../i18n/" + lang + ".js", import.meta.url), "utf8");
    new Function("window", "document", "navigator", "localStorage", "location", "Event", "NodeFilter", "MutationObserver", src)(
      w, doc, { languages: [lang], language: lang }, { getItem: () => lang, setItem: no }, { reload: no }, function () {}, {}, function () { return { observe: no, disconnect: no }; });
    w.SFi18n.set(lang); tr[lang] = w.SFi18n.tx;
  }
  try { return tr[lang](text); } catch { return text; }
}

const page = t => /match room|scrim request/i.test(t) ? "#my-scrims" : /ticket|support/i.test(t) ? "#support" : /check-in|tournament/i.test(t) ? "#tournaments" : /scrim night/i.test(t) ? "#night" : /prediction/i.test(t) ? "#home" : "#my-scrims";
const sideOf = (m, side) => (side === "a" ? [m.fromUid, ...(m.mF || [])] : [m.toUid, ...(m.mT || [])]).filter(Boolean);

export async function pushAll({ db, now, SITE, claim, inbox }) {
  const ref = db.doc("srv/push"), s = (await ref.get()).data() || {};
  if (!s.pub || !s.priv) { const k = webpush.generateVAPIDKeys(); s.pub = k.publicKey; s.priv = k.privateKey; await ref.set(s); }
  if (s.said !== s.pub && ((await db.doc("pub/push").get()).data() || {}).key !== s.pub) await db.doc("pub/push").set({ key: s.pub });
  webpush.setVapidDetails("https://scrimfinder07.github.io/Scrim-Finder-Website/", s.pub, s.priv);
  const done = new Set(s.done || []), chat = s.chat || {}, jobs = [];

  // "your scrim starts soon", once, 15 minutes before the time both teams agreed on
  for (const d of (await db.collection("matches").where("when", ">", now).where("when", "<=", now + 15 * MIN).get()).docs) {
    const m = d.data(); if (m.status !== "accepted" || m.tid || !(await claim("soon_" + d.id + "_" + m.when))) continue;
    const n = Math.max(1, Math.round((m.when - now) / MIN));
    for (const u of sideOf(m, "a")) await inbox(u, "Your scrim with [" + (m.to || {}).tag + "] starts in about " + n + " minutes.");
    for (const u of sideOf(m, "b")) await inbox(u, "Your scrim with [" + (m.from || {}).tag + "] starts in about " + n + " minutes.");
  }
  // the inbox on the site; what was already read there is not sent
  for (const d of (await db.collection("notifs").where("createdAt", ">", Math.max(now - 30 * MIN, (+s.at || 0) - 10 * MIN)).get()).docs) {
    const n = d.data(); if (done.has(d.id)) continue; done.add(d.id);
    if (n.read && !/^Test: /.test(n.text)) continue;
    jobs.push({ uid: n.toUid, text: String(n.text || ""), g: "n_" + d.id, u: page(String(n.text || "")) });
  }
  // chat: at most one notification per match in 10 minutes; the device drops it when the message was read there
  for (const d of (await db.collection("matches").where("la", ">", now - 30 * MIN).get()).docs) {
    const m = d.data(), c = chat[d.id] || { n: 0, at: 0 }; if (m.status === "closed" || !(m.mc > c.n) || c.at > now - 10 * MIN) continue;
    const by = sideOf(m, "a").includes(m.lb) ? "a" : "b", from = by === "a" ? m.from : m.to; chat[d.id] = { n: m.mc, at: now };
    for (const u of sideOf(m, by === "a" ? "b" : "a")) if (!(((await db.doc("blocks/" + u).get()).data() || {}).u || []).includes(m.lb)) jobs.push({ uid: u, text: "[" + (from || {}).tag + "] wrote in the match room", g: "chat_" + d.id, u: "#match/" + encodeURIComponent(d.id), m: d.id, c: m.mc });
  }

  let ok = 0, gone = 0, bad = 0;
  const uids = [...new Set(jobs.map(j => j.uid))], dev = {};
  for (let i = 0; i < uids.length; i += 30) for (const d of (await db.collection("push").where("uid", "in", uids.slice(i, i + 30)).get()).docs) (dev[d.data().uid] = dev[d.data().uid] || []).push(d);
  const sends = jobs.flatMap(j => (dev[j.uid] || []).map(d => ({ j, d })));
  for (let i = 0; i < sends.length; i += 20) await Promise.all(sends.slice(i, i + 20).map(async ({ j, d }) => {
    const x = d.data(), body = { b: translate(x.l, j.text), u: j.u, g: j.g }; if (j.m) { body.m = j.m; body.c = j.c; }
    try { await webpush.sendNotification({ endpoint: x.ep, keys: { p256dh: x.k, auth: x.a } }, JSON.stringify(body), { TTL: 3600, urgency: "high", timeout: 10000 }); ok++; }
    catch (e) { if (e.statusCode === 404 || e.statusCode === 410) { gone++; await d.ref.delete().catch(() => {}); } else { bad++; console.log("push refused:", e.statusCode || String(e.code || e.message).slice(0, 60)); } }
  }));
  for (const k of Object.keys(chat)) if (chat[k].at < now - 864e5) delete chat[k];
  await ref.set({ pub: s.pub, priv: s.priv, said: s.pub, at: now, done: [...done].slice(-400), chat });
  if (ok || gone || bad) console.log("phone notifications: " + ok + " sent, " + gone + " old devices removed, " + bad + " refused");
}
