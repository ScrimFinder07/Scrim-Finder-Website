// The summary (bot/summary.mjs) and the page that reads it, with the real Firebase SDK, firestore.rules and the local emulators:
// a visitor, a player and an admin in separate browsers. Checks that they see the same as with the whole collections, how little is read,
// that changes arrive at once, that removed things go away, and that a picture that is only named in the summary is never saved in its place.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';
const root = new URL('../../', import.meta.url), ROOT = root.pathname, admin = createRequire(new URL('bot/', root))('firebase-admin');
if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) throw new Error('run this with firebase emulators:exec --only firestore,auth');
const { summary, SUM, tag } = await import(new URL('bot/summary.mjs', root).href);
const page = fs.readFileSync(ROOT + 'index.html', 'utf8');

const PORT = 8123, SITE = 'http://localhost:' + PORT + '/index.html', TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.webmanifest': 'application/json' };
http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(new URL(q.url, 'http://x').pathname));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
}).listen(PORT);
{ const r = await fetch('http://' + process.env.FIRESTORE_EMULATOR_HOST + '/emulator/v1/projects/demo-sf:securityRules', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ rules: { files: [{ name: 'firestore.rules', content: fs.readFileSync(ROOT + 'firestore.rules', 'utf8') }] } }) }); if (!r.ok) throw new Error('rules: ' + await r.text()); }
admin.initializeApp({ projectId: 'demo-sf' });
const db = admin.firestore(), put = async o => { for (const [p, v] of Object.entries(o)) await db.doc(p).set(v); }, get = async p => (await db.doc(p).get()).data();
let bad = 0; const t = (name, v, extra) => { if (!v) bad++; console.log((v ? '  ok      ' : '  FAILED  ') + name + (extra === undefined ? '' : ' -> ' + String(extra).slice(0, 400))); };

const token = n => JSON.stringify({ sub: 'sub-' + n, email: n + '@example.com', email_verified: true, name: n });
const uidOf = async n => (await (await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ postBody: 'id_token=' + encodeURIComponent(token(n)) + '&providerId=google.com', requestUri: 'http://localhost', returnSecureToken: true }) })).json()).localId;
const V = 'https://www.gstatic.com/firebasejs/10.14.1/', WRAP = {
  'firebase-app.js': `export * from "${V}firebase-app.js?real";import {initializeApp as i} from "${V}firebase-app.js?real";export const initializeApp=(c,...a)=>i(Object.assign({},c,{projectId:"demo-sf"}),...a);`,
  'firebase-firestore.js': `export * from "${V}firebase-firestore.js?real";import {getFirestore as g,connectFirestoreEmulator as c} from "${V}firebase-firestore.js?real";let d;export const getFirestore=(a)=>{if(!d){d=g(a);c(d,"127.0.0.1",8080)}return d};`,
  'firebase-auth.js': `export * from "${V}firebase-auth.js?real";import {getAuth as g,connectAuthEmulator as c,signInWithCredential as s,GoogleAuthProvider as P} from "${V}firebase-auth.js?real";let d;export const getAuth=(a)=>{if(!d){d=g(a);c(d,"http://127.0.0.1:9099",{disableWarnings:true})}return d};export const signInWithPopup=(a)=>s(a,P.credential(window.__token));`,
};
const browser = await chromium.launch(), wrong = [];
async function device(n) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
  await ctx.addInitScript(([k]) => { localStorage.setItem('sf-lang', 'en'); localStorage.setItem('sf-welcome', '1'); window.__token = k; }, [n ? token(n) : '']);
  await ctx.route('**/*', async r => {
    const u = r.request().url();
    if (u.startsWith(V)) { const f = u.slice(V.length); return WRAP[f] ? r.fulfill({ contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: WRAP[f] }) : r.continue(); }
    if (/^http:\/\/(localhost|127\.0\.0\.1)/.test(u)) return r.continue();
    if (/firestore\.googleapis|identitytoolkit|securetoken/.test(u)) wrong.push('live call ' + u.slice(0, 90));
    return r.abort();
  });
  return { ctx, open: async (hash = 'home', q = '') => {
    const pg = await ctx.newPage();
    pg.on('pageerror', e => wrong.push((n || 'visitor') + ' page error: ' + String(e).slice(0, 200)));
    pg.on('console', m => { if (/permission|insufficient/i.test(m.text())) wrong.push((n || 'visitor') + ': ' + m.text().slice(0, 200)); });
    await pg.goto(SITE + q + '#' + hash);
    if (n && !(await pg.waitForFunction(() => !document.getElementById('meChip').hidden, null, { timeout: 4000 }).catch(() => 0))) { await pg.evaluate(() => document.getElementById('authBtn').click()); await pg.waitForFunction(() => !document.getElementById('meChip').hidden, null, { timeout: 20000 }); }
    await pg.waitForTimeout(3500); return pg;
  } };
}
const go = async (pg, h, ms = 700) => { await pg.evaluate(x => { location.hash = x; }, h); await pg.waitForTimeout(ms); };
const text = pg => pg.evaluate(() => document.getElementById('app').innerText);
const when = async (pg, f, a, ms = 8000) => { try { await pg.waitForFunction(f, a, { timeout: ms }); return true; } catch { return false; } };
const has = (pg, s, ms) => when(pg, x => document.getElementById('app').innerText.toUpperCase().includes(x.toUpperCase()), s, ms), hasNot = (pg, s, ms) => when(pg, x => !document.getElementById('app').innerText.toUpperCase().includes(x.toUpperCase()), s, ms);

