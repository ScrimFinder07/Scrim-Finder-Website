// Runs the real SF Bot with the real page (index.html?bot=1) against the local Firestore emulator: results that are approved by themselves,
// a scrim night, a whole tournament, predictions and phone notifications. Discord and the push service are local stand-ins.
import http from "node:http";
import https from "node:https";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { createRequire } from "node:module";
const root = new URL("../../", import.meta.url), ROOT = root.pathname, need = createRequire(new URL("bot/", root)), admin = need("firebase-admin"), ece = need("http_ece");
if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("run this with firebase emulators:exec");

// ---------- the site, with the Firebase SDK pointed at the emulator
const V = "https://www.gstatic.com/firebasejs/10.14.1/", W = {
  "app": `export * from "${V}firebase-app.js";import {initializeApp as i} from "${V}firebase-app.js";export const initializeApp=(c,...a)=>i(Object.assign({},c,{projectId:"demo-sf"}),...a);`,
  "auth": `export const getAuth=()=>({});export const onAuthStateChanged=(a,f)=>{setTimeout(()=>f(null),20);return()=>{}};export class GoogleAuthProvider{};export const signInWithPopup=async()=>{};export const signInWithRedirect=async()=>{};export const signOut=async()=>{};`,
  "firestore": `export * from "${V}firebase-firestore.js";import {getFirestore as g,connectFirestoreEmulator as c} from "${V}firebase-firestore.js";let d;export const getFirestore=(a)=>{if(!d){d=g(a);c(d,"127.0.0.1",8080)}return d};` };
const got = [], push = [], TYPES = { ".html": "text/html", ".js": "text/javascript", ".png": "image/png", ".jpg": "image/jpeg", ".webmanifest": "application/json" };
http.createServer(async (q, r) => {
  const u = new URL(q.url, "http://x"), m = /^\/discord\/(\d+)/.exec(u.pathname), parts = [];
  if (m) {
    for await (const c of q) parts.push(c);
    const f = /multipart/.test(q.headers["content-type"] || "") ? await new Response(Buffer.concat(parts), { headers: { "content-type": q.headers["content-type"] } }).formData() : null;
    const j = JSON.parse(f ? f.get("payload_json") : Buffer.concat(parts).toString()), file = f && f.get("files[0]");
    got.push({ hook: m[1], text: j.content, may: j.allowed_mentions, size: file ? file.size : 0 }); r.setHeader("Content-Type", "application/json"); return r.end("{}");
  }
  const w = /^\/w\/(\w+)\.js$/.exec(u.pathname); if (w) { r.setHeader("Content-Type", "text/javascript"); return r.end(W[w[1]]); }
  const p = path.join(ROOT, decodeURIComponent(u.pathname)); if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.statusCode = 404; return r.end(); }
  r.setHeader("Content-Type", TYPES[path.extname(p)] || "application/octet-stream");
  r.end(path.basename(p) === "index.html" ? fs.readFileSync(p, "utf8").replaceAll(V + "firebase-app.js", "/w/app.js").replaceAll(V + "firebase-auth.js", "/w/auth.js").replaceAll(V + "firebase-firestore.js", "/w/firestore.js") : fs.readFileSync(p));
}).listen(8123, "127.0.0.1");

// ---------- the push service: it takes what the bot sends and opens it with the device's key
const dir = fs.mkdtempSync("/tmp/push-"); execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", dir + "/k.pem", "-out", dir + "/c.pem", "-days", "2", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost"], { stdio: "ignore" });
const dev = {}, b64 = b => Buffer.from(b).toString("base64url");
const device = (name, uid, l) => { const e = crypto.createECDH("prime256v1"); e.generateKeys(); const a = crypto.randomBytes(16); dev[name] = { e, a }; return { uid, l, ep: "https://localhost:8443/" + name, k: b64(e.getPublicKey()), a: b64(a), t: 1 }; };
https.createServer({ key: fs.readFileSync(dir + "/k.pem"), cert: fs.readFileSync(dir + "/c.pem") }, async (q, r) => {
  const n = q.url.slice(1), parts = []; for await (const c of q) parts.push(c);
  if (n === "gone") { r.statusCode = 410; return r.end(); }
  const body = JSON.parse(ece.decrypt(Buffer.concat(parts), { version: "aes128gcm", privateKey: dev[n].e, authSecret: b64(dev[n].a) }).toString());
  push.push({ to: n, ...body, vapid: /^vapid t=/.test(q.headers.authorization || "") }); r.statusCode = 201; r.end();
}).listen(8443);

const { privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
const sa = JSON.stringify({ project_id: "demo-sf", client_email: "nobody@demo-sf.iam.gserviceaccount.com", private_key: privateKey });
const bot = () => new Promise(ok => {
  got.length = 0; push.length = 0; let out = "";
  const p = spawn("node", ["--import", new URL("fake-discord.mjs", import.meta.url).href, ROOT + "bot/discord-bot.mjs"], { env: { ...process.env, FIREBASE_SA: sa, SITE_URL: "http://127.0.0.1:8123/", BOT_ONCE: "1", NODE_EXTRA_CA_CERTS: dir + "/c.pem" } });
  p.stdout.on("data", d => out += d); p.stderr.on("data", d => out += d); p.on("close", c => ok({ code: c, out }));
});
let bad = 0;
const t = (name, ok, info) => { if (!ok) bad++; console.log((ok ? "  ok      " : "  FAILED  ") + name + (info === undefined ? "" : " -> " + info)); };
admin.initializeApp({ projectId: "demo-sf" });
// the page is an ordinary visitor here as well: load the real rules (the bot itself is not bound by them)
{ const r = await fetch("http://" + process.env.FIRESTORE_EMULATOR_HOST + "/emulator/v1/projects/demo-sf:securityRules", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ rules: { files: [{ name: "firestore.rules", content: fs.readFileSync(new URL("firestore.rules", root), "utf8") }] } }) }); if (!r.ok) throw new Error("rules: " + await r.text()); }
const db = admin.firestore(), M = 6e4, D = 864e5, H = n => "https://discord.com/api/webhooks/" + n + "/link-" + n, ROLE = "111111111111111111";
const put = async o => { for (const [p, v] of Object.entries(o)) await db.doc(p).set(v); };
const get = async p => (await db.doc(p).get()).data();
const inbox = async (uid, re) => (await db.collection("notifs").where("toUid", "==", uid).get()).docs.map(d => d.data().text).filter(x => re.test(x)).length;
const said = (hook, re) => got.filter(x => x.hook === hook && re.test(x.text)).length;
const failed = r => (r.out.match(/.* failed:.*/g) || []).join(" | ");
const now = Date.now(), shot = "data:image/jpeg;base64," + fs.readFileSync(ROOT + "banner-social.jpg").toString("base64").slice(0, 4000), y = now - D;

await put({ "config/discord": { url: H(1), on: true, role: ROLE, lastSeason: "x", chan: { ann: { u: [H(2)], t: true }, news: { u: [], t: false }, scrim: { u: [H(4)], t: false }, com: { u: [H(5)], t: false }, adm: { u: [H(6)], t: false } } }, "config/botseen": { ready: true, ids: { p1: 1 } }, "profiles/p1": { name: "Somebody", updatedAt: 1 } });
for (const [i, g] of ["AAA", "BBB", "CCC", "DDD", "EEE", "FFF"].entries()) await put({ ["teams/t" + (i + 1)]: { name: "Team " + g, tag: g, ownerId: "o" + (i + 1), ownerNick: "Nick" + (i + 1), verified: g !== "FFF", tier: "T2", points: 100 - i * 10, wins: 1, losses: 1 } });
await put({ "teams/t7": { name: "Twin", tag: "TWN", ownerId: "o1", verified: true, tier: "T2", points: 5, wins: 0, losses: 0 }, "roles/t1": { uids: ["m1"] }, "dcids/o1": { id: "222222222222222222", t: 1 } });
await put({ "push/d1": device("ayse", "o1", "tr"), "push/d2": device("boris", "o2", "ru"), "push/d3": device("mert", "m1", "en"), "push/d4": { ...device("gone", "o3", "en") } });
const tid = "cup", sub = (w, l, by, x) => ({ winTag: w, loseTag: l, score: "13-7", ss: shot, ownerId: by, status: "pending", createdAt: now, ssHash: "h" + w + l + by, ...x }), conf = (id, w, l, f, to, vote) => ({ subId: id, fromUid: f, toUid: to, winTag: w, loseTag: l, score: "13-7", at: now, vote });

