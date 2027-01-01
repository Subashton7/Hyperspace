// JACK IN, second pack: what the big screen shows for DRAW IT, FIREWALL and REFLEX. Canvas only (guest names are
// canvas text). page.js hands over its drawing kit; this file keeps the little it needs between frames: the picture
// being drawn (the artist's 'ink' events in the frames) and the sparks of zapped sentinels.
(() => {
  'use strict';
  let strokes = [], inkKey = '', sparks = [], flashes = 0, lastTags = [], hurtAt = -9, waveAt = -9, waveN = 0, goAt = -9, showAt = -9, was = '';

  function frame(fr, t) {
    const g = fr.ph === 'game' ? fr.game : null;
    if (!g) { was = ''; if (fr.ph === 'vis') { strokes = []; inkKey = ''; sparks = []; } return; }
    if (g.k + g.s !== was) { was = g.k + g.s; if (g.s === 'go') goAt = t; if (g.s === 'reveal') showAt = t; }
    if (g.k === 'draw') {
      const key = g.turn + ':' + g.drawer;
      if (key !== inkKey) { inkKey = key; strokes = []; }
      for (const e of fr.ev || []) {
        if (e.k !== 'ink') continue;
        if (e.n || !strokes.length) strokes.push([]);
        strokes[strokes.length - 1].push([e.x, e.y]);
      }
    } else if (g.k === 'wall') {
      for (const e of fr.ev || []) {
        if (e.k === 'zap') { sparks.push({ x: e.x, y: e.y, h: e.h, t }); if (sparks.length > 60) sparks.shift(); }
        else if (e.k === 'hurt') { if (t - hurtAt >= .5) { hurtAt = t; flashes++; } } // (a full-screen tint: never more than twice a second)
        else if (e.k === 'wave') { waveAt = t; waveN = e.n; }
      }
    }
  }

  const TAU = Math.PI * 2;
  // text with a dark outline, so it reads across a room over anything
  const label = (K, s, x, y, px, colr, align = 'center') => K.text(s, x, y, px, colr, align);
  // name tags on dark pills, moved down (or up) until they cover nothing already placed
  function tags(K, list, px) {
    const c = K.hc, placed = [], h = px * 1.3;
    c.save(); c.font = `700 ${px}px "Share Tech Mono", ui-monospace, Consolas, monospace`;
    for (const t of list.slice().sort((a, b) => a.y - b.y)) {
      const w = c.measureText(t.s).width + px * .7, x = Math.max(w / 2 + 2, Math.min(K.cw - w / 2 - 2, t.x));
      const free = (y) => y > h && y < K.ch - h / 2 && !placed.some((p) => Math.abs(p.x - x) < (p.w + w) / 2 && Math.abs(p.y - y) < h);
      let y = t.y;
      for (let k = 1; k <= 24 && !free(y); k++) y = t.y + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * h * .55;
      placed.push({ x, y, w });
      c.fillStyle = 'rgba(0,4,8,.82)'; box(c, x - w / 2, y - h / 2, w, h, h / 2); c.fill();
      c.textAlign = 'center'; c.fillStyle = t.c; c.fillText(t.s, x, y);
    }
    c.restore();
    return placed;
  }
  const emoji = (K, ch, x, y, px) => K.text(ch, x, y, px, '#fff', 'center', '"Segoe UI Emoji", "Apple Color Emoji", sans-serif', { ink: 0 });
  const circle = (c, x, y, r) => { c.beginPath(); c.arc(x, y, r, 0, TAU); };
  const poly = (c, x, y, r, n, rot) => { c.beginPath(); for (let i = 0; i <= n; i++) { const a = rot + i * TAU / n; c[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * r, y + Math.sin(a) * r); } };
  const box = (c, x, y, w, h, r) => { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); };
  const guest = (K, id, x, y, px, name = true) => {
    const r = K.ro.get(id); if (!r) return;
    const c = K.hc; c.save(); c.shadowColor = K.col(r[2]); c.shadowBlur = px * .6;
    K.text(K.GLYPHS[r[3] % K.GLYPHS.length], x, y, px, K.col(r[2]), 'center', 'sans-serif'); c.restore();
    if (name) label(K, r[1], x, y + px * .85, Math.max(13 * K.u, px * .5), K.col(r[2], 1, 78));
  };

  // ---------- how to play, in pictures ----------
  function intro(g, K) {
    const { hc: c, cw, ch, u, t } = K, cx = cw / 2, cy = ch / 2 + 6 * u;
    const title = { draw: 'DRAW IT', wall: 'FIREWALL', zap: 'REFLEX' }[g.k];
    const sub = { draw: 'ONE DRAWS · EVERYONE GUESSES', wall: 'MOVE YOUR LIGHT · GUARD THE CORE', zap: 'WAIT FOR GREEN · THEN TAP' }[g.k];
    c.fillStyle = 'rgba(0,4,3,.5)'; c.fillRect(0, ch * .1, cw, ch * .8);
    K.banner([title], cy - 168 * u, 66 * u, '#3ff2ff', K.once('intro' + g.k, t), t);
    K.text(sub, cx, cy - 112 * u, 22 * u, '#ff9ad8');
    const ph = t % 3;
    if (g.k === 'draw') {
      emoji(K, '📱', cx - 220 * u, cy + 8 * u, 92 * u);
      c.save(); c.strokeStyle = '#00ff88'; c.lineWidth = 6 * u; c.lineCap = 'round'; c.beginPath();
      for (let i = 0; i <= 60 * Math.min(1, ph / 1.6); i++) { const a = i / 60 * TAU, x = cx + Math.cos(a - 1.57) * 62 * u, y = cy + 8 * u + Math.sin(a - 1.57) * 62 * u; c[i ? 'lineTo' : 'moveTo'](x, y); }
      c.stroke(); c.restore();
      emoji(K, '✏️', cx + Math.cos(Math.min(1, ph / 1.6) * TAU - 1.57) * 62 * u + 22 * u, cy - 14 * u + Math.sin(Math.min(1, ph / 1.6) * TAU - 1.57) * 62 * u, 40 * u);
      ['🍕', '🌙', '🐟', '🏠'].forEach((e, i) => { const x = cx + (190 + (i % 2) * 66) * u, y = cy - 24 * u + Math.floor(i / 2) * 66 * u; c.strokeStyle = i === 1 && ph > 1.8 ? '#00ff88' : 'rgba(255,255,255,.25)'; c.lineWidth = (i === 1 && ph > 1.8 ? 5 : 2) * u; box(c, x - 29 * u, y - 29 * u, 58 * u, 58 * u, 10 * u); c.stroke(); emoji(K, e, x, y + 2 * u, 36 * u); });
    } else if (g.k === 'wall') {
      core(K, cx, cy + 18 * u, 40 * u, 1);
      for (let i = 0; i < 5; i++) { const a = i * TAU / 5 + .4, d = (190 - ((t * 55 + i * 23) % 120)) * u; foe(K, cx + Math.cos(a) * d * 1.5, cy + 18 * u + Math.sin(a) * d * .62, a + Math.PI, 11 * u); }
      const a = t * 2.2, x = cx + Math.cos(a) * 120 * u, y = cy + 18 * u + Math.sin(a) * 78 * u;
      c.save(); c.shadowColor = '#00ff88'; c.shadowBlur = 26 * u; c.fillStyle = '#baffd9'; circle(c, x, y, 13 * u); c.fill(); c.restore(); emoji(K, '👆', x + 8 * u, y + 34 * u, 34 * u);
    } else {
      const go = ph > 1.5;
      c.save(); c.shadowColor = go ? '#00ff66' : '#ff2255'; c.shadowBlur = 40 * u; c.fillStyle = go ? '#00ff66' : '#d3143c'; circle(c, cx, cy + 16 * u, 82 * u); c.fill(); c.restore();
      emoji(K, go ? '👆' : '✋', cx, cy + 20 * u, 74 * u);
    }
    K.text('STARTS IN', cx, cy + 138 * u, 16 * u, 'rgba(200,255,220,.85)'); K.countNum(Math.max(1, Math.ceil(g.left / 1000)), (g.left % 1000) / 1000, cx, cy + 182 * u, 52 * u);
  }

  // ---------- DRAW IT ----------
  function drawDraw(g, K) {
    const { hc: c, cw, ch, u } = K;
    const side = Math.min(ch - 96 * u, cw * .56), x0 = Math.max(16 * u, cw * .34 - side / 2), y0 = 66 * u;
    c.fillStyle = 'rgba(0,6,10,.9)'; box(c, x0, y0, side, side, 14 * u); c.fill();
    c.strokeStyle = 'rgba(63,242,255,.55)'; c.lineWidth = 2 * u; c.stroke();
    const r = K.ro.get(g.drawer), ink = r ? K.col(r[2], 1, 66) : '#fff';
    c.save(); box(c, x0, y0, side, side, 14 * u); c.clip(); c.lineCap = 'round'; c.lineJoin = 'round';
    for (const pass of [[16, .22], [6, 1]]) {
      c.lineWidth = pass[0] * u; c.globalAlpha = pass[1]; c.strokeStyle = ink; c.fillStyle = ink;
      for (const s of strokes) {
        if (s.length === 1) { circle(c, x0 + s[0][0] * side, y0 + s[0][1] * side, pass[0] * u / 2); c.fill(); continue; }
        c.beginPath(); s.forEach((p, i) => c[i ? 'lineTo' : 'moveTo'](x0 + p[0] * side, y0 + p[1] * side)); c.stroke();
      }
    }
    c.restore();
    if (g.s === 'draw' && !g.ink) emoji(K, '✏️', x0 + side / 2, y0 + side / 2, 80 * u);
    guest(K, g.drawer, x0 + 30 * u, y0 - 26 * u, 28 * u, false);
    if (r) K.text(r[1] + ' IS DRAWING', x0 + 52 * u, y0 - 26 * u, 18 * u, K.col(r[2], 1, 76), 'left');
    K.text(`${g.turn} / ${g.turns}`, x0 + side, y0 - 26 * u, 16 * u, '#bfefff', 'right');
    if (g.s === 'draw') { c.fillStyle = 'rgba(255,255,255,.14)'; c.fillRect(x0, y0 + side + 8 * u, side, 8 * u); const f = g.left / g.span; c.fillStyle = f > .25 ? '#3ff2ff' : '#ff2e9a'; c.fillRect(x0, y0 + side + 8 * u, side * f, 8 * u); }
    // the four choices
    const rx = x0 + side + 28 * u, rw = cw - rx - 20 * u, cell = Math.min((rw - 12 * u) / 2, 150 * u), gx = rx + (rw - cell * 2 - 12 * u) / 2;
    g.opts.forEach((e, i) => {
      const x = gx + (i % 2) * (cell + 12 * u), y = y0 + 24 * u + Math.floor(i / 2) * (cell + 12 * u), right = g.answer === i;
      c.save(); if (g.answer >= 0 && !right) c.globalAlpha = .22;
      c.fillStyle = right ? 'rgba(0,255,136,.28)' : 'rgba(0,10,16,.8)'; box(c, x, y, cell, cell, 14 * u); c.fill();
      c.strokeStyle = right ? '#00ff88' : 'rgba(255,255,255,.25)'; c.lineWidth = (right ? 6 : 2) * u; c.stroke();
      emoji(K, e, x + cell / 2, y + cell / 2 + 3 * u, cell * .6); c.restore();
    });
    const by = y0 + 24 * u + cell * 2 + 44 * u, mx = gx + cell + 6 * u;
    if (g.s === 'draw') { K.glow(`${g.done} / ${g.of}`, mx, by, 34 * u, '#ff9ad8'); label(K, 'HAVE GUESSED', mx, by + 30 * u, 17 * u, '#bfefff'); }
    else if (g.why === 'left') K.text('THE ARTIST LEFT', mx, by, 18 * u, '#ff9ad8');
    else if (g.why === 'slow') K.text('NOTHING WAS DRAWN', mx, by, 18 * u, '#ff9ad8');
    else {
      K.glow(g.got.length ? `${g.got.length} GOT IT` : 'NOBODY GOT IT', mx, by, 24 * u, g.got.length ? '#00ff88' : '#ff2e9a');
      const per = Math.max(1, Math.floor(rw / (34 * u))), rows = g.got.slice(0, per * 2);
      rows.forEach((id, i) => guest(K, id, mx + ((i % per) - (Math.min(per, rows.length) - 1) / 2) * 34 * u, by + 36 * u + Math.floor(i / per) * 34 * u, 24 * u, false));
    }
  }

  // ---------- FIREWALL ----------
  function core(K, x, y, r, hp) {
    const c = K.hc, t = K.t, colr = hp > .5 ? '#3ff2ff' : hp > .25 ? '#ffd23f' : '#ff2e9a';
    c.save(); c.shadowColor = colr; c.shadowBlur = r * .8; c.strokeStyle = colr; c.lineWidth = r * .07;
    poly(c, x, y, r, 3, t * .5 - 1.57); c.stroke(); poly(c, x, y, r, 3, t * .5 + 1.57); c.stroke();
    c.lineWidth = r * .04; circle(c, x, y, r); c.stroke(); circle(c, x, y, r * .5); c.stroke();
    c.fillStyle = '#fff'; circle(c, x, y, r * (.14 + .03 * Math.sin(t * 5))); c.fill();
    c.lineWidth = r * .16; c.beginPath(); c.arc(x, y, r * 1.32, -1.57, -1.57 + TAU * Math.max(0.001, hp)); c.stroke();
    c.restore();
  }
  function foe(K, x, y, a, r) {
    const c = K.hc; c.save(); c.translate(x, y); c.rotate(a);
    c.strokeStyle = 'rgba(255,46,90,.55)'; c.lineWidth = r * .16; c.lineCap = 'round';
    for (let i = -1; i <= 1; i++) { c.beginPath(); c.moveTo(-r * .5, i * r * .35); c.quadraticCurveTo(-r * 1.5, i * r * .8 + Math.sin(K.t * 9 + i + x) * r * .35, -r * 2.3, i * r * .55 + Math.sin(K.t * 7 + i * 2 + y) * r * .5); c.stroke(); }
    c.fillStyle = '#7a0020'; c.strokeStyle = '#ff2e5a'; c.lineWidth = r * .18;
    c.beginPath(); c.moveTo(r, 0); c.lineTo(0, -r * .75); c.lineTo(-r * .75, 0); c.lineTo(0, r * .75); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = '#ffd0da'; circle(c, r * .18, 0, r * .2); c.fill();
    c.restore();
  }
  function drawWall(g, K) {
    const { hc: c, cw, ch, u, t } = K, cx = cw / 2, cy = ch / 2;
    const at = new Map(g.nodes.map((n) => [n[0], n]));
    if (t - hurtAt < .35) { c.fillStyle = `rgba(255,0,60,${.16 * (1 - (t - hurtAt) / .35)})`; c.fillRect(0, 0, cw, ch); }
    c.save(); c.setLineDash([6 * u, 9 * u]); c.strokeStyle = 'rgba(63,242,255,.35)'; c.lineWidth = 2 * u; circle(c, cx, cy, ch * .17); c.stroke(); c.restore();
    // beams between neighbours
    c.save(); c.lineCap = 'round';
    for (const [a, b] of g.links) {
      const A = at.get(a), B = at.get(b); if (!A || !B) continue;
      const ra = K.ro.get(a), rb = K.ro.get(b); const gr = c.createLinearGradient(A[1] * cw, A[2] * ch, B[1] * cw, B[2] * ch);
      gr.addColorStop(0, K.col(ra ? ra[2] : 140, 1, 65)); gr.addColorStop(1, K.col(rb ? rb[2] : 140, 1, 65)); c.strokeStyle = gr;
      for (const [w, al] of [[14, .22], [3.5, .95]]) { c.globalAlpha = al; c.lineWidth = w * u * (1 + .2 * Math.sin(t * 20 + a)); c.beginPath(); c.moveTo(A[1] * cw, A[2] * ch); c.lineTo(B[1] * cw, B[2] * ch); c.stroke(); }
    }
    c.restore();
    for (const [x, y] of g.e) foe(K, x * cw, y * ch, Math.atan2(cy - y * ch, cx - x * cw), 14 * u);
    if (g.boss) {
      const [x, y, hp] = g.boss, bx = x * cw, by = y * ch, R = 56 * u;
      c.save(); c.shadowColor = '#ff2e5a'; c.shadowBlur = 40 * u; c.strokeStyle = '#ff2e5a'; c.fillStyle = 'rgba(90,0,24,.85)'; c.lineWidth = 4 * u;
      poly(c, bx, by, R, 7, t * 1.3); c.fill(); c.stroke(); poly(c, bx, by, R * .66, 5, -t * 2); c.stroke(); c.fillStyle = '#ffd0da'; circle(c, bx, by, R * (.22 + .05 * Math.sin(t * 9))); c.fill(); c.restore();
      c.fillStyle = 'rgba(0,0,0,.6)'; c.fillRect(bx - R, by - R - 18 * u, R * 2, 8 * u); c.fillStyle = '#ff2e5a'; c.fillRect(bx - R, by - R - 18 * u, R * 2 * hp, 8 * u);
    }
    core(K, cx, cy, ch * .07, g.hp / 100);
    const crowd = g.nodes.length > 14, names = [];
    for (const [id, x, y, live] of g.nodes) {
      const r = K.ro.get(id); if (!r) continue;
      c.save(); c.globalAlpha = live ? 1 : .35;
      if (live) { c.strokeStyle = K.col(r[2], .8, 62); c.lineWidth = 2.5 * u; circle(c, x * cw, y * ch, ch * .068 * g.size); c.stroke(); }
      guest(K, id, x * cw, y * ch, (crowd ? 24 : 30) * u, false); c.restore();
      names.push({ s: r[1], x: x * cw, y: y * ch + 26 * u, c: K.col(r[2], live ? 1 : .6, 78) });
    }
    lastTags = tags(K, names, (crowd ? 12 : 15) * u);
    for (const s of sparks) {
      const a = (t - s.t) / .5; if (a > 1) continue;
      c.save(); c.globalAlpha = 1 - a; c.strokeStyle = K.col(s.h, 1, 70); c.lineWidth = 3 * u;
      for (let i = 0; i < 8; i++) { const an = i * TAU / 8 + s.x * 9, d0 = a * 30 * u, d1 = d0 + 12 * u; c.beginPath(); c.moveTo(s.x * cw + Math.cos(an) * d0, s.y * ch + Math.sin(an) * d0); c.lineTo(s.x * cw + Math.cos(an) * d1, s.y * ch + Math.sin(an) * d1); c.stroke(); }
      c.restore();
    }
    K.glow(`CORE ${g.hp}%`, cw - 22 * u, 34 * u, 28 * u, g.hp > 50 ? '#3ff2ff' : g.hp > 25 ? '#ffd23f' : '#ff2e9a', 'right');
    K.glow(g.boss ? 'THE BIG ONE' : `WAVE ${Math.max(1, g.wave)} / ${g.waves}`, cx, 34 * u, 26 * u, '#ff9ad8');
    K.glow('FIREWALL', 22 * u, 34 * u, 28 * u, '#3ff2ff', 'left');
    if (g.s === 'play' && t - waveAt < 1.6) { c.save(); c.globalAlpha = Math.max(0, 1 - (t - waveAt) / 1.6); K.glow(waveN > g.waves ? 'ALL OF YOU. SWARM IT' : 'WAVE ' + waveN, cx, ch * .24, 34 * u, '#ff2e9a'); c.restore(); }
    if (g.s === 'end') { const t0 = K.once('wallend' + g.won, t); c.fillStyle = 'rgba(0,4,3,.45)'; c.fillRect(0, ch * .18, cw, ch * .2); K.banner([g.won ? 'FIREWALL HELD' : 'BREACH'], ch * .28, 72 * u, g.won ? '#00ff88' : '#ff2e5a', t0, t); if (g.won) K.confetti(t - t0, u, [140, 185, 300], 70); }
  }

  // ---------- REFLEX ----------
  function drawZap(g, K) {
    const { hc: c, cw, ch, u, t } = K, cx = cw / 2, cy = ch / 2;
    const go = g.s === 'go';
    if (go) { c.fillStyle = 'rgba(0,255,90,.78)'; c.fillRect(0, 0, cw, ch); }
    else {
      const f = g.fake, colr = f === 1 ? '#ffb000' : f === 2 ? '#2f7bff' : g.s === 'show' ? '#7a3bd0' : '#d3143c';
      const R = 118 * u * (g.s === 'wait' && !f ? 1 + .03 * Math.sin(t * 4) : 1);
      c.save(); c.shadowColor = colr; c.shadowBlur = 60 * u; c.fillStyle = colr; if (f === 1) { poly(c, cx, cy, R * 1.25, 3, -1.57); c.fill(); } else if (f === 2) { poly(c, cx, cy, R * 1.15, 4, .785); c.fill(); } else { circle(c, cx, cy, R); c.fill(); } c.restore();
      if (g.s === 'wait') K.text(f ? 'NOT THIS' : 'WAIT', cx, cy + (f === 1 ? 20 * u : 0), 44 * u, '#fff');
    }
    if (go) { emoji(K, '👆', cx, cy - 26 * u, 150 * u); K.text('TAP!', cx, cy + 112 * u, 90 * u, '#00220c'); }
    K.glow(`ROUND ${g.round} / ${g.rounds}${g.round === g.rounds ? ' · DOUBLE' : ''}`, cx, 34 * u, 26 * u, go ? '#eafff0' : '#ff9ad8');
    if (g.s === 'wait' && g.early) K.text(`${g.early} TOO SOON`, cx, ch - 40 * u, 20 * u, '#ff7799');
    if (g.s === 'show') {
      c.fillStyle = 'rgba(0,6,12,.86)'; c.fillRect(cx - 230 * u, cy - 120 * u, 460 * u, 240 * u);
      if (!g.fast.length) K.glow('NOBODY TAPPED', cx, cy, 30 * u, '#ff2e9a');
      g.fast.forEach(([id, ms], i) => { const r = K.ro.get(id), y = cy - 66 * u + i * 66 * u; guest(K, id, cx - 170 * u, y, (i ? 30 : 46) * u, false); K.text(r ? r[1] : '?', cx - 126 * u, y, (i ? 22 : 30) * u, r ? K.col(r[2], 1, 72) : '#fff', 'left'); K.text(`${ms} ms`, cx + 200 * u, y, (i ? 22 : 32) * u, '#fff', 'right'); });
    }
    if (!go && g.round > 1) g.top.slice(0, 5).forEach(([id, s], i) => { const r = K.ro.get(id); label(K, `${r ? r[1] : '?'}  ${s}`, cw - 20 * u, (62 + i * 27) * u, 19 * u, r ? K.col(r[2], 1, 74) : '#fff', 'right'); });
  }

  const MINE = { draw: drawDraw, wall: drawWall, zap: drawZap };
  function draw(g, K) {
    if (!MINE[g.k]) return false;
    if (g.s === 'intro') intro(g, K);
    else if (g.s !== 'over') MINE[g.k](g, K);
    return true;
  }
  // what the scene is told (stage.js): [kind, how strongly, value, seconds since the last event]
  function play(g, now) {
    const since = (at, max) => (now - at >= 0 && now - at < max ? now - at : -1);
    if (g.k === 'draw') return [4, g.s === 'intro' ? .6 : 1, g.span ? g.left / g.span : 0, g.s === 'reveal' ? since(showAt, 1.4) : -1];
    if (g.k === 'wall') return [5, g.s === 'intro' ? .6 : 1, g.hp === undefined ? 1 : g.hp / 100, since(hurtAt, .6)];
    if (g.k === 'zap') return [6, g.s === 'intro' ? .4 : 1, g.s === 'go' ? 1 : g.s === 'show' ? 2 : 0, g.s === 'go' ? since(goAt, 1.5) : -1];
    return null;
  }
  window.hsJack2 = { frame, draw, play, get strokes() { return strokes; }, get flashes() { return flashes; }, get tags() { return lastTags; } };
})();
