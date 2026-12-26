// Plays one scrim from request to result with the real page, the real Firebase SDK and firestore.rules:
// two team owners, a manager and a spectator in separate browsers. Everything runs against the local Firestore and Auth
// emulators (project demo-sf) with made-up people; any call to the live Firebase project is blocked and fails the test.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDocs, collection } from 'firebase/firestore';

const ROOT = path.resolve(new URL('../..', import.meta.url).pathname), PORT = 8123, SITE = 'http://localhost:' + PORT + '/index.html';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.webmanifest': 'application/json', '.txt': 'text/plain' };
const server = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(new URL(q.url, 'http://x').pathname));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
}).listen(PORT);

const E = await initializeTestEnvironment({ projectId: 'demo-sf', firestore: { rules: fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8') } });
const put = (p, d) => E.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), p), d));
const all = async (col) => { let o = {}; await E.withSecurityRulesDisabled(async (c) => { (await getDocs(collection(c.firestore(), col))).forEach((d) => { o[d.id] = d.data(); }); }); return o; };
const token = (n) => JSON.stringify({ sub: 'sub-' + n, email: n + '@example.com', email_verified: true, name: n });
async function uidOf(n) {
  const r = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ postBody: 'id_token=' + encodeURIComponent(token(n)) + '&providerId=google.com', requestUri: 'http://localhost', returnSecureToken: true }) });
  return (await r.json()).localId;
}
const V = 'https://www.gstatic.com/firebasejs/10.14.1/';
const WRAP = {
  'firebase-app.js': `export * from "${V}firebase-app.js?real";import {initializeApp as i} from "${V}firebase-app.js?real";export const initializeApp=(c,...a)=>i(Object.assign({},c,{projectId:"demo-sf"}),...a);`,
  'firebase-firestore.js': `export * from "${V}firebase-firestore.js?real";import {getFirestore as g,connectFirestoreEmulator as c} from "${V}firebase-firestore.js?real";let d;export const getFirestore=(a)=>{if(!d){d=g(a);c(d,"127.0.0.1",8080)}return d};`,
  'firebase-auth.js': `export * from "${V}firebase-auth.js?real";import {getAuth as g,connectAuthEmulator as c,signInWithCredential as s,GoogleAuthProvider as P} from "${V}firebase-auth.js?real";let d;export const getAuth=(a)=>{if(!d){d=g(a);c(d,"http://127.0.0.1:9099",{disableWarnings:true})}return d};export const signInWithPopup=(a)=>s(a,P.credential(window.__token));`,
};
const out = []; let bad = 0;
const ok = (name, v, extra) => { if (!v) bad++; out.push((v ? '  ok      ' : '  FAILED  ') + name + (extra !== undefined ? ' -> ' + extra : '')); };
const browser = await chromium.launch();
const live = [], denied = [];
async function person(n, lang, vp, skew) {
  const ctx = await browser.newContext({ viewport: vp || { width: 1280, height: 900 }, serviceWorkers: 'block' });
  await ctx.addInitScript(([l, t, k]) => {
    localStorage.setItem('sf-lang', l); localStorage.setItem('sf-welcome', '1'); localStorage.setItem('sf-skin', 'nova'); window.__token = t;
    if (k) { const N = Date.now.bind(Date), D = Date; const F = function (...a) { return a.length ? new D(...a) : new D(N() + k); }; F.prototype = D.prototype; F.now = () => N() + k; F.parse = D.parse; F.UTC = D.UTC; window.Date = F; }
  }, [lang, n ? token(n) : '', skew || 0]);
  await ctx.route('**/*', async (r) => {
    const u = r.request().url();
    if (u.startsWith(V)) { const f = u.slice(V.length); return WRAP[f] ? r.fulfill({ contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: WRAP[f] }) : r.continue(); }
    if (/firestore\.googleapis|identitytoolkit\.googleapis|securetoken\.googleapis|firebaseapp\.com/.test(u) && !u.startsWith('http://127.0.0.1')) { live.push(u.slice(0, 120)); return r.abort(); }
    if (u.startsWith('http://localhost') || u.startsWith('http://127.0.0.1')) return r.continue();
    return r.abort();
  });
  const pg = await ctx.newPage(); pg.who = n || 'visitor';
  pg.on('pageerror', (e) => denied.push(pg.who + ' page error: ' + String(e).slice(0, 200)));
  pg.on('console', (m) => { if (/permission|insufficient/i.test(m.text())) denied.push(pg.who + ': ' + m.text().slice(0, 220)); });
  await pg.goto(SITE + '#home');
  if (n) { await pg.waitForSelector('#authBtn', { state: 'attached' }); await pg.waitForTimeout(1500); await pg.evaluate(() => document.getElementById('authBtn').click()); await pg.waitForFunction(() => document.body.classList.contains('signed') || !document.getElementById('meChip').hidden, null, { timeout: 20000 }); await pg.waitForTimeout(1200); }
  return pg;
}
const go = async (pg, h) => { await pg.evaluate((x) => { location.hash = x; }, h); await pg.waitForTimeout(900); };
const see = async (pg, sel, text, ms) => { try { await pg.waitForFunction(([s, t]) => [...document.querySelectorAll(s)].some((e) => e.getClientRects().length && (!t || e.textContent.includes(t))), [sel, text || ''], { timeout: ms || 12000 }); return true; } catch { return false; } };
const gone = async (pg, sel) => { try { await pg.waitForFunction((s) => ![...document.querySelectorAll(s)].some((e) => e.getClientRects().length), sel, { timeout: 8000 }); return true; } catch { return false; } };
const tap = async (pg, sel) => {   // like a finger: bring it to the middle of the screen first, away from the fixed bars
  const l = pg.locator(sel).first(); await l.waitFor({ timeout: 12000 }); await l.evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' })).catch(() => {}); await l.click({ timeout: 12000 });
};
const hash = (pg) => pg.evaluate(() => location.hash);

