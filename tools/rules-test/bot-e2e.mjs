// Runs the real SF Bot (bot/discord-bot.mjs) against the local Firestore emulator, a stand-in Discord and a stand-in site.
// Checks which message goes to which channel, who is mentioned, that nothing is sent twice, and what happens when a link stops working.
import http from "node:http";
import fs from "node:fs";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
const root = new URL("../../", import.meta.url), admin = createRequire(new URL("bot/", root))("firebase-admin");
if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("run this with firebase emulators:exec");

const got = [], down = new Set();
const px = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/yQALCAABAAEBAREA/8wABgAQEAX/2gAIAQEAAD8A0s8g/9k=";
const stub = "<script>window.SFBot={ready:async()=>({}),profileCard:async()=>'" + px + "',dropCard:async()=>'" + px + "',potwCard:async()=>'" + px + "',weekly:()=>null,digest:()=>({key:'digest_test',text:'Daily digest',img:'" + px + "'}),season:()=>({key:'season_test',text:'Season finished'})}</script>";
http.createServer(async (q, r) => {
  const m = /^\/discord\/(\d+)/.exec(q.url), parts = [];
  if (!m) { r.setHeader("Content-Type", "text/html"); r.end(stub); return; }
  for await (const c of q) parts.push(c);
  if (down.has(m[1])) { r.statusCode = 404; r.end('{"message":"Unknown Webhook"}'); return; }
  const f = /multipart/.test(q.headers["content-type"] || "") ? await new Response(Buffer.concat(parts), { headers: { "content-type": q.headers["content-type"] } }).formData() : null;
  const j = JSON.parse(f ? f.get("payload_json") : Buffer.concat(parts).toString()), file = f && f.get("files[0]");
  got.push({ hook: m[1], text: j.content, may: JSON.stringify(j.allowed_mentions), embed: j.embeds && j.embeds[0], file: file ? file.name + " " + file.type : "", size: file ? file.size : 0, bytes: file ? Buffer.from(await file.arrayBuffer()) : null });
  r.setHeader("Content-Type", "application/json"); r.end("{}");
}).listen(8123, "127.0.0.1");

const { privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
const sa = JSON.stringify({ project_id: "demo-sf", client_email: "nobody@demo-sf.iam.gserviceaccount.com", private_key: privateKey });
const bot = (env = {}) => new Promise(ok => {
  got.length = 0; let out = "";
  const p = spawn("node", ["--import", new URL("fake-discord.mjs", import.meta.url).href, new URL("bot/discord-bot.mjs", root).pathname], { env: { ...process.env, FIREBASE_SA: sa, SITE_URL: "http://127.0.0.1:8123/", ...env } });
  p.stdout.on("data", d => out += d); p.stderr.on("data", d => out += d); p.on("close", c => ok({ code: c, out }));
});
let bad = 0;
const t = (name, ok, info) => { if (!ok) bad++; console.log((ok ? "  ok      " : "  FAILED  ") + name + (info === undefined ? "" : " -> " + info)); };
const at = (hook, re) => got.filter(x => x.hook === hook && re.test(x.text));

admin.initializeApp({ projectId: "demo-sf" });
// the page is an ordinary visitor here as well: load the real rules (the bot itself is not bound by them)
{ const r = await fetch("http://" + process.env.FIRESTORE_EMULATOR_HOST + "/emulator/v1/projects/demo-sf:securityRules", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ rules: { files: [{ name: "firestore.rules", content: fs.readFileSync(new URL("firestore.rules", root), "utf8") }] } }) }); if (!r.ok) throw new Error("rules: " + await r.text()); }
const db = admin.firestore(), now = Date.now(), H = n => "https://discord.com/api/webhooks/" + n + "/link-" + n, ROLE = "111111111111111111";
const seed = async o => { for (const [p, v] of Object.entries(o)) await db.doc(p).set(v); };
fs.writeFileSync(new URL("bot/announcements/zz-test.json", root), JSON.stringify({ id: "test", at: new Date(now - 6e4).toISOString(), text: "Hello announcement", embed: { description: "body" } }));
const news = new URL("bot/news.json", root), keep = fs.readFileSync(news, "utf8");
const addNews = id => fs.writeFileSync(news, JSON.stringify([{ id: "later", after: "nopev9", at: new Date(now - 6e4).toISOString(), en: { title: "Later", items: ["x"] }, tr: { title: "Sonra", items: ["x"] } }, { id, after: "packv1", at: new Date(now - 6e4).toISOString(), en: { title: "Test update", items: ["One", "Two"] }, tr: { title: "Deneme yeniliği", items: ["Bir", "İki"] } }, { id: "old", at: new Date(now - 20 * 864e5).toISOString(), en: { title: "Old", items: ["x"] }, tr: { title: "Eski", items: ["x"] } }]));
addNews("t1");
const chan = { ann: { u: [H(2), H(5)], t: true }, news: { u: [H(3)], t: false }, scrim: { u: [H(4)], t: false }, com: { u: [], t: false }, adm: { u: [H(6)], t: false } };
await seed({
  "config/discord": { url: H(1), on: true, role: ROLE, lastSeason: "", chan }, "config/botseen": { ready: true, ids: {} },
  "outbox/a": { text: "Scrim approved", img: "", at: now, by: "Toska|scrim" }, "outbox/b": { text: "Player verified", img: px, at: now + 1, by: "Toska|com" }, "outbox/c": { text: "TEST card", img: "", at: now + 2, by: "Toska|ann-" },
  "outbox/d": { text: "From an old page", img: "", at: now + 3, by: "Toska" }, "outbox/e": { text: "Tournament on Friday", img: px, at: now + 4, by: "Toska|ann" }, "outbox/f": { text: "Two days old", img: "", at: now - 2 * 864e5, by: "Toska|ann" },
  "submissions/s1": { name: "Alpha", tag: "ALF", createdAt: now }, "playerSubmissions/p1": { name: "Kaan", createdAt: now }, "scrimSubmissions/r1": { winTag: "ALF", loseTag: "BRV", score: "13-7", createdAt: now },
  "profiles/u1": { name: "Newbie", updatedAt: now }, "events/e1": { title: "Winter Cup", at: now + 20 * 6e4 }, "tournaments/t1": { name: "SF Cup", at: now + 20 * 6e4 },
  "matches/m1": { fromUid: "a", toUid: "b", from: { tag: "ALF", teamName: "Alpha" }, to: { tag: "BRV", teamName: "Bravo" }, status: "pending", createdAt: now },
  "matches/m2": { fromUid: "a", toUid: "z", from: { tag: "ALF", teamName: "Alpha" }, to: { tag: "ZZZ", teamName: "Zed" }, status: "accepted", createdAt: now - 6e4, acAt: now },
  "dcids/a": { id: "222222222222222222", t: now }, "dcids/b": { id: "333333333333333333", t: now }, "lfs/l1": { now, tag: "RDY", teamName: "Ready Team" }, "live/x1": { ta: "ALF", tb: "BRV", map: "Rust", at: now }, "potw/w1": { at: now, pid: "p9", pname: "Star" },
});

