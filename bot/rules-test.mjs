// One-off check of the live Firestore rules with the Firebase Rules test API (no real data is read or printed).
import admin from "firebase-admin";
const sa = JSON.parse(process.env.FIREBASE_SA);
const cred = admin.credential.cert(sa);
const tok = (await cred.getAccessToken()).access_token;
const P = sa.project_id, H = { Authorization: "Bearer " + tok, "Content-Type": "application/json" };
const rel = await (await fetch(`https://firebaserules.googleapis.com/v1/projects/${P}/releases/cloud.firestore`, { headers: H })).json();
const rs = await (await fetch(`https://firebaserules.googleapis.com/v1/${rel.rulesetName}`, { headers: H })).json();
const source = rs.source;
console.log("live ruleset", rel.rulesetName, "updated", rel.updateTime);
const day = Math.floor(Date.now() / 864e5);
const old = { coins: 10026, inv: [], eq: {}, day, dayearn: 26, streak: 1, last: day, opened: 0, rc: "G-YA379DZZ" };
const auth = { uid: "u7", token: { email: "x@y.z", email_verified: true } };
const path = "/databases/(default)/documents/wallet/u7";
const cases = [
  ["case open, empty inventory", old, { ...old, coins: 9926, inv: ["akr.gr"], opened: 1, st: {} }],
  ["case open, StatTrak knife", old, { ...old, coins: 9926, inv: ["kara.au~s"], opened: 1, st: { "kara.au~s": 0 } }],
  ["case open, has skins", { ...old, inv: ["m4.sd"] }, { ...old, coins: 9926, inv: ["m4.sd", "akr.gr"], opened: 1, st: {} }],
  ["market buy", old, { ...old, coins: 9946, inv: ["akr.gr"] }],
  ["earn", old, { ...old, coins: 10027, dayearn: 27 }],
  ["case open without rc", (({ rc, ...o }) => o)(old), (({ rc, ...o }) => ({ ...o, coins: 9926, inv: ["akr.gr"], opened: 1, st: {} }))(old)],
];
const testCases = cases.map(([name, o, n]) => ({
  expectation: "ALLOW",
  request: { auth, path, method: "update", time: new Date().toISOString(), resource: { data: n } },
  resource: { data: o },
  expressionReportLevel: "VISITED",
}));
const r = await (await fetch(`https://firebaserules.googleapis.com/v1/projects/${P}:test`, { method: "POST", headers: H,
  body: JSON.stringify({ source, testSuite: { testCases } }) })).json();
if (r.error) { console.log("API error", JSON.stringify(r.error).slice(0, 800)); process.exit(0); }
(r.testResults || []).forEach((t, i) => {
  console.log("\n== " + cases[i][0] + ": " + t.state);
  (t.debugMessages || []).forEach(m => console.log("  debug:", m));
  (t.errorPosition ? [t.errorPosition] : []).forEach(p => console.log("  error at line", p.line, "col", p.column));
  const vis = (t.visitedExpressions || []).filter(v => v.value && v.value.boolValue === false).slice(0, 25);
  vis.forEach(v => console.log("  false at line", v.sourcePosition.line, "col", v.sourcePosition.column));
  const ev = (t.expressionReports || []);
  if (ev.length) console.log("  reports:", JSON.stringify(ev).slice(0, 1500));
});
(r.issues || []).forEach(x => console.log("issue:", JSON.stringify(x)));
