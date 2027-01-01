// GROCERIES: what the list knows and how it guesses. No screen, no network: runs on the phone (and in node for the tests).
// It learns from what you add, what you buy (and how often), what gets bought together, what you tap, and foods named
// in a note you have open. ✕ hides a guess for this SESSION only: a session ends with DONE SHOPPING, or after 4 hours
// without touching the list. Anything still ticked then counts as bought.
((root, make) => { const B = make(); if (typeof module === 'object' && module.exports) module.exports = B; else root.GroceryBrain = B; })(typeof self !== 'undefined' ? self : this, () => {
  const DAY = 864e5, IDLE = 4 * 36e5, LOOK = 2 * DAY, MAX_KNOWN = 400, MAX_PAIRS = 2500;
  // starting guesses, most common first. m = meat or fish, d = egg, dairy or honey, nothing = plants
  const bare = () => Object.create(null); // (no built-in names: someone may well buy a "constructor" set)
  const CAT = bare();
  const add = (kind, s) => s.split(',').forEach((x) => { CAT[keyOf(x)] = { n: x.trim(), kind, i: Object.keys(CAT).length }; });
  // things that go together before there is any history
  const WITH = ['pasta,pasta sauce,garlic,olive oil,basil', 'tortillas,black beans,salsa,avocado,limes,cilantro', 'rice,tofu,soy sauce,broccoli,ginger', 'bread,peanut butter,jam,bananas', 'cereal,oat milk,bananas', 'oats,blueberries,maple syrup,oat milk', 'lettuce,tomatoes,cucumber,salad dressing', 'chickpeas,tahini,lemons,garlic', 'chips,salsa,hummus', 'coffee,oat milk,sugar', 'curry paste,coconut milk,rice,chickpeas', 'kidney beans,canned tomatoes,onions,chili powder', 'burger buns,veggie burgers,ketchup,lettuce', 'eggs,bread,butter', 'ground beef,burger buns,cheese', 'chicken,rice,broccoli'];
  // "2 Eggs" and "eggs" are the same food
  function keyOf(s) {
    const w = String(s || '').toLowerCase().replace(/[’']/g, '').replace(/[^\p{L}\p{N}%&]+/gu, ' ').trim().split(' ');
    let l = w.pop() || '';
    if (/ies$/.test(l) && l.length > 4) l = `${l.slice(0, -3)}y`;
    else if (/(toe|toes)$/.test(l) || /oes$/.test(l)) l = l.replace(/es$/, '');
    else if (/(ches|shes|xes)$/.test(l)) l = l.slice(0, -2);
    else if (/[^sui]s$/.test(l) && l.length > 3) l = l.slice(0, -1);
    return [...w, l].join(' ').trim().slice(0, 60);
  }
  add('', 'Bananas,Bread,Oat milk,Rice,Pasta,Onions,Tomatoes,Potatoes,Coffee,Apples,Garlic,Avocado,Tofu,Black beans,Spinach,Peanut butter,Toilet paper,Olive oil,Tortillas,Broccoli,Carrots,Chickpeas,Hummus,Pasta sauce,Oats,Lettuce,Cucumber,Lemons,Limes,Salsa,Chips,Cereal,Soy sauce,Frozen berries,Paper towels,Dish soap,Trash bags,Sparkling water,Jam,Basil,Cilantro,Ginger,Blueberries,Maple syrup,Salad dressing,Tahini,Sugar,Curry paste,Coconut milk,Kidney beans,Canned tomatoes,Chili powder,Burger buns,Veggie burgers,Ketchup,Mushrooms,Bell peppers,Sweet potatoes,Lentils,Salt,Flour,Laundry detergent,Toothpaste');
  add('d', 'Eggs,Milk,Cheese,Butter,Yogurt,Honey'); add('m', 'Chicken,Ground beef,Salmon,Tuna,Bacon');
  const GO = bare();
  for (const g of WITH) { const k = g.split(',').map(keyOf); for (const a of k) for (const b of k) if (a !== b) (GO[a] ||= new Set()).add(b); }

  const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
  const fresh = () => ({ v: 1, items: [], known: bare(), pairs: bare(), looks: bare(), style: '', sess: { n: 1, last: 0, hide: bare() } });
  function clean(s) {
    const f = fresh(), o = obj(s), num = (a) => (Array.isArray(a) ? a.filter(Number.isFinite).slice(-20) : []);
    f.items = (Array.isArray(o.items) ? o.items : []).filter((x) => x && keyOf(x.n)).slice(0, 300).map((x) => ({ k: keyOf(x.n), n: String(x.n).slice(0, 60), q: Math.min(99, Math.max(1, x.q | 0 || 1)), on: !!x.on, at: +x.at || 0 }));
    for (const [k, x] of Object.entries(obj(o.known))) if (k && x && typeof x === 'object') f.known[k] = { n: String(x.n || k).slice(0, 60), adds: num(x.adds), buys: num(x.buys), taps: +x.taps || 0, no: !!x.no };
    for (const [k, x] of Object.entries(obj(o.pairs))) if (Number.isFinite(x)) f.pairs[k] = x;
    for (const [k, x] of Object.entries(obj(o.looks))) if (Number.isFinite(x?.at)) f.looks[k] = { at: x.at, t: String(x.t || '').slice(0, 40) };
    f.style = ['any', 'veggie', 'vegan'].includes(o.style) ? o.style : '';
    const z = obj(o.sess); f.sess = { n: +z.n || 1, last: +z.last || 0, hide: Object.assign(bare(), obj(z.hide)) };
    return f;
  }
  const know = (s, k, n) => (s.known[k] ||= { n: n || CAT[k]?.n || k, adds: [], buys: [], taps: 0, no: false });
  const pk = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  // old or rare knowledge makes room, so it never outgrows the phone
  function trim(s) {
    const last = (x) => Math.max(0, ...x.adds, ...x.buys);
    const ks = Object.keys(s.known);
    if (ks.length > MAX_KNOWN) ks.sort((a, b) => last(s.known[a]) - last(s.known[b])).slice(0, ks.length - MAX_KNOWN).forEach((k) => delete s.known[k]);
    const ps = Object.keys(s.pairs);
    if (ps.length > MAX_PAIRS) ps.sort((a, b) => s.pairs[a] - s.pairs[b]).slice(0, ps.length - MAX_PAIRS).forEach((k) => delete s.pairs[k]);
  }

  // ---------- the session ----------
  function finish(s, now = Date.now()) {
    const got = s.items.filter((x) => x.on), at = Math.min(now, s.sess.last || now);
    for (const x of got) { const y = know(s, x.k, x.n); y.buys.push(at); y.buys = y.buys.slice(-20); }
    const ks = [...new Set(got.map((x) => x.k))].slice(0, 40);
    ks.forEach((a, i) => ks.slice(i + 1).forEach((b) => { s.pairs[pk(a, b)] = (s.pairs[pk(a, b)] || 0) + 1; }));
    s.items = s.items.filter((x) => !x.on);
    s.sess = { n: s.sess.n + 1, last: now, hide: bare() };
    trim(s);
    return got.length;
  }
  // call before anything else: 4 quiet hours end the session
  function touch(s, now = Date.now()) {
    const over = !!s.sess.last && now - s.sess.last > IDLE;
    if (over) finish(s, now);
    s.sess.last = now;
    return over;
  }
  const hide = (s, k) => { s.sess.hide[k] = 1; };

  // ---------- the list ----------
  // "milk, 2 bread" = two things (commas or new lines; "mac and cheese" stays one)
  function put(s, text, now = Date.now()) {
    const out = [];
    for (const part of String(text || '').split(/[,;\n]+/)) {
      const m = part.trim().match(/^(?:(\d{1,2})\s*x?\s+)?(.+)$/i); if (!m) continue;
      const n = m[2].trim().slice(0, 60), k = keyOf(n), q = Math.max(1, +m[1] || 1); if (!k) continue;
      const nice = n[0].toUpperCase() + n.slice(1), have = s.items.find((x) => x.k === k);
      if (have) { if (have.on) { have.on = false; have.q = q; } else if (m[1]) have.q = q; } else s.items.push({ k, n: nice, q, on: false, at: now });
      const y = know(s, k, nice); y.no = false;
      if (!have) { y.adds.push(now); y.adds = y.adds.slice(-20); }
      out.push(k);
    }
    trim(s);
    return out;
  }
  const tap = (s, k) => { if (s.known[k]) s.known[k].taps++; };
  // taken straight off again = added by mistake: that add doesn't count
  function drop(s, k, now = Date.now()) {
    const x = s.items.find((i) => i.k === k); if (!x) return;
    s.items = s.items.filter((i) => i !== x);
    const y = s.known[k]; if (y && now - x.at < 6e5) { y.adds = y.adds.filter((t) => t !== x.at); if (!y.adds.length && !y.buys.length) delete s.known[k]; }
  }
  function forget(s, k) {
    delete s.looks[k];
    for (const p of Object.keys(s.pairs)) if (p.split('|').includes(k)) delete s.pairs[p];
    if (CAT[k]) s.known[k] = { n: CAT[k].n, adds: [], buys: [], taps: 0, no: true }; else delete s.known[k];
  }

  // ---------- what you are looking at: only the food names are kept, never the note ----------
  function look(s, title, text, now = Date.now()) {
    const t = ` ${String(`${title}\n${text}`).slice(0, 20000).toLowerCase().replace(/[’']/g, '').replace(/[^\p{L}\p{N}%&]+/gu, ' ')} `.split(' ').map((w) => keyOf(w)).join(' ');
    const hits = [...new Set([...Object.keys(CAT), ...Object.keys(s.known)])].filter((k) => k.length > 2 && ` ${t} `.includes(` ${k.split(' ').map(keyOf).join(' ')} `));
    if (hits.length < 2) return 0; // (one stray word, like an apple in a tech note, is not a recipe)
    for (const k of hits) s.looks[k] = { at: now, t: String(title || 'a note').slice(0, 40) };
    for (const k of Object.keys(s.looks)) if (now - s.looks[k].at > LOOK) delete s.looks[k];
    return hits.length;
  }

  // ---------- the guesses ----------
  const fits = (s, k) => { const kind = CAT[k]?.kind || ''; return !kind || s.style === 'any' || (s.style === 'veggie' && kind === 'd'); };
  function every(buys) {
    if (buys.length < 2) return 0;
    const g = buys.slice(1).map((t, i) => t - buys[i]).filter((x) => x > DAY / 2).sort((a, b) => a - b);
    return g.length ? g[g.length >> 1] : 0;
  }
  function guess(s, { now = Date.now(), focus = '', q = '', max = 12 } = {}) {
    const onList = new Set(s.items.map((x) => x.k)), want = keyOf(q), out = [];
    for (const k of new Set([...Object.keys(CAT), ...Object.keys(s.known)])) {
      if (onList.has(k)) continue;
      const y = s.known[k], mine = !!y && (y.adds.length > 0 || y.buys.length > 0), n = y?.n || CAT[k].n;
      if (want) { if (!k.split(' ').some((w) => w.startsWith(want)) && !k.startsWith(want)) continue; }
      else if (s.sess.hide[k] || y?.no || (!mine && !fits(s, k))) continue;
      let p = CAT[k] ? 0.6 - CAT[k].i / 200 : 0, why = CAT[k] ? 'common pick' : '', top = 0;
      const up = (v, w) => { p += v; if (v > top) { top = v; why = w; } };
      if (mine) {
        up(Math.log2(1 + y.buys.length + y.adds.length / 2) + Math.min(0.6, y.taps / 10), 'you get this often');
        if (y.buys.length + y.adds.length < 3) why = 'you got this before';
        const e = every(y.buys), since = now - (y.buys[y.buys.length - 1] || 0), days = Math.round(since / DAY);
        if (y.buys.length) {
          const r = since / (e || 7 * DAY);
          if (r < 0.6) p -= 6; // (just bought)
          else if (e && r >= 0.85) up(4 * Math.min(r, 1.5), `every ${Math.max(1, Math.round(e / DAY))} days · last ${days} days ago`);
        }
      }
      let best = 0, by = '';
      for (const a of new Set([...onList, focus].filter(Boolean))) {
        const c = s.pairs[pk(a, k)] || 0, base = Math.max(1, s.known[a]?.buys.length || 0);
        const v = ((c >= 2 ? 3.5 * Math.min(1, c / base) : c ? 0.8 : 0) + (GO[a]?.has(k) ? 1.6 : 0)) * (a === focus ? 2.5 : 1);
        if (v > best) { best = v; by = a; }
      }
      if (best) up(best, `goes with ${(s.known[by]?.n || CAT[by]?.n || by).toLowerCase()}`);
      const l = s.looks[k]; if (l && now - l.at < LOOK) up(5 * (1 - (now - l.at) / LOOK / 2), l.t ? `in “${l.t}”` : 'in a note you had open');
      out.push({ k, n, why, p });
    }
    return out.sort((a, b) => b.p - a.p || (a.k < b.k ? -1 : 1)).filter((x) => want || x.p > -1).slice(0, max);
  }
  // a phone starting empty (new phone, new address) takes over the laptop's spare copy; what it has itself wins
  function merge(mine, copy) {
    const a = clean(mine), b = clean(copy);
    for (const x of b.items) if (!a.items.some((y) => y.k === x.k)) a.items.push(x);
    for (const [k, x] of Object.entries(b.known)) {
      const y = a.known[k]; if (!y) { a.known[k] = x; continue; }
      for (const f of ['adds', 'buys']) y[f] = [...new Set([...x[f], ...y[f]])].sort((p, q) => p - q).slice(-20);
      y.taps = Math.max(x.taps, y.taps);
    }
    for (const [k, v] of Object.entries(b.pairs)) a.pairs[k] = Math.max(v, a.pairs[k] || 0);
    a.style ||= b.style;
    return a;
  }
  // the spare copy: no note titles
  const forLaptop = (s) => ({ v: 1, items: s.items, known: s.known, pairs: s.pairs, style: s.style });
  return { fresh, clean, keyOf, touch, finish, hide, put, tap, drop, forget, look, guess, merge, forLaptop, IDLE };
});
