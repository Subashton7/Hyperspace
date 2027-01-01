// MARKETS module, MY BUYS maths. Pure: no DOM, no files, no network (every price comes in through `deps`), so it loads in
// Node (main.js, buys-test.js) and in the page. Tracking only: it never suggests buying or selling anything.
//
// WHAT THE PRICE SOURCES GIVE US (checked live on Yahoo, NVDA around its 10-for-1 split of 2024-06-10):
//   - daily `close` is SPLIT-adjusted (the 2024-06-07 close reads 120.89, not about 1209) but NOT dividend-adjusted;
//     `adjclose` is dividend-adjusted too, so it is never used here (dividends are not counted at all).
//   - `events=split` lists splits (numerator/denominator, stamped at the open of the split day).
//   - bar stamps are UTC; the exchange-local date comes from the exchange time zone (meta.gmtoffset is only today's offset).
// So everything is worked in TODAY'S shares: shares typed as they were on a day are multiplied, and prices typed as they
// were on a day are divided, by every split dated AFTER that day (a split on the day itself is already in that day's close).
//
// deps = { daily(sym, fromDay) -> raw | throws, quote(sym) -> { price, time, cur } | throws }
//   raw  = { meta: { cur, tz, gmtoffset, regEnd, name }, t: [unix s] | d: ['YYYY-MM-DD'], c: [close],
//            splits: [{ t | date, num, den | ratio }] | null (null = this source did not say: "splits not checked") }
//   A source with no daily history throws an error whose .code is 'nohistory' (or gives raw = null).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(); else root.hsBuys = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const SYM = /^[A-Za-z0-9^=.\-/:]{1,20}$/;
  const MAX_SELLS = 200, MAX_NUM = 1e12, EARLIEST = '1970-01-01', GAP_DAYS = 10;
  const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  // ---------- days ----------
  const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
  const validDay = (s) => {
    const m = DAY_RE.exec(String(s || '')); if (!m) return false;
    const y = +m[1], mo = +m[2], d = +m[3], dt = new Date(Date.UTC(y, mo - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
  };
  const dayNum = (s) => { const m = DAY_RE.exec(s); return Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000; };
  const fromNum = (n) => new Date(n * 86400000).toISOString().slice(0, 10);
  const addDays = (s, n) => fromNum(dayNum(s) + n);
  const daysBetween = (a, b) => dayNum(b) - dayNum(a);
  const dowOf = (s) => DOW[new Date(dayNum(s) * 86400000).getUTCDay()];
  const nice = (s) => `${dowOf(s)} ${+s.slice(8)} ${MON[+s.slice(5, 7) - 1]} ${s.slice(0, 4)}`;
  const pad = (n) => String(n).padStart(2, '0');
  const todayOf = (d) => { d = d || new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const fmts = {};
  // unix seconds -> the exchange's own calendar date (time zone name first, because gmtoffset is only the CURRENT offset)
  function localDate(sec, tz, off) {
    if (tz) {
      try {
        const f = fmts[tz] || (fmts[tz] = new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }));
        const p = {}; for (const x of f.formatToParts(new Date(sec * 1000))) p[x.type] = x.value;
        return `${p.year}-${p.month}-${p.day}`;
      } catch { /* unknown zone name: use the offset */ }
    }
    return new Date((sec + (off || 0)) * 1000).toISOString().slice(0, 10);
  }

  // ---------- input checks (main.js runs every save through these; the page never decides) ----------
  const bad = (msg) => { const e = new Error(msg); e.plain = true; return e; };
  function num(v, label, { required = false, zeroOk = false } = {}) {
    if (v === null || v === undefined || v === '') { if (required) throw bad(`${label}: type a number.`); return null; }
    const n = typeof v === 'number' ? v : Number(String(v).replace(/[$,\s]/g, ''));
    if (!Number.isFinite(n)) throw bad(`${label} must be a number.`);
    if (n < 0 || (n === 0 && !zeroOk)) throw bad(`${label} must be more than zero.`);
    if (n > MAX_NUM) throw bad(`${label} is too big.`);
    return n;
  }
  function cleanDay(v, label, today) {
    if (!validDay(v)) throw bad(`${label}: pick a real date.`);
    if (v < EARLIEST) throw bad(`${label} is too long ago.`);
    if (v > today) throw bad(`${label} is in the future. Only things that already happened can be tracked.`);
    return v;
  }
  const text = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  function cleanSell(s, lotDate, today) {
    s = s || {};
    const date = cleanDay(s.date, 'Sale date', today);
    if (date < lotDate) throw bad('A sale cannot be dated before the purchase.');
    const shares = num(s.shares, 'Shares sold', { required: true }), price = num(s.price, 'Sale price');
    return { id: /^[a-z0-9]{4,24}$/i.test(s.id || '') ? s.id : newId(), date, shares, price };
  }
  // today = the user's calendar date (YYYY-MM-DD), passed in so tests are exact
  function cleanLot(input, today) {
    input = input || {};
    const sym = String(input.sym || '').trim().toUpperCase();
    if (!SYM.test(sym)) throw bad('That does not look like a ticker symbol (like NVDA or BTC-USD).');
    const date = cleanDay(input.date, 'Purchase date', today);
    const dollars = num(input.dollars, 'Amount', { }), shares = num(input.shares, 'Shares', { }), price = num(input.price, 'Price paid');
    const fee = num(input.fee, 'Fee', { zeroOk: true });
    if (dollars == null && shares == null) throw bad('Say how much you bought: an amount in dollars, or a number of shares.');
    if (dollars != null && fee != null && fee >= dollars) throw bad('The fee has to be less than the amount.');
    const sells = Array.isArray(input.sells) ? input.sells.slice(0, MAX_SELLS).map((s) => cleanSell(s, date, today)) : [];
    return { id: /^[a-z0-9]{4,24}$/i.test(input.id || '') ? input.id : newId(), sym, name: text(input.name, 80), date, dollars, shares, price,
      fee: fee || null, note: text(input.note, 200), sells };
  }

  // ---------- daily history from a source's raw answer ----------
  const REASON = {
    nohistory: { short: 'no price history', text: 'This price service has no past prices, so the price on that day is not known. Type the price you paid and it will count.' },
    unreachable: { short: 'prices not reachable', text: 'The price service could not be reached, so the price on that day is not known right now.' },
    notyet: { short: 'price not out yet', text: 'That day\'s closing price is not out yet (the market has not closed on a trading day since). It will count once it is.' },
    noprice: { short: 'no price for that day', text: 'No price was found for that day. Type the price you paid and it will count.' },
    oversold: { short: 'sold more than bought', text: 'The sales add up to more shares than were bought. Fix the sales or the purchase.' },
    nonow: { short: 'no current price', text: 'No current price could be fetched right now.' },
    nosellprice: { short: 'no price for a sale day', text: 'The price on a sale day is not known. Type the price you sold at.' },
  };
  const miss = (code, extra) => ({ code, short: REASON[code].short, text: (extra ? extra + ' ' : '') + REASON[code].text });

  function prepareHistory(raw, o) {
    o = o || {};
    const now = o.now, H = { bars: [], byDate: new Map(), splits: null, cur: null, tz: null, from: o.from || null, firstDate: null, lastDate: null,
      today: null, liveBar: null, latest: null, failed: o.failed || null, name: '' };
    const quote = o.quote && o.quote.price > 0 ? o.quote : null;
    if (raw && raw.meta) {
      const m = raw.meta; H.cur = m.cur || null; H.tz = m.tz || null; H.name = m.name || '';
      const rows = [], n = Math.min((raw.c || []).length, (raw.d || raw.t || []).length);
      for (let i = 0; i < n; i++) {
        const c = raw.c[i]; if (!(typeof c === 'number' && c > 0 && isFinite(c))) continue;
        const date = raw.d ? raw.d[i] : localDate(raw.t[i], m.tz, m.gmtoffset);
        if (validDay(date)) rows.push({ date, close: c, t: raw.t ? raw.t[i] : null });
      }
      rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
      for (const r of rows) { // two bars for one day: the later one wins
        if (H.byDate.has(r.date)) H.bars[H.bars.length - 1] = r; else H.bars.push(r);
        H.byDate.set(r.date, r);
      }
      if (Array.isArray(raw.splits)) {
        H.splits = raw.splits.map((s) => ({ date: s.date || (s.t != null ? localDate(s.t, m.tz, m.gmtoffset) : null), ratio: s.ratio || (s.num > 0 && s.den > 0 ? s.num / s.den : 0) }))
          .filter((s) => validDay(s.date) && s.ratio > 0 && isFinite(s.ratio)).sort((a, b) => (a.date < b.date ? -1 : 1));
      }
      if (H.bars.length) { H.firstDate = H.bars[0].date; H.lastDate = H.bars[H.bars.length - 1].date; }
      if (now != null) {
        H.today = localDate(now, m.tz, m.gmtoffset);
        const last = H.bars[H.bars.length - 1];
        // today's bar is the live price, not a close, until the session has ended (crypto: its day never ends)
        if (last && last.date === H.today && (m.regEnd == null || now < m.regEnd)) {
          last.live = true; H.liveBar = last;
        }
        // the history is kept for an hour, the quote is newer: today's bar always takes today's quote (after the bell that is the close)
        if (last && last.date === H.today && quote && (last.live || (quote.time && localDate(quote.time, m.tz, m.gmtoffset) === H.today))) { last.close = quote.price; last.t = quote.time || last.t; }
      }
    }
    // the freshest price we have: the live quote, else the newest bar
    const last = H.bars[H.bars.length - 1];
    if (quote) {
      const qd = quote.time && now != null ? localDate(quote.time, H.tz, 0) : null;
      H.latest = { price: quote.price, time: quote.time || null, date: (H.bars.length && !H.liveBar ? last.date : qd) || null, kind: H.liveBar ? 'live' : (H.bars.length ? 'close' : 'latest') };
      if (!H.cur && quote.cur) H.cur = quote.cur;
    } else if (last) H.latest = { price: last.close, time: last.live ? (last.t || null) : null, date: last.date, kind: last.live ? 'live' : 'close' };
    return H;
  }

  // splits dated after `day` multiply today's shares
  function factorAfter(H, day) {
    if (!H.splits) return 1;
    let f = 1; for (const s of H.splits) if (s.date > day) f *= s.ratio;
    return f;
  }
  const splitsAfter = (H, day) => (H.splits || []).filter((s) => s.date > day);

  // a day's close: that day's bar, or (weekend, holiday) the next trading day's, never a guess
  function priceOn(H, day) {
    if (!H.bars.length) return { miss: miss(H.failed ? 'unreachable' : 'nohistory') };
    const exact = H.byDate.get(day);
    if (exact) return { bar: exact, used: day, shifted: false };
    if (H.lastDate < day || (H.today && day >= H.today && H.lastDate < day)) return { miss: miss('notyet', `${nice(day)} has no price yet.`) };
    const next = H.bars.find((b) => b.date > day);
    if (!next) return { miss: miss('notyet') };
    if (day < H.firstDate && H.from && H.from < day) return { miss: miss('noprice', 'There are no prices before ' + nice(H.firstDate) + ' (maybe it was not listed yet).') };
    if (daysBetween(day, next.date) > GAP_DAYS) return { miss: miss('noprice') };
    return { bar: next, used: next.date, shifted: true, why: dowOf(day) === 'Saturday' || dowOf(day) === 'Sunday' ? 'a weekend' : 'a day the market was closed' };
  }
  const shiftNote = (day, p) => `${nice(day)} was ${p.why}; the price from the next trading day (${nice(p.used)}) was used.`;

  // ---------- one purchase ----------
  // Returns everything the page shows. Internals for the DAY view sit in .I.
  function evaluateLot(lot, H) {
    const R = { id: lot.id, sym: lot.sym, name: lot.name || '', date: lot.date, note: lot.note || '', cur: H.cur || null, status: 'ok', missing: null, flags: [], notes: [], needsNow: true,
      shares: null, sharesBought: null, cost: null, fee: lot.fee || 0, buyPrice: null, buyPriceHow: '', buyDayUsed: null, worth: null, proceeds: 0, gain: null, pct: null,
      nowPrice: null, nowTime: null, nowDate: null, nowKind: null, splitsApplied: [], sells: [], dollars: lot.dollars, sharesTyped: lot.shares, priceTyped: lot.price };
    const unk = H.splits == null;
    const typedUnits = lot.shares != null || lot.price != null || lot.sells.length > 0;
    if (unk && typedUnits) R.flags.push('splits not checked');
    R.splitsApplied = splitsAfter(H, lot.date);
    const F = factorAfter(H, lot.date), fee = lot.fee || 0;
    const both = lot.dollars != null && lot.shares != null;
    const needClose = lot.price == null && !both;
    let bar = null;
    const p = priceOn(H, lot.date);
    if (p.bar) { R.buyDayUsed = p.used; bar = p.bar; if (needClose && p.shifted) R.notes.push(shiftNote(lot.date, p)); if (needClose && p.bar.live) R.notes.push('Today\'s price so far was used (the market has not closed).'); }
    if (needClose && !p.bar) { R.status = 'missing'; R.missing = p.miss; }
    else {
      let shares, cost, price;
      if (both) { shares = lot.shares * F; cost = lot.dollars; price = (lot.dollars - fee) / shares; R.buyPriceHow = 'worked out from what you paid'; }
      else if (lot.dollars != null && lot.price != null) { price = lot.price / F; shares = (lot.dollars - fee) / price; cost = lot.dollars; R.buyPriceHow = 'the price you typed'; }
      else if (lot.dollars != null) { price = bar.close; shares = (lot.dollars - fee) / price; cost = lot.dollars; R.buyPriceHow = 'that day\'s ' + (bar.live ? 'live price' : 'closing price'); }
      else if (lot.price != null) { shares = lot.shares * F; price = lot.price / F; cost = lot.shares * lot.price + fee; R.buyPriceHow = 'the price you typed'; }
      else { shares = lot.shares * factorAfter(H, p.used); price = bar.close; cost = shares * price + fee; R.buyPriceHow = 'that day\'s ' + (bar.live ? 'live price' : 'closing price'); }
      R.sharesBought = shares; R.cost = cost; R.buyPrice = price;
      // sales: same split rule from each sale's own day
      let sold = 0;
      const sells = lot.sells.slice().sort((a, b) => (a.date < b.date ? -1 : 1)), I = { sells: [] };
      for (const s of sells) {
        let Fs = factorAfter(H, s.date), proceeds, priceAdj, note = '';
        if (s.price != null) { proceeds = s.shares * s.price; priceAdj = s.price / Fs; }
        else {
          const sp = priceOn(H, s.date);
          if (!sp.bar) { R.status = 'missing'; R.missing = miss(sp.miss.code === 'notyet' ? 'notyet' : 'nosellprice'); break; }
          Fs = factorAfter(H, sp.used); priceAdj = sp.bar.close; proceeds = s.shares * Fs * priceAdj; if (sp.shifted) note = shiftNote(s.date, sp);
        }
        const soldAdj = s.shares * Fs;
        sold += soldAdj; R.proceeds += proceeds;
        const row = { id: s.id, date: s.date, shares: s.shares, sharesToday: soldAdj, price: s.price, priceToday: priceAdj, proceeds, note, eff: priceOn(H, s.date).used || s.date };
        R.sells.push(row); I.sells.push(row); if (note) R.notes.push(note);
      }
      if (R.status === 'ok') {
        const eps = 1e-8 * Math.max(1, shares), held = shares - sold;
        if (held < -eps) { R.status = 'missing'; R.missing = miss('oversold'); }
        else {
          R.shares = held < eps ? 0 : held;
          I.sharesAdj = shares; I.cost = cost; I.eff = p.bar ? p.used : null;
          if (R.shares === 0) { R.needsNow = false; R.worth = 0; }
          else if (H.latest) { R.nowPrice = H.latest.price; R.nowTime = H.latest.time; R.nowDate = H.latest.date; R.nowKind = H.latest.kind; R.worth = R.shares * R.nowPrice; }
          else { R.status = 'missing'; R.missing = miss(H.failed ? 'unreachable' : 'nonow'); }
          if (R.worth != null) { R.gain = R.worth + R.proceeds - cost; R.pct = cost > 0 ? R.gain / cost * 100 : null; }
        }
      }
      R.I = I;
    }
    return R;
  }
  const coreOk = (R) => !!(R.I && R.I.sharesAdj != null);

  // ---------- DAY view: "what everything I held made on that day" ----------
  function dayMove(R, H, D) {
    if (R.date > D) return { skip: true };
    if (!coreOk(R)) return { missing: R.missing || miss('noprice') };
    const bar = H.byDate.get(D);
    if (!H.bars.length) return { missing: miss(H.failed ? 'unreachable' : 'nohistory') };
    if (!bar) {
      if (D > H.lastDate) return { missing: miss('notyet', `${nice(D)} has no closing price yet.`) };
      if (D < H.firstDate) return { missing: miss('noprice', 'Prices start on ' + nice(H.firstDate) + '.') };
      return { closed: true }; // a day the market was closed: nothing moved
    }
    const i = H.bars.indexOf(bar), I = R.I;
    const eff = I.eff || R.date;
    if (eff > D) return { skip: true };
    const soldBefore = I.sells.filter((s) => s.eff < D).reduce((a, s) => a + s.sharesToday, 0);
    const sellsToday = I.sells.filter((s) => s.eff === D), soldToday = sellsToday.reduce((a, s) => a + s.sharesToday, 0);
    const eps = 1e-8 * Math.max(1, I.sharesAdj);
    if (eff === D) { // bought that day: close minus what was paid, sales that day at the sale price
      const endHeld = I.sharesAdj - soldBefore - soldToday, proceeds = sellsToday.reduce((a, s) => a + s.proceeds, 0);
      return { gain: endHeld * bar.close + proceeds - I.cost, base: I.cost, live: !!bar.live, bought: true };
    }
    const start = I.sharesAdj - soldBefore;
    if (start <= eps) return { skip: true };
    if (i === 0) return { missing: miss('noprice', 'The day before has no price in the history.') };
    const prev = H.bars[i - 1].close;
    let gain = (start - soldToday) * (bar.close - prev);
    for (const s of sellsToday) gain += s.sharesToday * (s.priceToday - prev);
    return { gain, base: start * prev, live: !!bar.live };
  }

  // ---------- views ----------
  const CURKEY = (c) => c || 'USD?';
  function group(rows, key) { const g = new Map(); for (const r of rows) { const k = CURKEY(r.cur); if (!g.has(k)) g.set(k, []); g.get(k).push(r); } return [...g]; }
  function sumGroup(cur, rs) {
    const g = { cur: cur === 'USD?' ? null : cur, paid: 0, worth: 0, sold: 0, gain: 0, pct: null, purchases: rs.length, shares: 0, feeTotal: 0 };
    const syms = new Set(rs.map((r) => r.sym));
    let boughtShares = 0, boughtCost = 0, latest = null;
    for (const r of rs) {
      g.paid += r.cost; g.worth += r.worth || 0; g.sold += r.proceeds; g.gain += r.gain; g.shares += r.shares || 0; g.feeTotal += r.fee || 0;
      boughtShares += r.sharesBought; boughtCost += r.cost - (r.fee || 0);
      if (r.nowPrice != null) latest = r;
    }
    g.pct = g.paid > 0 ? g.gain / g.paid * 100 : null;
    if (syms.size === 1) { // one company: show price then -> price now
      g.sym = [...syms][0]; g.buyPrice = boughtShares > 0 ? boughtCost / boughtShares : null;
      if (latest) { g.nowPrice = latest.nowPrice; g.nowTime = latest.nowTime; g.nowDate = latest.nowDate; g.nowKind = latest.nowKind; }
    }
    return g;
  }
  const pub = (R) => { const o = { ...R }; delete o.I; return o; };

  function notCountedOf(rs) {
    if (!rs.length) return null;
    const why = [...new Set(rs.map((r) => r.missing.short))];
    return { count: rs.length, text: `${rs.length} purchase${rs.length > 1 ? 's' : ''} not counted: ${why.join(', ')}`,
      items: rs.map((r) => ({ id: r.id, sym: r.sym, date: r.date, why: r.missing.short, text: r.missing.text })) };
  }

  function select(view, results, today) {
    const v = view || { type: 'all' };
    switch (v.type) {
      case 'lot': { const r = results.filter((x) => x.id === v.id); if (!r.length) throw bad('That purchase was not found.'); return { rs: r, title: 'THIS PURCHASE' }; }
      case 'company': {
        const s = String(v.sym || '').toUpperCase(); if (!SYM.test(s)) throw bad('Pick a company.');
        return { rs: results.filter((x) => x.sym === s), title: 'COMPANY' };
      }
      case 'day': {
        if (!validDay(v.date)) throw bad('Pick a real date.');
        if (v.date > today) throw bad('That day has not happened yet.');
        if (v.mode !== 'moved' && v.mode !== 'since') throw bad('Pick which day number you want.');
        return { rs: v.mode === 'since' ? results.filter((x) => x.date === v.date) : results, title: 'DAY', day: v.date, mode: v.mode };
      }
      case 'range': {
        if (!validDay(v.from) || !validDay(v.to)) throw bad('Pick two real dates.');
        if (v.from > v.to) throw bad('The first date has to be before the second.');
        return { rs: results.filter((x) => x.date >= v.from && x.date <= v.to), title: 'DATE RANGE', from: v.from, to: v.to };
      }
      case 'all': return { rs: results, title: 'ALL TIME' };
      default: throw bad('Unknown view.');
    }
  }

  // The report the page draws. `lots` = stored purchases. today = user's calendar date. now = unix seconds.
  async function build(lots, deps, view, o) {
    o = o || {};
    const now = o.now != null ? o.now : Math.floor(Date.now() / 1000), today = o.today || todayOf();
    select(view, lots.map((l) => ({ id: l.id, sym: l.sym, date: l.date })), today); // a bad view is refused before any price is fetched
    const bySym = new Map();
    for (const l of lots) { if (!bySym.has(l.sym)) bySym.set(l.sym, []); bySym.get(l.sym).push(l); }
    const Hs = new Map();
    await Promise.all([...bySym].map(async ([sym, ls]) => {
      const from = addDays(ls.reduce((a, l) => (l.date < a ? l.date : a), ls[0].date), -14);
      let raw = null, failed = null, quote = null;
      try { raw = await deps.daily(sym, from); } catch (e) { if (!(e && e.code === 'nohistory')) failed = String((e && e.message) || e); }
      try { quote = await deps.quote(sym); } catch { /* the page says "no current price" */ }
      Hs.set(sym, prepareHistory(raw, { now, quote, from, failed }));
    }));
    const results = lots.map((l) => evaluateLot(l, Hs.get(l.sym)));
    const all = results.map((r) => ({ id: r.id, sym: r.sym, date: r.date, status: r.status, gain: r.gain, pct: r.pct, cur: r.cur, cost: r.cost }));
    const sel = select(view, results, today);
    const out = { ok: true, view: sel.title, mode: sel.mode || null, day: sel.day || null, from: sel.from || null, to: sel.to || null, asOf: now, today,
      groups: [], rows: [], notCounted: null, notes: [], all, dividends: 'Dividends are not included.', sourceNotes: [] };
    for (const [sym, H] of Hs) {
      if (!H.bars.length) out.sourceNotes.push(`${sym}: ${H.failed ? 'prices could not be reached' : 'no price history from this price service'}`);
      else if (H.splits == null) out.sourceNotes.push(`${sym}: splits not checked`);
    }
    if (sel.mode === 'moved') {
      const moves = [];
      let closed = 0, seen = 0;
      for (const r of sel.rs) {
        const m = dayMove(r, Hs.get(r.sym), sel.day);
        if (m.skip) continue;
        seen++;
        if (m.closed) { closed++; continue; }
        moves.push({ r, m });
      }
      const missing = moves.filter((x) => x.m.missing), okm = moves.filter((x) => !x.m.missing);
      if (closed && !okm.length && !missing.length) out.notes.push(`The market was closed on ${nice(sel.day)}, so nothing moved.`);
      else if (closed) out.notes.push(`${closed} holding${closed > 1 ? 's' : ''} had no trading on ${nice(sel.day)} (market closed).`);
      if (!seen && !closed) out.notes.push(`You did not hold anything on ${nice(sel.day)}.`);
      for (const [cur, xs] of group(okm.map((x) => ({ cur: x.r.cur, ...x })), 'cur')) {
        const gain = xs.reduce((a, x) => a + x.m.gain, 0), base = xs.reduce((a, x) => a + x.m.base, 0);
        out.groups.push({ cur: cur === 'USD?' ? null : cur, gain, base, pct: base > 0 ? gain / base * 100 : null, purchases: xs.length, live: xs.some((x) => x.m.live) });
      }
      out.rows = okm.map((x) => ({ ...pub(x.r), dayGain: x.m.gain, dayBase: x.m.base, dayPct: x.m.base > 0 ? x.m.gain / x.m.base * 100 : null, boughtThatDay: !!x.m.bought, live: !!x.m.live }));
      out.notCounted = notCountedOf(missing.map((x) => ({ ...x.r, missing: x.m.missing })));
      if (out.groups.some((g) => g.live)) out.notes.push('Today\'s move uses the live price, not a close. It changes until the market closes.');
    } else {
      const ok = sel.rs.filter((r) => r.status === 'ok'), notOk = sel.rs.filter((r) => r.status !== 'ok');
      for (const [cur, rs] of group(ok, 'cur')) out.groups.push(sumGroup(cur, rs));
      out.rows = sel.rs.map(pub);
      out.notCounted = notCountedOf(notOk);
      if (sel.mode === 'since' && !sel.rs.length) out.notes.push(`You did not record a purchase on ${nice(sel.day)}.`);
    }
    if (out.groups.length > 1) out.notes.push('Different currencies are shown separately and never added together.');
    if (out.groups.some((g) => g.cur && g.cur !== 'USD')) out.notes.push('Amounts are in the currency the price is quoted in.');
    return out;
  }

  // Used when a sale is saved: refuse it when it would sell more than is held (today's shares, split-aware).
  // Returns nothing or throws a plain error. A purchase whose size is not known yet cannot be checked, so a sale is refused.
  async function checkSales(lot, deps, o) {
    o = o || {};
    if (!lot.sells.length) return;
    const now = o.now != null ? o.now : Math.floor(Date.now() / 1000);
    let raw = null, failed = null;
    try { raw = await deps.daily(lot.sym, addDays(lot.date, -14)); } catch (e) { if (!(e && e.code === 'nohistory')) failed = String((e && e.message) || e); }
    const H = prepareHistory(raw, { now, from: addDays(lot.date, -14), failed });
    const R = evaluateLot(lot, H);
    if (R.status === 'missing' && R.missing.code === 'oversold') throw bad('You cannot sell more than you hold.');
    if (!coreOk(R)) {
      if (R.missing && R.missing.code === 'nosellprice') return; // size is fine, only a sale price is unknown
      throw bad('A sale cannot be checked yet because the size of that purchase is not known (' + (R.missing ? R.missing.short : 'no price') + '). Type the price you paid on the purchase first.');
    }
  }

  return { SYM, validDay, addDays, daysBetween, dowOf, nice, todayOf, localDate, cleanLot, cleanSell, num, newId, prepareHistory, factorAfter, priceOn, evaluateLot, dayMove, build, checkSales, REASON, EARLIEST };
});
