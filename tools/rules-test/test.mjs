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

// ---------- 2. wallet: the writes the site makes (act = what the write does), and cheating attempts
async function wallet(name, rules) {
  lines.push(name);
  let E;
  try { E = await env(rules); } catch (e) { wrong++; lines.push('  RULES DO NOT LOAD: ' + short(e)); return; }
  await seed(E, 'promos/GIFT10K', { coins: 10000, max: 5, used: 0, exp: 0, to: '', by: 'owner', at: 1, note: '' });
  const db = E.authenticatedContext('u1', U1).firestore();
  const W = doc(db, 'wallet/u1');
  const cur = () => saved(E, 'wallet/u1');
  const R = { gr: 0, sd: 0, fr: 1, tx: 1, cr: 2, nd: 2, vl: 3, em: 3, au: 3, rg: 4, ph: 4 };
  const rar = (id) => R[id.split(/[.~]/)[1]];
  const isST = (id) => /~s$/.test(id);
  const sellPrice = (id) => (isST(id) ? [48, 120, 300, 720, 1500] : [32, 80, 200, 480, 1000])[rar(id)];
  const openCase = async (price, id) => {
    const w = await cur();
    const st = isST(id) ? Object.assign({}, w.st || {}, { [id]: 0 }) : (w.st || {});
    return updateDoc(W, { act: 'buy', coins: w.coins - price, inv: (w.inv || []).concat([id]), opened: (w.opened || 0) + 1, st, ni: id });
  };
  const sell = async (id, extra) => {
    const w = await cur(); const inv = w.inv.slice(); const i = inv.indexOf(id); if (i < 0) throw new Error('not in the wallet: ' + id);
    inv.splice(i, 1); const eq = Object.assign({}, w.eq), st = Object.assign({}, w.st || {});
    if (!inv.includes(id)) { Object.keys(eq).forEach((k) => { if (eq[k] === id) delete eq[k]; }); delete st[id]; }
    const gain = sellPrice(id), sold = w.sd === D ? (w.se || 0) : 0;
    return updateDoc(W, Object.assign({ act: 'sell', coins: w.coins + gain, inv, eq, st, sd: D, se: sold + gain, sv: id }, extra || {}));
  };
  const tradeUp = async (five, out, extra) => {
    const w = await cur(); const taken = []; const left = w.inv.slice();
    for (const x of five) { const i = left.indexOf(x); if (i < 0) throw new Error('not in the wallet: ' + x); left.splice(i, 1); taken.push(x); }
    const inv = left.concat([out]); const eq = Object.assign({}, w.eq); Object.keys(eq).forEach((k) => { if (!inv.includes(eq[k])) delete eq[k]; });
    const st = Object.assign({}, w.st || {}); if (isST(out)) st[out] = 0;
    return updateDoc(W, Object.assign({ act: 'tu', inv, eq, st, tm: { a: taken[0], b: taken[1], c: taken[2], d: taken[3], e: taken[4], r: rar(taken[0]) }, ni: out }, extra || {}));
  };
  await t('create the wallet with the daily bonus', true, () => setDoc(W, { act: 'day', coins: 25, inv: [], eq: {}, day: D, dayearn: 25, streak: 1, last: D, opened: 0 }));
  await t('earn 5 coins for being active', true, () => updateDoc(W, { act: 'earn', coins: 30, dayearn: 30 }));
  await t('CHEAT: earn more than the daily cap', false, () => updateDoc(W, { act: 'earn', coins: 230, dayearn: 230 }));
  await t('CHEAT: earn coins without counting them', false, () => updateDoc(W, { act: 'earn', coins: 500, dayearn: 31 }));
  await t('redeem a promo code (+10000)', true, async () => {
    const b = writeBatch(db);
    b.set(doc(db, 'redeems/GIFT10K_u1'), { uid: 'u1', code: 'GIFT10K', at: Date.now() });
    b.update(doc(db, 'promos/GIFT10K'), { used: 1 });
    b.update(W, { act: 'rc', coins: 10030, rc: 'GIFT10K' });
    await b.commit();
  });
  await t('CHEAT: redeem the same code again', false, async () => {
    const b = writeBatch(db);
    b.update(doc(db, 'promos/GIFT10K'), { used: 2 });
    b.update(W, { act: 'rc', coins: 20030, rc: 'GIFT10K' });
    await b.commit();
  });
  if (((await cur()) || {}).coins < 5000) await seed(E, 'wallet/u1', Object.assign(await cur(), { coins: 10030 }));
  await t('open Recon case (100) with an empty inventory: AKR', true, () => openCase(100, 'akr.gr'));
  await t('open Blade case (500): StatTrak Karambit', true, () => openCase(500, 'kara.vl~s'));
  await t('open Glove case (250): Sport gloves', true, () => openCase(250, 'sport.cr'));
  for (const id of ['usp.gr', 'g22.sd', 'mac.gr', 'ump.sd', 'fal.gr', 'usp.gr']) await t('open Recon case (100): ' + id, true, () => openCase(100, id));
  await t('open Recon case (100): the same skin again', true, () => openCase(100, 'akr.gr'));
  await t('CHEAT: open a case for 50 coins', false, () => openCase(50, 'awm.ph'));
  await t('CHEAT: add a skin without paying', false, () => openCase(0, 'awm.ph'));
  await t('CHEAT: add two skins for one case', false, async () => { const w = await cur(); return updateDoc(W, { act: 'buy', coins: w.coins - 100, inv: w.inv.concat(['awm.ph', 'awm.ph']), opened: w.opened + 1, ni: 'awm.ph' }); });
  await t('CHEAT: swap an old skin for a better one', false, async () => { const w = await cur(); const inv = w.inv.slice(); inv[0] = 'awm.ph'; return updateDoc(W, { act: 'buy', coins: w.coins - 100, inv: inv.concat(['usp.gr']), opened: w.opened + 1, ni: 'usp.gr' }); });
  await t('CHEAT: a made-up skin id', false, () => openCase(100, 'awm.zz'));
  await t('buy M4 from the market (200)', true, async () => { const w = await cur(); return updateDoc(W, { act: 'buy', coins: w.coins - 200, inv: w.inv.concat(['m4.fr']), ni: 'm4.fr' }); });
  await t('CHEAT: buy a Legendary at the Common price', false, async () => { const w = await cur(); return updateDoc(W, { act: 'buy', coins: w.coins - 80, inv: w.inv.concat(['awm.ph']), ni: 'awm.ph' }); });
  await t('equip weapon and knife', true, () => updateDoc(W, { act: 'eq', eq: { w: 'akr.gr', k: 'kara.vl~s' } }));
  await t('CHEAT: equip a skin you do not own', false, () => updateDoc(W, { act: 'eq', eq: { w: 'awm.ph' } }));
  await t('sell one of two AKR (+32), still equipped', true, () => sell('akr.gr'));
  await t('sell the first skin in the list', true, async () => { const w = await cur(); return sell(w.inv[0]); });
  await t('CHEAT: sell for a higher price', false, async () => { const w = await cur(); const id = 'sport.cr'; const inv = w.inv.filter((x, i) => i !== w.inv.indexOf(id)); return updateDoc(W, { act: 'sell', coins: w.coins + 900, inv, eq: w.eq, st: w.st || {}, sd: D, se: (w.se || 0) + 900, sv: id }); });
  await t('CHEAT: sell a skin you do not own', false, async () => { const w = await cur(); return updateDoc(W, { act: 'sell', coins: w.coins + 1000, inv: w.inv, eq: w.eq, sd: D, se: (w.se || 0) + 1000, sv: 'awm.ph' }); });
  await t('CHEAT: sell one skin but remove a different one', false, async () => { const w = await cur(); const inv = w.inv.slice(); inv.splice(inv.indexOf('usp.gr'), 1); return updateDoc(W, { act: 'sell', coins: w.coins + 200, inv, eq: w.eq, st: w.st || {}, sd: D, se: (w.se || 0) + 200, sv: 'sport.cr' }); });
  await t('CHEAT: trade up 4 Commons and 1 Uncommon', false, () => tradeUp(['usp.gr', 'g22.sd', 'mac.gr', 'ump.sd', 'm4.fr'], 'awm.nd'));
  await t('CHEAT: trade up Commons into a Legendary', false, () => tradeUp(['usp.gr', 'g22.sd', 'mac.gr', 'ump.sd', 'fal.gr'], 'awm.ph'));
  await t('CHEAT: trade up but keep the five skins', false, async () => { const w = await cur(); return updateDoc(W, { act: 'tu', inv: w.inv.concat(['m4.tx']), eq: w.eq, st: w.st || {}, tm: { a: 'usp.gr', b: 'g22.sd', c: 'mac.gr', d: 'ump.sd', e: 'fal.gr', r: 0 }, ni: 'm4.tx' }); });
  await t('CHEAT: trade up Uncommons but say they are Commons', false, () => tradeUp(['m4.fr', 'usp.gr', 'g22.sd', 'mac.gr', 'ump.sd'], 'm4.tx', { tm: { a: 'm4.fr', b: 'usp.gr', c: 'g22.sd', d: 'mac.gr', e: 'ump.sd', r: 0 } }));
  await t('CHEAT: trade up and also drop a skin of another kind', false, async () => { const w = await cur(); const inv = w.inv.filter((x) => !['usp.gr', 'g22.sd', 'mac.gr', 'ump.sd', 'sport.cr'].includes(x)).concat(['m4.tx']); return updateDoc(W, { act: 'tu', inv, eq: w.eq, st: w.st || {}, tm: { a: 'usp.gr', b: 'usp.gr', c: 'g22.sd', d: 'mac.gr', e: 'ump.sd', r: 0 }, ni: 'm4.tx' }); });
  await t('trade up five Common skins (two of them the same) into an Uncommon', true, () => tradeUp(['usp.gr', 'usp.gr', 'g22.sd', 'mac.gr', 'ump.sd'], 'm4.tx'));
  await t('next day: daily bonus (streak 2, +30)', true, async () => {
    const w = await cur(); await seed(E, 'wallet/u1', Object.assign({}, w, { day: D - 1, last: D - 1 }));
    return updateDoc(W, { act: 'day', coins: w.coins + 30, day: D, dayearn: 30, streak: Math.min(7, (w.streak || 0) + 1), last: D });
  });
  await t('CHEAT: take the daily bonus twice', false, async () => { const w = await cur(); return updateDoc(W, { act: 'day', coins: w.coins + 35, day: D, dayearn: 35, streak: w.streak + 1, last: D }); });
  await t('CHEAT: a bigger daily bonus', false, async () => {
    const w = await cur(); await seed(E, 'wallet/u1', Object.assign({}, w, { day: D - 1, last: D - 1 }));
    return updateDoc(W, { act: 'day', coins: w.coins + 500, day: D, dayearn: 150, streak: 7, last: D });
  });
  await seed(E, 'wallet/u1', Object.assign({}, await cur(), { day: D }));
  await t('open a case after the daily bonus', true, () => openCase(100, 'p350.fr'));
  await t('CHEAT: a write without "act"', false, async () => { const w = await cur(); return updateDoc(W, { coins: w.coins + 1000 }); });
  lines.push('  saved wallet: ' + JSON.stringify(await cur()));
  const own = E.authenticatedContext('own', { email: 'ahmetyasingucer5@gmail.com', email_verified: true }).firestore();
  await seed(E, 'wallet/own', { coins: 0, inv: [], eq: {}, day: D, dayearn: 0, streak: 1, last: D, opened: 0 });
  await t('the site owner opens a case for free', true, () => updateDoc(doc(own, 'wallet/own'), { act: 'buy', coins: 0, inv: ['awm.ph'], opened: 1, st: {}, ni: 'awm.ph' }));
  await t('the shop switch (shopv4) can be read', true, () => getDoc(doc(db, 'shopv4/probe')));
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
if (want('veto')) {
  await veto('MAP VETO (firestore.rules in the repo)', REPO);
  if (REPO.includes(NEW_VETO)) await veto('MAP VETO (the old rule with list slicing and indexing)', REPO.replace(NEW_VETO, OLD_VETO));
}
if (want('v6')) await v6(REPO);
console.log('\n===== SF RULES TEST =====\n' + lines.join('\n') + '\n===== ' + (wrong ? wrong + ' UNEXPECTED RESULT(S)' : 'ALL AS EXPECTED') + ' =====\n');
