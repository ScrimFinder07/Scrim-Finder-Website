// Evenings that run by themselves: scrim night, tournaments (check-in, bracket, match rooms, results) and predictions.
// The site lets teams join, check in and report; this part decides, and it is the only one that draws pairs and moves winners on.
const MIN = 6e4, HOUR = 36e5, DAY = 864e5;
const PICK_COINS = 20, PICK_MAX = 5;           // coins for a right prediction, and how many a person can earn in a day
const SILENT_MS = 20 * MIN;                    // a reported result nobody answers counts after this time

const cut = (s, n) => String(s == null ? "" : s).replace(/[*_~`|\\@]/g, "").replace(/\s+/g, " ").trim().slice(0, n);
const label = t => "[" + cut(t && t.tag, 5) + "] " + cut(t && t.name, 40);
const ist = (ts, o) => new Date(ts).toLocaleString("en-GB", { timeZone: "Europe/Istanbul", ...o });
const whenTx = ts => ist(ts, { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }) + " (Istanbul)";
// Discord shows this in every reader's own time zone
const dts = ts => "<t:" + Math.floor(ts / 1000) + ":F>";

/* ---------- pure parts (tested on their own) ---------- */
// Pairs for one round: neighbours in strength, nobody twice, never the same owner on both sides. rested: teams that already sat out.
export function pairUp(list, met, rested) {
  const key = (a, b) => [a.id, b.id].sort().join("|"); let best = null, steps = 0;
  const go = (left, out, byes, cost) => {
    if (++steps > 20000 || (best && cost >= best.cost)) return;
    if (!left.length) { best = { pairs: out, byes, cost }; return; }
    const a = left[0], rest = left.slice(1);
    rest.forEach((b, i) => { if (!met.has(key(a, b)) && a.owner !== b.owner) go(rest.filter(x => x !== b), [...out, [a, b]], byes, cost + i); });
    go(rest, out, [...byes, a], cost + 100 + (rested.has(a.id) ? 60 : 0) + (left.length ? rest.length : 0));
  };
  go(list, [], [], 0);
  return best || { pairs: [], byes: list };
}
// Places in the first round for n = 2, 4, 8, ... so that the strongest meet last: 1-8, 4-5, 2-7, 3-6
export function seedOrder(n) { let o = [1]; while (o.length < n) { const m = o.length * 2 + 1; o = o.flatMap(x => [x, m - x]); } return o; }
export function buildBracket(teams, third) {
  let n = 2; while (n < teams.length) n *= 2;
  const o = seedOrder(n), slot = o.map(p => teams[p - 1] || null), R = {}; let r = 0, c = n / 2;
  R[0] = Array.from({ length: c }, (_, i) => ({ a: slot[2 * i], b: slot[2 * i + 1], w: null }));
  while (c > 1) { c /= 2; R[++r] = Array.from({ length: c }, () => ({ a: null, b: null, w: null })); }
  for (const m of R[0]) if (!m.b) { m.w = "a"; m.bye = true; }
  return moveOn({ rounds: R, tp: third && r > 0 && teams.length > 3 ? { a: null, b: null, w: null } : null });
}
// Fills the next places from the winners (and the third-place match from the losers of the semi-finals)
export function moveOn(t) {
  const R = t.rounds, last = Object.keys(R).length - 1;
  for (let r = 0; r < last; r++) R[r].forEach((m, i) => { const s = i % 2 ? "b" : "a", nx = R[r + 1][i >> 1]; if (m.w && !nx[s]) nx[s] = m.w === "a" ? m.a : m.b; });
  if (t.tp && last > 0) R[last - 1].forEach((m, i) => { const s = i ? "b" : "a"; if (m.w && !m.bye && !t.tp[s]) t.tp[s] = m.w === "a" ? m.b : m.a; });
  return t;
}
export const roundName = (r, total) => r === "tp" ? "Third place" : ["Final", "Semi-finals", "Quarter-finals"][total - 1 - r] || "Round " + (r + 1);

/* ---------- what an evening needs from the database ----------
   The bot looks every five minutes, and a weekly night is always planned: the teams are read once, when something really happens. */
function world(db) {
  const T = {}, M = {}; let p = null;
  const load = () => p = p || (async () => {
    for (const d of (await db.collection("teams").get()).docs) T[d.id] = { ...d.data(), id: d.id };
    for (const d of (await db.collection("roles").get()).docs) M[d.id] = (d.data().uids || []).filter(Boolean).slice(0, 5);
  })();
  return { T, load, people: id => [...new Set([(T[id] || {}).ownerId, ...(M[id] || [])].filter(Boolean))], managers: id => M[id] || [] };
}
async function openRoom({ db, now }, W, id, A, B, extra) {
  const a = W.T[A.id], b = W.T[B.id];
  const card = async t => { const l = (await db.doc("lfs/" + t.ownerId).get()).data() || {}; return { nick: cut(l.nick || t.ownerNick || t.name, 30), gameId: cut(l.gameId, 30), tag: cut(t.tag, 5), teamName: cut(t.name, 40), times: [] }; };
  await db.doc("matches/" + id).set({ fromUid: a.ownerId, toUid: b.ownerId, from: await card(a), to: await card(b), status: "accepted", agreeFrom: true, agreeTo: true,
    createdAt: now, acAt: now, when: now, mF: W.managers(a.id), mT: W.managers(b.id), ...extra });
  await db.doc("live/" + id).set({ ta: cut(a.tag, 8), tb: cut(b.tag, 8), map: "", at: now, by: "bot", t: cut(extra.tn || "Scrim Night", 60) });
}
const pings = async (x, uids) => { const l = []; for (const u of uids) { const i = await x.discordId(u); if (i) l.push(i); } return [...new Set(l)]; };

/* ---------- scrim night ---------- */
async function nights(x, W, docs) {
  const { db, now, SITE, announce, claim, inbox } = x; let busy = false;
  for (const d of docs) {
    const n = { id: d.id, ...d.data() }, rounds = Math.min(3, Math.max(1, +n.rounds || 1)), gap = Math.min(120, Math.max(30, +n.gap || 60)) * MIN;
    const left = n.at - now, link = SITE + "#night";
    const joined = async () => { await W.load(); return (await db.collection("nightjoins").where("nid", "==", d.id).get()).docs.map(j => j.data()); };
    if (left > 0) {
      if (left <= 2 * DAY && left > 40 * MIN) await announce("night_open_" + d.id, "**Scrim Night**: " + dts(n.at) + "\nOne evening, " + rounds + (rounds > 1 ? " rounds" : " round") + ". Join with one press, the site finds the opponents.\nHer takım tek tuşla katılır, rakipleri site eşleştirir.\n" + link,
        x.card({ label: "SCRIM NIGHT", ghost: "NIGHT", title: "Scrim Night", second: "Scrim Gecesi", day: whenTx(n.at) }), { ch: "ann" });
      if (left <= 35 * MIN) {
        const m = Math.max(1, Math.round(left / MIN)); busy = left <= 5 * MIN;
        if (!x.known("night_soon_" + d.id) || !x.known("night_rem_" + d.id)) {
          const joins = await joined();
          await announce("night_soon_" + d.id, "**Scrim Night starts in about " + m + " minutes.** " + joins.length + (joins.length === 1 ? " team" : " teams") + " joined so far. Last chance to join: " + link, null, { ch: "scrim" });
          if (await claim("night_rem_" + d.id)) for (const j of joins) for (const u of W.people(j.teamId)) await inbox(u, "Scrim night starts in about " + m + " minutes.");
        }
      }
      continue;
    }
    if (now >= n.at + rounds * gap) {
      await d.ref.update({ status: "done" });
      if (n.weekly) { let at = n.at; while (at < now + HOUR) at += 7 * DAY; await db.doc("nights/n" + ist(at, { year: "numeric", month: "2-digit", day: "2-digit" }).split("/").reverse().join("")).set({ at, rounds, gap: gap / MIN, weekly: true, status: "open", created: now, by: "bot" }); }
      continue;
    }
    busy = true;
    const k = Math.min(rounds, Math.floor((now - n.at) / gap) + 1); if (k <= (+n.r || 0)) continue;
    const joins = await joined();
    const seen = new Set(), list = joins.map(j => W.T[j.teamId]).filter(t => t && t.verified && t.ownerId && !seen.has(t.id) && seen.add(t.id))
      .sort((a, b) => (+b.points || 0) - (+a.points || 0)).map(t => ({ id: t.id, tag: cut(t.tag, 5), name: cut(t.name, 40), owner: t.ownerId }));
    const pairs = n.pairs || [], met = new Set(pairs.map(p => [p.a.id, p.b.id].sort().join("|"))), rested = new Set(n.byes || []), g = pairUp(list, met, rested);
    if (!g.pairs.length) {
      await d.ref.update(k === 1 ? { status: "done", r: 1, few: true } : { r: k });
      if (k === 1) for (const t of list) for (const u of W.people(t.id)) await inbox(u, "Scrim night: not enough teams joined this time.");
      if (k === 1 && n.weekly) await db.doc("nights/" + d.id + "w").set({ at: n.at + 7 * DAY, rounds, gap: gap / MIN, weekly: true, status: "open", created: now, by: "bot" });
      continue;
    }
    const no = t => ({ id: t.id, tag: t.tag, name: t.name }), add = g.pairs.map(([a, b], i) => ({ r: k, a: no(a), b: no(b), mid: d.id + "-r" + k + "-" + i }));
    await d.ref.update({ status: "live", r: k, pairs: [...pairs, ...add], byes: [...rested, ...g.byes.map(t => t.id)] });
    const lines = [], ids = [];
    for (const p of add) {
      await openRoom(x, W, p.mid, p.a, p.b, { nid: d.id, tn: "Scrim Night" });
      for (const u of W.people(p.a.id)) await inbox(u, "Scrim night: your opponent is " + label(p.b) + ". The match room is open.");
      for (const u of W.people(p.b.id)) await inbox(u, "Scrim night: your opponent is " + label(p.a) + ". The match room is open.");
      const pi = await pings(x, [W.T[p.a.id].ownerId, W.T[p.b.id].ownerId]); ids.push(...pi);
      lines.push(label(p.a) + " vs " + label(p.b) + (pi.length ? " " + pi.map(i => "<@" + i + ">").join(" ") : ""));
    }
    for (const t of g.byes) for (const u of W.people(t.id)) await inbox(u, "Scrim night: there is no opponent for your team in this round.");
    await announce("night_" + d.id + "_r" + k, "**Scrim Night, round " + k + " of " + rounds + "**\n" + lines.join("\n") + "\nOpen your match room: " + SITE + "#my-scrims", null, { ch: "scrim", users: ids });
  }
  return busy;
}

/* ---------- tournaments (v: 2) ---------- */
async function tournaments(x, W, docs) {
  const { db, now, SITE, announce, claim, inbox } = x; let busy = false;
  const link = SITE + "#tournaments";
  for (const d of docs) {
    const t = { id: d.id, ...d.data() }, name = cut(t.name, 60);
    const left = t.at - now, ci = Math.max(0, +t.ci || 0) * MIN, started = t.rounds && Object.keys(t.rounds).length > 0;
    const tell = async (id, text) => { for (const u of W.people(id)) await inbox(u, name + ": " + text); };
    if (!started) {
      const entries = async () => { await W.load(); return (await db.collection("tentries").where("tid", "==", d.id).get()).docs.map(e => e.data()); };
      if (left > 0) {
        if (left > ci + 10 * MIN) await announce("tour_open_" + d.id, "**" + name + "**: registration is open / kayıtlar açıldı\n" + dts(t.at) + ", up to " + (+t.max || 16) + " teams, best of " + (+t.bo || 1) + (+t.bof && +t.bof !== +t.bo ? ", final best of " + t.bof : "") + (t.prize ? "\nPrize / Ödül: " + cut(t.prize, 120) : "") + (ci ? "\nCheck-in opens " + ci / MIN + " minutes before the start." : "") + "\n" + link,
          x.card({ label: "TOURNAMENT", ghost: "CUP", title: name, second: "Registration is open", l2: "en", day: whenTx(t.at) }), { ch: "ann" });
        if (ci && left <= ci) {
          const m = Math.max(1, Math.round(left / MIN)); busy = busy || left <= 6 * MIN;
          await announce("tour_ci_" + d.id, "**" + name + "**: check-in is open for " + m + " minutes / check-in açıldı\nA team that does not check in loses its place. Check-in yapmayan takım yerini kaybeder.\n" + link, null, { ch: "ann" });
          if (await claim("tour_cim_" + d.id)) for (const e of await entries()) await tell(e.teamId, "check-in is open. Check in within " + m + " minutes or your team loses its place.");
        }
        continue;
      }
      if (t.status === "hold") continue;
      busy = true;
      const en = await entries(), seen = new Set(), here = en.filter(e => W.T[e.teamId] && W.T[e.teamId].ownerId && (!ci || +e.ci) && !seen.has(e.teamId) && seen.add(e.teamId)).slice(0, +t.max || 16);
      for (const e of en) if (!seen.has(e.teamId) && ci && !+e.ci) await tell(e.teamId, "your team did not check in and lost its place.");
      if (here.length < 2) {
        await d.ref.update({ status: "cancelled" }); for (const e of here) await tell(e.teamId, "the tournament was cancelled, fewer than 2 teams checked in.");
        await announce("tour_few_" + d.id, "**" + name + "** was cancelled: fewer than 2 teams checked in.", null, { ch: "scrim" }); continue;
      }
      const teams = here.map(e => ({ id: e.teamId, tag: cut(W.T[e.teamId].tag, 5), name: cut(W.T[e.teamId].name, 40) }));
      if (t.seed === "random") for (let i = teams.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [teams[i], teams[j]] = [teams[j], teams[i]]; }
      else teams.sort((a, b) => (+W.T[b.id].points || 0) - (+W.T[a.id].points || 0));
      const b = buildBracket(teams, !!t.third);
      await d.ref.update({ rounds: b.rounds, tp: b.tp, status: "live", n: teams.length });
      Object.assign(t, b, { status: "live" });
      await announce("tour_go_" + d.id, "**" + name + " has started** with " + teams.length + " teams.\n" + b.rounds[0].filter(m => m.a && m.b).map(m => label(m.a) + " vs " + label(m.b)).join("\n") + "\nBracket: " + link, null, { ch: "ann" });
    }
    busy = true; await W.load();
    // 1. results: agreed, or nobody answered; a dispute waits for an admin
    const snap = await d.ref.get(), cur = { id: d.id, ...snap.data() }; if (cur.status !== "live" || !cur.rounds) continue;
    const rooms = {}, res = {}, total = Object.keys(cur.rounds).length, all = [];
    for (const m of (await db.collection("matches").where("tid", "==", d.id).get()).docs) rooms[m.id] = m;
    for (const r of (await db.collection("tres").where("tid", "==", d.id).get()).docs) res[r.id] = r.data();
    for (const k of Object.keys(cur.rounds).sort((a, b) => a - b)) cur.rounds[k].forEach((m, i) => all.push([m, +k, i])); if (cur.tp) all.push([cur.tp, "tp", 0]);
    const before = JSON.stringify([cur.rounds, cur.tp || null]), said = [], disputes = [];
    for (const [m, r] of all) {
      const s = m.mid && res[m.mid]; if (!m.a || !m.b || m.w || !s) continue;
      const at = s.at && s.at.toMillis ? s.at.toMillis() : +s.at || 0;
      if (s.vote === "ok" || (s.vote === "" && at < now - SILENT_MS)) { m.w = s.w; m.score = cut(s.score, 9); delete m.dp; }
      else if (s.vote === "no" && !m.dp) { m.dp = 1; disputes.push([m, r]); }
    }
    moveOn(cur);
    for (const [m, r, i] of all) {
      if (m.w && !m.said && !m.bye) { m.said = 1; said.push([m, r]); }
      if (m.a && m.b && !m.w && !m.mid) m.mid = d.id + "-" + r + "-" + i + (m.k ? "-" + m.k : "");
    }
    const F = cur.rounds[total - 1][0], over = !!F.w && (!cur.tp || !!cur.tp.w || !(cur.tp.a && cur.tp.b)), win = F.w ? (F.w === "a" ? F.a : F.b) : null, patch = {};
    if (JSON.stringify([cur.rounds, cur.tp || null]) !== before) { patch.rounds = cur.rounds; patch.tp = cur.tp || null; }
    if (over) { patch.status = "done"; patch.champion = win.name; patch.championId = win.id; }
    if (Object.keys(patch).length) try { await d.ref.update(patch, { lastUpdateTime: snap.updateTime }); } catch { continue; }   // an admin changed it in this moment: look again next time
    // 2. rooms: open the new ones, close the decided ones
    const lines = [], ids = [], open = new Set();
    for (const [m, r] of all) {
      if (!m.mid || !m.a || !m.b || m.w) continue; open.add(m.mid); if (rooms[m.mid]) continue;
      const bo = r === total - 1 ? +cur.bof || +cur.bo || 1 : +cur.bo || 1, nm = roundName(r, total);
      if (!W.T[m.a.id] || !W.T[m.b.id]) continue;
      await openRoom(x, W, m.mid, m.a, m.b, { tid: d.id, tn: name, rn: nm, bo });
      await tell(m.a.id, "your match against " + label(m.b) + " is ready. The match room is open."); await tell(m.b.id, "your match against " + label(m.a) + " is ready. The match room is open.");
      const pi = await pings(x, [W.T[m.a.id].ownerId, W.T[m.b.id].ownerId]); ids.push(...pi);
      lines.push(nm + ": " + label(m.a) + " vs " + label(m.b) + (pi.length ? " " + pi.map(i => "<@" + i + ">").join(" ") : ""));
    }
    for (const id of Object.keys(rooms)) if (!open.has(id) && rooms[id].data().status !== "closed") { await rooms[id].ref.update({ status: "closed" }); await db.doc("live/" + id).delete().catch(() => {}); }
    if (lines.length) await x.post("**" + name + "**, new matches:\n" + lines.join("\n") + "\nOpen your match room: " + SITE + "#my-scrims", "", { ch: "scrim", users: ids });
    if (said.length) await x.post("**" + name + "**\n" + said.map(([m, r]) => { const w = m.w === "a" ? m.a : m.b, l = m.w === "a" ? m.b : m.a; return label(w) + " beat " + label(l) + (m.score ? " " + m.score : "") + " (" + roundName(r, total) + ")"; }).join("\n"), "", { ch: "scrim" });
    for (const [m, r] of disputes) {
      await announce("tour_d_" + m.mid, "**Dispute** in " + name + ", " + roundName(r, total) + ": " + label(m.a) + " vs " + label(m.b) + ". Pick the winner on the Tournaments page: " + link, null, { ch: "adm" });
      for (const q of [m.a, m.b]) await tell(q.id, "the teams do not agree on the result. An admin decides.");
    }
    if (over) {
      await announce("tour_won_" + d.id, "**" + label(win) + " won " + name + "!**" + (cur.prize ? "\nPrize / Ödül: " + cut(cur.prize, 120) : "") + "\n" + link, x.card({ label: "CHAMPION", ghost: "WINNER", title: win.name, second: name, l2: "en", day: whenTx(now) }), { ch: "ann" });
      await tell(win.id, "your team is the champion. Congratulations!");
    }
  }
  return busy;
}

/* ---------- predictions on live matches ---------- */
async function picks({ db, now, inbox }) {
  const all = (await db.collection("picks").get()).docs; if (!all.length) return;
  const by = {}; for (const d of all) (by[d.data().mid] = by[d.data().mid] || []).push(d);
  const today = "d" + Math.floor(now / DAY);
  for (const mid of Object.keys(by)) {
    const at = d => { const v = d.data().at; return v && v.toMillis ? v.toMillis() : +v || 0; }, first = Math.min(...by[mid].map(at)), p0 = by[mid][0].data();
    const m = (await db.doc("matches/" + mid).get()).data() || {}; let w = "", line = "";
    if (m.tid) {   // a tournament match: the bracket knows
      const t = (await db.doc("tournaments/" + m.tid).get()).data() || {}, x = [...Object.values(t.rounds || {}).flat(), t.tp].find(q => q && q.mid === mid);
      if (x && x.w) { w = x.w; line = (w === "a" ? p0.ta : p0.tb) + " beat " + (w === "a" ? p0.tb : p0.ta); }
    } else {       // a scrim: the first approved result of these two teams after the prediction
      const s = (await db.collection("scrims").where("date", ">", first).get()).docs.map(d => d.data()).filter(s => s.date < first + 36 * HOUR && [s.winTag + "|" + s.loseTag, s.loseTag + "|" + s.winTag].includes(p0.ta + "|" + p0.tb)).sort((a, b) => a.date - b.date)[0];
      if (s) { w = s.winTag === p0.ta ? "a" : "b"; line = s.winTag + " beat " + s.loseTag; }
    }
    if (!w && first > now - 36 * HOUR) continue;
    for (const d of by[mid]) {
      const p = d.data(); await d.ref.delete(); if (!w) continue;
      const ref = db.doc("pstats/" + p.uid), s = (await ref.get()).data() || { n: 0, ok: 0 }, hit = p.p === w, paid = s.day === today ? +s.paid || 0 : 0, pay = hit && paid < PICK_MAX;
      await ref.set({ n: (+s.n || 0) + 1, ok: (+s.ok || 0) + (hit ? 1 : 0), day: today, paid: paid + (pay ? 1 : 0) });
      if (!hit) continue;
      // coins arrive as a personal gift code, which the site redeems by itself
      if (pay) await db.doc("promos/PICK-" + Math.random().toString(36).slice(2, 12).toUpperCase()).set({ coins: PICK_COINS, max: 1, used: 0, exp: now + 14 * DAY, to: p.uid, by: "bot", at: now, note: "prediction" });
      await inbox(p.uid, "Your prediction was right: " + line + "." + (pay ? " +" + PICK_COINS + " coins." : ""));
    }
  }
}

export async function arena(x) {
  await picks(x);
  const N = (await x.db.collection("nights").where("status", "in", ["open", "live"]).get()).docs;
  const T = (await x.db.collection("tournaments").where("status", "in", ["open", "live", "hold"]).get()).docs.filter(d => d.data().v === 2);
  if (!N.length && !T.length) return false;
  const W = world(x.db), a = await nights(x, W, N), b = await tournaments(x, W, T);
  return a || b;
}
