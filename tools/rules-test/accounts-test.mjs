// Deletes made-up accounts with bot/accounts.mjs in the local Firestore and Auth emulators and looks through the whole database afterwards.
import fs from "node:fs";
import { createRequire } from "node:module";
const root = new URL("../../", import.meta.url), admin = createRequire(new URL("bot/", root))("firebase-admin");
if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) throw new Error("run this with firebase emulators:exec --only firestore,auth");
const { accounts } = await import(new URL("bot/accounts.mjs", root).href), { summary } = await import(new URL("bot/summary.mjs", root).href);
admin.initializeApp({ projectId: "demo-sf" });
const db = admin.firestore(), auth = admin.auth(), now = Date.now(), H = 36e5, TS = t => admin.firestore.Timestamp.fromMillis(t);
let bad = 0; const t = (name, ok, info) => { if (!ok) bad++; console.log((ok ? "  ok      " : "  FAILED  ") + name + (info === undefined ? "" : " -> " + info)); };
const put = async o => { for (const [p, v] of Object.entries(o)) await db.doc(p).set(v); };
const dump = async () => { const o = {}; for (const c of await db.listCollections()) for (const d of (await c.get()).docs) o[d.ref.path] = JSON.stringify(d.data()); return o; };
const G = "goneuser01", S = "stayuser01", L = "lateuser01", A = "adminuser01", O = "owneruser01";
const OWNER = /request\.auth\.token\.email == '([^']+)'/.exec(fs.readFileSync(new URL("firestore.rules", root), "utf8"))[1];
for (const [uid, email] of [[G, "gone@example.com"], [S, "stay@example.com"], [L, "late@example.com"], [A, "Admin@example.com"], [O, OWNER]]) await auth.createUser({ uid, email });

// the same kinds of documents for the person who goes and for the one who stays
const life = (u, k) => ({
  ["lfs/" + u]: { uid: u, nick: k }, ["profiles/" + u]: { name: k }, ["xp/" + u]: { xp: 5 }, ["wallet/" + u]: { coins: 9 }, ["signins/" + u]: { t: 1 }, ["members/" + u]: { email: k + "@example.com" }, ["mailprefs/" + u]: { on: true },
  ["users/" + u]: { name: k }, ["dcids/" + u]: { id: "1" }, ["pstats/" + u]: { n: 1 }, ["blocks/" + u]: { u: ["somebody"], at: 1 }, ["mailq/" + u]: { toUid: u }, ["mailq/x" + k]: { toUid: u }, ["submissions/" + k]: { ownerId: u }, ["playerSubmissions/" + k]: { ownerId: u },
  ["notifs/1" + k]: { toUid: u, from: "x", text: "a" }, ["notifs/2" + k]: { toUid: "somebody", from: u, text: "b" }, ["handles/" + k]: { uid: u }, ["promos/G" + k]: { to: u }, ["redeems/c_" + u]: { uid: u }, ["recruits/" + u + "_team"]: { uid: u },
  ["joinreqs/" + k]: { uid: u, ownerUid: "x" }, ["follows/" + u + "_t"]: { uid: u }, ["ratings/s_" + u]: { uid: u, stars: 4 }, ["picks/m_" + u]: { uid: u }, ["push/" + k]: { uid: u, ep: "https://x" }, ["drops/" + k]: { uid: u }, ["noshows/m_" + u]: { by: u },
  ["feed/" + k]: { uid: u }, ["teams/t" + k]: { name: "Team " + k, tag: k, ownerId: u, ownerNick: k, points: 50 }, ["scrimSubmissions/" + k]: { ownerId: u, winTag: k }, ["reports/" + k]: { uid: u, nick: k, reason: "r" }, ["avail/t" + k]: { uid: u, slots: [1] },
  ["teamboard/t" + k]: { by: u, msgs: ["m"] }, ["tentries/c_t" + k]: { ownerId: u, teamId: "t" + k }, ["nightjoins/n_t" + k]: { uid: u, teamId: "t" + k }, ["tres/r" + k]: { by: u, w: "a" }, ["live/l" + k]: { by: u, ta: k }, ["players/p" + k]: { uid: u, name: k, kd: 1.2 },
  ["tickets/k" + k]: { uid: u, subject: "s" }, ["tmsgs/1" + k]: { ticketId: "k" + k, uid: u, text: "help" }, ["tmsgs/2" + k]: { ticketId: "k" + k, uid: A, admin: true, text: "answer" } });
