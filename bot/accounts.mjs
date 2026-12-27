// Accounts that people asked to have deleted: delreq/{uid}, made with "Delete my account" on the Profiles page. The rules only let
// a person make this request for their own account, and it can be taken back for two days. Then everything that belongs to the
// person is removed, including the Google sign-in. What other people rely on stays without the person: the team (without an owner),
// approved results (without the name) and the team's entries. A day later it runs once more, for anything an open page still wrote.
import fs from "node:fs";
import { stamp } from "./summary.mjs";

const HOUR = 36e5, WAIT = 48 * HOUR, AGAIN = 26 * HOUR;
// removed: documents whose id is the person ...
const OWN = ["lfs", "profiles", "xp", "wallet", "signins", "members", "mailprefs", "users", "dcids", "pstats", "mailq", "blocks"];
// ... and documents with the person in one of these fields
const BY = {
  submissions: ["ownerId"], playerSubmissions: ["ownerId"], notifs: ["toUid", "from"], msgs: ["uid"], handles: ["uid"], promos: ["to"], redeems: ["uid"],
  confirmations: ["fromUid", "toUid"], recruits: ["uid"], joinreqs: ["uid"], follows: ["uid"], ratings: ["uid"], picks: ["uid"], push: ["uid"], drops: ["uid"],
  noshows: ["by"], feed: ["uid"], mailq: ["toUid"]
};
// kept, only the person is taken out
const CLEAR = {
  teams: ["ownerId", { ownerId: "", ownerNick: "" }], scrimSubmissions: ["ownerId", { ownerId: "" }], reports: ["uid", { uid: "", nick: "" }], avail: ["uid", { uid: "" }],
  teamboard: ["by", { by: "" }], tentries: ["ownerId", { ownerId: "" }], nightjoins: ["uid", { uid: "" }], tres: ["by", { by: "" }], live: ["by", { by: "" }]
};
const GONE = "Deleted player";

export async function purge(db, uid) {
  const del = new Map(), upd = new Map();
  const find = async (col, field, op = "==") => (await db.collection(col).where(field, op, uid).get()).docs;
  for (const c of OWN) del.set(c + "/" + uid, db.doc(c + "/" + uid));
  for (const [c, fields] of Object.entries(BY)) for (const f of fields) for (const d of await find(c, f)) del.set(d.ref.path, d.ref);
  // matches with their chat, map veto and live entry; tickets with their messages
  for (const f of ["fromUid", "toUid"]) for (const d of await find("matches", f)) {
    del.set(d.ref.path, d.ref);
    for (const c of ["vetos", "live"]) del.set(c + "/" + d.id, db.doc(c + "/" + d.id));
    for (const m of (await db.collection("msgs").where("matchId", "==", d.id).get()).docs) del.set(m.ref.path, m.ref);
  }
  for (const d of await find("tickets", "uid")) {
    del.set(d.ref.path, d.ref);
    for (const m of (await db.collection("tmsgs").where("ticketId", "==", d.id).get()).docs) del.set(m.ref.path, m.ref);
  }
  // the player card; approved results keep the numbers without the name
  const pids = new Set();
  for (const d of await find("players", "uid")) { pids.add(d.id); del.set(d.ref.path, d.ref); }
  if (pids.size) for (const d of (await db.collection("scrims").select("stats").get()).docs) {
    const s = d.data().stats; if (!Array.isArray(s) || !s.some(x => x && pids.has(x.pid))) continue;
    upd.set(d.ref.path, [d.ref, { stats: s.map(x => x && pids.has(x.pid) ? { ...x, pid: "", name: GONE } : x) }]);
  }
  for (const pid of pids) for (const d of (await db.collection("potw").where("pid", "==", pid).get()).docs) upd.set(d.ref.path, [d.ref, { pid: "", pname: GONE }]);
  for (const f of ["mF", "mT"]) for (const d of await find("matches", f, "array-contains")) upd.set(d.ref.path + "?" + f, [d.ref, { [f]: d.data()[f].filter(u => u !== uid) }]);
  for (const d of await find("blocks", "u", "array-contains")) upd.set(d.ref.path, [d.ref, { u: d.data().u.filter(x => x !== uid) }]);
  for (const [c, [f, d0]] of Object.entries(CLEAR)) for (const d of await find(c, f)) upd.set(d.ref.path, [d.ref, d0]);
  for (const d of await find("roles", "uids", "array-contains")) upd.set(d.ref.path, [d.ref, { uids: (d.data().uids || []).filter(u => u !== uid), staff: (d.data().staff || []).filter(s => s && s.uid !== uid) }]);

  const ops = [...[...upd].filter(([p]) => !del.has(p.split("?")[0])).map(([, u]) => b => b.update(u[0], stamp(u[0].parent.id, u[1]))), ...[...del.values()].map(r => b => b.delete(r))];
  const seen = db.doc("config/botseen"), ids = ((await seen.get()).data() || {}).ids;   // the bot's list of known profiles
  if (ids && uid in ids) { delete ids[uid]; ops.push(b => b.update(seen, { ids })); }
  for (let i = 0; i < ops.length; i += 400) { const b = db.batch(); for (const f of ops.slice(i, i + 400)) f(b); await b.commit(); }
  return ops.length;
}

// answers with the number of documents that were removed or changed
export async function accounts({ db, auth, now }) {
  const all = (await db.collection("delreq").get()).docs; let total = 0;
  const owner = (/request\.auth\.token\.email == '([^']+)'/.exec(fs.readFileSync(new URL("../firestore.rules", import.meta.url), "utf8")) || [])[1] || "";
  for (const d of all) {
    const uid = d.id, r = d.data(), at = r.at && r.at.toMillis ? r.at.toMillis() : 0;
    if (!/^[A-Za-z0-9_-]{6,128}$/.test(uid) || !at) { await d.ref.delete(); continue; }
    if (r.done ? r.done > now - AGAIN : at > now - WAIT) continue;
    if (!r.done) {
      // who is it? The owner and the admins are never deleted by the bot. Without an answer nothing happens in this run.
      let u = null; try { u = await auth.getUser(uid); } catch (e) { if (e.code !== "auth/user-not-found") { console.log("account check failed:", String(e.code || e).slice(0, 80)); continue; } }
      const mail = String((u && u.email) || ((await db.doc("members/" + uid).get()).data() || {}).email || "").toLowerCase();
      if (mail && (mail === owner.toLowerCase() || (await db.doc("admins/" + mail).get()).exists)) { await d.ref.delete(); console.log("account of an admin: not deleted by the bot"); continue; }
      if (u) await auth.deleteUser(uid);
    }
    const n = await purge(db, uid); total += n;
    if (r.done) { await d.ref.delete(); continue; }
    await d.ref.set({ at: r.at, done: now });
    await db.collection("adminlog").add({ admin: "SF Bot", text: "Account deleted, as the person asked on the Profiles page", at: now });
    console.log("account deleted on request:", n, "documents");
  }
  return total;
}
