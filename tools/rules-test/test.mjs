// Runs firestore.rules in the Firestore emulator with made-up users and data, the way the site writes.
// Started by .github/workflows/rules-test.yml; it never connects to the live Firebase project.
import fs from 'node:fs';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc, getDoc, getDocs, deleteDoc, writeBatch, collection, query, where, increment, serverTimestamp, Timestamp } from 'firebase/firestore';

const REPO = fs.readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8');
const OWNER_MAIL = /request\.auth\.token\.email == '([^']+)'/.exec(REPO)[1];   // the owner account named in the rules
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
  const own = E.authenticatedContext('own', { email: OWNER_MAIL, email_verified: true }).firestore();
  await seed(E, 'wallet/own', { coins: 0, inv: [], eq: {}, day: D, dayearn: 0, streak: 1, last: D, opened: 0 });
  await t('the site owner opens a case for free', true, () => updateDoc(doc(own, 'wallet/own'), { act: 'buy', coins: 0, inv: ['awm.ph'], opened: 1, st: {}, ni: 'awm.ph' }));
  await t('the shop switch (shopv4) can be read', true, () => getDoc(doc(db, 'shopv4/probe')));
  await E.cleanup();
}

// ---------- 3. matches, chat and managers: the writes the match room makes, and cheating attempts
async function room(rules) {
  lines.push('MATCH ROOM: REQUESTS, CHAT, MANAGERS, DISCORD ID');
  const E = await env(rules);
  const U = (id) => E.authenticatedContext(id, { email: id + '@example.com', email_verified: true }).firestore();
  const a = U('u1'), b = U('u2'), am = U('m1'), bm = U('m2'), x = U('u3');
  const M = (db) => doc(db, 'matches/m1'), now = Date.now();
  const base = { fromUid: 'u1', toUid: 'u2', from: { tag: 'AAA' }, to: { tag: 'BBB' }, status: 'pending', agreeFrom: false, agreeTo: false, createdAt: now };
  await t('send a request with the team managers', true, () => setDoc(M(a), { ...base, mF: ['m1'] }));
  await t('send a request the old way (no managers)', true, () => setDoc(doc(a, 'matches/m0'), base));
  await t('CHEAT: send a request in the name of somebody else', false, () => setDoc(doc(x, 'matches/m9'), base));
  await t('CHEAT: the sender accepts its own request', false, () => updateDoc(M(a), { status: 'accepted', acAt: now }));
  await t('CHEAT: a manager accepts for the receiver', false, () => updateDoc(M(am), { status: 'accepted', acAt: now }));
  await t('the receiver accepts and adds its managers', true, () => updateDoc(M(b), { status: 'accepted', acAt: now, mT: ['m2'] }));
  await t('CHEAT: change the time of acceptance later', false, () => updateDoc(M(b), { acAt: now + 1 }));
  await t('CHEAT: the receiver changes the managers of the sender', false, () => updateDoc(M(b), { mF: ['u3'] }));
  await t('CHEAT: a manager adds somebody', false, () => updateDoc(M(am), { mF: ['m1', 'u3'] }));
  await t('the sender lists its matches', true, () => getDocs(query(collection(a, 'matches'), where('fromUid', '==', 'u1'))));
  await t('the receiver lists its matches', true, () => getDocs(query(collection(b, 'matches'), where('toUid', '==', 'u2'))));
  await t('a manager of the sender lists the matches', true, async () => { const s = await getDocs(query(collection(am, 'matches'), where('mF', 'array-contains', 'm1'))); if (s.size !== 1) throw new Error('found ' + s.size); });
  await t('a manager of the receiver lists the matches', true, async () => { const s = await getDocs(query(collection(bm, 'matches'), where('mT', 'array-contains', 'm2'))); if (s.size !== 1) throw new Error('found ' + s.size); });
  await t('an outsider with no matches lists its own (none)', true, () => getDocs(query(collection(x, 'matches'), where('mF', 'array-contains', 'u3'))));
  await t('CHEAT: an outsider lists the matches of a manager', false, () => getDocs(query(collection(x, 'matches'), where('mF', 'array-contains', 'm1'))));
  await t('CHEAT: an outsider reads the match', false, () => getDoc(M(x)));
  await t('the sender reads an old match without managers', true, () => getDoc(doc(a, 'matches/m0')));
  await t('CHEAT: a manager reads a match without managers', false, () => getDoc(doc(am, 'matches/m0')));
  const send = (db, uid, id) => {
    const w = writeBatch(db);
    w.set(doc(db, 'msgs/' + id), { matchId: 'm1', uid, nick: 'N', text: 'Room code: AB12', q: 'room', a: 'AB12', createdAt: Date.now(), admin: false, adminNick: '' });
    w.update(M(db), { mc: increment(1), la: Date.now(), lb: uid });
    return w.commit();
  };
  await t('chat: the sender writes (message and counter)', true, () => send(a, 'u1', 'c1'));
  await t('chat: the receiver writes', true, () => send(b, 'u2', 'c2'));
  await t('chat: a manager of each side writes', true, async () => { await send(am, 'm1', 'c3'); await send(bm, 'm2', 'c4'); });
  await t('chat: the counter is right (4)', true, async () => { const d = await saved(E, 'matches/m1'); if (d.mc !== 4 || d.lb !== 'm2') throw new Error(JSON.stringify(d)); });
  await t('chat: a manager reads the messages', true, async () => { const s = await getDocs(query(collection(am, 'msgs'), where('matchId', '==', 'm1'))); if (s.size !== 4) throw new Error('found ' + s.size); });
  await t('CHEAT: an outsider writes in the chat', false, () => setDoc(doc(x, 'msgs/c9'), { matchId: 'm1', uid: 'u3', nick: 'N', text: 'hi', createdAt: 1, admin: false }));
  await t('CHEAT: an outsider reads the chat', false, () => getDocs(query(collection(x, 'msgs'), where('matchId', '==', 'm1'))));
  await t('CHEAT: raise the counter by 5', false, () => updateDoc(M(a), { mc: increment(5), la: 1, lb: 'u1' }));
  await t('CHEAT: count a message as somebody else', false, () => updateDoc(M(a), { mc: increment(1), la: 1, lb: 'u2' }));
  await t('a manager sets the scrim time', true, () => updateDoc(M(am), { when: now + 36e5 }));
  await t('a manager marks the match as live', true, () => setDoc(doc(am, 'live/m1'), { ta: 'AAA', tb: 'BBB', map: '', at: Date.now(), by: 'm1' }));
  await t('the sender cancels a pending request', true, () => deleteDoc(doc(a, 'matches/m0')));
  await t('CHEAT: a manager deletes the match', false, () => deleteDoc(M(am)));
  await t('save my Discord ID', true, () => setDoc(doc(a, 'dcids/u1'), { id: '123456789012345678', t: 1 }));
  await t('CHEAT: a Discord ID that is not a number', false, () => setDoc(doc(a, 'dcids/u1'), { id: '@everyone', t: 1 }));
  await t('CHEAT: read the Discord ID of somebody else', false, () => getDoc(doc(b, 'dcids/u1')));
  await t('CHEAT: change the Discord ID of somebody else', false, () => setDoc(doc(b, 'dcids/u1'), { id: '123456789012345678', t: 1 }));
  await t('renew a listing', true, async () => { await setDoc(doc(a, 'lfs/u1'), { uid: 'u1', nick: 'N', gameId: '1', tag: 'AAA', teamName: 'A', times: [], createdAt: 1 }); await updateDoc(doc(a, 'lfs/u1'), { createdAt: Date.now() }); });
  await t('the room switch (roomv1) can be read', true, () => getDoc(doc(x, 'roomv1/probe')));
  await E.cleanup();
}

