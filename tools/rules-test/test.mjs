// Runs firestore.rules in the Firestore emulator with made-up users and data, the way the site writes.
// Started by .github/workflows/rules-test.yml; it never connects to the live Firebase project.
import fs from 'node:fs';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc, getDoc, writeBatch } from 'firebase/firestore';

const REPO = fs.readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8');
const D = Math.floor(Date.now() / 864e5);
const U1 = { email: 'u1@example.com', email_verified: true };
const U2 = { email: 'u2@example.com', email_verified: true };
const U3 = { email: 'u3@example.com', email_verified: true };
const lines = [];
let wrong = 0;

const short = (e) => String((e && e.message) || e).replace(/\s+/g, ' ').slice(0, 1200);
async function t(label, expectOk, fn) {
  try {
    await fn();
    if (expectOk) lines.push('  ok      ' + label);
    else { wrong++; lines.push('  WRONG   ' + label + ' -> allowed, should be refused'); }
  } catch (e) {
    if (expectOk) { wrong++; lines.push('  DENIED  ' + label + ' -> ' + short(e)); }
    else lines.push('  ok      ' + label + ' (refused, as it should be)');
  }
}
let n = 0;
async function env(rules) {
  return initializeTestEnvironment({ projectId: 'demo-sf-' + (++n), firestore: { rules } });
}
async function seed(E, path, data) {
  await E.withSecurityRulesDisabled(async (c) => { await setDoc(doc(c.firestore(), path), data); });
}
async function saved(E, path) {
  let d = null;
  await E.withSecurityRulesDisabled(async (c) => { const s = await getDoc(doc(c.firestore(), path)); d = s.exists() ? s.data() : null; });
  return d;
}