try {
  const uA = await uidOf('ayse'), uB = await uidOf('boris'), uM = await uidOf('mert');
  const t0 = Date.now();
  await put('teams/ta', { name: 'Alpha Wolves', tag: 'ALF', ownerId: uA, verified: true, tier: 'T2', points: 100, wins: 1, losses: 0 });
  await put('teams/tb', { name: 'Bravo Squad', tag: 'BRV', ownerId: uB, verified: true, tier: 'T2', points: 100, wins: 1, losses: 0 });
  await put('roles/ta', { staff: [{ uid: uM, name: 'Mert' }], uids: [uM], by: uA, at: 1 });
  await put('lfs/' + uA, { uid: uA, nick: 'Ayse', gameId: '11111111', tag: 'ALF', teamName: 'Alpha Wolves', times: ['20:00'], createdAt: t0 });
  await put('lfs/' + uB, { uid: uB, nick: 'Boris', gameId: '22222222', tag: 'BRV', teamName: 'Bravo Squad', times: ['20:00'], createdAt: t0 });
  await put('lfs/old', { uid: 'old', nick: 'Old', gameId: '3', tag: 'OLD', teamName: 'Stale Team', times: [], createdAt: t0 - 25 * 36e5 });
  // Boris uses a phone whose clock is 4 minutes ahead
  const A = await person('ayse', 'en'), B = await person('boris', 'ru', { width: 390, height: 844 }, 4 * 6e4), M = await person('mert', 'tr');
  await go(A, 'scrim-finder'); await go(B, 'my-scrims'); await go(M, 'teams');
  ok('A sees the listing of B', await see(A, '#lfsBox .card', 'Bravo Squad'));
  ok('A does not see the listing from yesterday', !(await A.locator('#lfsBox', { hasText: 'Stale Team' }).count()));
  await tap(A, '#lfsBox .grid:last-of-type [data-act=match][data-id="' + uB + '"]');
  ok('B gets the request', await see(B, '[data-act=accept]'));
  const mid = Object.keys(await all('matches'))[0];
  ok('the request carries the manager of A', JSON.stringify((await all('matches'))[mid].mF) === JSON.stringify([uM]));
  await go(A, 'my-scrims'); await tap(A, '[data-act=mcancel]');
  ok('A cancels, B no longer sees it', await gone(B, '[data-act=accept]') && Object.keys(await all('matches')).length === 0);
  await go(A, 'scrim-finder'); await tap(A, '#lfsBox .grid:last-of-type [data-act=match][data-id="' + uB + '"]');
  ok('B gets the new request', await see(B, '[data-act=accept]')); await go(A, 'teams');
  await tap(B, '[data-act=accept]');
  ok('the room opens for B', await see(B, '#chatForm'), await hash(B));
  ok('the room opens for A by itself', await see(A, '#chatForm'), await hash(A));
  ok('the manager sees "match found"', await see(M, '#roomBar'), await M.locator('#roomBar').innerText().catch(() => ''));
  await M.locator('#roomBar').click(); ok('the manager opens the room', await see(M, '#chatForm'));
  const id = Object.keys(await all('matches'))[0];
  await tap(A, '[data-act=qm][data-id=ready]'); ok('B reads the quick message in Russian', await see(B, '#chatLog .msg', 'Мы готовы.')); ok('the manager reads it in Turkish', await see(M, '#chatLog .msg', 'Hazırız.'));
  await B.waitForTimeout(1300); await tap(B, '[data-act=qmroom]'); await B.fill('#rcIn', 'XK42'); await tap(B, '[data-act=qmcode]');
  ok('A gets the room code', await see(A, '#chatLog .rcode', 'XK42'));
  await M.fill('#chatForm input', 'Selam, ben yöneticiyim'); await M.press('#chatForm input', 'Enter');
  ok('A and B read the manager', await see(A, '#chatLog .msg', 'ben yöneticiyim') && await see(B, '#chatLog .msg', 'ben yöneticiyim'));
  await go(A, 'teams'); await B.fill('#chatForm input', 'one'); await B.press('#chatForm input', 'Enter'); await B.waitForTimeout(500); await B.fill('#chatForm input', 'two'); await B.press('#chatForm input', 'Enter');
  ok('A sees 2 unread messages on another page', await see(A, '#roomBar', '2'), (await A.locator('#roomBar').innerText().catch(() => '')).replace(/\n/g, ' | '));
  const nn = Object.values(await all('notifs')).filter((x) => /^New message/.test(x.text)).length; ok('no notification document per message', nn === 0, nn);
  await A.locator('#roomBar').click(); await see(A, '#chatForm'); await tap(A, '[data-act=rwhen]'); await tap(A, '[data-act=whenq][data-m="30"]');
  ok('B sees the scrim time in the chat', await see(B, '#chatLog .msg.quick', 'Время скрима'));
  // veto
  await tap(B, '#roomTabs [data-id=veto]'); await tap(B, '#vetoForm button[type=submit]');
  ok('A sees the proposal', await see(A, '[data-act=vetostart]')); await see(M, '[data-act=vetostart]'); await tap(M, '[data-act=vetostart]');
  ok('the veto starts for A', await see(A, '.vstat.you')); await see(A, '.vclock'); await see(B, '.vclock'); await B.waitForTimeout(1500); ok('the clock of B is right (phone 4 minutes ahead)', Math.abs((await B.evaluate(() => +document.querySelector('.vclock b').textContent)) - (await A.evaluate(() => +document.querySelector('.vclock b').textContent))) <= 2);
  await tap(A, '[data-act=vetopick]'); ok('it is the turn of B', await see(B, '.vstat.you')); await tap(B, '[data-act=vetopick]'); ok('it is the turn of A again', await see(A, '.vstat.you'));
  await go(A, 'teams'); ok('A sees "your turn" on another page', await see(A, '#roomBar.hot'), (await A.locator('#roomBar').innerText().catch(() => '')).replace(/\n/g, ' | '));
  await A.context().setOffline(true); await M.context().setOffline(true);
  const early = (await all('vetos'))[id].acts.length; await B.waitForTimeout(66000);
  const v1 = (await all('vetos'))[id]; ok('after 60 seconds B gets an automatic ban for A (A and the manager are offline)', early === 2 && v1.acts.length === 3 && v1.au.length === 1, JSON.stringify(v1.acts) + ' auto ' + JSON.stringify(v1.au));
  await A.context().setOffline(false); await M.context().setOffline(false); await A.locator('#roomBar').click().catch(() => {}); await go(A, 'match/' + id); await see(A, '#chatForm');
  await tap(B, '[data-act=vetors]'); await tap(B, '[data-act=vetors]'); ok('A is asked about starting over', await see(A, '[data-act=vetorsok]')); await tap(A, '.vreset [data-act=vetors]');
  for (let i = 0; i < 9; i++) { const v = (await all('vetos'))[id]; if (v.acts.length >= v.pool.length - 1) break; const p = v.acts.length % 2 ? B : A; if (await see(p, '[data-act=vetopick]', '', 9000)) { await tap(p, '[data-act=vetopick]'); await p.waitForTimeout(700); } }
  const v2 = (await all('vetos'))[id], last = v2.pool.filter((m) => !v2.acts.includes(m))[0]; ok('the veto ends with one map', v2.acts.length === v2.pool.length - 1, last + ', order ' + v2.acts.join(' '));
  await tap(B, '#roomTabs [data-id=chat]'); ok('the map is in the chat of both', await see(A, '#chatLog .msg.sys', last) && await see(B, '#chatLog .msg.sys', last));
  await tap(A, '[data-act=regres][data-w=a]'); await A.waitForTimeout(900); const f = await A.evaluate(() => ['winTag', 'loseTag', 'map'].map((n) => document.getElementById('scrimForm').elements[n].value).join(' ')); ok('the result form is filled in', f === 'ALF BRV ' + last, f);
  // visitor
  const X = await person('xena', 'en'); await go(X, 'veto/' + id); ok('a spectator can watch the veto', await see(X, '.vres', last)); await go(X, 'match/' + id); await X.waitForTimeout(6500); ok('a spectator cannot open the room', await see(X, '#roomBox .empty') && !(await X.locator('#chatForm').count()));
  await go(B, 'profiles'); ok('B can add a Discord ID', await see(B, '#dcidIn')); await B.fill('#dcidIn', '123456789012345678'); await tap(B, '[data-act=dcidsave]'); await B.waitForTimeout(800); ok('the Discord ID is saved', ((await all('dcids'))[uB] || {}).id === '123456789012345678');
} catch (e) { bad++; out.push('  FAILED  stopped: ' + String(e).slice(0, 700)); }
ok('no call reached the live Firebase project', live.length === 0, live.slice(0, 3).join(' '));
out.push('  denied writes or page errors seen in the browsers: ' + (denied.length ? '\n    ' + [...new Set(denied)].slice(0, 15).join('\n    ') : 'none'));
console.log('\n===== SF ROOM TEST =====\n' + out.join('\n') + '\n===== ' + (bad ? bad + ' FAILED' : 'ALL OK') + ' =====\n');
await browser.close(); server.close(); await E.cleanup(); process.exit(bad ? 1 : 0);
