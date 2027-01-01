// GUITAR on the phone (the laptop's GUITAR module): the lesson path, chord shapes (any chord), the built-in songs with chords over the
// words, and the tunings. VIEW ONLY and the same on every phone: the laptop sends the module's teaching material, not the player's
// own plan or ticks (those live inside the laptop window and cannot be read safely), so "where I am" stays on the laptop.
// No microphone tuner (a phone page on http cannot use the microphone, and the tuner is its own job). Live only while shown
// (every 60 s: the material hardly ever changes); with the laptop off it keeps the last copy with its time.
(() => {
  const N = window.PhoneNative, UI = window.PhoneUI;
  if (!N || !UI) return;
  const { esc, store } = N;
  const st = document.createElement('style');
  st.textContent = `.gt-chips::-webkit-scrollbar{display:none}.gt-chips{scrollbar-width:none;display:flex;gap:6px;overflow-x:auto;margin:0 0 10px;padding-bottom:2px}.gt-chip{flex:0 0 auto;min-height:44px;min-width:44px;padding:0 12px;border:1px solid var(--edge);color:var(--g-mid);font:500 11px var(--display);letter-spacing:1.5px}
.gt-chip.on{border-color:var(--g);color:var(--g-hot);background:rgba(0,255,110,.12)}.gt-subs{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin:0 0 12px}.gt-subs .gt-chip{padding:0 2px;text-align:center}
.gt-les{display:block;width:100%;text-align:left;min-height:56px;padding:10px 12px;margin-bottom:8px;border:1px solid var(--edge);background:rgba(0,18,7,.82);color:inherit}.gt-les:active{background:rgba(0,255,110,.14)}.gt-les b{display:block;font-weight:400;font-size:14px;color:#eafff0;overflow-wrap:anywhere}.gt-les small{display:block;margin-top:3px;font-size:11px;color:var(--g-mid)}
.gt-steps{margin:6px 0 10px;padding-left:20px;font-size:13px;line-height:1.55;color:#b8ffd0}.gt-steps li{margin-bottom:6px;overflow-wrap:anywhere}.gt-dia{display:flex;flex-wrap:wrap;gap:10px;margin:8px 0}.gt-ch{width:84px;text-align:center;font:500 11px var(--display);color:var(--g-hot);background:rgba(0,18,7,.82);border:1px solid var(--edge);padding:4px 2px;display:block}.gt-ch svg{width:84px;height:90px;display:block;margin:0 auto}.gt-ch small{display:block;font-size:9px;color:var(--g-dim)}
.gt-song{overflow-x:auto;padding:8px;border:1px solid var(--edge);background:rgba(0,18,7,.82)}.gt-song pre{margin:0;font:12px/1.35 'Courier New',monospace;color:#eafff0;white-space:pre}.gt-song .c{color:var(--g-hot);font-weight:700}.gt-song .s{display:block;margin-top:10px;font:500 10px var(--display);letter-spacing:2px;color:var(--amber)}
.gt-tun{display:grid;grid-template-columns:96px repeat(6,1fr);gap:4px;font-size:12px;padding:8px 0;border-bottom:1px solid rgba(0,255,110,.1);align-items:center}.gt-tun b{font-weight:400;color:var(--g-hot);text-align:center}.gt-tun span{overflow-wrap:anywhere}`;
  document.head.appendChild(st);
  const KEY = 'hs-m-guitar-ui';
  const ui = Object.assign({ sub: 'path', root: 'C', type: '' }, store.get(KEY, {}));
  const save = () => store.set(KEY, ui);

  // a chord picture: six strings (low E on the left), frets down; x = do not play, o = open string
  function diagram(name, sh) {
    const f = sh.f, played = f.filter((x) => x > 0), lo = played.length ? Math.min(...played) : 1, hi = played.length ? Math.max(...played) : 1, base = hi <= 4 ? 1 : lo;
    const x0 = 14, dx = 10, y0 = 24, dy = 14;
    let g = `<svg viewBox="0 0 90 96" role="img" aria-label="${esc(name)} chord">`;
    if (base === 1) g += `<rect x="${x0 - 1}" y="${y0 - 3}" width="${dx * 5 + 2}" height="3" fill="#9fdcb4"/>`;
    else g += `<text x="${x0 + dx * 5 + 5}" y="${y0 + 10}" font-size="9" fill="#9fdcb4">${base}fr</text>`;
    for (let i = 0; i < 6; i++) g += `<line x1="${x0 + i * dx}" y1="${y0}" x2="${x0 + i * dx}" y2="${y0 + dy * 5}" stroke="#2f7a4f"/>`;
    for (let r = 0; r <= 5; r++) g += `<line x1="${x0}" y1="${y0 + r * dy}" x2="${x0 + dx * 5}" y2="${y0 + r * dy}" stroke="#2f7a4f"/>`;
    f.forEach((fr, i) => {
      const x = x0 + i * dx;
      if (fr < 0) g += `<text x="${x}" y="${y0 - 8}" font-size="10" fill="#ff9aa9" text-anchor="middle">x</text>`;
      else if (fr === 0) g += `<circle cx="${x}" cy="${y0 - 11}" r="3" fill="none" stroke="#00ff6e"/>`;
      else g += `<circle cx="${x}" cy="${y0 + (fr - base + 0.5) * dy}" r="4.5" fill="#00ff6e"/>`;
    });
    return `${g}</svg>`;
  }
  const chordCard = (d, name) => { const sh = d.chords[name]; if (!sh || !sh.length) return `<span class="gt-ch">${esc(name)}<small>no picture</small></span>`; return `<span class="gt-ch">${diagram(name, sh[0])}${esc(name)}<small>${sh[0].d <= 2 ? 'easy' : sh[0].d <= 3 ? 'medium' : 'barre'}</small></span>`; };
  const lessonCard = (l, i) => `<button class="gt-les" data-open="l:${esc(l.id)}"><b>${i != null ? i + 1 + '. ' : ''}${esc(l.title)}</b><small>${l.mins} min${l.chords.length ? ' · ' + esc(l.chords.join(' ')) : ''}${l.song ? ' · has a song' : ''}</small></button>`;
  const songHtml = (so) => {
    let out = '';
    for (const ln of so.lines) {
      if (ln.k === 's') out += `<span class="s">${esc(ln.t.toUpperCase())}</span>`;
      else if (ln.k === 'b') out += '<pre> </pre>';
      else if (ln.k === 't') out += `<pre>${esc(ln.t)}</pre>`;
      else {
        let row = '', pos = 0;
        for (const c of ln.ch) { const col = Math.max(c.c, pos ? pos + 1 : 0); row += ' '.repeat(Math.max(0, col - pos)) + `<span class="c">${esc(c.n)}</span>`; pos = col + c.n.length; }
        out += `<pre>${row}</pre>${ln.ly ? `<pre>${esc(ln.ly)}</pre>` : ''}`;
      }
    }
    return out;
  };

  addEventListener('hs-up', (e) => { const c = N.get('guitar'); if (c && !e.detail && c.state.data && c.state.live) { c.state.live = false; c.draw(); } }); // the laptop just went: say AS OF now
  const ctl = N.page({
    id: 'guitar', icon: '♬', label: 'GUITAR', group: 'EVERYDAY', call: 'phoneGuitar', every: 60000,
    render: (d, c) => {
      const v = c.view || '';
      const top = (t) => `<div class="nt-top"><button class="nt-back" data-nt="back">‹ BACK</button><span>${esc(t)}</span></div>`;
      if (v.startsWith('l:')) {
        const l = d.lessons.find((x) => x.id === v.slice(2)); if (!l) return `${top('LESSON')}<div class="card"><div class="sub">That lesson is not on this phone's copy.</div></div>`;
        const so = l.song && d.songs.find((x) => x.id === l.song);
        return `${top(d.stages[l.stage - 1] || 'LESSON')}<div class="card"><div class="h">${esc(l.title)} · ${l.mins} MIN</div><div class="sub nt-wrap">${esc(l.why)}</div></div>
          ${l.chords.length ? `<div class="h nt-h">CHORDS</div><div class="gt-dia">${l.chords.map((n) => chordCard(d, n)).join('')}</div>` : ''}
          <div class="h nt-h">STEPS</div><ol class="gt-steps">${l.steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>
          ${l.scale ? `<div class="hint">Scale: ${esc(l.scale)}</div>` : ''}${so ? `<button class="nt-link" data-open="s:${esc(so.id)}">SONG: ${esc(so.title.toUpperCase())} ›</button>` : ''}`;
      }
      if (v.startsWith('s:')) {
        const so = d.songs.find((x) => x.id === v.slice(2)); if (!so) return `${top('SONG')}<div class="card"><div class="sub">That song is not on this phone's copy.</div></div>`;
        const names = [...new Set(so.lines.filter((x) => x.k === 'c').flatMap((x) => x.ch.map((y) => y.n)))];
        return `${top('SONG')}<div class="card"><div class="h">${esc(so.title)}</div><div class="sub nt-wrap">${esc(so.artist)} · key ${esc(so.key)} · ${so.bpm} bpm<br>${esc(so.feel)}</div></div>
          <div class="h nt-h">CHORDS IN THIS SONG</div><div class="gt-dia">${names.map((n) => chordCard(d, n)).join('')}</div><div class="h nt-h">WORDS AND CHORDS</div><div class="gt-song">${songHtml(so)}</div>`;
      }
      const sub = (id, label) => `<button class="gt-chip ${ui.sub === id ? 'on' : ''}" data-sub="${id}">${label}</button>`;
      const subs = `<div class="gt-subs">${sub('path', 'PATH')}${sub('chords', 'CHORDS')}${sub('songs', 'SONGS')}${sub('tune', 'TUNING')}</div>`;
      let body = '';
      if (ui.sub === 'path') {
        body = `<div class="card"><div class="sub nt-wrap">The lesson path, in order. Your own plan and ticks are on the laptop (view only here). Start at 1 if you are new.</div></div>` +
          d.stages.map((name, si) => { const ls = d.lessons.filter((l) => l.stage === si + 1); return ls.length ? `<div class="h nt-h">${esc(name)}</div>${ls.map((l) => lessonCard(l, d.lessons.indexOf(l))).join('')}` : ''; }).join('');
      } else if (ui.sub === 'chords') {
        const name = ui.root + ui.type, sh = d.chords[name] || [];
        body = `<div class="h nt-h">ROOT</div><div class="gt-chips">${d.roots.map((r) => `<button class="gt-chip ${ui.root === r ? 'on' : ''}" data-root="${esc(r)}">${esc(r)}</button>`).join('')}</div>
          <div class="h nt-h">KIND</div><div class="gt-chips">${d.types.map((t) => `<button class="gt-chip ${ui.type === t.suf ? 'on' : ''}" data-type="${esc(t.suf)}">${esc(t.label)}</button>`).join('')}</div>
          <div class="card"><div class="h">${esc(name)}</div>${sh.length ? `<div class="gt-dia">${sh.map((x, i) => `<span class="gt-ch">${diagram(name, x)}${i ? 'SHAPE ' + (i + 1) : 'EASIEST'}<small>${x.o ? 'open' : x.b ? 'barre, fret ' + x.b : ''}</small></span>`).join('')}</div>` : '<div class="sub">No picture for that one.</div>'}</div>`;
      } else if (ui.sub === 'songs') {
        body = d.songs.map((so) => `<button class="gt-les" data-open="s:${esc(so.id)}"><b>${esc(so.title)}</b><small>${esc(so.artist)} · key ${esc(so.key)} · ${so.bpm} bpm</small></button>`).join('');
      } else {
        body = `<div class="hint nt-wrap">The strings, thick to thin. A tuner that listens needs the laptop or a phone app: a phone page opened over http cannot use the microphone.</div>` +
          d.tunings.map((t) => `<div class="gt-tun"><span>${esc(t.name)}</span>${t.notes.map((x) => `<b>${esc(x.replace(/\d/, ''))}</b>`).join('')}</div>`).join('');
      }
      return `${subs}${body}`;
    },
    click: (e) => {
      const sb = e.target.closest('[data-sub]'), r = e.target.closest('[data-root]'), t = e.target.closest('[data-type]');
      if (sb) ui.sub = sb.dataset.sub; else if (r) ui.root = r.dataset.root; else if (t) ui.type = t.dataset.type; else return;
      save(); ctl.draw(true);
    },
  });
})();