// ---------- 1. which list operations does the rules engine accept?
const PROBE = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    function lastOf(o, n) { let it = n.l[o.l.size()]; return it == 'x'; }
    match /p/{id} {
      allow read, create: if true;
      allow update: if
           (id == 'index_literal' && request.resource.data.l[1] == 'x')
        || (id == 'index_by_size' && request.resource.data.l[resource.data.l.size()] == 'x')
        || (id == 'index_in_function_let' && lastOf(resource.data, request.resource.data))
        || (id == 'index_size_minus_1' && request.resource.data.l[request.resource.data.l.size() - 1] == 'x')
        || (id == 'slice_literal' && request.resource.data.l[0:1] == ['a'])
        || (id == 'slice_by_size' && request.resource.data.l[0:resource.data.l.size()] == resource.data.l)
        || (id == 'concat_equals' && resource.data.l.concat([request.resource.data.ni]) == request.resource.data.l)
        || (id == 'count_with_removeAll' && request.resource.data.l.size() - request.resource.data.l.removeAll(['x']).size() == 1)
        || (id == 'list_equals_literal' && request.resource.data.l == ['a', 'x'])
        || (id == 'in_literal_list' && 100 in [100, 250, 500])
        || (id == 'ternary' && (resource.data.l.size() % 2 == 1 ? true : false))
        || (id == 'split_regex_index' && 'kara.vl~s'.split('[.~]')[1] == 'vl')
        || (id == 'matches' && 'kara.vl~s'.matches('(kara|akr)[.](vl|gr)(~s)?'))
        || (id == 'day_number' && int(request.time.toMillis() / 86400000) > 20000);
    }
  }
}`;
async function probe() {
  lines.push('LIST OPERATIONS (each should be ok)');
  const E = await env(PROBE);
  const db = E.authenticatedContext('u1', U1).firestore();
  for (const id of ['index_literal', 'index_by_size', 'index_in_function_let', 'index_size_minus_1', 'slice_literal', 'slice_by_size',
    'concat_equals', 'count_with_removeAll', 'list_equals_literal', 'in_literal_list', 'ternary', 'split_regex_index', 'matches', 'day_number']) {
    await seed(E, 'p/' + id, { l: ['a'], ni: '' });
    await t(id, true, () => updateDoc(doc(db, 'p/' + id), { l: ['a', 'x'], ni: 'x' }));
  }
  await E.cleanup();
}

// ---------- 2. wallet: the writes the site makes
async function wallet(name, rules) {
  lines.push(name);
  let E;
  try { E = await env(rules); } catch (e) { wrong++; lines.push('  RULES DO NOT LOAD: ' + short(e)); return; }
  await seed(E, 'promos/GIFT10K', { coins: 10000, max: 5, used: 0, exp: 0, to: '', by: 'owner', at: 1, note: '' });
  const db = E.authenticatedContext('u1', U1).firestore();
  const W = doc(db, 'wallet/u1');
  const cur = () => saved(E, 'wallet/u1');
  const openCase = async (price, id, st) => {
    const w = await cur();
    const stm = st ? Object.assign({}, w.st || {}, { [id]: 0 }) : (w.st || {});
    return updateDoc(W, { coins: w.coins - price, inv: (w.inv || []).concat([id]), opened: (w.opened || 0) + 1, st: stm });
  };
  await t('create the wallet with the daily bonus', true, () => setDoc(W, { coins: 25, inv: [], eq: {}, day: D, dayearn: 25, streak: 1, last: D, opened: 0 }));
  await t('earn 5 coins for being active', true, () => updateDoc(W, { coins: 30, dayearn: 30 }));
  await t('redeem a promo code (+10000)', true, async () => {
    const b = writeBatch(db);
    b.set(doc(db, 'redeems/GIFT10K_u1'), { uid: 'u1', code: 'GIFT10K', at: Date.now() });
    b.update(doc(db, 'promos/GIFT10K'), { used: 1 });
    b.update(W, { coins: 10030, rc: 'GIFT10K' });
    await b.commit();
  });
  if (((await cur()) || {}).coins < 5000) await seed(E, 'wallet/u1', Object.assign(await cur(), { coins: 10030 }));
  await t('open Recon case (100): AKR Granite', true, () => openCase(100, 'akr.gr'));
  await t('open Blade case (500): StatTrak Karambit', true, () => openCase(500, 'kara.vl~s', true));
  await t('open Glove case (250): Sport gloves', true, () => openCase(250, 'sport.cr'));
  for (const id of ['usp.gr', 'g22.sd', 'mac.gr', 'ump.sd', 'fal.gr']) await t('open Recon case (100): ' + id, true, () => openCase(100, id));
  await t('open a case for 50 coins', false, () => openCase(50, 'awm.ph'));
  await t('add a skin without paying', false, () => openCase(0, 'awm.ph'));
  await t('buy M4 from the market (200)', true, async () => { const w = await cur(); return updateDoc(W, { coins: w.coins - 200, inv: w.inv.concat(['m4.fr']) }); });
  await t('equip weapon and knife', true, async () => { const w = await cur(); const eq = {}; if (w.inv.includes('akr.gr')) eq.w = 'akr.gr'; if (w.inv.includes('kara.vl~s')) eq.k = 'kara.vl~s'; return updateDoc(W, { eq }); });
  await t('sell AKR Granite (+32)', true, async () => {
    const w = await cur(); const inv = w.inv.slice(); const i = inv.indexOf('akr.gr'); if (i < 0) throw new Error('no akr.gr in the wallet');
    inv.splice(i, 1); const eq = Object.assign({}, w.eq); if (eq.w === 'akr.gr') delete eq.w;
    const sold = w.sd === D ? (w.se || 0) : 0;
    return updateDoc(W, { coins: w.coins + 32, inv, eq, st: w.st || {}, si: i, sd: D, se: sold + 32 });
  });
  await t('trade up five Common skins', true, async () => {
    const w = await cur(); const want = ['usp.gr', 'g22.sd', 'mac.gr', 'ump.sd', 'fal.gr'];
    const sel = want.map((x) => w.inv.indexOf(x)).sort((a, b) => a - b); if (sel.some((x) => x < 0)) throw new Error('missing commons');
    const ni = w.inv.filter((_, i) => !sel.includes(i)).concat(['m4.tx']);
    const eq = Object.assign({}, w.eq); Object.keys(eq).forEach((k) => { if (!ni.includes(eq[k])) delete eq[k]; });
    return updateDoc(W, { inv: ni, eq, st: w.st || {}, tu: sel });
  });
  await t('next day: daily bonus', true, async () => {
    const w = await cur(); await seed(E, 'wallet/u1', Object.assign({}, w, { day: D - 1, last: D - 1 }));
    return updateDoc(W, { coins: w.coins + 30, day: D, dayearn: 30, streak: Math.min(7, (w.streak || 0) + 1), last: D });
  });
  await t('open a case after the daily bonus', true, () => openCase(100, 'p350.fr'));
  lines.push('  saved wallet: ' + JSON.stringify(await cur()));
  await E.cleanup();
}

// ---------- 3. map veto
const NEW_VETO = `        && request.resource.data.acts.hasAll(resource.data.acts)
        && resource.data.pool.hasAll(request.resource.data.acts)
        && request.resource.data.acts.toSet().size() == request.resource.data.acts.size()`;
const OLD_VETO = `        && request.resource.data.acts[0:resource.data.acts.size()] == resource.data.acts
        && request.resource.data.acts[resource.data.acts.size()] in resource.data.pool
        && !(request.resource.data.acts[resource.data.acts.size()] in resource.data.acts)`;
async function veto(name, rules) {
  lines.push(name);
  const E = await env(rules);
  await seed(E, 'matches/m1', { fromUid: 'u1', toUid: 'u2', status: 'accepted', from: { tag: 'AAA' }, to: { tag: 'BBB' } });
  const a = E.authenticatedContext('u1', U1).firestore(), b = E.authenticatedContext('u2', U2).firestore();
  const pool = ['Sandstone', 'Province', 'Rust', 'Prison', 'Breeze', 'Dune', 'Hanami'];
  await t('start the veto', true, () => setDoc(doc(a, 'vetos/m1'), { a: 'u1', b: 'u2', ta: 'AAA', tb: 'BBB', fmt: 1, pool, acts: [], at: Date.now(), by: 'u1' }));
  await t('team A bans Sandstone', true, () => updateDoc(doc(a, 'vetos/m1'), { acts: ['Sandstone'] }));
  await t('team B bans Province', true, () => updateDoc(doc(b, 'vetos/m1'), { acts: ['Sandstone', 'Province'] }));
  await t('team B bans twice in a row', false, () => updateDoc(doc(b, 'vetos/m1'), { acts: ['Sandstone', 'Province', 'Rust'] }));
  await t('team A bans a banned map again', false, () => updateDoc(doc(a, 'vetos/m1'), { acts: ['Sandstone', 'Province', 'Sandstone'] }));
  await E.cleanup();
}

// ---------- 4. live matches, team board, player of the week
async function v6(rules) {
  lines.push('LIVE MATCHES, TEAM BOARD, PLAYER OF THE WEEK');
  const E = await env(rules);
  await seed(E, 'matches/m1', { fromUid: 'u1', toUid: 'u2', status: 'accepted' });
  await seed(E, 'teams/t1', { ownerId: 'u1', name: 'Alpha', tag: 'AAA' });
  const a = E.authenticatedContext('u1', U1).firestore(), c = E.authenticatedContext('u3', U3).firestore();
  await t('a side marks its scrim as live', true, () => setDoc(doc(a, 'live/m1'), { ta: 'AAA', tb: 'BBB', map: '', at: Date.now(), by: 'u1' }));
  await t('an outsider marks it as live', false, () => setDoc(doc(c, 'live/m1'), { ta: 'AAA', tb: 'BBB', map: '', at: Date.now(), by: 'u3' }));
  await t('the team owner posts on the team board', true, () => setDoc(doc(a, 'teamboard/t1'), { msgs: [{ t: 'Practice 20:00', at: Date.now() }], at: Date.now(), by: 'u1' }));
  await t('an outsider posts on the team board', false, () => setDoc(doc(c, 'teamboard/t1'), { msgs: [], at: Date.now(), by: 'u3' }));
  await t('a player picks the player of the week', false, () => setDoc(doc(a, 'potw/w1'), { pid: 'p1', at: 1 }));
  await E.cleanup();
}

const variants = (globalThis.process.env.SF_ONLY || '').split(',').filter(Boolean);
const want = (k) => !variants.length || variants.includes(k);
if (want('probe')) await probe();
if (want('wallet')) await wallet('WALLET (firestore.rules in the repo)', REPO);
if (want('wallet') && fs.existsSync(new URL('./candidate.rules', import.meta.url))) {
  await wallet('WALLET (tools/rules-test/candidate.rules)', fs.readFileSync(new URL('./candidate.rules', import.meta.url), 'utf8'));
}
if (want('veto')) {
  await veto('MAP VETO (firestore.rules in the repo)', REPO);
  if (REPO.includes(NEW_VETO)) await veto('MAP VETO (the old rule with list slicing and indexing)', REPO.replace(NEW_VETO, OLD_VETO));
}
if (want('v6')) await v6(REPO);
console.log('\n===== SF RULES TEST =====\n' + lines.join('\n') + '\n===== ' + (wrong ? wrong + ' UNEXPECTED RESULT(S)' : 'ALL AS EXPECTED') + ' =====\n');