await put({ ...life(G, "gone"), ...life(S, "stay"), ["admins/admin@example.com"]: { nick: "A" }, "config/botseen": { ready: true, ids: { [G]: 1, [S]: 1 } }, ["blocks/" + L]: { u: [G, "x"], at: 1 },
  // a match of both, a match of others that the person managed, one of the other two only
  "matches/both": { fromUid: G, toUid: S, from: { nick: "gone" }, status: "closed" }, "msgs/b1": { matchId: "both", uid: G, text: "hi" }, "msgs/b2": { matchId: "both", uid: S, text: "hello" }, "vetos/both": { a: G, b: S }, "live/both": { by: S },
  "matches/managed": { fromUid: S, toUid: L, mF: [G, A], mT: [], status: "accepted" }, "msgs/m1": { matchId: "managed", uid: G, text: "from the manager" }, "msgs/m2": { matchId: "managed", uid: L, text: "stays" },
  "matches/others": { fromUid: S, toUid: L, status: "accepted" }, "vetos/others": { a: S, b: L }, "confirmations/c1": { fromUid: G, toUid: S }, "confirmations/c2": { fromUid: S, toUid: G }, "confirmations/c3": { fromUid: S, toUid: L },
  "roles/tstay": { by: S, uids: [G, L], staff: [{ uid: G, name: "gone" }, { uid: L, name: "late" }] }, "potw/w1": { pid: "pgone", pname: "gone", why: "x" }, "potw/w2": { pid: "pstay", pname: "stay" },
  "scrims/s1": { winTag: "AAA", loseTag: "BBB", winnerId: "tgone", score: "13-7", ssId: "data:x", stats: [{ pid: "pgone", name: "gone", k: 20, d: 9 }, { pid: "pstay", name: "stay", k: 11, d: 12 }] }, "scrims/s2": { winTag: "CCC", stats: [{ pid: "pstay", name: "stay", k: 1, d: 2 }] }, "scrims/s3": { winTag: "DDD" },
  ["delreq/" + G]: { at: TS(now - 49 * H) }, ["delreq/" + L]: { at: TS(now - 40 * H) }, ["delreq/" + A]: { at: TS(now - 90 * H) }, ["delreq/" + O]: { at: TS(now - 90 * H) }, "delreq/bad": { at: TS(now - 90 * H) } });

console.log("===== SF ACCOUNT TEST =====");
await summary({ db }); const before = await dump(), n0 = await accounts({ db, auth, now }); await summary({ db, force: "all", clean: true }); const after = await dump();   // the same as at the end of a run of the bot
t("the summary named the person before", Object.entries(before).some(([p, d]) => p.startsWith("pub/sum_") && d.includes(G)) && n0 > 20, n0 + " documents changed");
const left = Object.entries(after).filter(([p, d]) => (p + d).includes(G) && p !== "delreq/" + G);
t("nothing in the whole database names the person any more", left.length === 0, left.map(x => x.join(" ")).join(" | ") || Object.keys(before).length + " documents before, " + Object.keys(after).length + " after");
t("the Google sign-in is gone, the others are there", !(await auth.getUser(G).catch(() => null)) && !!(await auth.getUser(S)) && !!(await auth.getUser(L)) && !!(await auth.getUser(A)));
const mine = Object.keys(life(S, "stay")), lost = mine.filter(p => after[p] !== before[p]); t("the other person keeps everything, unchanged", lost.length === 0, lost.join() || mine.length + " documents");
const j = p => JSON.parse(after[p] || "null");
t("the team stays without an owner", j("teams/tgone").ownerId === "" && j("teams/tgone").ownerNick === "" && j("teams/tgone").points === 50);
t("the approved result stays with its numbers, without the name", JSON.stringify(j("scrims/s1").stats) === JSON.stringify([{ pid: "", name: "Deleted player", k: 20, d: 9 }, { pid: "pstay", name: "stay", k: 11, d: 12 }]) && j("scrims/s1").ssId === "data:x" && after["scrims/s2"] === before["scrims/s2"] && after["scrims/s3"] === before["scrims/s3"]);
t("the name is in none of the texts", !Object.entries(after).some(([p, d]) => /"(nick|name|ownerNick|pname)":"gone"/.test(d)));
t("the shared match is gone with its chat, map veto and live entry", !after["matches/both"] && !after["msgs/b1"] && !after["msgs/b2"] && !after["vetos/both"] && !after["live/both"]);
t("matches of others stay, without the manager and his messages", JSON.stringify(j("matches/managed").mF) === JSON.stringify([A]) && !after["msgs/m1"] && !!after["msgs/m2"] && !!after["matches/others"] && !!after["vetos/others"] && !!after["confirmations/c3"]);
t("he is no manager any more", JSON.stringify([j("roles/tstay").by, j("roles/tstay").uids, j("roles/tstay").staff]) === JSON.stringify([S, [L], [{ uid: L, name: "late" }]]));
t("tickets are gone with the answers", !after["tickets/kgone"] && !after["tmsgs/1gone"] && !after["tmsgs/2gone"]);
t("a request from 40 hours ago waits", !!after["delreq/" + L]);
t("the owner and an admin are not deleted, their request is dropped", !!(await auth.getUser(A)) && !!(await auth.getUser(O)) && !after["delreq/" + A] && !after["delreq/" + O] && !!after["admins/admin@example.com"]);
t("a broken request is dropped", !after["delreq/bad"]);
t("the admin log has a line without a name", Object.entries(after).filter(([p, d]) => p.startsWith("adminlog/") && /Account deleted/.test(d) && !/gone/.test(d)).length === 1);
await put({ ["xp/" + G]: { xp: 1 }, ["signins/" + G]: { t: 2 } }); await accounts({ db, auth, now: now + 2 * H }); t("a trace from an open page waits for the second round", !!(await db.doc("xp/" + G).get()).exists);
await accounts({ db, auth, now: now + 27 * H }); await summary({ db, force: "all", clean: true }); const end = await dump(); t("a day later the trace and the request are gone, the late request is done too", !Object.entries(end).some(([p, d]) => (p + d).includes(G)) && !(await auth.getUser(L).catch(() => null)) && !!(await auth.getUser(S)));
const lost2 = mine.filter(p => end[p] !== before[p]); t("the person who stays still has everything", lost2.length === 0, lost2.join());
console.log(bad ? "===== " + bad + " FAILED =====" : "===== ALL OK ====="); process.exit(bad ? 1 : 0);
