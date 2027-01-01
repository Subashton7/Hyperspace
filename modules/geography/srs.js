// GEOGRAPHY reviews: decides when a place should come back, and what to show next. No page code here (tested in Node).
//
// The memory model is FSRS-6, the open spaced-repetition scheduler. The formulas and default numbers follow ts-fsrs 6.0.1
// (https://github.com/open-spaced-repetition/ts-fsrs), trimmed to what this page needs: one profile, whole days, no fuzz.
//   MIT License, Copyright (c) 2026 Open Spaced Repetition. Permission is hereby granted, free of charge, to any person
//   obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without
//   restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense,
//   and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the
//   following conditions: The above copyright notice and this permission notice shall be included in all copies or
//   substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
//   IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
//   NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
//   LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
//   SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
//
// A card: { s: stability in days, d: difficulty 1-10, due: day number, last: day number, n: answers, l: times forgotten,
//           ok: 1 if the last answer was right }.  Day numbers are whole local calendar days (see dayNum).
(() => {
  const AGAIN = 1, HARD = 2, GOOD = 3, EASY = 4;
  const W = [0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542];
  const S_MIN = 0.001, S_MAX = 36500, KEEP = 0.9; // aim: 90% still remembered when it comes back
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const r8 = (v) => +v.toFixed(8);
  const DECAY = -W[20], FACTOR = r8(Math.exp(Math.log(0.9) / DECAY) - 1);

  // ---------- the model ----------
  const recall = (days, s) => r8(Math.pow(1 + FACTOR * Math.max(0, days) / s, DECAY));
  const interval = (s, keep) => clamp(Math.round(s / FACTOR * (Math.pow(keep || KEEP, 1 / DECAY) - 1)), 1, S_MAX);
  const firstD = (g) => r8(W[4] - Math.exp((g - 1) * W[5]) + 1);
  function nextD(d, g) {
    const moved = d + r8(-W[6] * (g - 3) * (10 - d) / 9);
    return clamp(r8(W[7] * firstD(EASY) + (1 - W[7]) * moved), 1, 10);
  }
  function step(mem, days, g) {
    if (!mem || !mem.s) return { s: clamp(W[g - 1], S_MIN, S_MAX), d: clamp(firstD(g), 1, 10) };
    const { s, d } = mem; let ns;
    if (days <= 0) { // again on the same day
      const inc = Math.pow(s, -W[19]) * Math.exp(W[17] * (g - 3 + W[18]));
      ns = s * (g >= HARD ? Math.max(inc, 1) : inc);
    } else {
      const r = recall(days, s);
      if (g === AGAIN) ns = Math.min(r8(s / Math.exp(W[17] * W[18])), W[11] * Math.pow(d, -W[12]) * (Math.pow(s + 1, W[13]) - 1) * Math.exp((1 - r) * W[14]));
      else ns = s * (1 + Math.exp(W[8]) * (11 - d) * Math.pow(s, -W[9]) * (Math.exp((1 - r) * W[10]) - 1) * (g === HARD ? W[15] : 1) * (g === EASY ? W[16] : 1));
    }
    return { s: r8(clamp(ns, S_MIN, S_MAX)), d: nextD(d, g) };
  }

  // ---------- days ----------
  // Local calendar day as a number, so 11 pm and 1 am are different days wherever you are, and clock changes do not matter.
  const dayNum = (t) => { const x = t instanceof Date ? t : new Date(t === undefined ? Date.now() : t); return Math.round(Date.UTC(x.getFullYear(), x.getMonth(), x.getDate()) / 864e5); };

  // ---------- one answer ----------
  function answer(card, g, today) {
    const c = card && card.s ? card : null;
    const m = step(c, c ? today - c.last : 0, g);
    const due = g === AGAIN ? today : today + interval(m.s); // forgotten: still owed today
    return { s: m.s, d: m.d, due, last: Math.max(today, c ? c.last : today), n: (card && card.n || 0) + 1, l: (card && card.l || 0) + (c && g === AGAIN ? 1 : 0), ok: g >= HARD ? 1 : 0 };
  }
  // 0 = never learned, 1 = solid for two months or more; fades a little when a review is overdue
  function mastery(card, today) {
    if (!card || !card.s || !card.n) return 0;
    const solid = Math.min(1, Math.log1p(card.s) / Math.log1p(60));
    return clamp(solid * Math.min(1, recall(today - card.last, card.s) / KEEP), 0.04, 1);
  }
  // how good a pin was, as an answer: points out of 5000
  const gradePin = (pts) => (pts >= 4000 ? GOOD : pts >= 2800 ? HARD : AGAIN);

  // ---------- what is due, and when ----------
  function dueList(cards, ids, today) {
    return ids.filter((id) => cards[id] && cards[id].s && cards[id].due <= today)
      .sort((a, b) => recall(today - cards[a].last, cards[a].s) - recall(today - cards[b].last, cards[b].s) || (a < b ? -1 : 1)); // shakiest first
  }
  function forecast(cards, ids, today) {
    const f = { now: 0, tomorrow: 0, week: 0, later: 0, next: null };
    for (const id of ids) {
      const c = cards[id]; if (!c || !c.s) continue;
      const d = c.due - today;
      if (d <= 0) f.now++; else { if (d === 1) f.tomorrow++; if (d <= 7) f.week++; else f.later++; if (f.next === null || d < f.next) f.next = d; }
    }
    return f;
  }

  // ---------- which new places come next ----------
  // One region at a time inside each category. The next region opens when about 80% of the one before was right last time.
  const PASS = 0.8;
  const ORDER = ['North America', 'Europe', 'South America', 'Africa', 'Middle East', 'Asia', 'Oceania', 'Antarctica', 'World'];
  function regionPlan(items, cards, opts) {
    const o = opts || {}, first = o.first, forced = o.forced || {}; // forced: {'countries|Asia': 1} opened by hand
    const order = first && ORDER.includes(first) ? [first, ...ORDER.filter((r) => r !== first)] : ORDER;
    const cats = new Map();
    for (const it of items) { if (!cats.has(it.cat)) cats.set(it.cat, new Map()); const m = cats.get(it.cat), r = it.region || 'World'; if (!m.has(r)) m.set(r, []); m.get(r).push(it); }
    const out = [];
    for (const [cat, regs] of cats) {
      let open = true;
      for (const region of [...regs.keys()].sort((a, b) => rank(order, a) - rank(order, b))) {
        const list = regs.get(region);
        const right = list.filter((it) => cards[it.id] && cards[it.id].ok).length, seen = list.filter((it) => cards[it.id] && cards[it.id].s).length;
        const isOpen = open || !!forced[cat + '|' + region] || seen > 0;
        out.push({ cat, region, total: list.length, seen, right, open: isOpen, passed: right / list.length >= PASS, items: list });
        if (right / list.length < PASS) open = false;
      }
    }
    return out;
  }
  const rank = (order, r) => { const i = order.indexOf(r); return i < 0 ? 99 : i; };

  // New places to learn now: places missed in the game first, then easy ones, categories taking turns, look-alikes together.
  function pickNew(items, cards, room, opts) {
    const o = opts || {}, missed = new Set(o.missed || []), byId = new Map(items.map((it) => [it.id, it]));
    const fresh = (it) => it && !(cards[it.id] && cards[it.id].s);
    const out = [], used = new Set();
    const take = (it) => { if (it && fresh(it) && !used.has(it.id)) { used.add(it.id); out.push(it); return true; } return false; };
    for (const id of missed) take(byId.get(id)); // extra: these do not use up the daily number
    const extra = out.length;
    const plan = regionPlan(items, cards, o).filter((p) => p.open);
    const lanes = new Map();
    for (const p of plan) { const l = p.items.filter(fresh).sort((a, b) => (a.lvl || 3) - (b.lvl || 3) || (a.id < b.id ? -1 : 1)); if (l.length) lanes.set(p.cat, (lanes.get(p.cat) || []).concat(l)); }
    const turns = [...lanes.values()];
    while (out.length - extra < room && turns.some((l) => l.length)) {
      for (const l of turns) {
        while (l.length && used.has(l[0].id)) l.shift();
        const it = l.shift(); if (!it || out.length - extra >= room) continue;
        take(it);
        for (const id of it.confuse || []) { const twin = byId.get(id); if (out.length - extra < room && l.some((x) => x.id === id)) take(twin); }
      }
    }
    return out;
  }

  const API = { AGAIN, HARD, GOOD, EASY, W, step, recall, interval, dayNum, answer, mastery, gradePin, dueList, forecast, regionPlan, pickNew, PASS, ORDER };
  (typeof window !== 'undefined' ? window : globalThis).GeoSRS = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})();