console.log("===== SF BOT TEST =====");
let r = await bot();
t("the bot finishes", r.code === 0 && /done, messages sent/.test(r.out), r.out.trim().split("\n").slice(-1)[0]);
const RM = "<@&" + ROLE + "> ", only = (h, re, why) => { const l = got.filter(x => re.test(x.text)); t(why, l.length === 1 && l[0].hook === h && !/^<@/.test(l[0].text), l.map(x => x.hook).join() + " " + (l[0] ? l[0].text.replace(/\n/g, " / ").slice(0, 80) : "nothing")); };
t("announcement: Website Announcement with the role, second link without it", at("2", /Hello announcement/).length === 1 && at("2", /Hello/)[0].text.startsWith(RM) && at("5", /Hello announcement/)[0].text === "Hello announcement" && at("5", /Hello/)[0].may === '{"parse":[]}');
only("3", /New on Scrim Finder: Test update/, "site news: Website News, no role");
const n = at("3", /Test update/)[0];
t("  its text is written from the entry", !!n && n.embed.fields[0].value === "**Test update**\n- One\n- Two" && n.embed.fields[1].value === "**Deneme yeniliği**\n- Bir\n- İki" && n.embed.image.url === "attachment://card.jpg");
t("  an entry that waits for new rules is held back", /site news waits for new Firestore rules: later/.test(r.out) && !got.some(x => /Later/.test(x.text)));
t("  its card is drawn", !!n && n.file === "card.jpg image/jpeg" && n.size > 40000, n && n.size); if (n && n.bytes) fs.writeFileSync("/tmp/news-card.jpg", n.bytes);
t("  an update older than 14 days is not sent", !got.some(x => /Old/.test(x.text)));
only("4", /Scrim approved/, "approved scrim: Scrims"); only("1", /Player verified/, "verified player: Community has no link, so the main channel"); only("1", /From an old page/, "message without a channel: main channel, no role");
t("message written in the panel: with the role and the picture", at("2", /Tournament on Friday/).length === 1 && at("2", /Tournament on/)[0].text.startsWith(RM) && at("2", /Tournament on/)[0].file === "card.jpg image/jpeg");
t("test message: no role", at("2", /TEST card/).length === 1 && at("2", /TEST card/)[0].text === "TEST card");
t("messages older than a day are dropped", !got.some(x => /Two days old/.test(x.text)));
only("6", /New team registration/, "waiting team: Management"); only("6", /New player request/, "waiting player: Management"); only("6", /New scrim result/, "waiting result: Management");
only("1", /New player profile/, "new profile: Community"); only("4", /Ready to scrim now/, "ready team: Scrims"); only("4", /Live now/, "live match: Scrims"); only("4", /Daily digest/, "daily digest: Scrims");
for (const [re, why] of [[/Winter Cup/, "event reminder"], [/SF Cup/, "tournament reminder"], [/week/, "player of the week"], [/Season finished/, "season champion"]]) t(why + ": Announcements with the role", at("2", re).length === 1 && at("2", re)[0].text.startsWith(RM));
t("request: only the player is mentioned, in Scrims", at("4", /sent you a scrim request/).length === 1 && at("4", /sent you/)[0].text.startsWith("<@333333333333333333> ") && at("4", /sent you/)[0].may === '{"parse":[],"users":["333333333333333333"]}');
t("accepted request: only the player is mentioned, in Scrims", at("4", /accepted your scrim request/).length === 1 && at("4", /accepted your/)[0].text.startsWith("<@222222222222222222> "));
t("the outbox is empty", (await db.collection("outbox").get()).size === 0);
const sum1 = (await db.doc("pub/sum").get()).data(), docsRead = () => +(/documents read: (\d+)/.exec(r.out) || [])[1];
t("the summary for visitors is written", !!sum1 && sum1.v === 1 && Object.keys(sum1.parts).length === 4 && (await Promise.all(Object.values(sum1.parts).flat().map(n => db.doc("pub/" + n).get()))).every(d => d.exists));
r = await bot(); t("second run: nothing is sent twice", r.code === 0 && got.length === 0, got.map(x => x.hook + ":" + x.text.slice(0, 40)).join(" | ") || "0 messages");
t("  and it reads little", docsRead() > 0 && docsRead() <= 45 && !/site data/.test(r.out), docsRead() + " documents");
// on Sunday evening the site is opened once for the weekly recap, not in every run
{ const d = new Date(now + 864e5); while (d.getUTCDay() !== 0) d.setTime(d.getTime() + 864e5); const at = d.toISOString().slice(0, 10) + "T16:", a = [];
  for (const m of ["02", "07", "12"]) { r = await bot({ FAKE_NOW: at + m + ":00Z" }); a.push([r.code, /site data/.test(r.out), docsRead()]); }
  t("Sunday evening: the site is opened in the first run only, the next ones read little", a[0][1] && !a[1][1] && !a[2][1] && a.every(x => x[0] === 0) && a[2][2] <= 45, JSON.stringify(a)); }