// ---------- made-up data, about as much as the real site
const uri = (f, k) => 'data:image/' + k + ';base64,' + fs.readFileSync(ROOT + f).toString('base64'), LOGO = uri('icon-192.png', 'png'), SHOT = uri('maps/rust.jpg', 'jpeg'), PHOTO = uri('maps/province.jpg', 'jpeg').slice(0, 45000 - 45000 % 4);
const me = await uidOf('mert'), boss = await uidOf('admin'), N = Date.now(), D = 864e5, w = db.bulkWriter(), S = (p, v) => w.set(db.doc(p), v);
for (let i = 0; i < 26; i++) S('teams/t' + i, { id: 't' + i, name: 'Team ' + i, tag: 'T' + i, tier: 'T2', region: 'Turkey', verified: true, ownerId: i ? 'o' + i : me, ownerNick: 'Owner' + i, points: 300 - i, wins: 3, losses: 2, logoId: i < 5 ? LOGO : '' });
for (let i = 0; i < 80; i++) S('players/p' + i, { id: 'p' + i, name: 'Player' + i, role: 'Flex', gameId: '1' + i, team: 't' + i % 26, tier: 'T3', kd: 1.1, kills: 11, deaths: 10, verified: true, uid: 'o' + i, photoId: '' });
for (let i = 0; i < 60; i++) S('scrims/s' + i, { id: 's' + i, winnerId: 't' + i % 26, loserId: 't' + (i + 1) % 26, winTag: 'T' + i % 26, loseTag: 'T' + (i + 1) % 26, score: '13-' + i % 12, date: N - i * D / 4, winDelta: 25, loseDelta: 10, map: 'Rust', ssId: i < 8 ? SHOT : '', ssHash: 'h' + i });
for (let i = 0; i < 25; i++) { S('profiles/o' + i, { name: 'Profile' + i, bio: 'Hello ' + i, links: {}, photo: '', updatedAt: N - 9 * D }); S('xp/o' + i, { xp: i * 40, day: Math.floor(N / D) - i, dayxp: 5, done: [], streak: 1, best: 1, last: 0 }); }
S('profiles/' + me, { name: 'Mert', bio: 'first text', links: {}, photo: PHOTO, banner: PHOTO, s2id: '1234567', updatedAt: N - 9 * D }); S('handles/mert', { uid: me, at: 1 });
for (let i = 0; i < 40; i++) S('board/b' + i, { kind: 'hof', cat: 'team', name: 'Legend ' + i, cc: 'tr', ord: i, createdAt: 1 });
for (let i = 0; i < 70; i++) S('signins/x' + i, { t: 1 });
S('events/e1', { title: 'Winter Cup', at: N + 2 * D, link: '', desc: 'x', createdAt: 1 }); S('events/e2', { title: 'Spring Cup', at: N + 3 * D, link: '', desc: 'x', createdAt: 1 }); S('recruits/o3_team', { uid: 'o3', kind: 'team', nick: 'Seeker', contact: 'c', note: 'n', createdAt: N - D }); S('avail/t0', { slots: ['1-e'], uid: me, at: 1 }); S('roles/t3', { uids: [me], staff: [{ uid: me, name: 'Mert' }], by: 'o3', at: 1 });
S('blacklist/b1', { id: 'b1', kind: 'Team', name: 'Cheaters', reason: 'aim', permanent: true, addedAt: 1, ssId: SHOT }); S('potw/2026-W01', { pid: 'p1', pname: 'Player1', at: 1 }); S('noshows/m9_o1', { m: 'm9', by: 'o1', tag: 'T3', name: 'Team 3', at: 5, st: 'open' });
S('admins/admin@example.com', { nick: 'Chef' }); S('config/discord', { url: '', on: false }); for (let i = 0; i < 90; i++) S('config/n_x' + i, { at: 1 });
await w.close();
const docs = async () => { let n = 0; for (const c of [...Object.keys(SUM), 'signins']) n += (await db.collection(c).count().get()).data().count; return n; };