// ---------- 4. map veto
// The site computes the automatic map the same way (vetoAuto in index.html).
const autoMap = (v) => { const left = v.pool.filter((m) => !v.acts.includes(m)), k = v.acts.length, sd = Math.floor(v.t0.toMillis() / 1000); return left[((sd % 9973) * (k + 3) + k * 7919) % 10007 % left.length]; };
async function veto(rules) {
  lines.push('MAP VETO');
  const E = await env(rules);
  const U = (id) => E.authenticatedContext(id, { email: id + '@example.com', email_verified: true }).firestore();
  const a = U('u1'), b = U('u2'), am = U('m1'), bm = U('m2'), x = U('u3');
  await seed(E, 'matches/m1', { fromUid: 'u1', toUid: 'u2', status: 'accepted', from: { tag: 'AAA' }, to: { tag: 'BBB' }, mF: ['m1'], mT: ['m2'] });
  await seed(E, 'matches/m2', { fromUid: 'u1', toUid: 'u2', status: 'accepted', from: { tag: 'AAA' }, to: { tag: 'BBB' } });
  await seed(E, 'matches/m3', { fromUid: 'u1', toUid: 'u2', status: 'pending', from: { tag: 'AAA' }, to: { tag: 'BBB' } });
  const pool = ['Sandstone', 'Province', 'Rust', 'Prison', 'Breeze', 'Dune', 'Hanami'];
  const V = (db, id) => doc(db, 'vetos/' + (id || 'm1'));
  const TS = serverTimestamp;
  const neu = (by, bs, extra) => Object.assign({ a: 'u1', b: 'u2', ta: 'AAA', tb: 'BBB', fmt: 1, pool, acts: [], at: Date.now(), by, ok: false, bs, au: [], rs: '' }, extra || {});
  await t('CHEAT: an outsider proposes a veto', false, () => setDoc(V(x), neu('u3', 'a')));
  await t('CHEAT: a veto for a request that is not accepted', false, () => setDoc(V(a, 'm3'), neu('u1', 'a')));
  await t('CHEAT: propose a veto as the other side', false, () => setDoc(V(a), neu('u1', 'b')));
  await t('CHEAT: propose a veto that is already running', false, () => setDoc(V(a), neu('u1', 'a', { ok: true })));
  await t('team A proposes the veto', true, () => setDoc(V(a), neu('u1', 'a')));
  await t('CHEAT: ban before the other side agreed', false, () => updateDoc(V(a), { acts: ['Sandstone'], la: TS() }));
  await t('CHEAT: team A agrees with its own proposal', false, () => updateDoc(V(a), { ok: true, t0: TS(), la: TS() }));
  await t('team A withdraws its proposal', true, () => deleteDoc(V(a)));
  await t('a manager of team B proposes the veto', true, () => setDoc(V(bm), neu('m2', 'b')));
  await t('CHEAT: start with a made-up time', false, () => updateDoc(V(a), { ok: true, t0: Timestamp.fromMillis(1e12), la: Timestamp.fromMillis(1e12) }));
  await t('a manager of team A starts it', true, () => updateDoc(V(am), { ok: true, t0: TS(), la: TS() }));
  await t('CHEAT: team B moves first', false, () => updateDoc(V(b), { acts: ['Sandstone'], la: TS() }));
  await t('CHEAT: a move that does not restart the clock', false, () => updateDoc(V(a), { acts: ['Sandstone'] }));
  await t('team A bans Sandstone', true, () => updateDoc(V(a), { acts: ['Sandstone'], la: TS() }));
  await t('CHEAT: team A bans twice in a row', false, () => updateDoc(V(a), { acts: ['Sandstone', 'Rust'], la: TS() }));
  await t('CHEAT: team B rewrites the first ban', false, () => updateDoc(V(b), { acts: ['Province', 'Sandstone'], la: TS() }));
  await t('CHEAT: team B bans the banned map', false, () => updateDoc(V(b), { acts: ['Sandstone', 'Sandstone'], la: TS() }));
  await t('CHEAT: team B bans a map outside the pool', false, () => updateDoc(V(b), { acts: ['Sandstone', 'Zone 9'], la: TS() }));
  await t('CHEAT: automatic ban before 60 seconds', false, async () => { const v = await saved(E, 'vetos/m1'), m = autoMap(v); return updateDoc(V(a), { acts: v.acts.concat([m]), au: [m], la: TS() }); });
  await t('a manager of team B bans Province', true, () => updateDoc(V(bm), { acts: ['Sandstone', 'Province'], la: TS() }));
  const late = async (id) => { const v = await saved(E, 'vetos/' + (id || 'm1')); v.la = Timestamp.fromMillis(Date.now() - 61500); await seed(E, 'vetos/' + (id || 'm1'), v); return v; };
  await t('CHEAT: after 60 seconds team B picks the map to ban', false, async () => { const v = await late(), m = autoMap(v), o = v.pool.find((q) => !v.acts.includes(q) && q !== m); return updateDoc(V(b), { acts: v.acts.concat([o]), au: [o], la: TS() }); });
  await t('CHEAT: after 60 seconds an outsider writes the automatic ban', false, async () => { const v = await late(), m = autoMap(v); return updateDoc(V(x), { acts: v.acts.concat([m]), au: [m], la: TS() }); });
  await t('after 60 seconds team B writes the automatic ban of team A', true, async () => { const v = await late(), m = autoMap(v); return updateDoc(V(b), { acts: v.acts.concat([m]), au: [m], la: TS() }); });
  await t('team A deletes the running veto alone', false, () => deleteDoc(V(a)));
  await t('team A asks to start over', true, () => updateDoc(V(a), { rs: 'a' }));
  await t('CHEAT: team A agrees with itself', false, () => deleteDoc(V(a)));
  await t('CHEAT: team A asks in the name of team B', false, async () => { await updateDoc(V(b), { rs: '' }); return updateDoc(V(a), { rs: 'b' }); });
  await t('the veto goes on after the request was declined', true, async () => { const v = await saved(E, 'vetos/m1'); const side = v.acts.length % 2 ? b : a; const m = v.pool.find((q) => !v.acts.includes(q)); return updateDoc(V(side), { acts: v.acts.concat([m]), la: TS() }); });
  await t('team B agrees to start over', true, async () => { await updateDoc(V(a), { rs: 'a' }); return deleteDoc(V(b)); });
  // the automatic map is the same in the rules and on the site, for every turn and many start times
  await t('automatic bans to the end, 12 start times', true, async () => {
    for (let i = 0; i < 12; i++) {
      const p = pool.concat(['Sakura', 'Zone 9']).slice(0, 5 + (i % 5));
      let v = Object.assign(neu('u1', 'a', { pool: p, fmt: i % 2 ? 3 : 1 }), { ok: true, t0: Timestamp.fromMillis(Date.now() - 7e5 - i * 98765432), la: Timestamp.fromMillis(Date.now() - 70000) });
      await seed(E, 'vetos/m2', v);
      while (v.acts.length < p.length - 1) {
        const m = autoMap(v);
        await updateDoc(V(i % 2 ? a : b, 'm2'), { acts: v.acts.concat([m]), au: v.au.concat([m]), la: TS() });
        v = await late('m2');
      }
      if (v.acts.length !== p.length - 1) throw new Error('stopped early');
    }
  });
  await t('CHEAT: an automatic ban after the veto is finished', false, async () => { const v = await late('m2'), m = autoMap(v); return updateDoc(V(a, 'm2'), { acts: v.acts.concat([m]), au: v.au.concat([m]), la: TS() }); });
  // vetos started before this version have no clock and no agreement
  const old = { a: 'u1', b: 'u2', ta: 'AAA', tb: 'BBB', fmt: 1, pool, acts: ['Sandstone'], at: Date.now(), by: 'u1' };
  await seed(E, 'vetos/m2', old);
  await t('old veto: team B bans', true, () => updateDoc(V(b, 'm2'), { acts: ['Sandstone', 'Rust'] }));
  await t('old veto: team A deletes it alone', false, () => deleteDoc(V(a, 'm2')));
  await t('old veto: both agree to start over', true, async () => { await updateDoc(V(a, 'm2'), { rs: 'a' }); return deleteDoc(V(b, 'm2')); });
  await E.cleanup();
}

