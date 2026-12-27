// The summary of the public collections (teams, players, results, profiles, ...).
// Reading a collection costs one read per document. The free Firebase plan has 50,000 reads a day and 10 GB of traffic a month, so a page
// that loads every collection for every visitor uses that up. Visitors read this summary instead (index.html, "summary") and listen only for
// what changed after it was written. Pictures are left out: "pic:teams/<id>/logoId/<hash>" says where one is, the page loads it when it is seen.
//   pub/sum            { v, t: time of the data, parts: { a: [names], ... }, n: people who signed in, del: { tag("scrims/<id>"): time }, ... }
//   pub/sum_a_<hash>   { j: JSON text of { teams: { id: {...} }, ... } }; a long text goes on in the next name. A name never changes its content,
//                      so a device keeps it. Results have a part for every month: a new one does not make everybody load the old ones again.
// Changes are found by the time of the last change, removed documents by counting. Every six hours everything is compared once.
import crypto from "node:crypto";

const MIN = 6e4, HOUR = 36e5, DAY = 864e5, CHUNK = 900000;
// collection: [part, field with the time of the last change]. The page has the same list (SUM in index.html), a test compares them.
export const SUM = {
  teams: ["a", "u"], players: ["a", "u"], blacklist: ["a", "u"],
  scrims: ["b", "u"],
  profiles: ["c", "updatedAt"], xp: ["c", ""],
  avail: ["d", "at"], roles: ["d", "at"], noshows: ["d", "at"], events: ["d", "u"], recruits: ["d", "createdAt"], ratings: ["d", "at"],
  sponsors: ["d", "u"], board: ["d", "u"], potw: ["d", "u"]
};
// what the bot itself writes to these collections carries the time as well, otherwise open pages do not see it
export const stamp = (col, d) => SUM[col] && SUM[col][1] ? { ...d, [SUM[col][1]]: Date.now() } : d;

// Removed documents are listed by a number made from their name (the page has the same function): the name of a profile is the person's id,
// and nothing may point to somebody whose account was deleted.
export const tag = s => {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
};
const sha = s => crypto.createHash("sha1").update(s).digest("hex").slice(0, 12);
// the same data always gives the same text
const text = v => Array.isArray(v) ? "[" + v.map(text).join(",") + "]" : v && typeof v === "object"
  ? "{" + Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => JSON.stringify(k) + ":" + text(v[k])).join(",") + "}" : JSON.stringify(v === undefined ? null : v);
