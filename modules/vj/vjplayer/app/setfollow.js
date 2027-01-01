'use strict';
// SET panel (2026-11-15, backlog BI): follow a DJ Set Prep set (setprep.vj.json) while it plays. OFF by default.
// - Which track is playing: the now-playing.json DJ Set Prep's NOW PLAYING writes (watched read-only, if it is there),
//   otherwise BACK / NEXT here (or click a track).
// - Per track it sets the BPM to the set's BPM. If OSC (or MIDI clock) is live right now, that tempo wins and is left alone;
//   the audio auto-tempo keeps nudging from the seeded value as usual. No internal beat clock is started (the maker's rule).
// - Optional: fire a chosen clip column when a cue named DROP comes up (timed from the track's start), and/or when a track
//   with energy >= N starts. Shown inside the Sync tab (link.js calls VJ.setFollow.render).
(() => {
  const api = window.vjapi || {};
  const S = () => VJ.S;
  const SF = { set: null, pos: -1, startedAt: 0, fired: new Set(), np: { present: null, file: '', last: null, reads: 0, note: '' }, bpmNote: '', fires: [], error: '', watching: false };

  function cfg() {
    const st = S();
    if (!st.setFollow) st.setFollow = { on: false, file: '', npFile: '', followNp: true, seedBpm: true, dropCol: -1, dropCues: true, energyMin: 0 };
    return st.setFollow;
  }
  const isDrop = (c) => /\bdrop\b/i.test(c.name || '');
  const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const mmss = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

  // Is an outside clock driving the beat right now? (same windows as app.js stepBeat)
  function extLive() {
    const src = S().sync && S().sync.source, B = VJ.beat;
    if (src !== 'osc' && src !== 'midi') return '';
    const win = src === 'osc' ? Math.max(1000, 150000 / Math.max(40, S().bpm)) : 500;
    return B.extAt && performance.now() - B.extAt < win ? src : '';
  }
  function setBpm(bpm) {
    const st = S(); st.bpm = Math.min(240, Math.max(40, bpm));
    const i = document.getElementById('bpm'); if (i && document.activeElement !== i) i.value = st.bpm.toFixed(1);
  }

  // Fire column c: every clip in that column that is not already on gets switched on (the column button minus its "all off" half).
  function fireColumn(c, why) {
    if (c < 0) return 0;
    const st = S(), live = new Set(VJ.liveEntries().filter(e => e.deck === st.deck).map(e => e.l + ':' + e.c));
    let n = 0;
    st.layers.forEach((L, l) => { if (L.clips[c] && !live.has(l + ':' + c)) { if (VJ.toggleClip(l, c)) n++; } });
    SF.fires.push({ t: Date.now(), c, why, n }); if (SF.fires.length > 50) SF.fires.shift();
    return n;
  }

  function go(i, src, startedAt) {
    const c = cfg(); if (!c.on || !SF.set || !SF.set.tracks.length) return;
    i = Math.max(0, Math.min(SF.set.tracks.length - 1, i));
    SF.pos = i; SF.startedAt = startedAt || Date.now(); SF.fired = new Set(); SF.src = src || 'manual';
    const t = SF.set.tracks[i];
    if (c.seedBpm && t.bpm > 0) {
      const ext = extLive();
      if (ext) SF.bpmNote = 'BPM left to ' + ext.toUpperCase() + ' (live)';
      else { setBpm(t.bpm); SF.bpmNote = 'BPM set to ' + (+t.bpm).toFixed(1) + ' from the set'; }
    } else SF.bpmNote = c.seedBpm ? 'no BPM in the set for this track' : 'BPM not touched (off)';
    if (c.energyMin > 0 && c.dropCol >= 0 && t.energy >= c.energyMin) fireColumn(c.dropCol, 'energy ' + t.energy + ' >= ' + c.energyMin);
    VJ.emit('setTrack', { pos: i, track: t, src: SF.src });
    refresh(true);
  }
  const next = () => go(SF.pos + 1, 'manual');
  const back = () => go(SF.pos - 1, 'manual');

  // now-playing.json -> track index (title/artist first, nearest the given position; then position N of the same set)
  function matchNp(d) {
    const tr = SF.set.tracks;
    const posN = +(d.position || d.playing || 0);
    const ti = norm(d.title), ar = norm(d.artist);
    if (ti) {
      let hits = tr.map((t, i) => i).filter(i => norm(tr[i].title) === ti);
      if (ar && hits.length > 1) { const h2 = hits.filter(i => norm(tr[i].artist) === ar); if (h2.length) hits = h2; }
      if (hits.length) { const want = posN > 0 ? posN - 1 : SF.pos + 1; hits.sort((a, b) => Math.abs(a - want) - Math.abs(b - want)); return hits[0]; }
    }
    if (posN >= 1 && posN <= tr.length && (!d.set || norm(d.set) === norm(SF.set.name))) return posN - 1;
    return -1;
  }
  function onNp(msg) {
    const c = cfg(); if (!c.on || !c.followNp) return;
    SF.np.file = msg.file; SF.np.present = !!msg.present;
    if (!msg.present) { SF.np.note = 'not there (use BACK / NEXT)'; refresh(); return; }
    SF.np.reads++; SF.np.last = msg.data;
    const d = msg.data || {};
    if (d.stopped) { SF.np.note = 'stopped'; refresh(); return; }
    if (!SF.set) { SF.np.note = 'open a set first'; refresh(); return; }
    const i = matchNp(d);
    if (i < 0) { SF.np.note = 'playing "' + (d.title || '?') + '" is not in this set'; refresh(); return; }
    SF.np.note = 'following';
    let at = Date.parse(d.startedAt); if (!(at > 0) || at > Date.now() + 5000 || Date.now() - at > 6 * 3600e3) at = 0;
    if (i !== SF.pos) go(i, 'now-playing', at || Date.now());
    else if (at && Math.abs(at - SF.startedAt) > 1500) { SF.startedAt = at; refresh(); } // same track, better start time
    else refresh();
  }

  async function watchNp() {
    const c = cfg();
    if (!api.npWatch) { SF.np.note = 'needs the desktop app'; return; }
    if (c.on && c.followNp) { const r = await api.npWatch(c.npFile || ''); SF.watching = !!(r && r.ok); SF.np.file = r && r.file; }
    else if (SF.watching) { await api.npUnwatch(); SF.watching = false; SF.np = { present: null, file: '', last: null, reads: 0, note: '' }; }
  }
  async function open(file) {
    if (!api.setOpen) { SF.error = 'Opening a set needs the desktop app.'; refresh(true); return false; }
    const r = await api.setOpen(file || '');
    if (!r || !r.ok) { if (r && !r.canceled) SF.error = r.error || 'Could not open that set.'; refresh(true); return false; }
    SF.set = r.set; SF.error = ''; SF.pos = -1; SF.fired = new Set(); cfg().file = r.set.file; VJ.changed();
    if (SF.np.last && cfg().followNp) onNp({ file: SF.np.file, present: true, data: SF.np.last });
    refresh(true); return true;
  }
  async function setOn(v) {
    const c = cfg(); c.on = !!v; VJ.changed();
    if (c.on && c.file && !SF.set) await open(c.file);
    await watchNp(); refresh(true);
  }

  // DROP cues, timed from the track's start (only cues still ahead when the track started fire; ones already passed are skipped)
  VJ.onFrame(() => {
    const c = cfg();
    if (c.on && SF.set && SF.pos >= 0 && c.dropCues && c.dropCol >= 0) {
      const t = SF.set.tracks[SF.pos], el = Date.now() - SF.startedAt;
      (t.cues || []).forEach((q, k) => {
        if (!isDrop(q) || SF.fired.has(k) || el < q.ms) return;
        SF.fired.add(k);
        if (el - q.ms < 4000) fireColumn(c.dropCol, 'cue "' + q.name + '" at ' + mmss(q.ms));
      });
    }
    if (ui && document.body.contains(ui.box) && performance.now() - lastUi > 250) { lastUi = performance.now(); status(); }
  });

  /* ---------------- UI (inside the Sync tab) ---------------- */
  let ui = null, lastUi = 0;
  function refresh(rebuild) { if (!ui || !document.body.contains(ui.box)) return; if (rebuild) VJ.renderTab(); else status(); }
  function status() {
    if (!ui) return; const c = cfg();
    if (!c.on) { ui.st.textContent = 'Off. Nothing here changes the BPM or fires clips while it is off.'; return; }
    const t = SF.set && SF.pos >= 0 ? SF.set.tracks[SF.pos] : null, parts = [];
    if (SF.error) parts.push(SF.error);
    if (!SF.set) parts.push('No set open.');
    else if (!t) parts.push('Set "' + SF.set.name + '" (' + SF.set.tracks.length + ' tracks). Waiting for the first track: NEXT, or the now-playing file.');
    else {
      const el = Date.now() - SF.startedAt;
      parts.push('Now ' + (SF.pos + 1) + '/' + SF.set.tracks.length + ': ' + (t.artist ? t.artist + ' - ' : '') + t.title + ' (' + (SF.src === 'now-playing' ? 'from now-playing.json' : 'by hand') + ', ' + mmss(el) + ' in)');
      parts.push(SF.bpmNote);
      const nd = (t.cues || []).map((q, k) => ({ q, k })).filter(x => isDrop(x.q) && !SF.fired.has(x.k) && x.q.ms > el)[0];
      if (c.dropCol >= 0 && c.dropCues) parts.push(nd ? 'next DROP in ' + mmss(nd.q.ms - el) : 'no DROP cue left in this track');
    }
    if (c.followNp) parts.push('now-playing.json: ' + (SF.np.present == null ? 'looking…' : SF.np.note || (SF.np.present ? 'seen' : 'not there')));
    const f = SF.fires[SF.fires.length - 1];
    if (f) parts.push('last fired column ' + (f.c + 1) + ' (' + f.why + ', ' + Math.round((Date.now() - f.t) / 1000) + ' s ago)');
    ui.st.textContent = parts.join(' · ');
    if (ui.list) [...ui.list.children].forEach((r, i) => { r.style.background = i === SF.pos ? 'var(--accent2, #2a6)' : ''; r.style.color = i === SF.pos ? '#000' : ''; });
  }
  function render(parent) {
    const c = cfg();
    const box = VJ.el('div', 'setf'); box.style.cssText = 'max-width:760px;margin-top:16px;padding-top:10px;border-top:1px solid var(--line)';
    box.appendChild(VJ.el('div', 'ptitle', 'SET: follow a DJ Set Prep set'));
    const r1 = VJ.el('div', 'row'); r1.style.cssText = 'margin:6px 0;gap:6px;align-items:center;flex-wrap:wrap';
    const onB = VJ.el('button', c.on ? 'on' : '', c.on ? 'SET: ON' : 'SET: OFF'); onB.className += ' setf-on'; onB.onclick = () => setOn(!c.on);
    r1.appendChild(onB);
    if (c.on) {
      const ob = VJ.el('button', 'setf-open', SF.set ? 'Open another set…' : 'Open set (setprep.vj.json)…'); ob.onclick = () => open('');
      const bb = VJ.el('button', 'setf-back', '◀ BACK'); bb.onclick = back;
      const nb = VJ.el('button', 'setf-next', 'NEXT ▶'); nb.onclick = next;
      const fb = VJ.el('button', c.followNp ? 'on' : '', c.followNp ? 'Follow now-playing.json: ON' : 'Follow now-playing.json: OFF');
      fb.title = 'DJ Set Prep\'s NOW PLAYING writes this file (Documents\\SUBASHTON LIVE\\now-playing.json). Read only.';
      fb.onclick = async () => { c.followNp = !c.followNp; VJ.changed(); await watchNp(); refresh(true); };
      r1.append(ob, bb, nb, fb);
    }
    box.appendChild(r1);
    if (c.on) {
      const r2 = VJ.el('div', 'row'); r2.style.cssText = 'margin:6px 0;gap:6px;align-items:center;flex-wrap:wrap';
      const bp = VJ.el('button', c.seedBpm ? 'on' : '', c.seedBpm ? 'BPM per track: ON' : 'BPM per track: OFF'); bp.onclick = () => { c.seedBpm = !c.seedBpm; VJ.changed(); refresh(true); };
      const cl = VJ.el('span', 'hint', 'DROP fires column'); const cs = VJ.el('select'); cs.className = 'setf-col';
      const o0 = VJ.el('option', null, 'none'); o0.value = '-1'; cs.appendChild(o0);
      for (let k = 0; k < S().cols; k++) { const o = VJ.el('option', null, String(k + 1)); o.value = String(k); cs.appendChild(o); }
      cs.value = String(c.dropCol); cs.onchange = () => { c.dropCol = +cs.value; VJ.changed(); status(); };
      const dc = VJ.el('button', c.dropCues ? 'on' : '', c.dropCues ? 'on cues named DROP' : 'cues: off'); dc.onclick = () => { c.dropCues = !c.dropCues; VJ.changed(); refresh(true); };
      const el2 = VJ.el('span', 'hint', 'and when a track with energy ≥'); const es = VJ.el('select'); es.className = 'setf-energy';
      [['0', 'off'], ['6', '6'], ['7', '7'], ['8', '8'], ['9', '9'], ['10', '10']].forEach(([v, t]) => { const o = VJ.el('option', null, t); o.value = v; es.appendChild(o); });
      es.value = String(c.energyMin || 0); es.onchange = () => { c.energyMin = +es.value; VJ.changed(); };
      const el3 = VJ.el('span', 'hint', 'starts');
      r2.append(bp, cl, cs, dc, el2, es, el3); box.appendChild(r2);
    }
    const st = VJ.el('div', 'hint setf-status'); st.style.cssText = 'margin:6px 0;line-height:1.5'; box.appendChild(st);
    let list = null;
    if (c.on && SF.set) {
      list = VJ.el('div', 'setf-list'); list.style.cssText = 'max-height:220px;overflow:auto;border:1px solid var(--line);border-radius:4px';
      SF.set.tracks.forEach((t, i) => {
        const drops = (t.cues || []).filter(isDrop).length;
        const r = VJ.el('div', 'setf-row', (i + 1) + '. ' + (t.artist ? t.artist + ' - ' : '') + t.title + '  ·  ' + (t.bpm ? (+t.bpm).toFixed(1) + ' BPM' : '? BPM') + '  ·  energy ' + (t.energy || '?') + (drops ? '  ·  ' + drops + ' DROP' : ''));
        r.style.cssText = 'padding:3px 6px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
        r.title = 'Click: this track is playing now'; r.onclick = () => go(i, 'manual');
        list.appendChild(r);
      });
      box.appendChild(list);
    }
    const h = VJ.el('div', 'hint'); h.style.cssText = 'margin-top:8px;line-height:1.5';
    h.textContent = 'In DJ Set Prep: EXPORT or GIG PACK writes setprep.vj.json. Turn on NOW PLAYING there and this follows it; otherwise press NEXT as you mix. Read only: nothing here writes to DJ Set Prep, Rekordbox or the now-playing file.';
    box.appendChild(h);
    parent.appendChild(box);
    ui = { box, st, list }; status();
  }

  VJ.on('load', async () => { SF.set = null; SF.pos = -1; const c = cfg(); if (c.on) await setOn(true); else await watchNp(); });
  VJ.setFollow = { render, setOn, open, go, next, back, onNp, matchNp, fireColumn, state: SF, cfg, extLive };
  if (api.onNpFile) api.onNpFile(onNp);
  cfg(); if (cfg().on) setOn(true);
})();