console.log('===== SF SUMMARY TEST =====');
const list = /const SUM=(\{[^}]*\})/.exec(page)[1], own = Object.fromEntries(Object.entries(SUM).map(([k, v]) => [k, v[1]])), pages = Function('return ' + list)();
t('the page and the bot use the same list of collections', JSON.stringify(Object.entries(pages).sort()) === JSON.stringify(Object.entries(own).sort()));

// 1. without a summary the page still works, and reads everything
const V0 = await device(''), full = await V0.open('teams'); t('no summary yet: the collections are read', await has(full, 'Team 15'), (await full.evaluate(() => SFReads())) + ' documents'); await full.close();
t('the bot writes the summary', /everything compared/.test(await summary({ db })) && (await get('pub/sum')).n === 70, JSON.stringify((await get('pub/sum')).parts));

// 2. every page shows the same with it
const ROUTES = ['home', 'teams', 'players', 'team/t0', 'team/t3', 'player/p1', 'scrim-results', 'rankings', 'team-tiers', 'player-tiers', 'events', 'recruit', 'hall-of-fame', 'managers', 'country-ranking', 'blacklist', 'maps', 'compare/t1/t2', 'profiles', 'profile/o3', 'tournaments'];
const tidy = s => s.replace(/\d+ online|\d+ (min|minutes|hours?|days?)\b.*|\d+:\d\d(:\d\d)?/g, '').replace(/\s+/g, ' ');
const A = await V0.open('home', '?full=1'), B = await V0.open('home'); const first = await B.evaluate(() => SFReads()), all = await A.evaluate(() => SFReads()), total = await docs();
t('a visit reads little', first < 45 && all > 200, first + ' documents instead of ' + all + ' (' + total + ' in the database)');
const differ = []; for (const r of ROUTES) { await go(A, r, 500); await go(B, r, 500); const a = tidy(await text(A)), b = tidy(await text(B)); if (a !== b || a.length < 20) differ.push(r + ' ' + a.length + '/' + b.length); }
t('all pages say the same as with the whole collections', differ.length === 0, differ.join(' | ') || ROUTES.length + ' pages'); await A.close();
await go(B, 'teams'); t('logos are loaded when they are seen', await when(B, l => [...document.querySelectorAll('#app img')].filter(i => i.src === l && i.naturalWidth > 0).length >= 2, LOGO));
await go(B, 'scrim-results'); t('screenshots too', await when(B, l => [...document.querySelectorAll('#app img.resimg')].some(i => i.src === l && i.naturalWidth > 0), SHOT));
const again = await V0.open('teams'); await again.waitForTimeout(800); const second = await again.evaluate(() => SFReads()); t('the second visit takes the parts and the pictures from the device', second <= first - 4 && await when(again, l => [...document.querySelectorAll('#app img')].some(i => i.src === l && i.naturalWidth > 0), LOGO), second + ' documents'); await again.close();