const gc = (u, e, by) => ({ coins: 20, max: 1, used: u, exp: e, to: "z9", by, at: now, note: "" });
await put({ "promos/PICK-USED": gc(1, now + D, "bot"), "promos/PICK-OLD": gc(0, now - D, "bot"), "promos/PICK-NEW": gc(0, now + D, "bot"), "promos/OWNER10": gc(1, now - D, "owner") });
console.log("===== SF ARENA TEST =====");
// 1. results
await put({ "scrimSubmissions/s1": sub("AAA", "BBB", "m1"), "confirmations/s1": conf("s1", "AAA", "BBB", "m1", "o2", "ok"), "scrimSubmissions/s2": sub("CCC", "DDD", "o3"), "confirmations/s2": conf("s2", "CCC", "DDD", "o3", "o4", ""),
  "scrimSubmissions/s3": sub("DDD", "CCC", "o4"), "confirmations/s3": conf("s3", "DDD", "CCC", "o4", "o3", "dispute"), "scrimSubmissions/s4": sub("DDD", "EEE", "o5"), "scrimSubmissions/s5": sub("CCC", "EEE", "o3"), "confirmations/s5": conf("s5", "CCC", "EEE", "o3", "friend", "ok"),
  "scrimSubmissions/s6": sub("AAA", "TWN", "o1"), "confirmations/s6": conf("s6", "AAA", "TWN", "o1", "o1", "ok"), "scrimSubmissions/s7": sub("CCC", "FFF", "o3"), "confirmations/s7": conf("s7", "CCC", "FFF", "o3", "o6", "ok"),
  "matches/m1": { fromUid: "o1", toUid: "o2", from: { tag: "AAA" }, to: { tag: "BBB" }, status: "accepted", createdAt: y } });
