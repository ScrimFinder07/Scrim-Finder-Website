// Publishes firestore.rules to the live Firebase project of the site, so nobody has to paste 700 lines on a phone.
// Runs only from .github/workflows/publish-rules.yml, and that starts only when somebody presses "Run workflow".
// Needs the repository secret FIREBASE_SA (the key the SF Bot already uses). The key is never printed.
import admin from "firebase-admin";
import fs from "node:fs";

const PROJECT = "scrim-finder-414d3";
const file = new URL("../firestore.rules", import.meta.url);
const say = t => { console.log(t); if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, t + "\n\n"); };
const stop = t => { say("## Kurallar yayınlanmadı\n\n" + t); process.exit(1); };
const lines = t => t.replace(/\n$/, "").split("\n").length;
const same = (a, b) => a.replace(/\r\n/g, "\n").trim() === b.replace(/\r\n/g, "\n").trim();

const source = fs.readFileSync(file, "utf8");
if (!/^rules_version = '2';\nservice cloud\.firestore \{/.test(source) || !/\n\}\n$/.test(source)) stop("firestore.rules dosyası eksik görünüyor.");
if (!process.env.FIREBASE_SA) stop("FIREBASE_SA anahtarı yok. GitHub > Settings > Secrets and variables > Actions bölümünde olmalı.");
let key;
try { key = JSON.parse(process.env.FIREBASE_SA); } catch { stop("FIREBASE_SA anahtarı okunamadı."); }
if (key.project_id !== PROJECT) stop("Anahtar bu sitenin Firebase projesine ait değil.");

let rules;
try { admin.initializeApp({ credential: admin.credential.cert(key) }); rules = admin.securityRules(); } catch { stop("FIREBASE_SA anahtarı geçerli değil."); }
const live = async () => { const r = await rules.getFirestoreRuleset(); return ((r.source || [])[0] || {}).content || ""; };

try {
  const before = await live();
  if (same(before, source)) say("## Kurallar zaten yayında\n\nFirebase'deki kurallar bu dosyayla aynı (" + lines(source) + " satır).");
  else {
    console.log("Published now: " + lines(before) + " lines. New: " + lines(source) + " lines.");
    await rules.releaseFirestoreRulesetFromSource(source);
    if (!same(await live(), source)) stop("Firebase kuralları kabul etti ama geri okununca farklı çıktı. Tekrar dene.");
    say("## Kurallar yayında\n\n" + lines(source) + " satırın tamamı Firebase'e yazıldı ve geri okunup karşılaştırıldı.");
  }
} catch (e) {
  const code = String((e && e.code) || ""), msg = String((e && e.message) || e).slice(0, 600);
  stop((/permission|403|authentication-error|invalid-credential|invalid_grant/i.test(code + msg) ? "Anahtarın kural yayınlama izni yok ya da anahtar iptal edilmiş." : "Firebase hata verdi.") + " Eski kurallar aynen duruyor.\n\n```\n" + code + " " + msg + "\n```");
}

// New rules reach every server within a few minutes. The probe collections in the file ("roomv1", "shopv4", ...) answer 403 until then.
const probes = [...source.matchAll(/match \/(\w+v\d+)\/\{id\} \{ allow get: if true; \}/g)].map(m => m[1]);
const open = async c => { try { return (await fetch("https://firestore.googleapis.com/v1/projects/" + PROJECT + "/databases/(default)/documents/" + c + "/probe")).status !== 403; } catch { return false; } };
const wait = +(process.env.PROBE_WAIT_MS || 5000);
let left = probes;
for (let i = 0; i < 36 && left.length; i++) { if (i) await new Promise(ok => setTimeout(ok, wait)); const r = await Promise.all(left.map(open)); left = left.filter((_, k) => !r[k]); }
say(left.length ? "Yayılması birkaç dakika sürebilir. Site biraz sonra yeni özellikleri açar." : "Site yeni kuralları görüyor. Admin sayfasını yenileyebilirsin.");
process.exit(0);