// 3. an admin changes things while the visitor looks on
const X = await device('admin'), C = await X.open('home'); t('an admin reads little as well', (await C.evaluate(() => SFReads())) < 90, (await C.evaluate(() => SFReads())) + ' documents'); await go(C, 'admin', 2500);
const field = (sel, v) => C.evaluate(([s, x]) => { const i = document.querySelector(s); i.value = x; i.dispatchEvent(new Event('change', { bubbles: true })); }, [sel, v]);
await go(B, 'team/t2'); await field('[data-points="t2"]', '4711'); t('points changed by an admin: the visitor sees them at once', await has(B, '4711'));
const t2 = await get('teams/t2'); t('  only that was written, the logo is still the real picture', t2.points === 4711 && t2.logoId === LOGO && t2.u > N && t2.wins === 3);
await go(B, 'scrim-results'); await has(B, '13-0'); const before = (await B.evaluate(() => document.querySelectorAll('#app .resimg').length));
await C.evaluate(() => document.querySelector('[data-srm="s0"]').click()); await C.waitForTimeout(3500);
t('a result deleted by an admin is out of the database, the bot is told', !(await get('scrims/s0')) && (await get('config/dirty')).at > N);
t('  the next run of the bot takes it out', /changes only/.test(await summary({ db })) && tag('scrims/s0') in (await get('pub/sum')).del && await when(B, n => document.querySelectorAll('#app .resimg').length === n - 1, before));
const press = () => C.evaluate(() => (document.querySelector('[data-act=evdel][data-id=e2]') || { click() {} }).click());
await go(B, 'events'); await press(); await C.waitForTimeout(400); await press();
t('an event deleted by an admin is gone for the admin at once', await when(C, () => !document.getElementById('adminEv').textContent.includes('Spring Cup') && document.getElementById('adminEv').textContent.includes('Winter Cup'))); await C.waitForTimeout(2200); await summary({ db }); t('  and for the visitor after the next run', await hasNot(B, 'Spring Cup') && await has(B, 'Winter Cup'));
await go(C, 'admin', 1500); await C.evaluate(() => document.querySelector('[data-act=nsyes]').click()); await C.waitForTimeout(300); await C.evaluate(() => (document.querySelector('[data-act=nsyes]') || { click() {} }).click());
t('a no-show report that an admin answered leaves the list', await when(C, () => !document.querySelector('#adminNs [data-act=nsyes]')) && (await get('noshows/m9_o1')).st === 'yes');

// 4. a player
const Y = await device('mert'), P = await Y.open('profiles'); await P.evaluate(() => { document.querySelector('#profFormBox [name=bio]').value = 'second text'; document.getElementById('profileForm').requestSubmit(); });
t('a saved profile is shown at once, also to others', await has(P, 'second text') && (await go(B, 'profile/' + me), await has(B, 'second text')));
const pr = await get('profiles/' + me); t('  photo and banner are still the real pictures', pr.bio === 'second text' && pr.photo === PHOTO && pr.banner === PHOTO, pr.photo.slice(0, 40));
await go(P, 'team/t0', 1200); t('own team: the page knows its owner', /availab/i.test(await text(P)));
await go(P, 'recruit', 900); await P.evaluate(() => { const f = document.getElementById('recForm'); f.elements.nick.value = 'Mert'; f.elements.contact.value = 'dc: mert'; f.requestSubmit(); }); t('a new post is there at once, also for others', await has(P, 'dc: mert') && (await go(B, 'recruit'), await has(B, 'dc: mert')));
await P.evaluate(() => { const b = [...document.querySelectorAll('[data-act=recdel]')].find(x => x.dataset.id.startsWith(x.dataset.id.split('_')[0]) && x.closest('article,.pitem,.card').innerText.includes('dc: mert')); b.click(); }); await P.waitForTimeout(300); await P.evaluate(() => { const b = [...document.querySelectorAll('[data-act=recdel]')].find(x => x.closest('article,.pitem,.card').innerText.includes('dc: mert')); if (b) b.click(); });
t('  deleted by its owner: gone at once', await hasNot(P, 'dc: mert') && !(await get('recruits/' + me + '_player')) && !(await get('recruits/' + me + '_team')));

// 5. nothing that only names a picture was saved, nothing was refused
let named = 0; for (const c of await db.listCollections()) if (c.id !== 'pub') for (const d of (await c.get()).docs) if (JSON.stringify(d.data()).includes('"pic:')) named++;
t('no document holds a name instead of a picture', named === 0, named); t('no error, no refused request, no call to the live project', wrong.length === 0, wrong.slice(0, 5).join(' | '));
console.log(bad ? '===== ' + bad + ' FAILED =====' : '===== ALL OK ====='); await browser.close(); process.exit(bad ? 1 : 0);
