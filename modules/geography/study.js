// GEOGRAPHY study: learn a few places, find them again by pinning, then meet them again just before you would forget them.
// When each one comes back is worked out in srs.js. This file holds the saved cards (GEO.study) and the screens:
//   study (the plan), session (learn, pin, choose, type, look-alikes), reviews (what is due and when), mymap (the map lights up).
(() => {
  const GEO = window.GEO, S = window.GeoSRS, L = window.GeoLogic, store = GEO.store;
  GEO.screens = GEO.screens || {};

  // ---------- saved cards ----------
  const saved = () => store.get('cards', null) || store.set('cards', {});
  // Petra the landmark and Petra the lost city are one place to learn: they share one card, kept under whichever came first.
  let fam = new Map(); // id -> every id of that spot, only where there is more than one
  function link(items) { fam = new Map(); for (const [id, l] of L.twins(items, true)) { const all = new Set([id, ...l, ...l.flatMap((x) => fam.get(x) || [])]); for (const x of all) fam.set(x, [...all]); } }
  const owner = (id) => { const f = fam.get(id), all = saved(); return f && !(all[id] && all[id].s) ? f.find((x) => all[x] && all[x].s) || id : id; };
  const card = (id) => saved()[owner(id)];
  const cards = () => { const all = saved(); if (!fam.size) return all; const v = Object.assign({}, all); for (const id of fam.keys()) if (!v[id]) { const o = owner(id); if (o !== id) v[id] = all[o]; } return v; }; // as if each had its own
  const one = (items) => { const seen = new Set(); return items.filter((it) => { if (seen.has(it.id)) return false; for (const x of fam.get(it.id) || [it.id]) seen.add(x); return true; }); };
  const saveCard = (id, c) => { const all = saved(); all[owner(id)] = c; store.set('cards', all); };
  const missed = () => store.get('missed', []);
  const setMissed = (l) => store.set('missed', [...new Set(l)].slice(-300));
  const today = () => S.dayNum();
  const perDay = () => store.get('set.newPerDay', 15);
  const newToday = () => { const d = store.get('study.day', null); return d && d.key === L.dayKey() ? d.n : 0; };
  const room = () => Math.max(0, perDay() - newToday());
  const missedIn = (items) => { const m = new Set(missed()); return items.filter((it) => (fam.get(it.id) || [it.id]).some((x) => m.has(x))).map((it) => it.id); };
  const perSession = () => Math.min(40, Math.max(5, +store.get('set.study.size', 15) || 15));
  const ask = (t) => { const st = store.get('set.study.types', null), on = Object.assign({ pin: 1, choice: 1, type: 1 }, st && typeof st === 'object' && !Array.isArray(st) ? st : {}); return on[t] ? t : ['pin', 'choice', 'type'].find((x) => on[x]) || 'pin'; }; // a way he switched off becomes one he kept
  const planOpts = (items) => ({ missed: missedIn(items), first: store.get('set.first', null), forced: store.get('study.forced', {}) });

  function grade(it, g) { // one answer, saved
    const spot = fam.get(it.id) || [it.id], before = card(it.id) || null, wasMissed = missed().some((x) => spot.includes(x)), fresh = !before || !before.s;
    saveCard(it.id, S.answer(before, g, today()));
    if (wasMissed) setMissed(missed().filter((x) => !spot.includes(x)));
    const counts = fresh && !wasMissed;
    if (counts) store.set('study.day', { key: L.dayKey(), n: newToday() + 1 });
    return before;
  }
  function regrade(it, before, g) { saveCard(it.id, S.answer(before, g, today())); }
  function fromGame(it, pts) { // everything missed in a game joins the study queue
    if (pts >= 4000) return;
    const c = card(it.id);
    if (c && c.s) saveCard(it.id, pts < 2800 && c.last !== today() ? S.answer(c, S.AGAIN, today()) : Object.assign({}, c, { due: Math.min(c.due, today()) }));
    else setMissed([...missed(), it.id]);
  }
  const known = (ids) => { const c = cards(); return ids.filter((id) => c[id] && c[id].s); };
  GEO.study = {
    cards, fromGame, missed, link, one,
    due: (items) => S.dueList(cards(), one(items).map((it) => it.id), today()).length + missed().filter((id) => items.some((it) => it.id === id)).length,
    mastery: (id) => S.mastery(card(id), today()),
  };
  const dayWord = (n) => (n <= 0 ? 'today' : n === 1 ? 'tomorrow' : n < 14 ? `in ${n} days` : n < 60 ? `in ${Math.round(n / 7)} weeks` : n < 700 ? `in ${Math.round(n / 30)} months` : `in ${Math.round(n / 365)} years`);
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many || one + 's'}`;

  // ---------- the plan ----------
  GEO.screens.study = (ctx) => {
    const { h, btn, icon } = GEO.ui;
    const top = h('div', { class: 'geo-stack' }), plan = h('section', { class: 'geo-card' });
    const picker = ctx.picker({ onChange: draw });
    ctx.page(h('div', { class: 'geo-col' }, top, h('section', { class: 'geo-card' }, h('h2', { class: 'geo-h' }, 'What to study'), picker.el), plan), { title: 'STUDY', tab: 'study' });

    function draw() {
      const pool = ctx.pool(), each = one(pool), ids = each.map((it) => it.id), f = S.forecast(cards(), ids, today()), miss = missedIn(each).length;
      const fresh = S.pickNew(each, cards(), room(), planOpts(each)).length - miss, pairs = pairsOf(pool, ctx.byId).length, seen = known(ids).length;
      const parts = [f.now ? `${plural(f.now, 'place')} to review` : '', miss ? `${miss} missed in the game` : '', fresh > 0 ? `${fresh} new` : ''].filter(Boolean);
      const none = !parts.length;
      const why = !pool.length ? 'Nothing matches these switches. Turn on another category, region or level below.'
        : room() === 0 && seen < ids.length ? `That is your ${perDay()} new places for today. ${f.next !== null ? `The next review is ${dayWord(f.next)}.` : ''}`
          : f.next !== null ? `Nothing is due. The next review is ${dayWord(f.next)}.` : 'Nothing to study with these switches.';
      top.replaceChildren(
        h('button', { class: 'geo-big daily', disabled: none, dataset: { act: 'start' }, onclick: () => ctx.go('session', { kind: 'mix' }) },
          h('span', { class: 'geo-big-t' }, none ? 'ALL DONE' : 'START'), h('span', { class: 'geo-big-s' }, none ? why : parts.join(', '))),
        h('div', { class: 'geo-quad' },
          tile('reviews', 'clock', 'Reviews', f.now ? `${f.now} due now` : f.tomorrow ? `${f.tomorrow} tomorrow` : 'what is due, and when', false, () => ctx.go('reviews')),
          tile('drill', 'twins', 'Look-alikes', pairs ? plural(pairs, 'pair') : 'none in this set', !pairs, () => ctx.go('session', { kind: 'drill' })),
          tile('choice', 'list', 'Choose a name', 'four answers', pool.length < 4, () => ctx.go('session', { kind: 'choice' })),
          tile('type', 'keys', 'Type the name', 'no help', !pool.length, () => ctx.go('session', { kind: 'type' }))));
      const regs = S.regionPlan(pool, cards(), planOpts(pool)), cats = [...new Set(regs.map((r) => r.cat))];
      plan.replaceChildren(h('h2', { class: 'geo-h' }, 'Where you are'), h('p', { class: 'geo-small' }, 'One region at a time. The next one opens when about 80% of this one was right last time.'),
        ...cats.map((c) => {
          const list = regs.filter((r) => r.cat === c), cur = list.find((r) => r.open && !r.passed) || list[list.length - 1], nextR = list[list.indexOf(cur) + 1], cat = GEO.CATS.find((x) => x.id === c), passed = list.filter((r) => r.passed).length;
          return h('div', { class: 'geo-plan' }, h('div', { class: 'geo-plan-t' }, icon('cat-' + c), h('b', {}, cat.label), h('span', {}, list.length > 1 ? `${cur.region}, ${passed} of ${plural(list.length, 'region')} done` : cur.region)),
            h('div', { class: 'geo-meter', role: 'img', 'aria-label': `${cur.right} of ${cur.total} right` }, h('i', { style: `width:${100 * cur.right / cur.total}%` }), h('u', {})),
            h('div', { class: 'geo-plan-b' }, h('span', {}, `${cur.right} of ${cur.total} right`),
              nextR && !nextR.open ? btn(`Open ${nextR.region} now`, { cls: 'quiet', onclick: () => { store.set('study.forced', Object.assign({}, store.get('study.forced', {}), { [`${c}|${nextR.region}`]: 1 })); draw(); } }) : null));
        }));
      plan.hidden = !cats.length;
    }
    const tile = (act, ic, t, s, off, fn) => h('button', { class: 'geo-big geo-tile', disabled: off, dataset: { act }, onclick: fn }, icon(ic), h('span', { class: 'geo-big-t' }, t), h('span', { class: 'geo-big-s' }, s));
    draw();
    return { refresh: draw };
  };

  // ---------- what is due, and when ----------
  GEO.screens.reviews = (ctx) => {
    const { h, btn } = GEO.ui, t = today(), all = one(ctx.items.filter((it) => (card(it.id) || {}).s)), days = new Map();
    for (const it of all) { const d = Math.max(0, card(it.id).due - t); if (!days.has(d)) days.set(d, []); days.get(d).push(it); }
    const name = (d) => { if (d === 0) return 'Today'; if (d === 1) return 'Tomorrow'; const x = new Date(); x.setDate(x.getDate() + d); return x.toLocaleDateString('en-US', d < 7 ? { weekday: 'long' } : { weekday: 'short', month: 'short', day: 'numeric' }); };
    const miss = missed().map((id) => ctx.byId.get(id)).filter(Boolean), now = (days.get(0) || []).length, soon = [...days.keys()].sort((a, b) => a - b), big = Math.max(1, ...[...days.values()].map((l) => l.length));
    const next = soon.find((d) => d > 0);
    const say = now ? `${plural(now, 'place is', 'places are')} due now.` : all.length ? `Nothing is due now. The next ${next === undefined ? 'review is not set' : `review is ${dayWord(next)}`}.` : 'No reviews yet. Learn a few places first, then they show up here.';
    const row = (d, list) => h('details', { class: 'geo-due' }, h('summary', {}, h('span', { class: 'geo-due-d' }, name(d)), h('span', { class: 'geo-meter' }, h('i', { style: `width:${100 * list.length / big}%` })), h('b', {}, list.length)),
      h('p', { class: 'geo-small' }, list.map((it) => it.name).sort().join(', ')));
    ctx.page(h('div', { class: 'geo-col' },
      h('section', { class: 'geo-card' }, h('p', { class: 'geo-say' }, say), miss.length ? h('p', {}, `${plural(miss.length, 'place')} missed in the game ${miss.length === 1 ? 'is' : 'are'} waiting too: ${miss.slice(0, 12).map((it) => it.name).join(', ')}${miss.length > 12 ? ' and more' : ''}.`) : null,
        h('div', { class: 'geo-acts' }, btn(now || miss.length ? 'REVIEW NOW' : 'LEARN NEW PLACES', { main: true, act: 'review-now', onclick: () => (now || miss.length ? ctx.go('session', { kind: 'review' }) : ctx.go('study')) }))),
      all.length ? h('section', { class: 'geo-card' }, h('h2', { class: 'geo-h' }, 'When they come back'), ...soon.slice(0, 21).map((d) => row(d, days.get(d))), soon.length > 21 ? h('p', { class: 'geo-small' }, `${plural(soon.slice(21).reduce((a, d) => a + days.get(d).length, 0), 'place')} later than that.`) : null,
        h('p', { class: 'geo-small' }, 'Every right answer makes the wait longer. A wrong one brings the place back today.')) : null), { title: 'REVIEWS', back: 'study' });
    return {};
  };

  // ---------- building a session ----------
  function pairsOf(pool, byId) { // look-alikes, both ways round counted once
    const out = [], seen = new Set();
    for (const it of pool) for (const id of it.confuse || []) { const o = byId.get(id), k = [it.id, id].sort().join('|'); if (o && o.id !== it.id && o.name !== it.name && !seen.has(k)) { seen.add(k); out.push([it, o]); } }
    return out;
  }
  function build(ctx, a, rnd) {
    const pool = ctx.pool(), get = (ids) => ids.map((id) => ctx.byId.get(id)).filter(Boolean), steps = [];
    const asReview = (it) => { const n = (card(it.id) || {}).n || 0; return { it, type: ask(n % 4 === 2 ? 'choice' : n % 4 === 3 ? 'type' : 'pin') }; };
    if (a.kind === 'drill') return L.shuffle(pairsOf(pool, ctx.byId), rnd).slice(0, 8).map((p) => ({ type: 'pair', pair: L.shuffle(p, rnd), it: p[rnd() < 0.5 ? 0 : 1] }));
    if (a.kind === 'choice' || a.kind === 'type') {
      const mine = pool.filter((it) => card(it.id)), from = mine.length >= 8 ? mine : pool.slice().sort((x, y) => x.lvl - y.lvl).slice(0, Math.max(30, mine.length));
      return L.pickRounds(from, 10, rnd, [], ctx.twins).map((it) => ({ it, type: a.kind, quiz: true }));
    }
    let due = [], fresh = [];
    if (a.kind === 'missed') { const l = get(a.ids); fresh = l.filter((it) => !(card(it.id) || {}).s); due = l.filter((it) => (card(it.id) || {}).s); }
    else {
      due = L.distinct(get(S.dueList(cards(), one(a.kind === 'review' ? ctx.items : pool).map((it) => it.id), today())), ctx.twins).slice(0, perSession());
      if (a.kind === 'review') fresh = L.distinct(get(missed()).filter((it) => !(card(it.id) || {}).s), ctx.twins, due.map((it) => it.id)).slice(0, 9);
      else { // two names for one spot never meet in one session; the second simply waits for a later one
        const l = one(pool), o = planOpts(l), n = Math.min(6, room()), got = L.distinct(S.pickNew(l, cards(), n * 3, o), ctx.twins, due.map((it) => it.id)), was = (it) => o.missed.includes(it.id);
        fresh = [...got.filter(was), ...got.filter((it) => !was(it)).slice(0, n)].slice(0, 9);
      }
    }
    if (a.kind === 'missed') { fresh = L.distinct(fresh, ctx.twins); due = L.distinct(due, ctx.twins, fresh.map((it) => it.id)); }
    const rev = a.kind === 'missed' ? due.map((it) => ({ it, type: ask('pin') })) : due.map(asReview);
    for (let i = 0; i < fresh.length; i += 3) { // learn three, do something else, then find those three
      const three = fresh.slice(i, i + 3);
      steps.push(...three.map((it) => ({ it, type: 'learn' })), ...rev.splice(0, 3), ...L.shuffle(three, rnd).map((it) => ({ it, type: ask('pin') })));
    }
    return steps.concat(rev);
  }

  // ---------- one session ----------
  GEO.screens.session = (ctx, args) => {
    const { h, btn, icon } = GEO.ui, map = ctx.map, GM = window.GeoMath, rnd = L.rng((Date.now() ^ (Math.random() * 1e9)) >>> 0);
    let steps = build(ctx, args, rnd), at = 0, phase = '', guess = null, dead = false, answered = 0, right = 0, learned = 0;
    const wrong = new Map();
    if (!steps.length) { ctx.toast('Nothing to study here right now.'); setTimeout(() => ctx.go('study')); return {}; }
    ctx.stage(); map.setGlobe(false);
    ctx.onTap = (lon, lat) => { if (phase === 'shown' || phase === 'learn') ctx.dispute(lon, lat); if (phase === 'pin') { guess = ctx.lastPin = [lon, lat]; map.pin('guess', { lon, lat, kind: 'guess' }); pinPanel(); } };
    ctx.onKey = (e) => {
      if (phase === 'choice' && /^[1-4]$/.test(e.key)) { const b = ctx.el.querySelectorAll('.geo-opts button')[e.key - 1]; if (b) b.click(); return; }
      if (e.key !== 'Enter' || (e.target && e.target.closest && e.target.closest('button,input,textarea,a'))) return;
      e.preventDefault(); if (phase === 'pin') confirm(); else if (phase === 'learn' || phase === 'shown') next();
    };
    const st = () => steps[at];
    const regionMates = (it) => ctx.items.filter((o) => o.cat === it.cat && o.region === it.region);
    const frame = (it) => L.mapInPlay(regionMates(it), it.region && L.BOX[it.region] ? [it.region] : []);
    function around(it, n) { // the place with its nearest neighbours in view, so you learn where it sits
      const near = ctx.items.filter((o) => o.cat === it.cat && o.id !== it.id).map((o) => [GM.miles([o.lon, o.lat], [it.lon, it.lat]), o]).sort((a, b) => a[0] - b[0]).slice(0, n || 4).map((x) => [x[1].lon, x[1].lat]);
      const b = L.boxOf([[it.lon, it.lat], ...near]), big = it.shape ? 7 : 3, w = Math.min(50, Math.max(big, (b[2] - b[0]) * 0.2)), v = Math.min(30, Math.max(big * 0.7, (b[3] - b[1]) * 0.2));
      // keep it centred on the place itself
      const dx = Math.min(60, Math.max(it.lon - b[0], b[2] - it.lon, 0) + w), dy = Math.min(35, Math.max(it.lat - b[1], b[3] - it.lat, 0) + v);
      return [[it.lon - dx, Math.max(-84, it.lat - dy)], [it.lon + dx, Math.min(84, it.lat + dy)]];
    }
    function clearMap() { for (const id of ['guess', 'answer', 'a', 'b']) map.pin(id, null); map.line('miss', null); map.glow({}); map.labels(false); }
    const fitBox = (b, ms) => ctx.afterSheet(() => { if (!dead) map.fit(b, ms); });
    const showRegion = (it) => { const p = frame(it); const b = L.BOX[it.region]; ctx.afterSheet(() => { if (!dead) ctx.frame(p.box, 350, ctx.lastPin ? ctx.lastPin[0] : b && p.world ? (b[0] + b[2]) / 2 : p.world ? 15 : undefined); }); };

    function bar(it, title, sub, pic) {
      const cat = GEO.CATS.find((c) => c.id === it.cat);
      ctx.hud(h('div', { class: 'geo-bar' }, btn('', { icon: 'close', cls: 'geo-ic', label: 'Stop studying', onclick: () => ctx.go('study') }),
        h('span', { class: 'geo-meter wide', role: 'img', 'aria-label': `Step ${at + 1} of ${steps.length}` }, h('i', { style: `width:${100 * at / steps.length}%` })), h('span', { class: 'geo-score' }, `${at + 1}/${steps.length}`)),
      h('div', { class: 'geo-ask' + (pic ? ' has-pic' : '') }, pic ? h('button', { class: 'geo-ask-pic flag', 'aria-label': 'Make the picture bigger', onclick: () => ctx.zoomPic(GEO.asset(it.pic), 'A flag') }, h('img', { src: GEO.asset(it.pic), alt: 'A flag', draggable: 'false', onerror: lost(it) })) : null,
        h('div', { class: 'geo-ask-t' }, h('span', { class: 'geo-ask-k' }, icon('cat-' + it.cat), cat ? cat.label : ''), title ? h('strong', {}, title) : null, sub ? h('span', { class: 'geo-ask-q' }, sub) : null)));
    }
    const noPic = new Set(); // flags whose picture is not on this device yet: ask about the country itself instead
    const flagOf = (it) => it.cat === 'flags' && !!it.pic && !noPic.has(it.id);
    function lost(it) { return () => { noPic.add(it.id); if (!dead && phase !== 'shown') run(); }; }

    function run() {
      const s = st(), it = s.it; guess = null; clearMap();
      if (s.type === 'learn') return learn(it);
      if (s.type === 'pair') return pair(s);
      if (s.type === 'choice') return choice(it);
      if (s.type === 'type') return typing(it);
      phase = 'pin';
      bar(it, flagOf(it) ? null : L.askName(it), flagOf(it) ? 'Whose flag is this? Pin the country.' : 'Pin it on the map', flagOf(it));
      pinPanel(); showRegion(it);
    }
    function learn(it) {
      phase = 'learn'; learned++;
      bar(it, it.name, 'New place'); map.labels(true);
      if (it.shape) map.glow({ [it.shape]: 1 }); map.pin('answer', { lon: it.lon, lat: it.lat, kind: 'answer', label: it.name });
      ctx.sheet(h('div', { class: 'geo-play shown' }, h('div', { class: 'geo-scroll' }, ctx.placeCard(it, { tip: true, own: true })),
        h('div', { class: 'geo-acts' }, ctx.infoBtn(it), btn('GOT IT', { main: true, cls: 'geo-go', act: 'got', onclick: next }))));
      fitBox(around(it), 900);
    }
    function pinPanel() {
      ctx.sheet(h('div', { class: 'geo-play' }, h('div', { class: 'geo-acts' }, btn('I do not know', { cls: 'quiet', act: 'dunno', onclick: () => done(S.AGAIN, 'Now you will') }), btn(guess ? 'CONFIRM' : 'TAP THE MAP', { main: true, cls: 'geo-go', act: 'confirm', disabled: !guess, onclick: confirm }))));
    }
    function confirm() {
      if (phase !== 'pin' || !guess) return;
      const it = st().it, miles = Math.max(0, GM.distance(it, guess[0], guess[1])), pts = L.placePoints(miles, frame(it).D, 0), hit = miles < 0.05, land = ctx.landed(...guess);
      const g = S.gradePin(pts), alive = () => !dead && phase === 'shown' && !!st() && st().it === it;
      done(g, hit ? 'Right on it' : g === S.GOOD ? `Close enough: ${L.distText(miles, ctx.unit())} away` : `${L.distText(miles, ctx.unit())} away`, land);
      if (land && miles > 60) map.pin('guess', { lon: guess[0], lat: guess[1], kind: 'guess', label: 'You: ' + land.short });
      if (!(hit && it.shape)) GEO.look.fly(map, 'miss', guess, [it.lon, it.lat], hit ? '' : L.distText(miles, ctx.unit()), alive);
      if (hit || pts >= 4900) setTimeout(() => { if (alive()) GEO.look.burst(ctx, it.lon, it.lat); }, ctx.calm() ? 60 : 840);
    }
    function distract(it) {
      const same = ctx.twins.get(it.id) || [], ok = (o) => o.id !== it.id && o.name !== it.name && o.cat === it.cat && !same.includes(o.id), out = (it.confuse || []).map((id) => ctx.byId.get(id)).filter((o) => o && ok(o)).slice(0, 2);
      const mates = ctx.items.filter((o) => ok(o) && !out.includes(o)).map((o) => [GM.miles([o.lon, o.lat], [it.lon, it.lat]) * (0.6 + rnd()), o]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
      for (const o of mates) { if (out.length >= 3) break; if (!out.some((x) => x.name === o.name)) out.push(o); }
      return out;
    }
    function spot(it) { // point at it without saying its name
      if (flagOf(it)) return showRegion(it);
      if (it.shape) map.glow({ [it.shape]: 1 }); map.pin('answer', { lon: it.lon, lat: it.lat, kind: 'due' });
      const p = frame(it); fitBox([[p.box[0], p.box[1]], [p.box[2], p.box[3]]], 500);
    }
    function choice(it) {
      phase = 'choice'; spot(it);
      bar(it, flagOf(it) ? 'Whose flag is this?' : it.cat === 'history' ? 'What happened here?' : 'What is this place?', 'Choose the name', flagOf(it));
      const opt = L.shuffle([it, ...distract(it)], rnd);
      ctx.sheet(h('div', { class: 'geo-play' }, h('div', { class: 'geo-opts' }, ...opt.map((o, i) => h('button', { dataset: o === it ? { act: 'right' } : {}, onclick: () => { if (phase !== 'choice') return; done(o === it ? S.GOOD : S.AGAIN, o === it ? 'Right' : `That is ${it.name}, not ${o.name}`); } }, h('kbd', {}, i + 1), L.askName(o))))));
    }
    function typing(it) {
      phase = 'type'; spot(it);
      bar(it, flagOf(it) ? 'Whose flag is this?' : it.cat === 'history' ? 'What happened here?' : 'What is this place?', 'Type the name', flagOf(it));
      const input = h('input', { class: 'geo-input', type: 'text', autocomplete: 'off', autocapitalize: 'words', spellcheck: 'false', enterkeyhint: 'done', 'aria-label': 'Name of the place', placeholder: 'Name' });
      const go = () => { if (phase !== 'type' || !input.value.trim()) return; const ok = L.nameOk(input.value, it, ctx.items.filter((o) => o.id !== it.id && o.cat === it.cat).map((o) => o.name)); input.blur(); done(ok ? S.GOOD : S.AGAIN, ok ? 'Right' : `You typed ${input.value.trim()}. This is ${it.name}`); };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); go(); } });
      ctx.sheet(h('div', { class: 'geo-play' }, input, h('div', { class: 'geo-acts' }, btn('I do not know', { cls: 'quiet', act: 'dunno', onclick: () => done(S.AGAIN, `This is ${it.name}`) }), btn('CHECK', { main: true, cls: 'geo-go', act: 'check', onclick: go }))));
      if (!ctx.phone && !ctx.narrow()) input.focus({ preventScroll: true });
    }
    function pair(s) {
      phase = 'pair'; const [a, b] = s.pair, it = s.it, flags = flagOf(a) && flagOf(b);
      bar(it, `Which one is ${L.askName(it)}?`, 'These two are easy to mix up');
      if (!flags) {
        const g = {}; if (a.shape) g[a.shape] = 0.85; if (b.shape) g[b.shape] = 0.4; map.glow(g);
        map.pin('a', { lon: a.lon, lat: a.lat, kind: 'a', label: 'A' }); map.pin('b', { lon: b.lon, lat: b.lat, kind: 'b', label: 'B' });
      }
      const x = L.boxOf([[a.lon, a.lat], [b.lon, b.lat]]), far = Math.max(x[2] - x[0], x[3] - x[1]), w = far < 10 ? far * 1.2 + 0.2 : far * 0.4, v = w * 0.8; // close together: zoom in until A and B stand apart
      const pick = (o) => () => {
        if (phase !== 'pair') return; const ok = o === it, other = it === a ? b : a;
        if (!ok) { wrong.set(it.id, it); const c = card(it.id); if (c && c.s) saveCard(it.id, Object.assign({}, c, { due: today(), ok: 0 })); else setMissed([...missed(), it.id]); }
        phase = 'shown'; answered++; if (ok) right++;
        map.pin('a', { lon: a.lon, lat: a.lat, kind: 'a', label: a.name }); map.pin('b', { lon: b.lon, lat: b.lat, kind: 'b', label: b.name });
        const line = (p) => { const t = (p.tips || [])[0]; return h('div', { class: 'geo-twin' }, flags ? h('img', { src: GEO.asset(p.pic), alt: '' }) : null, h('b', {}, p.name), h('p', {}, t ? t.t : p.fact || '')); };
        ctx.sheet(h('div', { class: 'geo-play shown' }, h('div', { class: 'geo-scroll' }, verdict(ok, ok ? 'Right' : 'The other one'), line(it), line(other)), h('div', { class: 'geo-acts' }, btn('NEXT', { main: true, cls: 'geo-go', act: 'next', onclick: next }))));
      };
      const opt = (o, t) => h('button', { class: flags ? 'pic' : '', dataset: { act: o === it ? 'right' : 'wrong' }, onclick: pick(o) }, flags ? h('img', { src: GEO.asset(o.pic), alt: `Flag ${t}`, onerror: lost(o) }) : h('b', { class: 'geo-ab ' + t.toLowerCase() }, t));
      ctx.sheet(h('div', { class: 'geo-play' }, h('div', { class: 'geo-opts two' }, opt(a, 'A'), opt(b, 'B'))));
      fitBox([[x[0] - w, Math.max(-84, x[1] - v)], [x[2] + w, Math.min(84, x[3] + v)]], 600);
    }
    const verdict = (ok, t) => h('p', { class: 'geo-verdict ' + (ok ? 'good' : 'bad') }, icon(ok ? 'check' : 'close'), t);

    function done(g, text, land) {
      const s = st(), it = s.it, hard = g === S.HARD; phase = 'shown'; answered++;
      const before = grade(it, g); let now = g;
      const again = () => { const next = steps.slice(at + 1); if (!next.some((x) => x.it.id === it.id && x.type !== 'learn')) steps.splice(Math.min(steps.length, at + 4), 0, { it, type: ask('pin'), again: true }); };
      if (g === S.AGAIN) { wrong.set(it.id, it); again(); } else right++;
      bar(it, it.name, null, flagOf(it));
      ctx.names(true); if (it.shape) map.glow({ [it.shape]: 1 }); map.pin('answer', { lon: it.lon, lat: it.lat, kind: 'answer', label: it.name });
      const when = h('p', { class: 'geo-when' });
      const tell = () => { const c = card(it.id), d = c.due - today(); when.replaceChildren(h('span', {}, now === S.AGAIN ? 'You will see it again in a moment.' : `Comes back ${dayWord(d)}.`), ...(now === S.AGAIN || s.again ? [] : [chip('I was guessing', S.AGAIN), now === S.EASY ? null : chip('Too easy', S.EASY)].filter(Boolean))); };
      const chip = (t, v) => h('button', { class: 'geo-chip small', onclick: () => { if (v === S.AGAIN) { right--; wrong.set(it.id, it); again(); } now = v; regrade(it, before, v); tell(); } }, t);
      tell();
      ctx.sheet(h('div', { class: 'geo-play shown' }, h('div', { class: 'geo-scroll' }, verdict(g !== S.AGAIN, hard ? `Nearly. ${text}` : text), ctx.landedRow(land), when, ctx.placeCard(it, { short: true, tip: true, own: true })),
        h('div', { class: 'geo-acts' }, ctx.infoBtn(it), btn('NEXT', { main: true, cls: 'geo-go', act: 'next', onclick: next }))));
      if (guess) { const b = L.boxOf([guess, [it.lon, it.lat]]), n = around(it, 2); fitBox([[Math.min(b[0] - 3, n[0][0]), Math.max(-84, Math.min(b[1] - 3, n[0][1]))], [Math.max(b[2] + 3, n[1][0]), Math.min(84, Math.max(b[3] + 3, n[1][1]))]], 700); } else fitBox(around(it), 700);
    }
    function next() { if (dead || (phase !== 'learn' && phase !== 'shown')) return; at++; if (at < steps.length) run(); else finish(); }

    function finish() {
      phase = 'over'; clearMap(); store.flush();
      const more = args.kind === 'mix' || args.kind === 'review' ? build(ctx, args, rnd).length : 0, f = S.forecast(cards(), one(ctx.items).map((it) => it.id), today());
      ctx.hud(h('div', { class: 'geo-bar' }, btn('', { icon: 'close', cls: 'geo-ic', label: 'Back to study', onclick: () => ctx.go('study') }), h('span', { class: 'geo-bar-t' }, 'SESSION DONE')));
      ctx.sheet(h('div', { class: 'geo-play over' }, h('div', { class: 'geo-scroll' },
        h('div', { class: 'geo-sum' }, answered ? GEO.look.ring(right / answered, `${right} of ${answered} right`) : null, h('div', { class: 'geo-total' }, h('b', {}, `${right} of ${answered}`), h('small', {}, `right${learned ? `, ${learned} new` : ''}`), answered ? h('strong', { class: 'geo-grade' }, right === answered ? 'All of them' : right >= answered * 0.8 ? 'Nearly all' : right >= answered * 0.5 ? 'Getting there' : 'They will stick') : null)),
        wrong.size ? h('p', {}, 'Worth another look: ', [...wrong.values()].map((it) => it.name).join(', ') + '.') : answered ? h('p', {}, 'Nothing missed.') : null,
        h('p', { class: 'geo-small' }, `Due now: ${f.now}. Tomorrow: ${f.tomorrow}. Within a week: ${f.week}.`)),
      h('div', { class: 'geo-acts' }, btn('MY MAP', { act: 'mymap', onclick: () => ctx.go('mymap') }), more || args.kind === 'drill' || args.kind === 'choice' || args.kind === 'type' ? btn('KEEP GOING', { main: true, cls: 'geo-go', act: 'more', onclick: () => ctx.go('session', args) }) : btn('DONE', { main: true, cls: 'geo-go', act: 'finish', onclick: () => ctx.go('study') }))));
      const g = {}; for (const s of steps) if (s.it.shape) g[s.it.shape] = Math.max(0.15, GEO.study.mastery(s.it.id)); map.glow(g);
    }
    run();
    return { destroy() { dead = true; clearMap(); }, debug: () => ({ phase, at, n: steps.length, steps: steps.map((x) => ({ type: x.type, id: x.it.id })), step: steps[at], right, answered }) };
  };

  // ---------- my map: it lights up as you master places ----------
  GEO.screens.mymap = (ctx) => {
    const { h, btn, icon } = GEO.ui, map = ctx.map, t = today(), has = GEO.CATS.filter((c) => ctx.items.some((it) => it.cat === c.id));
    let only = null, open = !ctx.narrow(); const WORLD = [[-170, -56], [190, 76]];
    ctx.stage({ tab: 'mymap' }); map.labels(true); map.setGlobe(false);
    const m = (it) => S.mastery(card(it.id), t);
    function draw() {
      const glow = {}, pts = [];
      for (const it of only ? ctx.items : one(ctx.items)) {
        if (only && it.cat !== only) continue; const v = m(it); if (!v) continue;
        if (it.shape && (it.cat === 'countries' || it.cat === 'states')) glow[it.shape] = Math.max(glow[it.shape] || 0, v);
        else pts.push({ lon: it.lon, lat: it.lat, kind: v >= 0.5 ? 'lit' : 'due', label: it.name, data: it });
      }
      map.glow(glow); map.markers('mine', pts, ctx.openMarker);
      const rows = has.map((c) => { const l = ctx.items.filter((it) => it.cat === c.id), s = l.filter((it) => m(it) > 0).length, solid = l.filter((it) => m(it) >= 0.8).length; return { c, n: l.length, s, solid }; });
      const spots = one(ctx.items).map(m), all = spots.filter((v) => v >= 0.8).length, seen = spots.filter((v) => v > 0).length; // Petra counts once
      ctx.hud(h('div', { class: 'geo-bar' }, btn('', { icon: 'back', cls: 'geo-ic', label: 'Home', onclick: () => ctx.go('home') }), h('span', { class: 'geo-bar-t' }, 'MY MAP'), btn(open ? 'Hide totals' : 'Totals', { cls: 'quiet', act: 'totals', onclick: () => { open = !open; draw(); ctx.afterSheet(() => map.fit(WORLD, 250)); } })));
      ctx.sheet(h('div', { class: 'geo-play' }, h('p', { class: 'geo-say' }, seen ? `${seen} place${seen === 1 ? '' : 's'} started, ${all} solid.` : 'Dark for now. Every place you learn lights up here, brighter the better you know it.'),
        open ? h('div', { class: 'geo-scroll' }, h('ul', { class: 'geo-tot' }, ...rows.map((r) => h('li', {}, h('button', { 'aria-pressed': String(only === r.c.id), onclick: () => { only = only === r.c.id ? null : r.c.id; draw(); } }, icon('cat-' + r.c.id), h('span', {}, r.c.label), h('span', { class: 'geo-meter' }, h('i', { class: 'soft', style: `width:${100 * r.s / r.n}%` }), h('i', { style: `width:${100 * r.solid / r.n}%` })), h('small', {}, `${r.s} of ${r.n}`)))))) : null,
        seen ? null : h('div', { class: 'geo-acts' }, btn('START STUDYING', { main: true, act: 'start', onclick: () => ctx.go('study') }))));
    }
    ctx.onTap = (lon, lat) => { if (ctx.dispute(lon, lat)) return; const it = ctx.items.find((x) => x.cat === 'countries' && x.shape && window.GeoMath.inside(x.shape, lon, lat)); if (it) GEO.emit('info', { item: it }); };
    draw();
    ctx.afterSheet(() => map.fit(WORLD, 0));
    return { refresh: draw, destroy() { map.markers('mine', []); map.glow({}); map.labels(false); } };
  };
})();
