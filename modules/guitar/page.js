// GUITAR (HYPERSPACE Core module): a friendly guitar teacher. First run asks a few questions and builds a plan; then
// seven tabs: Today (the next lesson), Songs (chord sheets with a "how close to the recording" slider), Find tabs
// (searches tab sites through the app's background side, or paste any tab), Practice (metronome, one-minute chord
// changes, strumming patterns, scale map), Tuner (microphone, strobe + needle), Backing tracks (YouTube searches by
// genre, key and tempo, with tips for that key) and Goals (three-month goal, milestones, practice calendar).
// Needs theory.js (window.hsGuitar) and lessons.js (window.hsGuitarLessons) loaded first.
// Everything is kept on this computer in localStorage 'hs-guitar-v1'. Same file runs in the app, the web demo and
// the hidden test window. Outside text (tabs from the web) is only ever shown with textContent.
(() => {
  const root = document.getElementById('view-guitar');
  if (!root || root.dataset.gt) return;
  root.dataset.gt = '1';
  const G = window.hsGuitar, L = window.hsGuitarLessons;
  const H = typeof window.hs !== 'undefined' && window.hs && !window.hs.remote && typeof window.hs.call === 'function' ? window.hs : null;
  const KEY = 'hs-guitar-v1';
  const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- small helpers ----------
  const $ = (s, el) => (el || root).querySelector(s);
  const $$ = (s, el) => [...(el || root).querySelectorAll(s)];
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    return el;
  }
  const svg = (tag, attrs, ...kids) => { const el = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(attrs || {})) if (v !== null && v !== undefined) el.setAttribute(k, v); kids.flat().forEach((k) => k && el.append(k)); return el; };
  const link = (href, text, cls) => h('a', { href, target: '_blank', rel: 'noopener noreferrer', class: cls || 'gt-link' }, text);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const today = () => G.day(Date.now());
  const fmtMin = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60 ? (m % 60) + ' min' : ''}`.trim() : `${m} min`);

  // ---------- saved state ----------
  const blank = () => ({ v: 1, answers: null, plan: null, done: [], log: [], songs: [], songState: {}, best: {}, milestones: [], settings: { a4: 440, tuning: 'standard', bpm: 80, beats: 4, input: '' }, session: null, started: today() });
  function load() { try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s && s.v === 1) return Object.assign(blank(), s, { settings: Object.assign(blank().settings, s.settings || {}) }); } catch {} return blank(); }
  let S = load();
  let saveFail = false;
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); saveFail = false; } catch { saveFail = true; } const w = $('.gt-unsaved'); if (w) w.hidden = !saveFail; }

  // ---------- chord picture ----------
  function chordDiagram(name, opts) {
    const o = opts || {};
    const shape = G.shapeOf(name);
    const W = 74, Hh = 92;
    const s = svg('svg', { viewBox: `0 0 ${W} ${Hh}`, class: 'gt-cd', role: 'img', 'aria-label': `${name} chord` });
    if (!shape) return h('figure', { class: 'gt-chord' }, s, h('figcaption', { text: name }));
    let frets = shape.frets.slice();
    if (S.plan && S.plan.left) frets = frets.reverse();
    const played = frets.filter((f) => f > 0);
    const lo = played.length ? Math.min(...played) : 1, hi = played.length ? Math.max(...played) : 1;
    const base = hi <= 4 ? 1 : lo;
    const x0 = 14, dx = 10, y0 = 22, dy = 14, rows = 4;
    if (base === 1) s.append(svg('rect', { x: x0 - 1, y: y0 - 3, width: dx * 5 + 2, height: 3.2, class: 'gt-cd-nut' }));
    else s.append(svg('text', { x: x0 - 4, y: y0 + dy * 0.7, class: 'gt-cd-base', 'text-anchor': 'end' }, document.createTextNode(String(base))));
    for (let r = 0; r <= rows; r++) s.append(svg('line', { x1: x0, x2: x0 + dx * 5, y1: y0 + r * dy, y2: y0 + r * dy, class: 'gt-cd-fret' }));
    for (let i = 0; i < 6; i++) s.append(svg('line', { x1: x0 + i * dx, x2: x0 + i * dx, y1: y0, y2: y0 + rows * dy, class: 'gt-cd-str', 'stroke-width': (S.plan && S.plan.left ? 0.5 + i * 0.22 : 1.6 - i * 0.22).toFixed(2) }));
    // a barre: the lowest fret held on several strings in a row, all played
    const barreFret = lo;
    const onLo = frets.map((f, i) => (f === barreFret ? i : -1)).filter((i) => i >= 0);
    let barre = null;
    if (onLo.length >= 3 && (!shape.open || base > 1 || name.startsWith('F'))) { const a = onLo[0], b = onLo[onLo.length - 1]; if (frets.slice(a, b + 1).every((f) => f >= barreFret)) barre = [a, b]; }
    if (barre) s.append(svg('rect', { x: x0 + barre[0] * dx - 4, y: y0 + (barreFret - base) * dy + dy / 2 - 4, width: (barre[1] - barre[0]) * dx + 8, height: 8, rx: 4, class: 'gt-cd-dot' }));
    frets.forEach((f, i) => {
      const x = x0 + i * dx;
      if (f < 0) s.append(svg('text', { x, y: y0 - 7, class: 'gt-cd-mark', 'text-anchor': 'middle' }, document.createTextNode('×')));
      else if (f === 0) s.append(svg('circle', { cx: x, cy: y0 - 10, r: 2.6, class: 'gt-cd-open' }));
      else if (!(barre && f === barreFret && i >= barre[0] && i <= barre[1])) s.append(svg('circle', { cx: x, cy: y0 + (f - base) * dy + dy / 2, r: 3.8, class: 'gt-cd-dot' }));
    });
    return h('figure', { class: 'gt-chord' + (o.small ? ' small' : '') }, s, h('figcaption', { text: name }));
  }

  // ---------- neck map (scales) ----------
  function neckMap(rootPc, scaleId, frets) {
    const F = frets || 15;
    const W = 760, Hn = 132, x0 = 30, y0 = 14, dy = 20;
    const fx = (f) => (f === 0 ? x0 - 14 : x0 + (f - 0.5) * ((W - x0 - 10) / F));
    const s = svg('svg', { viewBox: `0 0 ${W} ${Hn}`, class: 'gt-neck', role: 'img', 'aria-label': `${G.NICE[rootPc]} ${G.SCALES[scaleId].name} on the neck` });
    s.append(svg('rect', { x: x0, y: y0 - 6, width: W - x0 - 10, height: dy * 5 + 12, class: 'gt-neck-wood', rx: 2 }));
    for (let f = 0; f <= F; f++) { const x = x0 + f * ((W - x0 - 10) / F); s.append(svg('line', { x1: x, x2: x, y1: y0 - 6, y2: y0 + dy * 5 + 6, class: f === 0 ? 'gt-neck-nut' : 'gt-neck-fret' })); }
    for (const f of [3, 5, 7, 9, 15]) if (f <= F) s.append(svg('circle', { cx: fx(f), cy: y0 + dy * 2.5, r: 4, class: 'gt-neck-inlay' }));
    if (F >= 12) { s.append(svg('circle', { cx: fx(12), cy: y0 + dy * 1.5, r: 4, class: 'gt-neck-inlay' })); s.append(svg('circle', { cx: fx(12), cy: y0 + dy * 3.5, r: 4, class: 'gt-neck-inlay' })); }
    const left = S.plan && S.plan.left;
    const sy = (str) => y0 + (left ? str : 5 - str) * dy; // high e on top, like tab
    for (let i = 0; i < 6; i++) s.append(svg('line', { x1: x0 - 20, x2: W - 10, y1: sy(i), y2: sy(i), class: 'gt-neck-str', 'stroke-width': (1.9 - i * 0.26).toFixed(2) }));
    ['E', 'A', 'D', 'G', 'B', 'e'].forEach((n, i) => s.append(svg('text', { x: 4, y: sy(i) + 4, class: 'gt-neck-label' }, document.createTextNode(n))));
    for (let f = 1; f <= F; f++) if ([3, 5, 7, 9, 12, 15].includes(f)) s.append(svg('text', { x: fx(f), y: Hn - 2, class: 'gt-neck-num', 'text-anchor': 'middle' }, document.createTextNode(String(f))));
    for (const n of G.neckNotes(rootPc, scaleId, F)) {
      const g = svg('g', { class: 'gt-neck-note' + (n.root ? ' root' : '') });
      g.append(svg('circle', { cx: fx(n.fret), cy: sy(n.string), r: 8 }));
      g.append(svg('text', { x: fx(n.fret), y: sy(n.string) + 3.5, 'text-anchor': 'middle' }, document.createTextNode(n.name)));
      s.append(g);
    }
    if (left) s.style.transform = 'scaleX(-1)';
    if (left) $$('text', s).forEach((t) => { t.setAttribute('transform', `scale(-1,1) translate(${-2 * +t.getAttribute('x')},0)`); });
    return s;
  }

  // ======================================================= first run =======================================================
  let qi = -1; // -1 = welcome, QUIZ.length = summary
  let draft = {};
  function renderQuiz(start) {
    draft = Object.assign({}, S.answers || {});
    qi = start === undefined ? -1 : start;
    root.innerHTML = '';
    root.append(h('div', { class: 'gt gt-quiz' }, h('div', { class: 'gt-q-wrap' })));
    drawQ();
  }
  function drawQ() {
    const wrap = $('.gt-q-wrap');
    wrap.innerHTML = '';
    const Q = L.QUIZ;
    const dots = h('div', { class: 'gt-q-dots', 'aria-hidden': 'true' }, Q.map((_, i) => h('span', { class: i < qi ? 'done' : i === qi ? 'now' : '' })));
    if (qi < 0) {
      wrap.append(
        h('div', { class: 'gt-q-hero' }, openStrings()),
        h('h1', { class: 'gt-q-title', text: 'Let’s get you playing.' }),
        h('p', { class: 'gt-q-lede', text: 'Eight quick questions, about a minute. Your answers shape the lessons, the songs and how simple the chord sheets start out. They stay on this computer.' }),
        h('div', { class: 'gt-q-nav' }, h('button', { class: 'gt-btn gt-btn-main', 'data-q': 'next', onclick: () => { qi = 0; drawQ(); } }, 'Start')));
      return;
    }
    if (qi >= Q.length) { drawSummary(wrap); return; }
    const q = Q[qi];
    const val = draft[q.id];
    const body = h('div', { class: 'gt-q-body' });
    if (q.type === 'text') {
      const inp = h('input', { type: 'text', class: 'gt-input gt-q-text', maxlength: '40', placeholder: q.placeholder || '', value: val || '', spellcheck: 'false' });
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') next(); });
      body.append(inp);
      setTimeout(() => inp.focus(), 0);
    } else {
      const opts = h('div', { class: 'gt-q-opts' + (q.options.length > 6 ? ' many' : '') });
      for (const [id, label] of q.options) {
        const on = q.type === 'many' ? (val || []).includes(id) : val === id;
        opts.append(h('button', { class: 'gt-opt' + (on ? ' on' : ''), 'data-opt': id, 'aria-pressed': on ? 'true' : 'false', onclick: () => {
          if (q.type === 'many') { const a = new Set(draft[q.id] || []); a.has(id) ? a.delete(id) : a.add(id); draft[q.id] = [...a]; }
          else draft[q.id] = id;
          drawQ();
        } }, label));
      }
      body.append(opts);
    }
    const need = q.type === 'one' && !draft[q.id];
    const next = () => { if (q.type === 'text') draft[q.id] = ($('.gt-q-text') || {}).value ? $('.gt-q-text').value.trim().slice(0, 40) : ''; qi++; drawQ(); };
    wrap.append(dots,
      h('p', { class: 'gt-q-count', text: `Question ${qi + 1} of ${Q.length}` }),
      h('h2', { class: 'gt-q-title', text: q.q }),
      q.hint ? h('p', { class: 'gt-q-hint', text: q.hint }) : null,
      body,
      h('div', { class: 'gt-q-nav' },
        h('button', { class: 'gt-btn gt-btn-quiet', onclick: () => { if (q.type === 'text') draft[q.id] = $('.gt-q-text').value.trim(); qi--; drawQ(); } }, 'Back'),
        h('button', { class: 'gt-btn gt-btn-main', 'data-q': 'next', disabled: need, onclick: next }, q.type === 'many' && !(draft[q.id] || []).length ? 'Skip' : q.type === 'text' && !val ? 'Next' : 'Next')));
  }
  function drawSummary(wrap) {
    const plan = L.buildPlan(draft);
    const first = L.LESSONS.find((l) => l.id === plan.order.find((id) => !plan.done.includes(id)));
    const lvl = G.levelFor(plan.accuracy);
    wrap.append(
      h('h2', { class: 'gt-q-title', text: draft.name ? `Here’s your plan, ${draft.name}.` : 'Here’s your plan.' }),
      h('dl', { class: 'gt-plan' },
        h('dt', { text: 'Your three-month goal' }), h('dd', { text: L.GOAL_TEXT[draft.goal] || L.GOAL_TEXT.song }),
        h('dt', { text: 'Where you start' }), h('dd', { text: first ? first.title : 'Meet your guitar' }),
        h('dt', { text: 'Each day' }), h('dd', { text: `${plan.minutes} minutes. Short and often beats long and rare.` }),
        h('dt', { text: 'Chord sheets start at' }), h('dd', { text: `${lvl.name}: ${lvl.note}` }),
        draft.guitar === 'none' ? h('dt', { text: 'No guitar yet?' }) : null,
        draft.guitar === 'none' ? h('dd', { text: 'Start with the lessons anyway. A cheap acoustic with low strings (ask the shop to set it up) is the friendliest first guitar.' }) : null),
      h('p', { class: 'gt-q-hint', text: 'You can change any answer later under Goals.' }),
      h('div', { class: 'gt-q-nav' },
        h('button', { class: 'gt-btn gt-btn-quiet', onclick: () => { qi = L.QUIZ.length - 1; drawQ(); } }, 'Back'),
        h('button', { class: 'gt-btn gt-btn-main', 'data-q': 'next', onclick: () => {
          const keep = S.answers ? { done: S.done, log: S.log } : null;
          S.answers = draft;
          S.plan = plan;
          S.done = keep ? [...new Set([...keep.done, ...plan.done])] : plan.done.slice();
          if (!S.milestones.length || !keep || S.goalWas !== draft.goal) S.milestones = plan.milestones;
          S.goalWas = draft.goal;
          save();
          renderApp();
        } }, S.answers ? 'Save changes' : 'Start playing')));
  }
  // six open strings as the welcome picture, thickest at the bottom. Each is plucked once, in turn, and rings down
  // (a damped wobble of the middle of the string); nothing moves after that, and nothing moves for reduced motion
  function openStrings() {
    const s = svg('svg', { viewBox: '0 0 600 124', class: 'gt-hero-strings', 'aria-hidden': 'true' });
    for (let i = 0; i < 6; i++) {
      const y = 14 + i * 19;
      const p = svg('path', { d: `M0 ${y} Q300 ${y} 600 ${y}`, class: 'gt-hs', style: `stroke-width:${(0.8 + i * 0.42).toFixed(2)}` });
      if (!reduceMotion) {
        const amp = 7 - i * 0.5;
        const vals = [0, amp, -amp * 0.7, amp * 0.45, -amp * 0.28, amp * 0.15, -amp * 0.07, 0].map((d) => `M0 ${y} Q300 ${(y + d * 2).toFixed(1)} 600 ${y}`).join(';');
        p.append(svg('animate', { attributeName: 'd', values: vals, dur: '1.4s', begin: `${0.3 + i * 0.16}s`, fill: 'freeze', calcMode: 'spline', keyTimes: '0;0.06;0.2;0.36;0.52;0.68;0.84;1', keySplines: Array(7).fill('0.4 0 0.6 1').join(';') }));
      }
      s.append(p);
    }
    return s;
  }

  // ======================================================= main screen =======================================================
  const TABS = [['today', 'Today'], ['songs', 'Songs'], ['find', 'Find tabs'], ['practice', 'Practice'], ['tuner', 'Tuner'], ['backing', 'Backing tracks'], ['goals', 'Goals']];
  let tab = 'today';
  function renderApp() {
    root.innerHTML = '';
    const nav = h('nav', { class: 'gt-nav', 'aria-label': 'Guitar sections' });
    TABS.forEach(([id, label], i) => {
      nav.append(h('button', { class: 'gt-tab', 'data-tab': id, onclick: () => show(id) }, h('span', { class: 'gt-tab-label', text: label })));
      if (i < TABS.length - 1) nav.append(h('i', { class: 'gt-fret', 'aria-hidden': 'true' }));
    });
    const app = h('div', { class: 'gt gt-app' + (S.plan && S.plan.left ? ' lefty' : '') },
      h('header', { class: 'gt-head' },
        h('div', { class: 'gt-brand' }, h('span', { class: 'gt-brand-word', text: 'Guitar' }), h('span', { class: 'gt-unsaved', hidden: true, title: 'Saving failed. Your last changes are only on screen.', text: 'Not saved' })),
        nav,
        h('div', { class: 'gt-session' })),
      h('main', { class: 'gt-main' }, TABS.map(([id]) => h('section', { class: 'gt-pane', 'data-pane': id, hidden: true }))));
    root.append(app);
    drawSession();
    show(tab);
  }
  function show(id) {
    tab = id;
    $$('.gt-tab').forEach((b) => { b.classList.toggle('on', b.dataset.tab === id); b.setAttribute('aria-current', b.dataset.tab === id ? 'page' : 'false'); });
    $$('.gt-pane').forEach((p) => { p.hidden = p.dataset.pane !== id; });
    const pane = $(`.gt-pane[data-pane=${id}]`);
    if (id !== 'tuner') tunerStop();
    if (id !== 'practice') metro.stop();
    ({ today: drawToday, songs: drawSongs, find: drawFind, practice: drawPractice, tuner: drawTuner, backing: drawBacking, goals: drawGoals })[id](pane);
    pane.scrollTop = 0;
  }

  // ---------- practice session timer (top right, always there) ----------
  let sessTimer = 0;
  function drawSession() {
    const box = $('.gt-session');
    if (!box) return;
    clearInterval(sessTimer);
    box.innerHTML = '';
    const mins = G.minutesOn(S.log, today());
    const target = (S.plan && S.plan.minutes) || 15;
    const st = G.streak(S.log);
    box.append(h('div', { class: 'gt-today-meter', title: `${mins} of ${target} minutes played today` },
      h('span', { class: 'gt-meter-line' }, h('span', { style: `width:${clamp(mins / target, 0, 1) * 100}%` })),
      h('span', { class: 'gt-meter-text', text: st ? `${mins}/${target} min today · ${st}-day streak` : `${mins}/${target} min today` })));
    if (S.session) {
      const btn = h('button', { class: 'gt-btn gt-btn-live', onclick: stopSession }, h('span', { class: 'gt-live-dot' }), h('span', { class: 'gt-clock' }), ' Stop');
      box.append(btn);
      const tick = () => { const s = Math.floor((Date.now() - S.session.start) / 1000); const c = $('.gt-clock', btn); if (c) c.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
      tick(); sessTimer = setInterval(tick, 1000);
    } else box.append(h('button', { class: 'gt-btn gt-btn-main', onclick: () => { S.session = { start: Date.now(), what: currentLesson() ? currentLesson().title : '' }; save(); drawSession(); } }, 'Start practising'));
  }
  function stopSession() {
    if (!S.session) return;
    const sec = (Date.now() - S.session.start) / 1000;
    const minutes = sec >= 30 ? Math.max(1, Math.round(sec / 60)) : 0;
    if (minutes) S.log.push({ date: today(), minutes: Math.min(minutes, 600), what: S.session.what || '' });
    S.session = null;
    save(); drawSession();
    if (tab === 'goals' || tab === 'today') show(tab);
  }

  // ======================================================= Today =======================================================
  let viewing = null;
  const lessonById = (id) => L.LESSONS.find((l) => l.id === id);
  function currentLesson() { if (!S.plan) return null; const id = S.plan.order.find((x) => !S.done.includes(x)); return lessonById(id) || null; }
  function drawToday(pane) {
    pane.innerHTML = '';
    const cur = currentLesson();
    const les = (viewing && lessonById(viewing)) || cur;
    const name = S.answers && S.answers.name;
    const hr = new Date().getHours();
    const hello = (hr < 12 ? 'Morning' : hr < 18 ? 'Afternoon' : 'Evening') + (name ? `, ${name}.` : '.');
    const left = h('div', { class: 'gt-today-main' });
    left.append(h('p', { class: 'gt-hello', text: hello }));
    if (!les) {
      left.append(h('h1', { class: 'gt-h1', text: 'You’ve finished the path.' }), h('p', { class: 'gt-lede', text: 'Every lesson is done. Keep a song list going, set a new goal under Goals, and play over a backing track you’ve never tried.' }));
    } else left.append(lessonView(les, les === cur));
    pane.append(h('div', { class: 'gt-today' }, left, pathView(cur, les)));
  }
  function lessonView(l, isCurrent) {
    const box = h('article', { class: 'gt-lesson' });
    const stage = ['', 'First sounds', 'Rhythm and songs', 'Lead and colour', 'Going further'][l.stage];
    box.append(
      h('p', { class: 'gt-kicker', text: `${isCurrent ? 'Today’s lesson' : 'Lesson'} · ${stage} · about ${l.mins} minutes` }),
      h('h1', { class: 'gt-h1', text: l.title }),
      h('p', { class: 'gt-lede', text: l.why }));
    if (l.chords) box.append(h('div', { class: 'gt-chordrow' }, l.chords.map((c) => chordDiagram(c))));
    box.append(h('ol', { class: 'gt-steps' }, l.steps.map((s) => h('li', { text: s }))));
    if (l.scale) {
      const pc = G.pcOf(l.scale.key);
      box.append(h('div', { class: 'gt-block' }, h('h3', { class: 'gt-h3', text: `${G.NICE[pc]} ${G.SCALES[l.scale.type].name.toLowerCase()} on the neck` }), neckMap(pc, l.scale.type, 15)));
    }
    if (l.backing) {
      const b = l.backing;
      box.append(h('div', { class: 'gt-block gt-playover' },
        h('h3', { class: 'gt-h3', text: 'Now play over a track' }),
        h('p', { class: 'gt-body', text: `${b.key} · ${b.genre} · ${b.bpm} bpm` }),
        h('ul', { class: 'gt-tips' }, G.keyTips(b.key, b).slice(0, 3).map((t) => h('li', { text: t }))),
        h('div', { class: 'gt-row' }, link(G.backingLink(b.genre, b.key, b.bpm), 'Find this backing track on YouTube', 'gt-btn gt-btn-main'),
          h('button', { class: 'gt-btn', onclick: () => { bt = { genre: b.genre, root: G.NICE[G.pcOf(b.key)], minor: /minor/.test(b.key), bpm: b.bpm }; show('backing'); } }, 'More tracks like this'))));
    }
    const acts = h('div', { class: 'gt-row gt-lesson-acts' });
    if (l.song) acts.append(h('button', { class: 'gt-btn', onclick: () => { openSong({ builtin: l.song }); } }, `Open the song: ${(L.SONGS.find((s) => s.id === l.song) || {}).title}`));
    if (l.drill) acts.append(h('button', { class: 'gt-btn', onclick: () => practiseFor(l) }, l.drill.kind === 'tuner' ? 'Open the tuner' : 'Practise this'));
    acts.append(link(G.yt(l.video), 'Watch a video lesson', 'gt-btn gt-btn-quiet'));
    box.append(acts);
    const done = S.done.includes(l.id);
    box.append(h('div', { class: 'gt-row gt-lesson-done' },
      done ? h('button', { class: 'gt-btn gt-btn-quiet', onclick: () => { S.done = S.done.filter((x) => x !== l.id); save(); show('today'); } }, 'Mark as not done')
        : h('button', { class: 'gt-btn gt-btn-main', 'data-act': 'done', onclick: () => { S.done.push(l.id); viewing = null; save(); show('today'); } }, 'I can do this, next lesson')));
    return box;
  }
  function practiseFor(l) {
    const d = l.drill || {};
    if (d.kind === 'tuner') return show('tuner');
    if (d.kind === 'song') return openSong({ builtin: l.song || 'oh-susanna' });
    if (d.kind === 'changes') { pr.tool = 'changes'; pr.pair = d.pair.slice(); }
    else if (d.kind === 'strum') { pr.tool = 'strum'; pr.pattern = 1; }
    else if (d.kind === 'scale') { pr.tool = 'scale'; if (l.scale) { pr.scaleRoot = G.pcOf(l.scale.key); pr.scaleType = l.scale.type; } }
    else { pr.tool = 'metronome'; if (d.bpm) S.settings.bpm = d.bpm; }
    show('practice');
  }
  function pathView(cur, viewingLesson) {
    const box = h('aside', { class: 'gt-path', 'aria-label': 'Your lesson path' }, h('h2', { class: 'gt-h2', text: 'Your path' }));
    const order = S.plan.order.map(lessonById).filter(Boolean);
    let stage = 0;
    const ol = h('ol', { class: 'gt-path-list' });
    order.forEach((l, i) => {
      if (l.stage !== stage) { stage = l.stage; ol.append(h('li', { class: 'gt-path-stage', 'aria-hidden': 'true', text: ['', 'First sounds', 'Rhythm and songs', 'Lead and colour', 'Going further'][stage] })); }
      const done = S.done.includes(l.id);
      ol.append(h('li', { class: 'gt-path-item' + (done ? ' done' : '') + (l === cur ? ' now' : '') + (l === viewingLesson ? ' open' : '') },
        h('button', { onclick: () => { viewing = l === cur ? null : l.id; show('today'); } }, h('span', { class: 'gt-path-n', text: String(i + 1) }), h('span', { text: l.title }))));
    });
    box.append(ol, h('p', { class: 'gt-small', text: `${S.done.length} of ${order.length} lessons done` }));
    return box;
  }

  // ======================================================= Songs =======================================================
  let song = null; // { key, title, artist, parsed, acc, ... }
  let scrollRun = 0;
  const songKey = (s) => (s.builtin ? 'b:' + s.builtin : s.id);
  function songFrom(ref) {
    if (ref.builtin) {
      const b = L.SONGS.find((x) => x.id === ref.builtin);
      if (!b) return null;
      return { key: 'b:' + b.id, title: b.title, artist: b.artist, text: b.text, meta: { key: b.key, capo: 0 }, feel: b.feel, bpm: b.bpm, builtin: true };
    }
    const s = ref.id ? S.songs.find((x) => x.id === ref.id) : ref;
    if (!s) return null;
    return { key: s.id || 'temp', title: s.title, artist: s.artist, text: s.content, meta: { key: s.songKey || '', capo: s.capo || 0, tuning: s.tuning || 'E A D G B E' }, url: s.url, source: s.source, saved: !!(s.id && S.songs.find((x) => x.id === s.id)), raw: s, tuningName: s.tuningName || '' };
  }
  function openSong(ref) { const s = songFrom(ref); if (!s) return; song = s; show('songs'); }
  function drawSongs(pane) {
    pane.innerHTML = '';
    const list = h('aside', { class: 'gt-songlist', 'aria-label': 'Songs' });
    const item = (key, title, sub, ref) => {
      const st = S.songState[key] || {};
      return h('li', {}, h('button', { class: 'gt-songitem' + (song && song.key === key ? ' on' : ''), 'data-song': ref.builtin || ref.id, onclick: () => { song = songFrom(ref); drawSongs(pane); } },
        h('span', { class: 'gt-songitem-t', text: title }), h('span', { class: 'gt-songitem-a', text: sub }), st.learned ? h('span', { class: 'gt-badge', text: 'Learned' }) : null));
    };
    list.append(h('h2', { class: 'gt-h2', text: 'Your songs' }));
    if (S.songs.length) list.append(h('ul', {}, S.songs.map((s) => item(s.id, s.title, s.artist, { id: s.id }))));
    else list.append(h('p', { class: 'gt-small', text: 'Songs you find under Find tabs and save show up here.' }), h('button', { class: 'gt-btn', onclick: () => show('find') }, 'Find a song'));
    list.append(h('h2', { class: 'gt-h2', text: 'To start with' }), h('p', { class: 'gt-small', text: 'Traditional songs, arranged for learning.' }));
    list.append(h('ul', {}, L.SONGS.map((s) => item('b:' + s.id, s.title, s.artist, { builtin: s.id }))));
    const view = h('div', { class: 'gt-songview' });
    if (!song) song = songFrom({ builtin: (currentLesson() && currentLesson().song) || 'amazing-grace' });
    drawSheet(view);
    pane.append(h('div', { class: 'gt-songs' }, list, view));
  }
  function drawSheet(view) {
    view.innerHTML = '';
    cancelAnimationFrame(scrollRun); scrollRun = 0;
    const st = S.songState[song.key] = S.songState[song.key] || {};
    if (st.acc === undefined) st.acc = S.plan ? S.plan.accuracy : 40;
    const parsed = G.parse(song.text, song.meta);
    const out = G.simplify(parsed, st.acc);
    const head = h('div', { class: 'gt-sheet-head' },
      h('h1', { class: 'gt-h1', text: song.title }),
      h('p', { class: 'gt-sheet-by', text: [song.artist, song.meta.key ? `key of ${song.meta.key}` : '', song.feel || '', song.tuningName && song.tuningName !== 'Standard' ? `tuning: ${song.tuningName} (${song.meta.tuning})` : ''].filter(Boolean).join(' · ') }));
    // the slider
    const acc = h('input', { type: 'range', class: 'gt-acc', min: '0', max: '100', step: '1', value: String(st.acc), 'aria-label': 'How close to the recording' });
    const lvlName = h('strong', { class: 'gt-acc-name', text: out.level.name });
    const lvlNote = h('span', { class: 'gt-acc-note', text: out.level.note });
    acc.addEventListener('input', () => { st.acc = +acc.value; save(); const keep = $('.gt-sheet-scroll', view) ? $('.gt-sheet-scroll', view).scrollTop : 0; drawSheet(view); const sc = $('.gt-sheet-scroll', view); if (sc) sc.scrollTop = keep; const a = $('.gt-acc', view); if (a) a.focus(); });
    const capoTxt = out.capo ? `Capo on fret ${out.capo}. The chord names are the shapes you play.` : 'No capo.';
    const controls = h('div', { class: 'gt-sheet-ctl' },
      h('label', { class: 'gt-acc-wrap' }, h('span', { class: 'gt-acc-ends' }, h('span', { text: 'Easiest' }), h('span', { text: 'How close to the recording' }), h('span', { text: 'As recorded' })), acc),
      h('p', { class: 'gt-acc-out' }, lvlName, ' ', lvlNote, ' ', h('span', { class: 'gt-capo' + (out.capo ? ' on' : ''), text: capoTxt }), out.changed ? h('span', { class: 'gt-small', text: ` ${out.changed} chord${out.changed > 1 ? 's' : ''} changed.` }) : null));
    const tools = h('div', { class: 'gt-row gt-sheet-tools' });
    const size = h('div', { class: 'gt-seg', role: 'group', 'aria-label': 'Text size' },
      h('button', { class: 'gt-btn gt-btn-quiet', title: 'Smaller text', onclick: () => { st.size = clamp((st.size || 15) - 1, 11, 26); save(); drawSheet(view); } }, 'A−'),
      h('button', { class: 'gt-btn gt-btn-quiet', title: 'Bigger text', onclick: () => { st.size = clamp((st.size || 15) + 1, 11, 26); save(); drawSheet(view); } }, 'A+'));
    const scrollBtn = h('button', { class: 'gt-btn', onclick: () => toggleScroll(view, scrollBtn) }, 'Scroll by itself');
    tools.append(size, scrollBtn);
    if (song.raw && !song.saved) tools.append(h('button', { class: 'gt-btn gt-btn-main', 'data-act': 'save-song', onclick: () => {
      const id = 's' + Date.now().toString(36);
      S.songs.unshift({ id, title: song.title, artist: song.artist, content: song.text, songKey: song.meta.key, capo: song.meta.capo, tuning: song.meta.tuning, tuningName: song.tuningName, url: song.url || '', source: song.source || 'pasted', added: today() });
      S.songState[id] = Object.assign({}, st); delete S.songState.temp;
      save(); song = songFrom({ id }); drawSongs($('.gt-pane[data-pane=songs]'));
    } }, 'Save to my songs'));
    tools.append(h('button', { class: 'gt-btn' + (st.learned ? ' on' : ''), 'aria-pressed': st.learned ? 'true' : 'false', onclick: () => { st.learned = !st.learned; save(); drawSongs($('.gt-pane[data-pane=songs]')); } }, st.learned ? 'Learned' : 'Mark as learned'));
    if (song.url) tools.append(link(song.url, 'Original page'));
    if (song.saved) {
      const del = h('button', { class: 'gt-btn gt-btn-quiet', onclick: () => {
        if (del.dataset.sure) { S.songs = S.songs.filter((x) => x.id !== song.key); delete S.songState[song.key]; save(); song = null; drawSongs($('.gt-pane[data-pane=songs]')); }
        else { del.dataset.sure = '1'; del.textContent = 'Click again to remove'; setTimeout(() => { if (del.isConnected) { delete del.dataset.sure; del.textContent = 'Remove'; } }, 3000); }
      } }, 'Remove');
      tools.append(del);
    }
    const chords = h('div', { class: 'gt-chordrow gt-sheet-chords' }, out.chordsUsed.slice(0, 14).map((c) => chordDiagram(c, { small: true })));
    const pre = h('div', { class: 'gt-sheet', style: `font-size:${st.size || 15}px` });
    for (const l of out.lines) {
      if (l.kind === 'blank') pre.append(h('div', { class: 'gt-sl gt-blank' }));
      else if (l.kind === 'section') pre.append(h('div', { class: 'gt-sl gt-sec', text: l.text }));
      else if (l.kind === 'tab') pre.append(h('div', { class: 'gt-sl gt-tabl', text: l.text }));
      else if (l.kind === 'text') pre.append(h('div', { class: 'gt-sl gt-txt', text: l.text }));
      else {
        const row = h('div', { class: 'gt-sl gt-chl' });
        let col = 0;
        for (const it of G.rowItems(l)) {
          if (it.col > col) { row.append(' '.repeat(it.col - col)); col = it.col; } else if (col) { row.append(' '); col++; }
          const c = it.chord;
          row.append(c ? h('span', { class: 'gt-ch' + (c.was && c.was !== c.name ? ' changed' : ''), title: c.was && c.was !== c.name ? `written as ${c.was}` : null, text: c.name }) : h('span', { class: 'gt-chx', text: it.text }));
          col += it.text.length;
        }
        pre.append(row);
        if (l.lyric !== null && l.lyric !== undefined) pre.append(h('div', { class: 'gt-sl gt-lyr', text: l.lyric }));
      }
    }
    view.append(head, controls, tools, chords, h('div', { class: 'gt-sheet-scroll' }, pre));
  }
  function toggleScroll(view, btn) {
    if (scrollRun) { cancelAnimationFrame(scrollRun); scrollRun = 0; btn.textContent = 'Scroll by itself'; btn.classList.remove('on'); return; }
    const sc = $('.gt-sheet-scroll', view);
    if (!sc) return;
    btn.textContent = 'Stop scrolling'; btn.classList.add('on');
    let last = performance.now(), acc = 0;
    const speed = ((song.bpm || 80) / 80) * 14; // pixels a second, faster songs scroll faster
    const step = (t) => { acc += speed * (t - last) / 1000; last = t; if (acc >= 1) { sc.scrollTop += Math.floor(acc); acc -= Math.floor(acc); } if (sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 2 || !sc.isConnected) { scrollRun = 0; btn.textContent = 'Scroll by itself'; btn.classList.remove('on'); return; } scrollRun = requestAnimationFrame(step); };
    scrollRun = requestAnimationFrame(step);
  }

  // ======================================================= Find tabs =======================================================
  let find = { q: '', results: null, errors: [], busy: false, msg: '' };
  function drawFind(pane) {
    pane.innerHTML = '';
    const inp = h('input', { type: 'search', class: 'gt-input gt-search', placeholder: 'A song, an artist, or both', value: find.q, maxlength: '120', 'aria-label': 'Search for a tab', spellcheck: 'false' });
    const go = h('button', { class: 'gt-btn gt-btn-main', type: 'submit', disabled: find.busy }, find.busy ? 'Searching…' : 'Search');
    const form = h('form', { class: 'gt-findbar', onsubmit: (e) => { e.preventDefault(); runSearch(inp.value, pane); } }, inp, go);
    pane.append(h('div', { class: 'gt-find' },
      h('h1', { class: 'gt-h1', text: 'Find any song' }),
      h('p', { class: 'gt-lede', text: H ? 'Searches tab sites for chords and tabs. Open one and it lands in Songs, simplified for your level.' : 'Searching tab sites needs the HYPERSPACE app. Here you can search the built-in songs, or paste any tab below.' }),
      form, resultsView(), pasteView(), h('p', { class: 'gt-small gt-find-web' }, 'Not there? ', link(G.webTabSearch(find.q || 'song name'), find.q ? `Search the whole web for “${find.q}”` : 'Search the whole web'), '. Copy the tab text from any page and paste it above.')));
    if (!find.q) setTimeout(() => inp.focus(), 0);
  }
  async function runSearch(q, pane) {
    find.q = String(q || '').trim();
    if (find.q.length < 2) return;
    find.busy = true; find.msg = ''; drawFind(pane);
    try {
      if (H) { const r = await H.call('guitarSearch', find.q); find.results = (r && r.results) || []; find.errors = (r && r.errors) || []; }
      else { const lq = find.q.toLowerCase(); find.results = L.SONGS.filter((s) => (s.title + ' ' + s.artist).toLowerCase().includes(lq)).map((s) => ({ source: 'builtin', id: s.id, song: s.title, artist: s.artist, type: 'Chords', key: s.key, open: 'builtin' })); find.errors = []; }
    } catch (e) { find.results = []; find.errors = [{ source: 'search', error: String(e && e.message || e) }]; }
    find.busy = false;
    if (tab === 'find') drawFind(pane);
  }
  function resultsView() {
    const box = h('div', { class: 'gt-results', 'aria-live': 'polite' });
    if (find.msg) box.append(h('p', { class: 'gt-note', text: find.msg }));
    if (!find.results) return box;
    const inApp = find.results.filter((r) => r.open !== 'browser');
    const out = find.results.filter((r) => r.open === 'browser');
    if (!find.results.length) box.append(h('p', { class: 'gt-note', text: `Nothing came back for “${find.q}”. Check the spelling, try only the song name, or search the whole web below.` }));
    const row = (r) => h('li', {}, h(r.open === 'browser' ? 'a' : 'button', Object.assign({ class: 'gt-res' }, r.open === 'browser' ? { href: r.url, target: '_blank', rel: 'noopener noreferrer' } : { onclick: () => openResult(r) }),
      h('span', { class: 'gt-res-t', text: r.song }), h('span', { class: 'gt-res-a', text: r.artist }),
      h('span', { class: 'gt-res-m', text: [r.type, r.difficulty, r.key ? 'key ' + r.key : '', r.rating ? `★ ${r.rating}${r.votes ? ` (${r.votes >= 1000 ? Math.round(r.votes / 100) / 10 + 'k' : r.votes})` : ''}` : ''].filter(Boolean).join(' · ') })));
    if (inApp.length) box.append(h('h2', { class: 'gt-h2', text: 'Open here' }), h('ul', { class: 'gt-reslist' }, inApp.map(row)));
    if (out.length) box.append(h('h2', { class: 'gt-h2', text: 'Interactive tab players (open in your browser)' }), h('ul', { class: 'gt-reslist' }, out.map(row)));
    for (const e of find.errors) box.append(h('p', { class: 'gt-small', text: `${e.source === 'ug' ? 'One tab site' : e.source === 'songsterr' ? 'The tab player site' : 'Search'} did not answer: ${e.error}` }));
    return box;
  }
  async function openResult(r) {
    if (r.open === 'builtin') return openSong({ builtin: r.id });
    find.msg = `Opening ${r.song}…`; drawFind($('.gt-pane[data-pane=find]'));
    try {
      const t = await H.call('guitarTab', r.url);
      find.msg = '';
      song = songFrom({ title: t.song || r.song, artist: t.artist || r.artist, content: t.content, songKey: t.key, capo: t.capo, tuning: t.tuning, tuningName: t.tuningName, url: t.url, source: 'web' });
      S.songState.temp = { acc: S.plan ? S.plan.accuracy : 40 };
      show('songs');
    } catch (e) { find.msg = `Couldn’t open it: ${String(e && e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}. Try another version from the list.`; drawFind($('.gt-pane[data-pane=find]')); }
  }
  function pasteView() {
    const ta = h('textarea', { class: 'gt-input gt-paste', rows: '6', placeholder: 'Paste chords or a tab from anywhere: chords over words, [Am]inline chords, or tab lines (e|---0---|).', spellcheck: 'false' });
    const ti = h('input', { type: 'text', class: 'gt-input', placeholder: 'Song name', maxlength: '80' });
    const ar = h('input', { type: 'text', class: 'gt-input', placeholder: 'Artist (optional)', maxlength: '80' });
    return h('details', { class: 'gt-pastebox' }, h('summary', { text: 'Paste a tab you already have' }),
      h('div', { class: 'gt-paste-in' }, ta, h('div', { class: 'gt-row' }, ti, ar, h('button', { class: 'gt-btn gt-btn-main', onclick: () => {
        const text = ta.value.slice(0, 400000);
        if (!text.trim()) { ta.focus(); return; }
        song = songFrom({ title: ti.value.trim() || 'Pasted song', artist: ar.value.trim(), content: text, capo: (/capo\s*(?:on\s*)?(?:fret\s*)?(\d{1,2})/i.exec(text) || [])[1] || 0, source: 'pasted' });
        S.songState.temp = { acc: S.plan ? S.plan.accuracy : 40 };
        show('songs');
      } }, 'Open in Songs'))));
  }

  // ======================================================= Practice =======================================================
  const pr = { tool: 'metronome', pair: ['Em', 'Am'], pattern: 1, scaleRoot: 9, scaleType: 'pentMinor', count: 0, end: 0, timer: 0 };
  const PATTERNS = [
    { name: 'All downs', beats: 4, slots: 'D-D-D-D-', use: 'Your first songs and steady time' },
    { name: 'Folk pop', beats: 4, slots: 'D-DU-UDU', use: 'The most useful pattern there is' },
    { name: 'Rock eighths', beats: 4, slots: 'DUDUDUDU', use: 'Driving rock, power chords' },
    { name: 'Waltz', beats: 3, slots: 'D-d-d-', use: 'Songs in 3: Amazing Grace, Scarborough Fair' },
    { name: 'Reggae chop', beats: 4, slots: '-U-U-U-U', use: 'Short up-strums on the off-beat, muted right after' },
    { name: 'Gallop', beats: 4, slots: 'D-DUD-DU', use: 'Country and folk-rock bounce' }
  ];
  // metronome: Web Audio scheduled clicks (steady even if the page is busy); eighths drive the strum pattern light
  const metro = {
    ac: null, on: false, next: 0, n: 0, tm: 0, onTick: null,
    start() {
      if (this.on) return;
      this.ac = this.ac || new (window.AudioContext || window.webkitAudioContext)();
      this.ac.resume && this.ac.resume();
      this.on = true; this.n = 0; this.next = this.ac.currentTime + 0.08;
      const loop = () => {
        if (!this.on) return;
        const spb = 60 / clamp(S.settings.bpm, 30, 260) / 2; // eighth notes
        while (this.next < this.ac.currentTime + 0.12) {
          const beats = (pr.tool === 'strum' ? PATTERNS[pr.pattern].beats : S.settings.beats) * 2;
          const slot = this.n % beats;
          if (slot % 2 === 0) this.click(this.next, slot === 0);
          const when = this.next, s = slot;
          setTimeout(() => this.onTick && this.on && this.onTick(s), Math.max(0, (when - this.ac.currentTime) * 1000));
          this.next += spb; this.n++;
        }
        this.tm = setTimeout(loop, 25);
      };
      loop();
    },
    click(t, accent) {
      const o = this.ac.createOscillator(), g = this.ac.createGain();
      o.frequency.value = accent ? 1760 : 1175; o.type = 'triangle';
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(accent ? 0.5 : 0.28, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
      o.connect(g).connect(this.ac.destination); o.start(t); o.stop(t + 0.06);
    },
    stop() { this.on = false; clearTimeout(this.tm); const b = $('.gt-metro-go'); if (b) { b.textContent = 'Start'; b.classList.remove('on'); } }
  };
  function drawPractice(pane) {
    pane.innerHTML = '';
    const tools = [['metronome', 'Metronome', 'Keep time'], ['changes', 'Chord changes', 'One minute, count your switches'], ['strum', 'Strumming', 'Patterns with a click'], ['scale', 'Scale map', 'Where the notes are']];
    const menu = h('nav', { class: 'gt-tools', 'aria-label': 'Practice tools' }, tools.map(([id, name, sub]) => h('button', { class: 'gt-tool' + (pr.tool === id ? ' on' : ''), 'data-tool': id, onclick: () => { metro.stop(); clearInterval(pr.timer); pr.end = 0; pr.tool = id; drawPractice(pane); } }, h('span', { class: 'gt-tool-n', text: name }), h('span', { class: 'gt-tool-s', text: sub }))));
    const area = h('div', { class: 'gt-toolarea' });
    ({ metronome: toolMetro, changes: toolChanges, strum: toolStrum, scale: toolScale })[pr.tool](area);
    pane.append(h('div', { class: 'gt-practice' }, menu, area));
  }
  function bpmControl(after) {
    const num = h('output', { class: 'gt-bpm', text: String(S.settings.bpm) });
    const set = (v) => { S.settings.bpm = clamp(Math.round(v), 30, 260); num.textContent = String(S.settings.bpm); rng.value = String(S.settings.bpm); save(); if (after) after(); };
    const rng = h('input', { type: 'range', min: '30', max: '260', value: String(S.settings.bpm), class: 'gt-range', 'aria-label': 'Beats per minute', oninput: () => set(+rng.value) });
    let taps = [];
    const tap = h('button', { class: 'gt-btn', onclick: () => { const t = performance.now(); taps = taps.filter((x) => t - x < 2500); taps.push(t); if (taps.length >= 3) { const d = (taps[taps.length - 1] - taps[0]) / (taps.length - 1); set(60000 / d); } } }, 'Tap tempo');
    return h('div', { class: 'gt-bpmbox' },
      h('div', { class: 'gt-bpmrow' }, h('button', { class: 'gt-btn gt-btn-quiet', 'aria-label': 'Slower', onclick: () => set(S.settings.bpm - 2) }, '−'), num, h('span', { class: 'gt-bpm-unit', text: 'bpm' }), h('button', { class: 'gt-btn gt-btn-quiet', 'aria-label': 'Faster', onclick: () => set(S.settings.bpm + 2) }, '+')),
      rng, h('div', { class: 'gt-row' }, tap));
  }
  function toolMetro(area) {
    const lights = h('div', { class: 'gt-beats' });
    const drawLights = () => { lights.innerHTML = ''; for (let i = 0; i < S.settings.beats; i++) lights.append(h('span', { class: i === 0 ? 'one' : '' })); };
    drawLights();
    metro.onTick = (slot) => { if (slot % 2) return; const i = slot / 2; $$('span', lights).forEach((s, k) => s.classList.toggle('lit', k === i)); };
    const go = h('button', { class: 'gt-btn gt-btn-main gt-metro-go', onclick: () => { if (metro.on) metro.stop(); else { metro.start(); go.textContent = 'Stop'; go.classList.add('on'); } } }, 'Start');
    const beats = h('div', { class: 'gt-seg', role: 'group', 'aria-label': 'Beats in a bar' }, [2, 3, 4, 6].map((b) => h('button', { class: 'gt-btn gt-btn-quiet' + (S.settings.beats === b ? ' on' : ''), onclick: (e) => { S.settings.beats = b; save(); $$('button', beats).forEach((x) => x.classList.toggle('on', x === e.currentTarget)); drawLights(); } }, `${b} beats`)));
    area.append(h('h1', { class: 'gt-h1', text: 'Metronome' }), h('p', { class: 'gt-lede', text: 'Practise slowly enough to play it right, then add 4 bpm. Speed comes from clean repetitions.' }), bpmControl(), beats, lights, h('div', { class: 'gt-row' }, go));
  }
  const COMMON = ['Em', 'Am', 'C', 'G', 'D', 'A', 'E', 'Dm', 'F', 'Fmaj7', 'Bm', 'B7', 'E7', 'A7', 'D7', 'G7', 'Cadd9', 'Asus2', 'Dsus4', 'E5', 'A5'];
  function toolChanges(area) {
    const key = pr.pair.join('|');
    const best = S.best[key] || 0;
    const sel = (i) => h('select', { class: 'gt-input', 'aria-label': i ? 'Second chord' : 'First chord', onchange: (e) => { pr.pair[i] = e.target.value; drawPractice($('.gt-pane[data-pane=practice]')); } }, COMMON.map((c) => h('option', { value: c, selected: pr.pair[i] === c }, c)));
    const left = pr.end ? Math.max(0, Math.ceil((pr.end - Date.now()) / 1000)) : 60;
    const big = h('button', { class: 'gt-changes-pad', disabled: !pr.end, onclick: () => { if (!pr.end) return; pr.count++; cnt.textContent = String(pr.count); } }, h('span', { class: 'gt-changes-n' }), h('span', { class: 'gt-small', text: pr.end ? 'Click here (or press Space) every time you switch' : 'Press Start, then count each switch' }));
    const cnt = $('.gt-changes-n', big); cnt.textContent = String(pr.count);
    const clock = h('span', { class: 'gt-changes-clock', text: `${left}s` });
    const start = h('button', { class: 'gt-btn gt-btn-main', onclick: () => {
      pr.count = 0; pr.end = Date.now() + 60000; clearInterval(pr.timer);
      pr.timer = setInterval(() => {
        const l2 = Math.max(0, Math.ceil((pr.end - Date.now()) / 1000));
        const c = $('.gt-changes-clock'); if (c) c.textContent = `${l2}s`;
        if (l2 <= 0) { clearInterval(pr.timer); pr.end = 0; const b0 = S.best[key] || 0; if (pr.count > b0) S.best[key] = pr.count; S.bestLog = (S.bestLog || []).concat([{ date: today(), pair: key, n: pr.count }]).slice(-200); save(); if (tab === 'practice' && pr.tool === 'changes') drawPractice($('.gt-pane[data-pane=practice]')); }
      }, 250);
      drawPractice($('.gt-pane[data-pane=practice]'));
    } }, pr.end ? 'Restart' : 'Start one minute');
    area.append(h('h1', { class: 'gt-h1', text: 'One-minute changes' }),
      h('p', { class: 'gt-lede', text: 'Switch between two chords as many times as you can in a minute. Don’t strum, just move. Thirty a minute and a chord pair is ready for songs.' }),
      h('div', { class: 'gt-row gt-pair' }, sel(0), h('span', { text: 'and' }), sel(1)),
      h('div', { class: 'gt-chordrow' }, chordDiagram(pr.pair[0]), chordDiagram(pr.pair[1])),
      h('div', { class: 'gt-changes' }, big, h('div', { class: 'gt-changes-side' }, clock, start, h('p', { class: 'gt-small', text: best ? `Your best: ${best} changes` : 'No score yet for this pair.' }))));
  }
  root.addEventListener('keydown', (e) => { if (e.code === 'Space' && tab === 'practice' && pr.tool === 'changes' && pr.end && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) { e.preventDefault(); const b = $('.gt-changes-pad'); if (b) b.click(); } });
  function toolStrum(area) {
    const p = PATTERNS[pr.pattern];
    const counts = p.beats === 3 ? ['1', '&', '2', '&', '3', '&'] : ['1', '&', '2', '&', '3', '&', '4', '&'];
    const slots = h('div', { class: 'gt-strum' }, p.slots.split('').map((c, i) => h('div', { class: 'gt-slot' + (c === '-' ? ' rest' : '') + (c === 'd' ? ' soft' : '') },
      h('span', { class: 'gt-slot-arrow', text: c === 'D' || c === 'd' ? '↓' : c === 'U' ? '↑' : '·' }), h('span', { class: 'gt-slot-count', text: counts[i] }))));
    metro.onTick = (slot) => { $$('.gt-slot', slots).forEach((s, k) => s.classList.toggle('lit', k === slot % counts.length)); };
    const go = h('button', { class: 'gt-btn gt-btn-main gt-metro-go', onclick: () => { if (metro.on) metro.stop(); else { metro.start(); go.textContent = 'Stop'; go.classList.add('on'); } } }, 'Play the click');
    area.append(h('h1', { class: 'gt-h1', text: 'Strumming patterns' }),
      h('p', { class: 'gt-lede', text: 'Your hand swings down and up all the time, like a pendulum. A rest just means the swing misses the strings.' }),
      h('div', { class: 'gt-patterns' }, PATTERNS.map((x, i) => h('button', { class: 'gt-pat' + (i === pr.pattern ? ' on' : ''), onclick: () => { metro.stop(); pr.pattern = i; drawPractice($('.gt-pane[data-pane=practice]')); } }, h('span', { class: 'gt-pat-n', text: x.name }), h('span', { class: 'gt-small', text: x.use })))),
      slots, bpmControl(), h('div', { class: 'gt-row' }, go));
  }
  function toolScale(area) {
    const rootSel = h('select', { class: 'gt-input', 'aria-label': 'Key', onchange: (e) => { pr.scaleRoot = +e.target.value; drawPractice($('.gt-pane[data-pane=practice]')); } }, G.NICE.map((n, i) => h('option', { value: String(i), selected: i === pr.scaleRoot }, n)));
    const typeSel = h('select', { class: 'gt-input', 'aria-label': 'Scale', onchange: (e) => { pr.scaleType = e.target.value; drawPractice($('.gt-pane[data-pane=practice]')); } }, Object.entries(G.SCALES).map(([id, s]) => h('option', { value: id, selected: id === pr.scaleType }, s.name)));
    const minor = G.SCALES[pr.scaleType].minor;
    const key = G.NICE[pr.scaleRoot] + (minor ? ' minor' : '');
    area.append(h('h1', { class: 'gt-h1', text: 'Scale map' }),
      h('p', { class: 'gt-lede', text: 'Filled notes are the root, the note that sounds like home. Start and end your phrases there.' }),
      h('div', { class: 'gt-row' }, rootSel, typeSel),
      h('div', { class: 'gt-neckwrap' }, neckMap(pr.scaleRoot, pr.scaleType, 15)),
      h('ul', { class: 'gt-tips' }, G.keyTips(key, {}).slice(0, 3).map((t) => h('li', { text: t }))),
      h('div', { class: 'gt-row' }, h('button', { class: 'gt-btn', onclick: () => { bt.root = G.NICE[pr.scaleRoot]; bt.minor = !!minor; show('backing'); } }, `Backing tracks in ${key}`)));
  }

  // ======================================================= Tuner =======================================================
  const tn = { on: false, stream: null, ac: null, an: null, src: null, buf: null, raf: 0, sr: 48000, cv: null, ctx: null, plate: null, w: 0, hgt: 0, dpr: 1,
    read: null, hist: [], lastAt: 0, needle: 0, vel: 0, phase: [0, 0, 0], inTuneSince: 0, lock: -1, err: '', lastFrame: 0, fake: false };
  const tuning = () => G.TUNINGS.find((t) => t.id === S.settings.tuning) || G.TUNINGS[0];
  function drawTuner(pane) {
    pane.innerHTML = '';
    const cv = h('canvas', { class: 'gt-tuner-cv', 'aria-label': 'Tuner display' });
    const status = h('p', { class: 'gt-tuner-status', role: 'status' });
    const listen = h('button', { class: 'gt-btn gt-btn-main gt-listen', onclick: () => (tn.on ? tunerStop() : tunerStart()) }, tn.on ? 'Stop listening' : 'Listen');
    const strings = h('div', { class: 'gt-strings', role: 'group', 'aria-label': 'String' },
      h('button', { class: 'gt-string' + (tn.lock < 0 ? ' on' : ''), 'data-string': '-1', onclick: () => { tn.lock = -1; drawStringsOn(); } }, h('span', { class: 'gt-string-n', text: 'Auto' })),
      tuning().notes.map((n, i) => h('button', { class: 'gt-string' + (tn.lock === i ? ' on' : ''), 'data-string': String(i), onclick: () => { tn.lock = i; drawStringsOn(); } },
        h('span', { class: 'gt-string-line', style: `height:${(3.2 - i * 0.45).toFixed(2)}px` }), h('span', { class: 'gt-string-n', text: n.replace(/\d/, '') }), h('span', { class: 'gt-string-o', text: n.replace(/\D+/, '') }))));
    const tunSel = h('select', { class: 'gt-input', 'aria-label': 'Tuning', onchange: (e) => { S.settings.tuning = e.target.value; tn.lock = -1; save(); drawTuner(pane); } }, G.TUNINGS.map((t) => h('option', { value: t.id, selected: t.id === tuning().id }, `${t.name} (${t.notes.map((n) => n.replace(/\d/, '')).join(' ')})`)));
    const a4 = h('input', { type: 'number', class: 'gt-input gt-a4', min: '415', max: '466', step: '1', value: String(S.settings.a4), 'aria-label': 'Reference pitch A4 in hertz', onchange: (e) => { S.settings.a4 = clamp(+e.target.value || 440, 415, 466); e.target.value = S.settings.a4; save(); } });
    const dev = h('select', { class: 'gt-input gt-dev', 'aria-label': 'Microphone', hidden: true, onchange: (e) => { S.settings.input = e.target.value; save(); if (tn.on) { tunerStop(); tunerStart(); } } });
    pane.append(h('div', { class: 'gt-tuner' },
      h('div', { class: 'gt-tuner-stage' }, cv),
      strings,
      h('div', { class: 'gt-row gt-tuner-ctl' }, listen, tunSel, h('label', { class: 'gt-a4wrap' }, 'A =', a4, 'Hz'), dev),
      status));
    tn.cv = cv; tn.ctx = cv.getContext('2d');
    tunerResize();
    setStatus();
    fillDevices();
    if (!tn.raf) tn.raf = requestAnimationFrame(tunerFrame);
  }
  function drawStringsOn() { $$('.gt-string').forEach((b) => b.classList.toggle('on', +b.dataset.string === tn.lock)); }
  function setStatus() {
    const s = $('.gt-tuner-status');
    if (!s) return;
    s.textContent = tn.err || (tn.on ? 'Listening. Play one string at a time and let it ring.' : 'Press Listen and allow the microphone. Nothing is recorded or sent anywhere.');
    s.classList.toggle('err', !!tn.err);
    const b = $('.gt-listen'); if (b) b.textContent = tn.on ? 'Stop listening' : 'Listen';
  }
  async function fillDevices() {
    const sel = $('.gt-dev');
    if (!sel || !navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
    try {
      const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput' && d.label);
      if (devs.length < 2) return;
      sel.innerHTML = '';
      devs.forEach((d) => sel.append(h('option', { value: d.deviceId, selected: d.deviceId === S.settings.input }, d.label)));
      sel.hidden = false;
    } catch {}
  }
  async function tunerStart() {
    tn.err = '';
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('nomic');
      const audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
      if (S.settings.input) audio.deviceId = { ideal: S.settings.input };
      tn.stream = await navigator.mediaDevices.getUserMedia({ audio });
      tn.ac = new (window.AudioContext || window.webkitAudioContext)();
      tn.sr = tn.ac.sampleRate;
      tn.src = tn.ac.createMediaStreamSource(tn.stream);
      tn.an = tn.ac.createAnalyser();
      tn.an.fftSize = 4096;
      tn.buf = new Float32Array(tn.an.fftSize);
      tn.src.connect(tn.an); // never to the speakers
      tn.on = true;
      fillDevices();
    } catch (e) {
      tunerStop();
      tn.err = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError') ? 'The microphone is blocked. Check that it is switched on and that this page may use it, then press Listen again.'
        : e && e.name === 'NotFoundError' ? 'No microphone was found. Plug one in, or use a guitar cable into an audio interface, then press Listen.'
        : 'The microphone could not start. Close other apps that might be using it, then press Listen again.';
    }
    setStatus();
    if (!tn.raf && tab === 'tuner') tn.raf = requestAnimationFrame(tunerFrame);
  }
  function tunerStop(hidden) {
    tn.on = false;
    if (hidden) { cancelAnimationFrame(tn.raf); tn.raf = 0; }
    if (tn.stream) tn.stream.getTracks().forEach((t) => t.stop());
    if (tn.ac) tn.ac.close().catch(() => {});
    tn.stream = tn.ac = tn.an = tn.src = null;
    if (tab !== 'tuner' || !root.isConnected) { cancelAnimationFrame(tn.raf); tn.raf = 0; }
    setStatus();
  }
  // a new reading from a block of samples (the mic, or the test's made-up ones)
  function tunerFeed(buf, sr) {
    const r = G.detectPitch(buf, sr, { minFreq: 55, maxFreq: 1100 });
    if (!r || r.clarity < 0.82) return;
    const ns = G.nearestString(r.freq, tuning(), S.settings.a4, tn.lock);
    if (Math.abs(ns.cents) > 600) return; // far from any string (talking, a fret buzz)
    tn.hist.push(ns.cents); if (tn.hist.length > 5) tn.hist.shift();
    const med = tn.hist.slice().sort((a, b) => a - b)[tn.hist.length >> 1];
    if (tn.read && tn.read.index !== ns.index) tn.hist = [ns.cents];
    tn.read = { note: ns.note, index: ns.index, cents: tn.hist.length > 2 ? med : ns.cents, freq: r.freq, rms: r.rms };
    tn.lastAt = performance.now();
  }
  function tunerResize() {
    const cv = tn.cv;
    if (!cv) return;
    const w = Math.max(320, Math.round(cv.parentElement.clientWidth || 900)), hh = Math.round(clamp(w * 0.5, 300, 470));
    tn.dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (tn.w === w && tn.hgt === hh && tn.plate && cv.width === Math.round(w * tn.dpr)) return;
    tn.w = w; tn.hgt = hh;
    cv.width = Math.round(w * tn.dpr); cv.height = Math.round(hh * tn.dpr);
    cv.style.height = hh + 'px';
    tn.plate = drawPlate(w, hh, tn.dpr);
  }
  window.addEventListener('resize', () => { if (tab === 'tuner') { tn.plate = null; tn.w = 0; tunerResize(); } });
  const geo = (w, hh) => { const cx = w / 2, cy = hh * 0.74, r = Math.min(w * 0.4, hh * 0.6); return { cx, cy, r, A: Math.PI / 3, sy: hh * 0.82, sh: hh * 0.13 }; };
  // the still parts, drawn once per size: lacquered plate, brushed edge, engraved scale and numbers
  function drawPlate(w, hh, dpr) {
    const c = document.createElement('canvas'); c.width = Math.round(w * dpr); c.height = Math.round(hh * dpr);
    const x = c.getContext('2d'); x.scale(dpr, dpr);
    const g = geo(w, hh);
    // plate: deep lacquer with a soft pool of light where the needle lives
    x.fillStyle = '#1b110d'; x.fillRect(0, 0, w, hh);
    const pool = x.createRadialGradient(g.cx, g.cy - g.r * 0.55, g.r * 0.1, g.cx, g.cy - g.r * 0.4, g.r * 1.45);
    pool.addColorStop(0, 'rgba(255,214,160,0.075)'); pool.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = pool; x.fillRect(0, 0, w, hh);
    // fine grain, seeded so it doesn't swim between sizes
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < hh * 1.4; i++) { const y = rnd() * hh, len = 40 + rnd() * w * 0.5, x0 = rnd() * w; x.strokeStyle = `rgba(${rnd() > 0.5 ? '255,230,200' : '0,0,0'},${(0.012 + rnd() * 0.03).toFixed(3)})`; x.lineWidth = 0.6 + rnd() * 0.8; x.beginPath(); x.moveTo(x0, y); x.bezierCurveTo(x0 + len * 0.3, y + (rnd() - 0.5) * 3, x0 + len * 0.7, y + (rnd() - 0.5) * 3, x0 + len, y + (rnd() - 0.5) * 2); x.stroke(); }
    // in-tune band (±2 cents) and the engraved arc
    const ang = (cents) => -Math.PI / 2 + (clamp(cents, -50, 50) / 50) * g.A;
    x.lineCap = 'butt';
    x.strokeStyle = 'rgba(156,194,138,0.20)'; x.lineWidth = 26; x.beginPath(); x.arc(g.cx, g.cy, g.r - 4, ang(-2), ang(2)); x.stroke();
    x.strokeStyle = 'rgba(214,190,150,0.20)'; x.lineWidth = 1; x.beginPath(); x.arc(g.cx, g.cy, g.r + 10, ang(-50) - 0.02, ang(50) + 0.02); x.stroke();
    for (let cts = -50; cts <= 50; cts++) {
      const a = ang(cts), major = cts % 10 === 0, mid = cts % 5 === 0;
      const len = major ? 20 : mid ? 12 : 6;
      const r0 = g.r + 8, r1 = r0 - len;
      // engraved: a dark cut with a light edge under it
      for (const [dx, col, lw] of [[0.6, 'rgba(255,236,205,0.10)', major ? 2 : 1.2], [0, major ? 'rgba(236,224,203,0.85)' : mid ? 'rgba(214,201,180,0.6)' : 'rgba(190,176,154,0.38)', major ? 1.6 : mid ? 1.1 : 0.8]]) {
        x.strokeStyle = col; x.lineWidth = lw;
        x.beginPath(); x.moveTo(g.cx + Math.cos(a) * r0 + dx, g.cy + Math.sin(a) * r0 + dx); x.lineTo(g.cx + Math.cos(a) * r1 + dx, g.cy + Math.sin(a) * r1 + dx); x.stroke();
      }
      if (major) {
        x.fillStyle = cts === 0 ? 'rgba(239,230,212,0.9)' : 'rgba(203,191,168,0.62)';
        x.font = `${cts === 0 ? 600 : 400} ${Math.round(clamp(w / 70, 10, 14))}px Georgia, 'Times New Roman', serif`;
        x.textAlign = 'center'; x.textBaseline = 'middle';
        const rr = g.r + 28;
        x.fillText(cts === 0 ? '0' : (cts > 0 ? '+' : '−') + Math.abs(cts), g.cx + Math.cos(a) * rr, g.cy + Math.sin(a) * rr);
      }
    }
    x.font = `italic ${Math.round(clamp(w / 60, 11, 15))}px Georgia, serif`; x.fillStyle = 'rgba(203,191,168,0.55)';
    x.textAlign = 'center';
    x.fillText('flat', g.cx + Math.cos(ang(-42)) * (g.r - 34), g.cy + Math.sin(ang(-42)) * (g.r - 34));
    x.fillText('sharp', g.cx + Math.cos(ang(42)) * (g.r - 34), g.cy + Math.sin(ang(42)) * (g.r - 34));
    // strobe window: a recessed slot with a bevel
    const sx = w * 0.12, sw = w * 0.76;
    x.fillStyle = '#0c0807'; roundRect(x, sx, g.sy, sw, g.sh, 6); x.fill();
    x.strokeStyle = 'rgba(255,235,210,0.10)'; x.lineWidth = 1; roundRect(x, sx + 0.5, g.sy + 0.5, sw - 1, g.sh - 1, 6); x.stroke();
    const inner = x.createLinearGradient(0, g.sy, 0, g.sy + 10); inner.addColorStop(0, 'rgba(0,0,0,0.6)'); inner.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = inner; x.fillRect(sx + 1, g.sy + 1, sw - 2, 10);
    // brass rails top and bottom of the plate
    for (const y of [3, hh - 3]) { const rail = x.createLinearGradient(0, y - 3, 0, y + 3); rail.addColorStop(0, '#5b4326'); rail.addColorStop(0.5, '#b8925a'); rail.addColorStop(1, '#4a3520'); x.fillStyle = rail; x.fillRect(0, y - 3, w, 6); }
    return c;
  }
  function roundRect(x, X, Y, W, Hh, r) { x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + W, Y, X + W, Y + Hh, r); x.arcTo(X + W, Y + Hh, X, Y + Hh, r); x.arcTo(X, Y + Hh, X, Y, r); x.arcTo(X, Y, X + W, Y, r); x.closePath(); }
  function tunerFrame(t) {
    tn.raf = 0;
    if (tab !== 'tuner' || !tn.cv || !tn.cv.isConnected) return;
    const dt = Math.min(0.05, (t - (tn.lastFrame || t)) / 1000) || 0.016;
    tn.lastFrame = t;
    if (tn.on && tn.an) { tn.an.getFloatTimeDomainData(tn.buf); tunerFeed(tn.buf, tn.sr); }
    if (!tn.plate) tunerResize();
    const x = tn.ctx, w = tn.w, hh = tn.hgt, g = geo(w, hh);
    x.setTransform(tn.dpr, 0, 0, tn.dpr, 0, 0);
    x.drawImage(tn.plate, 0, 0, w, hh);
    const fresh = tn.read && t - tn.lastAt < 1400;
    const cents = fresh ? tn.read.cents : 0;
    const inTune = fresh && Math.abs(cents) < 2;
    if (inTune) { if (!tn.inTuneSince) tn.inTuneSince = t; } else tn.inTuneSince = 0;
    const settled = inTune && t - tn.inTuneSince > 500;
    // needle: a damped spring, so it swings like a meter instead of jumping
    const target = fresh ? clamp(cents, -50, 50) / 50 : 0;
    const k = 70, c = 13;
    tn.vel += (k * (target - tn.needle) - c * tn.vel) * dt; tn.needle += tn.vel * dt;
    if (reduceMotion) { tn.needle = target; tn.vel = 0; }
    const a = -Math.PI / 2 + clamp(tn.needle, -1.08, 1.08) * g.A;
    // strobe: three rows, each twice as fine as the last; they drift with the error and stand still when in tune
    const sx = w * 0.12, sw = w * 0.76;
    x.save(); roundRect(x, sx + 2, g.sy + 2, sw - 4, g.sh - 4, 5); x.clip();
    const rows = 3, gap = 3, rh = (g.sh - 4 - gap * (rows - 1)) / rows;
    for (let r = 0; r < rows; r++) {
      const period = [44, 22, 11][r];
      const speed = fresh ? cents * (r + 1) * 2.4 : 0;
      const prev = tn.phase[r];
      tn.phase[r] = (tn.phase[r] + speed * dt) % (period * 1000);
      const y = g.sy + 2 + r * (rh + gap);
      const col = settled ? [156, 194, 138] : fresh ? [226, 210, 182] : [110, 95, 78];
      // each bar is lit in the middle and falls off at its edges, like a lamp behind slotted glass; a little
      // persistence (drawing between last frame and this one) keeps fast drift smooth instead of flickering
      const steps = fresh && Math.abs(speed * dt) > 0.5 ? 4 : 1;
      for (let s = 0; s < steps; s++) {
        const ph = prev + ((tn.phase[r] - prev) * (s + 1)) / steps;
        const alpha = (fresh ? 0.78 : 0.3) * (s + 1) / steps / (steps > 1 ? 1.9 : 1);
        const off = ((ph % period) + period) % period;
        for (let bx = sx - period + off; bx < sx + sw; bx += period) {
          const bw = period * 0.46;
          const gr = x.createLinearGradient(bx, 0, bx + bw, 0);
          gr.addColorStop(0, `rgba(${col[0]},${col[1]},${col[2]},0)`); gr.addColorStop(0.25, `rgba(${col[0]},${col[1]},${col[2]},${alpha.toFixed(3)})`);
          gr.addColorStop(0.75, `rgba(${col[0]},${col[1]},${col[2]},${alpha.toFixed(3)})`); gr.addColorStop(1, `rgba(${col[0]},${col[1]},${col[2]},0)`);
          x.fillStyle = gr; x.fillRect(bx, y, bw, rh);
        }
      }
    }
    // glass: a faint reflection across the slot
    const gl = x.createLinearGradient(0, g.sy, 0, g.sy + g.sh); gl.addColorStop(0, 'rgba(255,245,230,0.10)'); gl.addColorStop(0.45, 'rgba(255,245,230,0.02)'); gl.addColorStop(1, 'rgba(0,0,0,0.25)');
    x.fillStyle = gl; x.fillRect(sx, g.sy, sw, g.sh);
    x.restore();
    // note name, cents and hertz
    const big = Math.round(clamp(w / 9, 40, 96));
    x.textAlign = 'center'; x.textBaseline = 'alphabetic';
    const nm = fresh ? tn.read.note.replace(/-?\d+$/, '') : (tn.lock >= 0 ? tuning().notes[tn.lock].replace(/-?\d+$/, '') : '–');
    const oct = fresh ? tn.read.note.replace(/^[A-G][#b]?/, '') : '';
    x.font = `400 ${big}px Georgia, 'Times New Roman', serif`;
    x.fillStyle = settled ? '#bfe0ad' : fresh ? '#efe6d4' : 'rgba(203,191,168,0.35)';
    const ny = g.cy - g.r * 0.36;
    x.fillText(nm.replace('#', '♯').replace(/b$/, '♭'), g.cx, ny);
    if (oct) { const mw = x.measureText(nm).width; x.font = `400 ${Math.round(big * 0.32)}px Georgia, serif`; x.fillStyle = 'rgba(203,191,168,0.7)'; x.textAlign = 'left'; x.fillText(oct, g.cx + mw / 2 + 4, ny); x.textAlign = 'center'; }
    x.font = `${Math.round(clamp(w / 52, 12, 17))}px Bahnschrift, 'Segoe UI', system-ui, sans-serif`;
    x.fillStyle = settled ? '#bfe0ad' : 'rgba(225,212,190,0.82)';
    const line = !fresh ? (tn.on ? 'Play a string' : 'Not listening') : settled ? 'In tune' : `${cents > 0 ? '+' : '−'}${Math.abs(cents).toFixed(1)} cents · ${cents > 0 ? 'loosen a little' : 'tighten a little'}`;
    x.fillText(line, g.cx, ny + Math.round(big * 0.42));
    if (fresh) { x.font = `${Math.round(clamp(w / 70, 10, 13))}px Bahnschrift, 'Segoe UI', sans-serif`; x.fillStyle = 'rgba(203,191,168,0.5)'; x.fillText(`${tn.read.freq.toFixed(1)} Hz`, g.cx, ny + Math.round(big * 0.42) + 18); }
    // needle: a bright pointer that rides the scale, joined to the brass pivot by a fine dark wire (so it never covers
    // the note name), with a soft shadow on the plate
    const len = g.r - 4, inner = g.r * 0.56, tail = g.r * 0.1;
    const pointer = (ox, oy, fill) => {
      x.save(); x.translate(g.cx + ox, g.cy + oy); x.rotate(a + Math.PI / 2);
      x.beginPath(); x.moveTo(-0.6, -len); x.lineTo(0.6, -len); x.lineTo(2.2, -inner); x.lineTo(1.1, -inner + 6); x.lineTo(-1.1, -inner + 6); x.lineTo(-2.2, -inner); x.closePath();
      x.fillStyle = fill; x.fill(); x.restore();
    };
    const wire = (ox, oy, col, wdt) => {
      x.save(); x.translate(g.cx + ox, g.cy + oy); x.rotate(a + Math.PI / 2);
      x.beginPath(); x.moveTo(0, -inner + 4); x.lineTo(0, tail); x.strokeStyle = col; x.lineWidth = wdt; x.stroke(); x.restore();
    };
    x.save(); x.filter = 'blur(2.5px)'; pointer(3, 6, 'rgba(0,0,0,0.55)'); wire(3, 6, 'rgba(0,0,0,0.35)', 2); x.restore();
    wire(0, 0, fresh ? 'rgba(201,165,104,0.32)' : 'rgba(160,130,90,0.22)', 1);
    const ng = x.createLinearGradient(g.cx - 3, 0, g.cx + 3, 0); ng.addColorStop(0, '#9b7a45'); ng.addColorStop(0.5, settled ? '#d8f0c8' : '#f1c87a'); ng.addColorStop(1, '#8a6a3a');
    pointer(0, 0, fresh ? ng : 'rgba(190,160,110,0.55)');
    const pv = x.createRadialGradient(g.cx - 3, g.cy - 4, 1, g.cx, g.cy, 11);
    pv.addColorStop(0, '#f6dfae'); pv.addColorStop(0.35, '#c39a5a'); pv.addColorStop(1, '#4a3218');
    x.beginPath(); x.arc(g.cx, g.cy, 9, 0, Math.PI * 2); x.fillStyle = pv; x.fill();
    x.beginPath(); x.arc(g.cx, g.cy, 9, 0, Math.PI * 2); x.strokeStyle = 'rgba(0,0,0,0.5)'; x.lineWidth = 1; x.stroke();
    x.beginPath(); x.arc(g.cx, g.cy, 2.2, 0, Math.PI * 2); x.fillStyle = '#2a1b0e'; x.fill();
    // which string: light the button, show a soft glow when settled
    if (fresh) $$('.gt-string').forEach((b) => b.classList.toggle('hear', +b.dataset.string === tn.read.index));
    if (settled && !reduceMotion) { const gw = x.createRadialGradient(g.cx, ny - big * 0.35, 0, g.cx, ny - big * 0.35, big * 1.4); gw.addColorStop(0, 'rgba(156,194,138,0.10)'); gw.addColorStop(1, 'rgba(156,194,138,0)'); x.fillStyle = gw; x.fillRect(g.cx - big * 1.5, ny - big * 1.7, big * 3, big * 2.6); }
    tn.raf = requestAnimationFrame(tunerFrame);
  }

  // ======================================================= Backing tracks =======================================================
  let bt = { genre: 'Blues', root: 'A', minor: true, bpm: 80 };
  function drawBacking(pane) {
    pane.innerHTML = '';
    const pref = (S.answers && S.answers.music) || [];
    const prefGenres = { rock: 'Rock', pop: 'Pop', folk: 'Ballad', blues: 'Blues', country: 'Country', metal: 'Metal', funk: 'Funk', jazz: 'Jazz', indie: 'Indie', punk: 'Punk', reggae: 'Reggae', electronic: 'Lo-fi' };
    const mine = new Set(pref.map((p) => prefGenres[p]).filter(Boolean));
    const genres = [...L.GENRES].sort((a, b) => (mine.has(b) ? 1 : 0) - (mine.has(a) ? 1 : 0));
    const key = `${bt.root}${bt.minor ? ' minor' : ' major'}`;
    const chip = (on, text, fn, title) => h('button', { class: 'gt-chip' + (on ? ' on' : ''), 'aria-pressed': on ? 'true' : 'false', title, onclick: fn }, text);
    const redraw = () => drawBacking(pane);
    const picker = h('div', { class: 'gt-bt-pick' },
      h('div', { class: 'gt-bt-row' }, h('span', { class: 'gt-bt-l', text: 'Style' }), h('div', { class: 'gt-chips' }, genres.map((gn) => chip(bt.genre === gn, gn, () => { bt.genre = gn; redraw(); }, mine.has(gn) ? 'From the music you like' : null)))),
      h('div', { class: 'gt-bt-row' }, h('span', { class: 'gt-bt-l', text: 'Key' }), h('div', { class: 'gt-chips' }, G.NICE.map((n) => chip(bt.root === n, n, () => { bt.root = n; redraw(); }))),
        h('div', { class: 'gt-seg' }, chip(!bt.minor, 'Major', () => { bt.minor = false; redraw(); }), chip(bt.minor, 'Minor', () => { bt.minor = true; redraw(); }))),
      h('div', { class: 'gt-bt-row' }, h('span', { class: 'gt-bt-l', text: 'Tempo' }), h('div', { class: 'gt-chips' }, L.BPMS.map((b) => chip(bt.bpm === b, `${b}`, () => { bt.bpm = b; redraw(); })), h('span', { class: 'gt-small', text: 'bpm' }))));
    const pc = G.pcOf(bt.root);
    const scaleId = bt.minor ? (/funk|jazz|latin|lo-fi|soul/i.test(bt.genre) ? 'dorian' : 'pentMinor') : 'pentMajor';
    const result = h('div', { class: 'gt-bt-result' },
      h('h2', { class: 'gt-bt-title', text: `${key}, ${bt.genre.toLowerCase()}, ${bt.bpm} bpm` }),
      h('div', { class: 'gt-row' }, link(G.backingLink(bt.genre, key, bt.bpm), 'Find backing tracks on YouTube', 'gt-btn gt-btn-main gt-bt-go'), link(G.backingLink(bt.genre, key, 0), 'Any tempo', 'gt-btn gt-btn-quiet')),
      h('h3', { class: 'gt-h3', text: 'How to play over it' }),
      h('ul', { class: 'gt-tips' }, G.keyTips(key, { genre: bt.genre, bpm: bt.bpm }).map((t) => h('li', { text: t }))),
      h('p', { class: 'gt-small', text: `Chords that belong to ${key}: ${G.chordsInKey(key).join(', ')}` }),
      h('div', { class: 'gt-neckwrap' }, neckMap(pc, scaleId, 15)));
    const picks = h('aside', { class: 'gt-bt-picks' }, h('h2', { class: 'gt-h2', text: 'Good places to start' }),
      h('ul', {}, L.PICKS.map((p) => h('li', {}, h('button', { class: 'gt-pick', onclick: () => { bt = { genre: p.genre, root: G.NICE[G.pcOf(p.key)], minor: /minor/.test(p.key), bpm: p.bpm }; redraw(); } },
        h('span', { class: 'gt-pick-t', text: `${p.key} ${p.genre.toLowerCase()} · ${p.bpm}` }), h('span', { class: 'gt-pick-f', text: p.for }), h('span', { class: 'gt-small', text: p.note }))))));
    pane.append(h('div', { class: 'gt-backing' }, h('div', { class: 'gt-bt-main' }, h('h1', { class: 'gt-h1', text: 'Backing tracks' }), h('p', { class: 'gt-lede', text: 'Pick a style, a key and a speed. The button finds matching tracks on YouTube, and the tips tell you which notes will sound good.' }), picker, result), picks));
  }

  // ======================================================= Goals =======================================================
  function drawGoals(pane) {
    pane.innerHTML = '';
    const a = S.answers || {};
    const started = new Date(S.started + 'T12:00:00');
    const by = new Date(started); by.setMonth(by.getMonth() + 3);
    const ms = S.milestones;
    const doneN = ms.filter((m) => m.done).length;
    const goal = h('section', { class: 'gt-goal' },
      h('p', { class: 'gt-kicker', text: `Your goal, by ${by.toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}` }),
      h('h1', { class: 'gt-h1 gt-goal-text', text: L.GOAL_TEXT[a.goal] || L.GOAL_TEXT.song }),
      h('div', { class: 'gt-goal-line', role: 'img', 'aria-label': `${doneN} of ${ms.length} steps done` }, ms.map((m) => h('span', { class: m.done ? 'done' : '' }))));
    const list = h('ol', { class: 'gt-miles' }, ms.map((m, i) => h('li', { class: m.done ? 'done' : '' },
      h('label', {}, h('input', { type: 'checkbox', checked: m.done, onchange: (e) => { m.done = e.target.checked; save(); drawGoals(pane); } }), h('span', { text: m.text })),
      m.own ? h('button', { class: 'gt-x', 'aria-label': 'Remove this step', title: 'Remove', onclick: () => { S.milestones.splice(i, 1); save(); drawGoals(pane); } }, '×') : null)));
    const add = h('input', { type: 'text', class: 'gt-input', placeholder: 'Add a step of your own', maxlength: '80' });
    const addForm = h('form', { class: 'gt-row', onsubmit: (e) => { e.preventDefault(); const v = add.value.trim(); if (!v) return; S.milestones.push({ text: v, done: false, own: true }); save(); drawGoals(pane); } }, add, h('button', { class: 'gt-btn', type: 'submit' }, 'Add'));
    // practice calendar: 12 weeks, Monday first, darker = more minutes
    const cal = h('div', { class: 'gt-cal', role: 'img', 'aria-label': 'Practice over the last twelve weeks' });
    const end = new Date(); const startD = new Date(end); startD.setDate(end.getDate() - 83 - ((end.getDay() + 6) % 7));
    const target = (S.plan && S.plan.minutes) || 15;
    for (let d = new Date(startD); d <= end; d.setDate(d.getDate() + 1)) {
      const m = G.minutesOn(S.log, G.day(d));
      const lv = m <= 0 ? 0 : m < target * 0.5 ? 1 : m < target ? 2 : m < target * 2 ? 3 : 4;
      cal.append(h('span', { class: 'l' + lv, title: `${d.toLocaleDateString()}: ${m ? fmtMin(m) : 'no practice'}` }));
    }
    const week = S.log.filter((e) => (Date.now() - new Date(e.date + 'T12:00:00')) / 864e5 < 7).reduce((s, e) => s + e.minutes, 0);
    const learned = Object.values(S.songState).filter((s) => s.learned).length;
    const stats = h('dl', { class: 'gt-stats' },
      h('dt', { text: 'This week' }), h('dd', { text: `${fmtMin(week)} of ${fmtMin(target * 7)}` }),
      h('dt', { text: 'Streak' }), h('dd', { text: `${G.streak(S.log)} days` }),
      h('dt', { text: 'Lessons' }), h('dd', { text: `${S.done.length} of ${L.LESSONS.length}` }),
      h('dt', { text: 'Songs learned' }), h('dd', { text: String(learned) }));
    const ans = h('dl', { class: 'gt-answers' }, L.QUIZ.map((q) => {
      const v = a[q.id];
      const txt = q.type === 'text' ? v || '–' : q.type === 'many' ? (v || []).map((x) => (q.options.find((o) => o[0] === x) || [])[1]).filter(Boolean).join(', ') || '–' : ((q.options.find((o) => o[0] === v) || [])[1] || '–');
      return [h('dt', { text: q.q }), h('dd', { text: txt })];
    }).flat());
    const reset = h('button', { class: 'gt-btn gt-btn-quiet', onclick: () => {
      if (!reset.dataset.sure) { reset.dataset.sure = '1'; reset.textContent = 'Click again to erase all progress'; setTimeout(() => { if (reset.isConnected) { delete reset.dataset.sure; reset.textContent = 'Start over'; } }, 4000); return; }
      tunerStop(); metro.stop(); S = blank(); save(); renderQuiz();
    } }, 'Start over');
    pane.append(h('div', { class: 'gt-goals' },
      h('div', { class: 'gt-goals-main' }, goal, list, addForm,
        h('h2', { class: 'gt-h2', text: 'Practice, last twelve weeks' }), cal, h('div', { class: 'gt-cal-key' }, h('span', { text: 'Less' }), [0, 1, 2, 3, 4].map((i) => h('i', { class: 'l' + i })), h('span', { text: 'More' }))),
      h('aside', { class: 'gt-goals-side' }, stats,
        h('h2', { class: 'gt-h2', text: 'Your answers' }), ans,
        h('div', { class: 'gt-row' }, h('button', { class: 'gt-btn', onclick: () => { tunerStop(); metro.stop(); renderQuiz(0); } }, 'Change my answers'), reset))));
  }

  // ---------- start ----------
  if (S.answers && S.plan) renderApp(); else renderQuiz();
  // the app hides the page when another tab is picked: stop the microphone and the click then
  new MutationObserver(() => { const visible = root.offsetParent !== null || root.getClientRects().length > 0; if (!visible) { tunerStop(true); metro.stop(); } else if (tab === 'tuner' && !tn.raf && tn.cv) tn.raf = requestAnimationFrame(tunerFrame); })
    .observe(root, { attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
  if (root.parentElement) new MutationObserver(() => { if (root.offsetParent === null && !root.getClientRects().length) { tunerStop(true); metro.stop(); } }).observe(root.parentElement, { attributes: true, subtree: false, attributeFilter: ['class', 'style'] });

  // hooks for the hidden test window (no microphone there)
  window.hsGuitarTest = {
    feed(buf, sr) { tunerFeed(buf, sr); },
    reading() { return tn.read ? { note: tn.read.note, cents: tn.read.cents, freq: tn.read.freq } : null; },
    running() { return !!tn.raf; }
  };
})();