// ---------- 5. live matches, team board, player of the week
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

// ---------- 6. tournaments with check-in, scrim night, predictions, phone notifications
async function pack(rules) {
  lines.push('PACK');
  const E = await env(rules), now = Date.now(), M = 6e4;
  const OWNER = { email: OWNER_MAIL, email_verified: true };
  const a = E.authenticatedContext('u1', U1).firestore(), b = E.authenticatedContext('u2', U2).firestore(), c = E.authenticatedContext('u3', U3).firestore();
  const g = E.unauthenticatedContext().firestore(), o = E.authenticatedContext('own', OWNER).firestore();
  await seed(E, 'teams/t1', { ownerId: 'u1', name: 'Alpha', tag: 'AAA' }); await seed(E, 'teams/t2', { ownerId: 'u2', name: 'Bravo', tag: 'BBB' });
  await seed(E, 'roles/t1', { uids: ['u3'] });
  // tournaments: later (a day away), soon (check-in open), running
  await seed(E, 'tournaments/later', { name: 'Later', at: now + 864e5, ci: 60 }); await seed(E, 'tournaments/soon', { name: 'Soon', at: now + 20 * M, ci: 60 });
  await seed(E, 'tournaments/noci', { name: 'NoCheckIn', at: now + 20 * M }); await seed(E, 'tournaments/run', { name: 'Run', at: now - 5 * M, ci: 60, rounds: { 0: [{ a: null, b: null, w: null }] } });
  const en = (tid, team, uid) => ({ tid, teamId: team, teamName: 'Alpha', tag: 'AAA', ownerId: uid, at: now });
  await t('tournament: the owner enters the team', true, () => setDoc(doc(a, 'tentries/later_t1'), en('later', 't1', 'u1')));
  await t('tournament: entering twice under another id', false, () => setDoc(doc(a, 'tentries/x1'), en('later', 't1', 'u1')));
  await t('tournament: entering another team', false, () => setDoc(doc(b, 'tentries/later_t1x'), en('later', 't1x', 'u2')));
  await t('tournament: entering after the draw', false, () => setDoc(doc(a, 'tentries/run_t1'), en('run', 't1', 'u1')));
  await t('tournament: a player draws the bracket', false, () => updateDoc(doc(a, 'tournaments/soon'), { rounds: {} }));
  await seed(E, 'tentries/soon_t1', en('soon', 't1', 'u1')); await seed(E, 'tentries/soon_t2', en('soon', 't2', 'u2')); await seed(E, 'tentries/noci_t1', en('noci', 't1', 'u1')); await seed(E, 'tentries/run_t2', en('run', 't2', 'u2'));
  await t('check-in: a manager checks in', true, () => updateDoc(doc(c, 'tentries/soon_t1'), { ci: now }));
  await t('check-in: for another team', false, () => updateDoc(doc(c, 'tentries/soon_t2'), { ci: now }));
  await t('check-in: too early', false, () => updateDoc(doc(a, 'tentries/later_t1'), { ci: now }));
  await t('check-in: after the start', false, () => updateDoc(doc(b, 'tentries/run_t2'), { ci: now }));
  await t('check-in: a tournament without check-in', false, () => updateDoc(doc(a, 'tentries/noci_t1'), { ci: now }));
  await t('check-in: changing the team name with it', false, () => updateDoc(doc(a, 'tentries/soon_t1'), { ci: now, teamName: 'X' }));
  await t('check-in: an admin for a team', true, () => updateDoc(doc(o, 'tentries/later_t1'), { ci: now }));
  await t('leaving before the draw', true, () => deleteDoc(doc(a, 'tentries/later_t1')));
  await t('leaving after the draw', false, () => deleteDoc(doc(b, 'tentries/run_t2')));
  // results of tournament matches
  for (const id of ['tm1', 'tm2', 'tm3']) await seed(E, 'matches/' + id, { fromUid: 'u1', toUid: 'u2', mF: ['u3'], mT: [], status: 'accepted', tid: 'run' });
  await seed(E, 'matches/plain', { fromUid: 'u1', toUid: 'u2', status: 'accepted' });
  const res = (side, by, x) => ({ tid: 'run', w: 'a', score: '2-1', by, side, at: serverTimestamp(), vote: '', ...x });
  await t('result: a side reports it', true, () => setDoc(doc(a, 'tres/tm1'), res('a', 'u1', {})));
  await t('result: with a screenshot, by a manager', true, () => setDoc(doc(c, 'tres/tm2'), res('a', 'u3', { ss: 'data:image/jpeg;base64,xx' })));
  await t('result: reported as the other side', false, () => setDoc(doc(a, 'tres/tm3'), res('b', 'u1', {})));
  await t('result: already confirmed by the reporter', false, () => setDoc(doc(a, 'tres/tm3'), res('a', 'u1', { vote: 'ok' })));
  await t('result: a scrim that is not a tournament match', false, () => setDoc(doc(a, 'tres/plain'), res('a', 'u1', {})));
  await t('result: a wrong score text', false, () => setDoc(doc(a, 'tres/tm3'), res('a', 'u1', { score: 'two' })));
  await t('result: the reporter confirms it', false, () => updateDoc(doc(a, 'tres/tm1'), { vote: 'ok' }));
  await t('result: the other side confirms it', true, () => updateDoc(doc(b, 'tres/tm1'), { vote: 'ok' }));
  await t('result: changing the vote afterwards', false, () => updateDoc(doc(b, 'tres/tm1'), { vote: 'no' }));
  await t('result: the other side changes the winner', false, () => updateDoc(doc(b, 'tres/tm2'), { w: 'b' }));
  await t('result: taking back a report nobody answered', true, () => deleteDoc(doc(c, 'tres/tm2')));
  await t('result: taking back a confirmed one', false, () => deleteDoc(doc(a, 'tres/tm1')));
  await t('result: a side reads it', true, () => getDoc(doc(b, 'tres/tm1')));
  await t('result: a stranger reads it', false, () => getDoc(doc(E.authenticatedContext('u9', U3).firestore(), 'tres/tm1')));
  // scrim night
  await seed(E, 'nights/n1', { at: now + 864e5, status: 'open' }); await seed(E, 'nights/n2', { at: now, status: 'live' });
  const nj = (nid, team, uid) => ({ nid, teamId: team, tag: 'AAA', teamName: 'Alpha', uid, at: now });
  await t('night: the owner joins', true, () => setDoc(doc(a, 'nightjoins/n1_t1'), nj('n1', 't1', 'u1')));
  await t('night: joining twice under another id', false, () => setDoc(doc(a, 'nightjoins/zz'), nj('n1', 't1', 'u1')));
  await t('night: joining with another team', false, () => setDoc(doc(a, 'nightjoins/n1_t2'), nj('n1', 't2', 'u1')));
  await t('night: joining when it runs', false, () => setDoc(doc(a, 'nightjoins/n2_t1'), nj('n2', 't1', 'u1')));
  await t('night: an outsider takes a team out', false, () => deleteDoc(doc(b, 'nightjoins/n1_t1')));
  await t('night: a manager takes the team out', true, () => deleteDoc(doc(c, 'nightjoins/n1_t1')));
  await t('night: a player makes one', false, () => setDoc(doc(a, 'nights/n3'), { at: now, status: 'open' }));
  await t('night: an admin makes one', true, () => setDoc(doc(o, 'nights/n3'), { at: now, status: 'open' }));
  // predictions
  await seed(E, 'live/plain', { ta: 'AAA', tb: 'BBB', map: '', at: now, by: 'u1' }); await seed(E, 'live/tm1', { ta: 'AAA', tb: 'BBB', map: '', at: now - 11 * M, by: 'u1' });
  const z = E.authenticatedContext('u9', U3).firestore(), pk = (mid, uid, x) => ({ mid, uid, p: 'a', ta: 'AAA', tb: 'BBB', at: serverTimestamp(), ...x });
  await t('prediction: in the first 10 minutes', true, () => setDoc(doc(z, 'picks/plain_u9'), pk('plain', 'u9', {})));
  await t('prediction: changing it', false, () => setDoc(doc(z, 'picks/plain_u9'), pk('plain', 'u9', { p: 'b' })));
  await t('prediction: a second one under another id', false, () => setDoc(doc(z, 'picks/plain_u9x'), pk('plain', 'u9', {})));
  await t('prediction: after 10 minutes', false, () => setDoc(doc(z, 'picks/tm1_u9'), pk('tm1', 'u9', {})));
  await t('prediction: on your own match', false, () => setDoc(doc(a, 'picks/plain_u1'), pk('plain', 'u1', {})));
  await t('prediction: on a match that is not live', false, () => setDoc(doc(z, 'picks/tm2_u9'), pk('tm2', 'u9', {})));
  await t('prediction: reading somebody else\'s', false, () => getDoc(doc(b, 'picks/plain_u9')));
  await t('prediction: writing your own hits', false, () => setDoc(doc(z, 'pstats/u9'), { n: 1, ok: 1 }));
  await t('prediction: everyone reads the hits', true, () => getDoc(doc(g, 'pstats/u9')));
  // phone notifications
  const pu = (uid, x) => ({ uid, ep: 'https://fcm.googleapis.com/fcm/send/abc', k: 'BK', a: 'AU', l: 'tr', t: now, ...x });
  await t('push: a device is added', true, () => setDoc(doc(a, 'push/d1'), pu('u1', {})));
  await t('push: for somebody else', false, () => setDoc(doc(a, 'push/d2'), pu('u2', {})));
  await t('push: an address that is not https', false, () => setDoc(doc(a, 'push/d2'), pu('u1', { ep: 'http://x' })));
  await t('push: the next person on the same phone takes it over', true, () => setDoc(doc(b, 'push/d1'), pu('u2', {})));
  await t('push: taking over with another address', false, () => setDoc(doc(a, 'push/d1'), pu('u1', { ep: 'https://other.example/1' })));
  await t('push: reading another person\'s device', false, () => getDoc(doc(a, 'push/d1')));
  await t('push: an admin reads it', false, () => getDoc(doc(o, 'push/d1')));
  await t('push: switched off', true, () => deleteDoc(doc(b, 'push/d1')));
  await t('public key: everyone reads', true, () => getDoc(doc(g, 'pub/push')));
  await t('public key: a player changes it', false, () => setDoc(doc(a, 'pub/push'), { key: 'x' }));
  await t('server-only data stays closed, also for admins', false, () => getDoc(doc(o, 'srv/push')));
  await t('the probe is readable', true, () => getDoc(doc(g, 'packv1/probe')));
  // deleting an account
  await t('delete account: for myself', true, () => setDoc(doc(a, 'delreq/u1'), { at: serverTimestamp() }));
  await t('delete account: for somebody else', false, () => setDoc(doc(a, 'delreq/u2'), { at: serverTimestamp() }));
  await t('delete account: an admin asks for somebody', false, () => setDoc(doc(o, 'delreq/u2'), { at: serverTimestamp() }));
  await t('delete account: with an old date', false, () => setDoc(doc(b, 'delreq/u2'), { at: Timestamp.fromMillis(now - 5 * 864e5) }));
  await t('delete account: moving the date', false, () => setDoc(doc(a, 'delreq/u1'), { at: serverTimestamp() }));
  await t('delete account: extra fields', false, () => setDoc(doc(b, 'delreq/u2'), { at: serverTimestamp(), done: 1 }));
  await t('delete account: signed out', false, () => setDoc(doc(g, 'delreq/u2'), { at: serverTimestamp() }));
  await t('delete account: others cannot see it', false, () => getDoc(doc(b, 'delreq/u1')));
  await t('delete account: I see it', true, () => getDoc(doc(a, 'delreq/u1')));
  await t('delete account: others cannot take it back', false, () => deleteDoc(doc(b, 'delreq/u1')));
  await t('delete account: I take it back', true, () => deleteDoc(doc(a, 'delreq/u1')));
  // blocking: u1 blocks u2
  const ask = (from, to, tag) => ({ fromUid: from, toUid: to, from: { nick: 'x', tag }, to: { nick: 'y', tag: 'ZZZ' }, status: 'pending', agreeFrom: false, agreeTo: false, createdAt: now }), hi = (from, to) => ({ toUid: to, text: 'hello', createdAt: now, read: false, from });
  const jr = (uid) => ({ teamId: 't1', teamName: 'Alpha', tag: 'AAA', ownerUid: 'u1', uid, nick: 'x', gameId: '1', role: '', note: '', status: 'pending', createdAt: now });
  await t('block: a request before it', true, () => setDoc(doc(b, 'matches/bk1'), ask('u2', 'u1', 'BBB')));
  await t('block: I make my list', true, () => setDoc(doc(a, 'blocks/u1'), { u: ['u2'], at: now }));
  await t('block: a list for somebody else', false, () => setDoc(doc(a, 'blocks/u2'), { u: ['u3'], at: now }));
  await t('block: myself', false, () => setDoc(doc(c, 'blocks/u3'), { u: ['u3'], at: now }));
  await t('block: the blocked person reads the list', false, () => getDoc(doc(b, 'blocks/u1')));
  await t('block: the blocked person sends a request', false, () => setDoc(doc(b, 'matches/bk2'), ask('u2', 'u1', 'BBB')));
  await t('block: the blocked person writes into my inbox', false, () => setDoc(doc(b, 'notifs/bk2'), hi('u2', 'u1')));
  await t('block: the blocked person wants to join my team', false, () => setDoc(doc(b, 'joinreqs/bk2'), jr('u2')));
  await t('block: others still can', true, async () => { await setDoc(doc(c, 'matches/bk3'), ask('u3', 'u1', 'CCC')); await setDoc(doc(c, 'notifs/bk3'), hi('u3', 'u1')); await setDoc(doc(c, 'joinreqs/bk3'), jr('u3')); });
  await t('block: I can still write to the person', true, () => setDoc(doc(a, 'matches/bk4'), ask('u1', 'u2', 'AAA')));
  await t('block: I turn the old request down', true, () => updateDoc(doc(a, 'matches/bk1'), { status: 'rejected' }));
  await t('block: taken back', true, () => deleteDoc(doc(a, 'blocks/u1')));
  await t('block: then requests work again', true, () => setDoc(doc(b, 'matches/bk5'), ask('u2', 'u1', 'BBB')));
  // accounts and tickets
  await seed(E, 'users/u1', { name: 'Real Name' }); await seed(E, 'tickets/tk1', { uid: 'u1', nick: 'A', subject: 's', status: 'open' });
  await t('account names: my own', true, () => getDoc(doc(a, 'users/u1')));
  await t('account names: somebody else\'s', false, () => getDoc(doc(b, 'users/u1')));
  await t('account names: the whole list', false, () => getDocs(collection(b, 'users')));
  await t('account names: an admin searches', true, () => getDocs(collection(o, 'users')));
  await t('account names: I change mine', true, () => setDoc(doc(a, 'users/u1'), { name: 'New', skin: 'nova' }));
  await t('ticket: I write in it', true, () => updateDoc(doc(a, 'tickets/tk1'), { lastBy: 'user', lastAt: now }));
  await t('ticket: handed to another person', false, () => updateDoc(doc(a, 'tickets/tk1'), { uid: 'u2' }));
  await t('ticket: an admin answers', true, () => updateDoc(doc(o, 'tickets/tk1'), { lastBy: 'admin', lastAt: now }));
  await t('ticket: a stranger', false, () => updateDoc(doc(b, 'tickets/tk1'), { lastBy: 'user' }));
  await E.cleanup();
}

const variants = (globalThis.process.env.SF_ONLY || '').split(',').filter(Boolean);
const want = (k) => !variants.length || variants.includes(k);
if (want('probe')) await probe();
if (want('wallet')) await wallet('WALLET (firestore.rules in the repo)', REPO);
if (want('room')) await room(REPO);
if (want('veto')) await veto(REPO);
if (want('v6')) await v6(REPO);
if (want('pack')) await pack(REPO);
console.log('\n===== SF RULES TEST =====\n' + lines.join('\n') + '\n===== ' + (wrong ? wrong + ' UNEXPECTED RESULT(S)' : 'ALL AS EXPECTED') + ' =====\n');