let r = await bot();
t("the bot finishes", r.code === 0 && !failed(r), failed(r) || r.out.trim().split("\n").slice(-1)[0]);
const a1 = await get("teams/t1"), b1 = await get("teams/t2"), sc = (await db.collection("scrims").get()).docs.map(d => d.data());
t("agreed result: points and record", a1.points === 125 && a1.wins === 2 && b1.points === 80 && b1.losses === 2, JSON.stringify([a1.points, a1.wins, b1.points, b1.losses]));
t("  the result and its screenshot are saved, the request is gone", sc.some(s => s.winTag === "AAA" && s.loseTag === "BBB" && s.winDelta === 25 && s.loseDelta === 10 && s.ssId === shot) && !(await get("scrimSubmissions/s1")));
t("  the match is closed, the teams get a message", (await get("matches/m1")).status === "closed" && (await inbox("o1", /^Result approved: AAA beat BBB 13-7\. \+25 points\.$/)) === 1 && (await inbox("m1", /\+25/)) === 1 && (await inbox("o2", /-10 points/)) === 1);
const cd = got.filter(x => /Scrim approved: \*\*AAA\*\* beat \*\*BBB\*\*/.test(x.text));
t("  Discord gets the result with its card, once and in the scrim channel", cd.length === 1 && cd[0].hook === "4" && cd[0].size > 5000, JSON.stringify(cd.map(x => [x.hook, x.size])));
t("  the admin log names the SF Bot", (await db.collection("adminlog").get()).docs.some(d => d.data().admin === "SF Bot" && /AAA/.test(d.data().text)), (await db.collection("adminlog").get()).docs.map(d => d.data().admin + ": " + d.data().text).join(" | "));
t("  taken and expired prediction gifts are cleaned up, other codes stay", !(await get("promos/PICK-USED")) && !(await get("promos/PICK-OLD")) && !!(await get("promos/PICK-NEW")) && !!(await get("promos/OWNER10")));
t("the losing team reported it itself: approved", sc.some(s => s.winTag === "DDD" && s.loseTag === "EEE"));
const part = async c => { const ix = await get("pub/sum"); const o = {}; for (const l of Object.values(ix.parts)) Object.assign(o, JSON.parse((await Promise.all(l.map(async n => (await get("pub/" + n)).j))).join(""))[c]); return o; };
t("  the summary for visitors has the new points and the result, its screenshot only by name", (await part("teams")).t1.points === 125 && Object.values(await part("scrims")).some(s => s.winTag === "AAA" && /^pic:scrims\//.test(s.ssId)) && a1.u > now, r.out.split("\n").filter(x => /^summary/.test(x)).join(" / "));
t("  the page of the bot reads little", +(/"reads":(\d+)/.exec(r.out) || [])[1] < 70, (/site data:.*/.exec(r.out) || [])[0]);
t("no answer, a dispute, a stranger's yes: left alone", !!(await get("scrimSubmissions/s2")) && !!(await get("scrimSubmissions/s3")) && !!(await get("scrimSubmissions/s5")) && sc.length === 2, sc.length + " results");
t("one person runs both teams, an unverified team: left to the admins with the reason", (await get("scrimSubmissions/s6")).auto === "owner" && (await get("scrimSubmissions/s7")).auto === "team");
// 2. phones
const P = (to, re) => push.filter(x => x.to === to && re.test(x.b));
t("phone: everybody in their own language", P("ayse", /^Sonuç onaylandı: AAA - BBB, 13-7, kazanan AAA\. \+25 puan\.$/).length === 1 && P("boris", /^Результат подтверждён/).length === 1 && P("mert", /^Result approved/).length === 1 && push.every(x => x.vapid), push.map(x => x.to).join());
t("  the public key is there for the site, the private one is not", /^[\w-]{80,}$/.test((await get("pub/push")).key) && !(await get("pub/push")).priv && !!(await get("srv/push")).priv);
await put({ "notifs/x1": { toUid: "o3", text: "[AAA] Team AAA sent you a scrim request", createdAt: Date.now(), read: false, from: "o1" }, "notifs/x2": { toUid: "o2", text: "already read", createdAt: Date.now(), read: true, from: "o1" },
  "matches/m2": { fromUid: "o1", toUid: "o2", from: { tag: "AAA" }, to: { tag: "BBB" }, status: "accepted", createdAt: y, mF: ["m1"], mc: 3, la: Date.now() - 2 * M, lb: "o2" }, "matches/m3": { fromUid: "o1", toUid: "o2", from: { tag: "AAA" }, to: { tag: "BBB" }, status: "accepted", createdAt: y, when: Date.now() + 14 * M } });
r = await bot();
t("  an old device is removed", !(await get("push/d4")) && !!(await get("push/d1")));
t("  chat message: the other side and its manager, with a link to the room", P("ayse", /^\[BBB\] maç odasına yazdı$/).length === 1 && P("mert", /wrote in the match room/)[0].u === "#match/m2" && P("mert", /wrote/)[0].c === 3 && P("boris", /комнате матча/).length === 0);
t("  what was read on the site is not sent", push.every(x => !/already read/.test(x.b)));
t("  a reminder before the scrim, to both sides", P("ayse", /^\[BBB\] ile scriminiz yaklaşık 1[34] dakika sonra başlıyor\.$/).length === 1 && P("boris", /начнётся/).length === 1);
r = await bot(); t("  nothing twice", push.length === 0, push.map(x => x.b).join(" | "));
await put({ "blocks/m1": { u: ["o2"], at: 1 }, "matches/m2b": { fromUid: "o1", toUid: "o2", from: { tag: "AAA" }, to: { tag: "BBB" }, status: "accepted", createdAt: y, mF: ["m1"], mc: 1, la: Date.now() - M, lb: "o2" } }); r = await bot();
t("  no chat notification from a person I blocked", P("ayse", /maç odasına yazdı/).length === 1 && push.filter(x => x.to === "mert").length === 0); await db.doc("blocks/m1").delete(); await db.doc("matches/m2b").delete();
// 3. scrim night
const join = (n, i) => ({ nid: n, teamId: "t" + i, tag: "x", teamName: "x", uid: "o" + i, at: now });
await put({ "nights/n1": { at: Date.now() + 30 * M, rounds: 2, gap: 60, weekly: true, status: "open" }, "nightjoins/n1_t1": join("n1", 1), "nightjoins/n1_t2": join("n1", 2), "nightjoins/n1_t3": join("n1", 3), "nightjoins/n1_t6": join("n1", 6) });
r = await bot(); t("scrim night: reminder to the teams and on Discord", (await inbox("o1", /^Scrim night starts in about (29|30) minutes\.$/)) === 1 && said("4", /Scrim Night starts in about/) === 1 && !failed(r), failed(r));
await db.doc("nights/n1").update({ at: Date.now() - 1000 }); r = await bot();
let n = await get("nights/n1"); t("  round 1: the strongest two meet, one team rests, the unverified one is left out", n.status === "live" && n.r === 1 && n.pairs.length === 1 && n.pairs[0].a.id === "t1" && n.pairs[0].b.id === "t2" && n.byes.join() === "t3", JSON.stringify(n.pairs.map(p => p.a.id + "-" + p.b.id)) + " rest " + n.byes);
const m1 = await get("matches/n1-r1-0"); t("  the match room is open for both sides", m1.status === "accepted" && m1.fromUid === "o1" && m1.toUid === "o2" && m1.mF.join() === "m1" && m1.nid === "n1" && m1.when > now && (await get("live/n1-r1-0")).by === "bot");
t("  messages: opponent, no opponent, Discord mentions the player", (await inbox("o1", /your opponent is \[BBB\] Team BBB/)) === 1 && (await inbox("o3", /no opponent for your team/)) === 1 && got.some(x => x.hook === "4" && /round 1 of 2/.test(x.text) && x.may.users && x.may.users[0] === "222222222222222222") && said("2", /Live now/) === 0);
r = await bot(); t("  the same round is not drawn again", (await get("nights/n1")).pairs.length === 1 && said("4", /round 1/) === 0);
await db.doc("nights/n1").update({ at: Date.now() - 61 * M }); r = await bot(); n = await get("nights/n1");
t("  round 2: no rematch, the team that rested plays", n.r === 2 && n.pairs.length === 2 && [n.pairs[1].a.id, n.pairs[1].b.id].includes("t3"), n.pairs.map(p => p.a.id + "-" + p.b.id).join(" "));
await db.doc("nights/n1").update({ at: Date.now() - 121 * M }); r = await bot();
const next = (await db.collection("nights").where("status", "==", "open").get()).docs.map(d => d.data()); t("  over, next week is planned", (await get("nights/n1")).status === "done" && next.length === 1 && Math.abs(next[0].at - Date.now() - 7 * D + 121 * M) < 2 * M && next[0].weekly);
// 4. a tournament with four of five teams (points as at the beginning, so the order is t1 to t5)
for (const i of [1, 2, 3, 4, 5]) await db.doc("teams/t" + i).update({ points: 110 - i * 10 });
const en = i => ({ tid, teamId: "t" + i, teamName: "x", tag: "x", ownerId: "o" + i, at: now });
await put({ ["tournaments/" + tid]: { v: 2, name: "SF Cup", at: Date.now() + 2 * D, max: 8, bo: 1, bof: 3, ci: 60, seed: "points", third: true, prize: "3000 gold", status: "open" } });
for (const i of [1, 2, 3, 4, 5]) await put({ ["tentries/cup_t" + i]: en(i) });
r = await bot(); t("tournament: announced with a card and the role", said("2", /SF Cup\*\*: registration is open/) === 1 && got.find(x => /registration is open/.test(x.text)).size > 40000 && got.find(x => /registration/.test(x.text)).text.startsWith("<@&" + ROLE) && !failed(r), failed(r));
await db.doc("tournaments/cup").update({ at: Date.now() + 40 * M }); r = await bot();
t("  check-in: every team is told", said("2", /check-in is open/) === 1 && (await inbox("o5", /^SF Cup: check-in is open\. Check in within (39|40) minutes/)) === 1);
for (const i of [1, 2, 3, 4]) await db.doc("tentries/cup_t" + i).update({ ci: Date.now() });
await db.doc("tournaments/cup").update({ at: Date.now() - 1000 }); r = await bot();
let c = await get("tournaments/cup"); const sf = c.rounds[0];
t("  the bracket: 1-4 and 3-2, best teams apart", c.status === "live" && sf.length === 2 && sf[0].a.id === "t1" && sf[1].a.id === "t2" && Object.keys(c.rounds).length === 2 && !failed(r), sf.map(m => m.a.id + "-" + m.b.id).join(" ") + failed(r));
t("  without check-in: out, and told so", (await inbox("o5", /did not check in and lost its place/)) === 1);
const g1 = sf[0].mid, g2 = sf[1].mid, rm = await get("matches/" + g1); t("  match rooms: format, name, both owners", rm.tid === "cup" && rm.bo === 1 && rm.rn === "Semi-finals" && rm.tn === "SF Cup" && (await inbox("o1", /your match against .* is ready/)) === 1 && said("4", /SF Cup\*\*, new matches/) === 1);
const res = (side, w, vote, at) => ({ tid: "cup", w, score: "13-9", by: "x", side, at: admin.firestore.Timestamp.fromMillis(at), vote });
await put({ ["tres/" + g1]: res("a", "a", "", Date.now() - 5 * M), ["tres/" + g2]: res("a", "a", "", Date.now() - 21 * M) }); r = await bot(); c = await get("tournaments/cup");
t("  a report nobody answered counts after 20 minutes, not after 5", !c.rounds[0][0].w && c.rounds[0][1].w === "a" && c.rounds[1][0].b.id === "t2" && c.rounds[1][0].a === null);
await db.doc("tres/" + g1).update({ vote: "ok" }); r = await bot(); c = await get("tournaments/cup"); const F = c.rounds[1][0];
t("  confirmed: the winners meet in the final, the losers for third place", F.a.id === "t1" && F.b.id === "t2" && !!F.mid && !!c.tp.mid && [c.tp.a.id, c.tp.b.id].sort().join() === "t3,t4" && c.rounds[0][0].score === "13-9");
t("  the final is best of 3, the old rooms are closed", (await get("matches/" + F.mid)).bo === 3 && (await get("matches/" + g1)).status === "closed" && !(await get("live/" + g1)) && said("4", /beat .* 13-9 \(Semi-finals\)/) === 1);
await put({ ["picks/" + F.mid + "_z1"]: { mid: F.mid, uid: "z1", p: "a", ta: "AAA", tb: "BBB", at: admin.firestore.Timestamp.fromMillis(Date.now()) }, ["picks/" + F.mid + "_z2"]: { mid: F.mid, uid: "z2", p: "b", ta: "AAA", tb: "BBB", at: admin.firestore.Timestamp.fromMillis(Date.now()) } });
await put({ ["tres/" + F.mid]: res("b", "b", "no", Date.now()) }); r = await bot(); c = await get("tournaments/cup");
t("  a dispute waits for an admin, who gets a message", c.rounds[1][0].dp === 1 && !c.rounds[1][0].w && said("6", /Dispute.* in SF Cup, Final/) === 1 && (await inbox("o2", /An admin decides/)) === 1);
r = await bot(); t("    once", said("6", /Dispute/) === 0);
c.rounds[1][0].w = "a"; c.rounds[1][0].score = ""; delete c.rounds[1][0].dp; await db.doc("tournaments/cup").update({ rounds: c.rounds }); r = await bot(); c = await get("tournaments/cup");
t("  the admin decided the final; third place is still open", c.status === "live" && !c.champion);
await put({ ["tres/" + c.tp.mid]: res("a", "b", "ok", Date.now()) }); r = await bot(); c = await get("tournaments/cup");
t("  finished: champion on Discord with a card", c.status === "done" && c.champion === "Team AAA" && c.championId === "t1" && said("2", /\[AAA\] Team AAA won SF Cup!/) === 1 && got.find(x => /won SF Cup/.test(x.text)).size > 40000 && (await inbox("o1", /your team is the champion/)) === 1 && !failed(r), failed(r));
r = await bot(); t("  nothing more afterwards", got.length === 0, got.map(x => x.text.slice(0, 50)).join(" | "));
// 5. predictions
const gift = (await db.collection("promos").where("to", "!=", "z9").get()).docs.map(d => ({ id: d.id, ...d.data() }));
t("predictions: the right one gets 20 coins as a gift and a message", gift.length === 1 && gift[0].to === "z1" && gift[0].coins === 20 && gift[0].max === 1 && gift[0].used === 0 && /^[A-Z0-9-]{4,20}$/.test(gift[0].id) && (await inbox("z1", /^Your prediction was right: AAA beat BBB\. \+20 coins\.$/)) === 1 && (await inbox("z2", /prediction/)) === 0);
t("  both are counted", JSON.stringify([(await get("pstats/z1")).ok, (await get("pstats/z1")).n, (await get("pstats/z2")).ok, (await get("pstats/z2")).n]) === "[1,1,0,1]" && (await db.collection("picks").get()).size === 0);
await put({ "matches/pm": { fromUid: "o3", toUid: "o4", status: "accepted" }, "picks/pm_z1": { mid: "pm", uid: "z1", p: "b", ta: "CCC", tb: "DDD", at: admin.firestore.Timestamp.fromMillis(Date.now() - 60 * M) }, "picks/pq_z2": { mid: "pq", uid: "z2", p: "b", ta: "CCC", tb: "DDD", at: admin.firestore.Timestamp.fromMillis(Date.now() - 40 * 36e5) } });
r = await bot(); t("  a scrim without a result waits, a very old one is dropped", !!(await get("picks/pm_z1")) && !(await get("picks/pq_z2")));
await put({ "scrims/sx": { winTag: "DDD", loseTag: "CCC", winnerId: "t4", loserId: "t3", score: "13-2", date: Date.now(), winDelta: 25, loseDelta: 10 } }); r = await bot(); t("  the approved result decides it", (await get("pstats/z1")).ok === 2 && !(await get("picks/pm_z1")));
// 6. too few teams, Discord switched off
await put({ "tournaments/few": { v: 2, name: "Tiny", at: Date.now() - 1000, max: 8, bo: 1, bof: 1, ci: 30, status: "open" }, "tentries/few_t1": { ...en(1), tid: "few" } }); await db.doc("config/discord").update({ on: false }); r = await bot();
t("fewer than 2 teams: cancelled; it also works with Discord off", (await get("tournaments/few")).status === "cancelled" && got.length === 0 && push.length > 0 && /off or the webhook/.test(r.out) && !failed(r), failed(r));
t("no call reached the live site", !/LIVE CALL/.test(r.out));
console.log(bad ? "===== " + bad + " FAILED =====" : "===== ALL OK ====="); if (bad) console.log(r.out.slice(-1500));
process.exit(bad ? 1 : 0);