down.add("4"); await seed({ "outbox/g": { text: "Scrim approved again", img: "", at: Date.now(), by: "Toska|scrim" } });
r = await bot(); t("a removed webhook: the message waits and the panel gets the error", (await db.doc("outbox/g").get()).exists && ((await db.doc("config/bot").get()).data().err || {}).scrim === "404", JSON.stringify((await db.doc("config/bot").get()).data().err));
r = await bot(); t("  the error stays until it works again", ((await db.doc("config/bot").get()).data().err || {}).scrim === "404");
down.clear(); r = await bot(); t("  the link works again: sent, error cleared", at("4", /approved again/).length === 1 && !((await db.doc("config/bot").get()).data().err || {}).scrim);
addNews("t2"); await seed({ "config/discord": { url: H(1), on: true, role: ROLE, lastSeason: "x", chan: { ...chan, news: { u: [], t: false } } } });
r = await bot(); t("site news without a link waits, it does not go to the main channel", got.length === 0 && /site news waits/.test(r.out));
await seed({ "config/discord": { url: "", on: true, role: "", lastSeason: "x", chan: { news: { u: [H(3)], t: true } } } });
r = await bot(); t("  the link is added later: sent then (no role set, so no mention)", got.length === 1 && got[0].hook === "3" && got[0].text.startsWith("**New on Scrim Finder"), got.map(x => x.hook).join());
await seed({ "config/discord": { url: H(1), on: false, role: ROLE, chan } }); r = await bot(); t("switched off: nothing is sent", got.length === 0 && /off or the webhook/.test(r.out));
await seed({ "config/discord": { url: H(1), on: true, role: ROLE, lastSeason: "x" }, "outbox/h": { text: "Old settings", img: "", at: Date.now(), by: "Toska|scrim" } });
r = await bot(); t("settings saved before the channels existed still work", at("1", /Old settings/).length === 1);
t("no call reached the live site or Discord", !/LIVE CALL/.test(r.out), (r.out.match(/LIVE CALL.*/g) || []).join(" "));
fs.writeFileSync(news, keep); fs.unlinkSync(new URL("bot/announcements/zz-test.json", root));
console.log(bad ? "===== " + bad + " FAILED =====" : "===== ALL OK ====="); if (bad) console.log(r.out);
process.exit(bad ? 1 : 0);