// only plain characters, so that a text can be cut anywhere
const plain = s => s.replace(/[\u007f-\uffff]/g, c => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
function slim(col, id, x) {
  const go = (v, path) => typeof v === "string" ? (v.length > 3000 && v.startsWith("data:image/") ? "pic:" + col + "/" + id + "/" + path + "/" + sha(v) : v)
    : Array.isArray(v) ? v.map((y, i) => go(y, path + "." + i))
    : v && typeof v === "object" ? (typeof v.toMillis === "function" ? v.toMillis() : Object.fromEntries(Object.entries(v).map(([k, y]) => [k, go(y, path ? path + "." + k : k)]))) : v;
  return go(x, "");
}

// one collection, read completely
const all = async (db, col) => Object.fromEntries((await db.collection(col).get()).docs.map(d => [d.id, slim(col, d.id, d.data())]));
// one collection, only what changed
async function newer(db, col, field, was, since) {
  const o = { ...was };
  for (const d of (await db.collection(col).where(field, field === "day" ? ">=" : ">", since).get()).docs) o[d.id] = slim(col, d.id, d.data());
  if ((await db.collection(col).count().get()).data().count === Object.keys(o).length) return o;
  const ids = new Set((await db.collection(col).select().get()).docs.map(d => d.id));   // something was removed, or saved without a time
  for (const id of Object.keys(o)) if (!ids.has(id)) delete o[id];
  for (const id of ids) if (!o[id]) { const d = await db.collection(col).doc(id).get(); if (d.exists) o[id] = slim(col, id, d.data()); }
  return o;
}
// results have large screenshots (about 150 KB each): only the numbers are compared, a result that differs is read again
const CORE = ["winTag", "loseTag", "winnerId", "loserId", "score", "date", "winDelta", "loseDelta", "map", "u"];
async function sameResults(db, was) {
  const o = {};
  for (const d of (await db.collection("scrims").select(...CORE).get()).docs) {
    const a = was[d.id], x = d.data();
    if (a && CORE.every(k => text(a[k]) === text(x[k]))) o[d.id] = a;
    else { const f = await d.ref.get(); if (f.exists) o[d.id] = slim("scrims", d.id, f.data()); }
  }
  return o;
}

// force: "new" after the bot changed something, "all" to compare everything. clean: do not keep the replaced parts (an account was deleted)
export async function summary({ db, force = "", clean = false }) {
  const ref = db.doc("pub/sum"), t = Date.now(), old = (await ref.get()).data() || {}, mark = +((await db.doc("config/dirty").get()).data() || {}).at || 0;
  let base = null; const there = new Set();
  const full = force === "all" || old.v !== 1 || t - (+old.full || 0) > 6 * HOUR;
  if (!full && !force && t - old.t < 30 * MIN && mark === (+old.mark || 0)) return "";
  if (old.v === 1) try {
    base = {};
    for (const names of Object.values(old.parts)) { let j = ""; for (const n of names) { j += (await db.doc("pub/" + n).get()).data().j; there.add(n); } for (const [c, o] of Object.entries(JSON.parse(j))) base[c] = { ...base[c], ...o }; }
  } catch { base = null; }

  const now = {}, xpDue = full || !base || t - (+old.xp || 0) > 2 * HOUR;
  for (const [col, [, field]] of Object.entries(SUM)) {
    const was = base && base[col];
    if (!was) now[col] = await all(db, col);
    else if (col === "scrims" && full) now[col] = await sameResults(db, was);
    else if (full || col === "noshows") now[col] = await all(db, col);                        // (an admin's answer to a no-show has no time)
    else if (col === "xp") now[col] = xpDue ? await newer(db, col, "day", was, Math.floor(t / DAY) - 1) : was;
    else now[col] = await newer(db, col, field, was, old.t - 5 * MIN);
  }
  const n = (await db.collection("signins").count().get()).data().count;

  // what is gone: pages that are already open take it out
  const del = {}, here = new Set(Object.keys(SUM).flatMap(c => Object.keys(now[c]).map(id => tag(c + "/" + id))));
  for (const [k, at] of Object.entries(old.del || {})) if (at > t - 3 * DAY && !here.has(k)) del[k] = at;
  for (const c of Object.keys(SUM)) for (const id of Object.keys((base || {})[c] || {})) if (!now[c][id]) del[tag(c + "/" + id)] = t;

  const group = {}, into = (p, c) => { const g = group[p] = group[p] || {}; return g[c] = g[c] || {}; };
  for (const [c, [p]] of Object.entries(SUM)) {
    const ids = Object.keys(now[c]); if (!ids.length) into(p, c);
    for (const id of ids) into(c === "scrims" ? p + new Date(+now[c][id].date || 0).toISOString().slice(0, 7).replace("-", "") : p, c)[id] = now[c][id];
  }
  const parts = {}, gone = (old.gone || []).filter(g => g && g.n), had = new Set(Object.values(old.parts || {}).flat());
  let wrote = 0;
  for (const p of Object.keys(group)) {
    const j = plain(text(group[p])), h = sha(j);
    parts[p] = [];
    for (let i = 0; i * CHUNK < j.length; i++) {
      const name = "sum_" + p + "_" + h + (i ? "_" + i : ""); parts[p].push(name);
      if (!there.has(name)) { await db.doc("pub/" + name).set({ j: j.slice(i * CHUNK, (i + 1) * CHUNK), at: t }); wrote++; }
    }
  }
  // names that are no longer used stay for two hours, a page may just be reading them
  const used = new Set(Object.values(parts).flat());
  for (const name of had) if (!used.has(name) && !gone.some(g => g.n === name)) gone.push({ n: name, at: t });
  const keep = [];
  for (const g of gone) if (!used.has(g.n)) { if (g.at > t - 2 * HOUR && !clean) keep.push(g); else await db.doc("pub/" + g.n).delete().catch(() => keep.push(g)); }

  await ref.set({ v: 1, t, full: full ? t : +old.full, xp: xpDue ? t : +old.xp || 0, mark, n, parts, del, gone: keep });
  return (full ? "everything compared" : "changes only") + ", " + Object.values(now).reduce((a, o) => a + Object.keys(o).length, 0) + " entries, " + wrote + " new parts";
}
