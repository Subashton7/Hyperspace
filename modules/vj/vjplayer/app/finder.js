/* finder.js: FIND tab. One search box that finds a clip, library item, pattern, look, tab or effect and switches it on. Favourites + "played lately".
   Saved state: S.finder = { favs: [ids], recent: [ids] }.  Public API: VJ.finder = { search(text), toggleFav(id), favs() } (+ rebuild(), activate(id), recent(), count()). */
(function () {
  'use strict';
  const VJ = window.VJ; if (!VJ) return;
  const MAXSHOW = 60, MAXRECENT = 12;
  let items = [], byId = new Map(), dirty = true, builtAt = 0;
  let Q = '', FILT = 'all', wrap = null, lastShown = 0, statusMsg = '';

  const css = document.createElement('style');
  css.textContent = '.fnd-wrap{display:flex;flex-direction:column;gap:8px;height:100%}.fnd-top{display:flex;gap:8px;align-items:center;flex-wrap:wrap}' +
    '.fnd-top input{flex:1;min-width:240px;max-width:460px;font-size:15px;padding:7px 10px}.fnd-filt{display:flex;gap:4px;flex-wrap:wrap}.fnd-filt button{padding:3px 9px}' +
    '.fnd-stat{color:var(--accent);font-size:12px;min-height:16px}.fnd-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:8px;overflow:auto;align-content:start;padding-bottom:6px}' +
    '.fnd-h{grid-column:1/-1;color:var(--dim);font-size:11px;letter-spacing:1px;text-transform:uppercase;margin-top:2px}' +
    '.fnd-card{position:relative;border:1px solid var(--line);border-radius:4px;background:var(--panel);overflow:hidden;cursor:pointer}.fnd-card:hover{border-color:var(--accent)}' +
    '.fnd-card canvas{display:block;width:100%;height:76px;background:#0b0d10}.fnd-card .nm{padding:3px 6px 0;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '.fnd-card .wh{padding:0 6px 4px;font-size:10px;color:var(--dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '.fnd-card.lit{border-color:var(--live);box-shadow:0 0 0 2px var(--live) inset}.fnd-card .badge{position:absolute;left:5px;top:5px;font-size:10px;font-weight:700;letter-spacing:1px;padding:1px 6px;border-radius:3px;background:var(--live);color:#000;display:none}' +
    '.fnd-card.lit .badge{display:block}.fnd-star{position:absolute;right:3px;top:3px;padding:0 6px;line-height:20px;font-size:15px;background:rgba(0,0,0,.6);border-color:transparent;color:var(--dim)}' +
    '.fnd-star.on{color:#ffd24a}.fnd-none{color:var(--dim);padding:10px 2px;grid-column:1/-1}';
  document.head.appendChild(css);

  const S = () => VJ.S;
  function fin() { const s = S(); if (!s.finder || typeof s.finder !== 'object') s.finder = {}; if (!Array.isArray(s.finder.favs)) s.finder.favs = []; if (!Array.isArray(s.finder.recent)) s.finder.recent = []; return s.finder; }
  const typeOfClip = (c) => { const k = c && c.kind; if (/^pat-/.test(k || '')) return 'pattern'; if (!k || k === 'video' || k === 'image' || k === 'gif') return 'video'; return 'source'; };

  /* ---------- index (built when the tab opens and on load / state events, never per key press) ---------- */
  const words = (s) => String(s || '').toLowerCase().replace(/[_\-.\/,()]+/g, ' ').split(/\s+/).filter(Boolean);
  function mk(o) { o.nameL = String(o.name || '').toLowerCase(); o.nw = words(o.name); o.ww = words(o.where); return o; }
  function rebuild() {
    const s = S(), out = [];
    const decks = (s.decks && s.decks.length) ? s.decks : [{ name: 'Deck 1' }];
    (s.layers || []).forEach((L, l) => (L.decks || [L.clips || []]).forEach((row, d) => (row || []).forEach((clip, c) => {
      if (!clip) return;
      out.push(mk({ id: 'clip:' + clip.id, kind: 'clip', type: typeOfClip(clip), name: clip.name || 'Clip', clip, l, c, d,
        where: (decks[d] && decks[d].name && !/^Deck \d+$/.test(decks[d].name) ? decks[d].name + ' (deck ' + (d + 1) + ')' : 'Deck ' + (d + 1)) + ', row ' + (l + 1) + ', column ' + (c + 1) }));
    })));
    (s.library || []).forEach((clip) => { if (clip) out.push(mk({ id: 'lib:' + clip.id, kind: 'lib', type: typeOfClip(clip), name: clip.name || 'Item', clip, where: 'Library' })); });
    ((s.patGrid && s.patGrid.tiles) || []).forEach((clip) => { if (clip) out.push(mk({ id: 'pat:' + clip.id, kind: 'pat', type: 'pattern', name: clip.name || 'Pattern', clip, where: 'Patterns tab' })); });
    const looks = s.looks && s.looks.list; if (Array.isArray(looks)) looks.forEach((lk, i) => { if (lk) out.push(mk({ id: 'look:' + (lk.id != null ? lk.id : lk.name), kind: 'look', type: 'look', name: lk.name || 'Look ' + (i + 1), look: lk, where: 'Looks' })); });
    let tl = []; try { tl = VJ.tabList(); } catch (e) { /* no tab list: tabs are left out */ }
    tl.forEach((t) => { if (t.id !== 'find') out.push(mk({ id: 'tab:' + t.id, kind: 'tab', type: 'tab', name: t.label, tabId: t.id, where: 'Tab' })); });
    if (tl.some(t => t.id === 'fx') && VJ.EFFECTS) Object.keys(VJ.EFFECTS).forEach((k) => { const sp = VJ.EFFECTS[k] || {}; out.push(mk({ id: 'fx:' + k, kind: 'fx', type: 'effect', name: sp.label || k, where: 'Effects tab' })); });
    items = out; byId = new Map(out.map(o => [o.id, o])); dirty = false; builtAt = Date.now();
  }
  const ensure = () => { if (dirty || Date.now() - builtAt > 2000) rebuild(); };

  /* ---------- matching ---------- */
  function within1(a, b) { // true when a and b differ by at most one letter (typed wrong, missed, extra, or swapped)
    const la = a.length, lb = b.length; if (Math.abs(la - lb) > 1) return false;
    let i = 0; while (i < la && i < lb && a[i] === b[i]) i++;
    if (i === la || i === lb) return true;
    if (la === lb) { if (a.slice(i + 1) === b.slice(i + 1)) return true; return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2); }
    return la > lb ? a.slice(i + 1) === b.slice(i) : b.slice(i + 1) === a.slice(i);
  }
  function inOrder(t, w) { let j = 0; for (let i = 0; i < w.length && j < t.length; i++) if (w[i] === t[j]) j++; return j === t.length; }
  function tokScore(t, ws) { // best score of one typed word against a list of words
    let best = 0;
    for (const w of ws) {
      let s = 0;
      if (w === t) s = 100; else if (w.startsWith(t)) s = 85; else if (w.includes(t)) s = 60;
      else if (t.length >= 3 && w.length >= 3 && within1(t, w)) s = 50;
      else if (t.length >= 3 && inOrder(t, w)) s = 30;
      if (s > best) best = s;
    }
    return best;
  }
  function scoreItem(it, toks, q) {
    let tot = 0;
    for (const t of toks) {
      const a = tokScore(t, it.nw), b = a >= 85 ? 0 : tokScore(t, it.ww) * 0.5; // the name counts fully, the "where" line half
      let s = Math.max(a, b);
      if (!s && t.length >= 3 && inOrder(t, it.nameL.replace(/\s+/g, ''))) s = 25; // letters in order across the whole name
      if (!s) return 0; tot += s;
    }
    if (it.nameL === q) tot += 200; else if (it.nameL.startsWith(q)) tot += 40;
    return tot - Math.min(it.nameL.length, 40) * 0.01;
  }
  const inFilter = (it, f) => f === 'all' || (f === 'videos' && it.type === 'video') || (f === 'patterns' && it.type === 'pattern') ||
    (f === 'sources' && it.type === 'source') || (f === 'looks' && it.type === 'look') || (f === 'tabs' && (it.type === 'tab' || it.type === 'effect')) || (f === 'favourites' && fin().favs.includes(it.id));
  function search(text, filt) {
    ensure(); const f = filt || 'all'; const q = String(text || '').trim().toLowerCase(); const toks = words(q);
    const pool = items.filter(it => inFilter(it, f)); if (!toks.length) return pool;
    const sc = []; for (const it of pool) { const s = scoreItem(it, toks, q); if (s > 0) sc.push([s, it]); }
    sc.sort((a, b) => b[0] - a[0]); return sc.map(x => x[1]);
  }

  /* ---------- lit state + switching on / off ---------- */
  function copiesOf(it) { // grid clips that are this Library item (same name, kind and file), open deck first
    const c = it.clip, s = S(), out = [];
    s.layers.forEach((L, l) => (L.decks || [L.clips]).forEach((row, d) => (row || []).forEach((g, ci) => {
      if (g && g.name === c.name && g.kind === c.kind && g.url === c.url) out.push({ kind: 'clip', clip: g, l, c: ci, d });
    })));
    out.sort((a, b) => (a.d === s.deck ? 0 : 1) - (b.d === s.deck ? 0 : 1)); return out;
  }
  function isLit(it) {
    const s = S();
    if (it.kind === 'clip') { const L = s.layers[it.l]; return !!L && L.lives.some(e => e.deck === it.d && e.c === it.c); }
    if (it.kind === 'pat') return VJ.free.isLive(it.clip);
    if (it.kind === 'lib') return copiesOf(it).some(x => isLit(x));
    if (it.kind === 'tab') return VJ.tab() === it.tabId;
    return false;
  }
  const deckName = (d) => { const s = S(); return (s.decks[d] && s.decks[d].name) || 'Deck ' + (d + 1); };
  function gridToggle(l, c, d) { // returns { on, switched }; a clip on another deck: go there, click it, come back (playing clips keep playing)
    const s = S(); if (d === s.deck) return { on: VJ.toggleClip(l, c), switched: false };
    const back = s.deck, sel = s.sel; VJ.switchDeck(d); let on; try { on = VJ.toggleClip(l, c); } finally { VJ.switchDeck(back); VJ.S.sel = sel; }
    return { on, switched: true };
  }
  function activate(id) {
    ensure(); const it = byId.get(id); if (!it) return null; let msg = '';
    try {
      if (it.kind === 'clip') { const r = gridToggle(it.l, it.c, it.d); msg = it.name + (r.on ? ' is on' : ' is off') + (r.switched ? '. It is on ' + deckName(it.d) + ' (the deck changed there and back; you are still on ' + deckName(S().deck) + ')' : ''); }
      else if (it.kind === 'pat') { const on = VJ.free.toggle(it.clip); msg = it.name + (on ? ' is on' : ' is off'); }
      else if (it.kind === 'lib') {
        let cp = copiesOf(it)[0];
        if (!cp) { // not on the grid yet: put one copy into the first free slot of this deck (once), then switch it on
          const s = S(); let l = s.layers.findIndex(L => L.clips.some(x => !x)); if (l < 0) { VJ.addColumn(true); l = 0; }
          const c = s.layers[l].clips.findIndex(x => !x);
          const k = Object.assign({}, it.clip, { id: 'f' + Date.now().toString(36) + Math.floor(Math.random() * 1e5).toString(36) }); if (it.clip.chain) k.chain = JSON.parse(JSON.stringify(it.clip.chain));
          s.layers[l].clips[c] = k; VJ.changed(); VJ.buildGrid(); cp = { l, c, d: s.deck };
        }
        const r = gridToggle(cp.l, cp.c, cp.d); msg = it.name + (r.on ? ' is on' : ' is off') + ' (Deck ' + (cp.d + 1) + ', row ' + (cp.l + 1) + ', column ' + (cp.c + 1) + ')' + (r.switched ? '; the deck changed there and back' : '');
      }
      else if (it.kind === 'tab') { VJ.showTab(it.tabId); msg = 'Opened ' + it.name; }
      else if (it.kind === 'fx') { VJ.showTab('fx'); msg = 'Opened the Effects tab (look for ' + it.name + ')'; }
      else if (it.kind === 'look') { if (VJ.looks && VJ.looks.recall) { VJ.looks.recall(it.look.id != null ? it.look.id : it.look.name); msg = 'Look ' + it.name + ' recalled'; } else msg = 'Looks are not available yet'; }
    } catch (e) { msg = 'Could not switch that on'; console.error('finder', e); }
    dirty = true; status(msg); noteLive(); paint(); return msg;
  }

  /* ---------- favourites + played lately ---------- */
  function toggleFav(id) { const f = fin(), i = f.favs.indexOf(id); if (i >= 0) f.favs.splice(i, 1); else f.favs.push(id); VJ.changed(); if (wrap && wrap.isConnected) draw(); return i < 0; }
  const favs = () => fin().favs.slice();
  let prevLive = new Set();
  function liveIds() {
    const out = new Set(), pats = new Set(((S().patGrid && S().patGrid.tiles) || []).map(t => t && t.id));
    try { VJ.stackEntries().forEach(({ l, e }) => { if (e && e.clip) out.add(l === -1 ? (pats.has(e.clip.id) ? 'pat:' + e.clip.id : 'free:' + e.clip.id) : 'clip:' + e.clip.id); }); } catch (e) { /* stack not ready */ }
    return out;
  }
  function noteLive() {
    const now = liveIds(), r = fin().recent; let ch = false;
    now.forEach(id => { if (!prevLive.has(id) && !/^free:/.test(id)) { const i = r.indexOf(id); if (i >= 0) r.splice(i, 1); r.unshift(id); ch = true; } });
    if (r.length > MAXRECENT) r.length = MAXRECENT;
    prevLive = now; if (ch) VJ.changed();
  }
  const onLive = () => { noteLive(); if (wrap && wrap.isConnected) paint(); };
  VJ.on('trigger', onLive); VJ.on('state', () => { dirty = true; onLive(); }); VJ.on('stop', onLive);
  VJ.on('deck', () => { dirty = true; });
  VJ.on('load', () => { dirty = true; prevLive = liveIds(); });

  /* ---------- the tab ---------- */
  const FILTERS = [['all', 'All'], ['videos', 'Videos'], ['patterns', 'Patterns'], ['sources', 'Sources'], ['looks', 'Looks'], ['tabs', 'Tabs'], ['favourites', 'Favourites']];
  function status(t) { statusMsg = t || ''; const s = wrap && wrap.querySelector('.fnd-stat'); if (s) s.textContent = statusMsg; }
  function thumbOf(it) { // only pictures that cost nothing: generated ones and clips already on the open deck (the grid made those)
    const c = it.clip; if (!c) return null;
    try { if (it.type !== 'video' || (it.kind === 'clip' && it.d === S().deck)) return VJ.thumbFor(c); } catch (e) { /* no picture */ }
    return null;
  }
  function card(it) {
    const d = VJ.el('div', 'fnd-card'); d.dataset.id = it.id;
    const cv = document.createElement('canvas'); cv.width = 224; cv.height = 140; d.appendChild(cv);
    d.append(VJ.el('div', 'nm', it.name), VJ.el('div', 'wh', it.where), VJ.el('div', 'badge', 'ON'));
    const star = VJ.el('button', 'fnd-star', '☆'); star.title = 'Favourite'; star.onclick = (e) => { e.stopPropagation(); toggleFav(it.id); }; d.appendChild(star);
    d.onclick = () => activate(it.id);
    if (it.clip && VJ.hoverStart) { d.onmouseenter = () => { try { VJ.hoverStart(d, it.clip); } catch (e) { /* preview not possible */ } }; d.onmouseleave = () => { try { VJ.hoverEnd(it.clip); } catch (e) { /* ignore */ } }; }
    return d;
  }
  function drawThumb(d, it) {
    const cv = d.querySelector('canvas'), g = cv.getContext('2d'), t = thumbOf(it);
    if (t) { g.drawImage(t, 0, 0, cv.width, cv.height); return; }
    g.fillStyle = '#10161c'; g.fillRect(0, 0, cv.width, cv.height); g.fillStyle = '#8a919e'; g.font = '600 15px Segoe UI'; g.textAlign = 'center';
    g.fillText({ tab: 'TAB', effect: 'EFFECT', look: 'LOOK', video: 'VIDEO' }[it.type] || '', 112, 76);
  }
  function draw() {
    if (!wrap || !wrap.isConnected) return; ensure();
    const list = wrap.querySelector('.fnd-list'); list.innerHTML = ''; const f = fin();
    const addCards = (arr) => arr.forEach(it => { const d = card(it); list.appendChild(d); drawThumb(d, it); });
    if (!Q.trim() && FILT === 'all') {
      const fv = f.favs.map(i => byId.get(i)).filter(Boolean), rc = f.recent.map(i => byId.get(i)).filter(Boolean);
      if (fv.length) { list.appendChild(VJ.el('div', 'fnd-h', 'Favourites')); addCards(fv); }
      if (rc.length) { list.appendChild(VJ.el('div', 'fnd-h', 'Played lately')); addCards(rc); }
      if (!fv.length && !rc.length) list.appendChild(VJ.el('div', 'fnd-none', 'Type to find a clip, pattern, look or tab. Click a star to keep a favourite here.'));
    } else {
      const res = search(Q, FILT); addCards(res.slice(0, MAXSHOW));
      if (!res.length) list.appendChild(VJ.el('div', 'fnd-none', 'Nothing found'));
      else if (res.length > MAXSHOW) list.appendChild(VJ.el('div', 'fnd-none', 'Showing the first ' + MAXSHOW + ' of ' + res.length + '. Type more to narrow it down.'));
    }
    paint();
  }
  function paint() { // lit + star state (cheap: only what is shown)
    if (!wrap || !wrap.isConnected) return; const fv = new Set(fin().favs);
    wrap.querySelectorAll('.fnd-card').forEach(d => { const it = byId.get(d.dataset.id); if (!it) return; d.classList.toggle('lit', isLit(it)); const s = d.querySelector('.fnd-star'); s.classList.toggle('on', fv.has(it.id)); s.textContent = fv.has(it.id) ? '★' : '☆'; });
    wrap.querySelectorAll('.fnd-filt button').forEach(b => b.classList.toggle('on', b.dataset.f === FILT));
  }
  setInterval(() => { if (wrap && wrap.isConnected) { lastShown = Date.now(); noteLive(); paint(); } }, 400);

  VJ.registerTab('find', 'FIND', (body) => {
    if (Date.now() - lastShown > 1500) { Q = ''; FILT = 'all'; } // opened fresh: empty box (a re-draw while it is open keeps what was typed)
    lastShown = Date.now(); dirty = true; ensure();
    wrap = VJ.el('div', 'fnd-wrap'); const top = VJ.el('div', 'fnd-top');
    const inp = document.createElement('input'); inp.type = 'text'; inp.placeholder = 'Find anything: a clip, pattern, look, tab...'; inp.value = Q; inp.spellcheck = false; inp.autocomplete = 'off';
    inp.oninput = () => { Q = inp.value; draw(); };
    inp.onkeydown = (e) => { if (e.key === 'Enter') { const r = search(Q, FILT)[0]; if (r) activate(r.id); } else if (e.key === 'Escape') { Q = inp.value = ''; draw(); } };
    top.appendChild(inp);
    const fl = VJ.el('div', 'fnd-filt'); FILTERS.forEach(([k, t]) => { const b = VJ.el('button', null, t); b.dataset.f = k; b.onclick = () => { FILT = k; draw(); inp.focus(); }; fl.appendChild(b); }); top.appendChild(fl);
    wrap.append(top, VJ.el('div', 'fnd-stat', statusMsg), VJ.el('div', 'fnd-list'));
    body.appendChild(wrap); draw(); setTimeout(() => { if (inp.isConnected) inp.focus(); }, 0);
  }, { front: true });

  VJ.finder = { search, toggleFav, favs, rebuild, activate, recent: () => fin().recent.slice(), count: () => { ensure(); return items.length; } };
  setTimeout(() => { try { prevLive = liveIds(); } catch (e) { /* ignore */ } }, 0);
})();
