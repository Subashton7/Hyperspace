// ROUTER page: watch folders, edit sorting rules, see (and undo) everything that was routed.
(() => {
  let s = null;
  const fmtAgo = (t) => { const d = (Date.now() - t) / 1000; return d < 60 ? 'just now' : d < 3600 ? `${Math.floor(d / 60)}m ago` : new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); };

  let load = async function () {
    try { render(await call('routerGet')); } catch (e) { $('#rt-state').textContent = e.message; }
  };
  async function save(patch) {
    try { render(await call('routerSet', patch)); } catch (e) { toast(e.message, true); }
  }

  function render(next) {
    s = next;
    HS.data.router = { enabled: s.cfg.enabled, log: s.log };
    $('#rt-enabled').checked = s.cfg.enabled;
    $('#rt-clean').checked = s.cfg.clean;
    $('#rt-popup').checked = s.cfg.popup;
    $('#rt-state').innerHTML = s.cfg.enabled
      ? `<b class="on">● WATCHING ${s.watching} FOLDER${s.watching === 1 ? '' : 'S'}</b> · new files that match a rule move automatically`
      : '<b>○ OFF</b> · flip the switch to start routing new downloads';
    $('#rt-watch').innerHTML = s.cfg.watch.map((d, i) => `<div class="rt-folder"><span title="${esc(d)}">${esc(d)}</span><button data-rmw="${i}" title="Stop watching">✕</button></div>`).join('') || '<div class="dim">no folders</div>';
    $('#rt-rulelist').innerHTML = s.cfg.rules.map((r, i) => `<div class="rt-rule${r.enabled ? '' : ' off'}" data-i="${i}">
      <div class="rt-rhead"><span class="rt-glyph">${esc(r.glyph || '⇶')}</span><input class="rt-name" value="${esc(r.name)}" spellcheck="false" />
        <label class="switch"><input type="checkbox" class="rt-on" ${r.enabled ? 'checked' : ''} /><span></span></label><button class="rt-del" title="Delete rule">✕</button></div>
      <label>FILE TYPES</label><input class="rt-exts" value="${esc(r.exts.join(', '))}" spellcheck="false" />
      <label>MOVE TO</label><div class="rt-dest"><input class="rt-destin" value="${esc(r.dest)}" spellcheck="false" />${hs.remote ? '' : '<button class="chip mini rt-pick">CHOOSE…</button>'}</div>
      <label>RENAME TO <em>{name} {date} {time} {rule}</em></label><input class="rt-ren" value="${esc(r.rename || '{name}')}" spellcheck="false" />
    </div>`).join('');
    $('#rt-loglist').innerHTML = s.log.length ? s.log.map((e) => `<div class="rt-entry${e.undone ? ' undone' : ''}">
      <span class="rt-glyph">${esc(e.glyph || '⇶')}</span>
      <div><b>${esc(e.newName)}</b><span>${esc(e.rule)} · ${esc(e.to.replace(/[\\/][^\\/]+$/, ''))}</span>${e.oldName !== e.newName ? `<span class="dim">was ${esc(e.oldName)}</span>` : ''}</div>
      <em>${fmtAgo(e.time)}</em>
      <div class="rt-acts">${e.undone ? '<span class="dim">undone</span>' : `<button data-reveal="${e.id}">SHOW</button><button data-undo="${e.id}">UNDO</button>`}</div>
    </div>`).join('') : '<div class="dim rt-empty">Nothing routed yet. Turn the router on, then download a .wav, .mp4, .svg or .glb to see it fly.</div>';
  }

  // rule edits
  function rulesFromDom() {
    return [...$$('#rt-rulelist .rt-rule')].map((el) => {
      const r = s.cfg.rules[+el.dataset.i];
      return {
        ...r,
        name: el.querySelector('.rt-name').value.trim() || r.name,
        enabled: el.querySelector('.rt-on').checked,
        exts: el.querySelector('.rt-exts').value.split(/[\s,;]+/).map((x) => x.replace(/^\./, '').toLowerCase()).filter(Boolean),
        dest: el.querySelector('.rt-destin').value.trim() || r.dest,
        rename: el.querySelector('.rt-ren').value.trim() || '{name}',
      };
    });
  }
  $('#rt-rulelist').addEventListener('change', () => save({ rules: rulesFromDom() }));
  $('#rt-rulelist').addEventListener('click', async (e) => {
    const el = e.target.closest('.rt-rule');
    if (!el) return;
    if (e.target.classList.contains('rt-del')) {
      if (!confirm('Delete this sorting rule? Files already sorted stay where they are.')) return;
      const rules = rulesFromDom();
      rules.splice(+el.dataset.i, 1);
      return save({ rules });
    }
    if (e.target.classList.contains('rt-pick')) {
      const dir = await call('routerPickFolder', 'Where should these files go?');
      if (dir) { el.querySelector('.rt-destin').value = dir; save({ rules: rulesFromDom() }); }
    }
  });
  $('#rt-addrule').addEventListener('click', () => save({
    rules: [...rulesFromDom(), { id: `r${Date.now().toString(36)}`, name: 'NEW RULE', glyph: '⇶', exts: ['zip'], dest: `${s.base}\\Other`, rename: '{name}', enabled: false }],
  }));

  // folders + switches
  $('#rt-enabled').addEventListener('change', (e) => { save({ enabled: e.target.checked }); toast(e.target.checked ? 'ASSET ROUTER ON · WATCHING FOR NEW FILES' : 'ASSET ROUTER OFF'); });
  $('#rt-clean').addEventListener('change', (e) => save({ clean: e.target.checked }));
  $('#rt-popup').addEventListener('change', (e) => save({ popup: e.target.checked }));
  $('#rt-addwatch').addEventListener('click', async () => {
    const dir = await call('routerPickFolder', 'Watch which folder?');
    if (dir && !s.cfg.watch.includes(dir)) save({ watch: [...s.cfg.watch, dir] });
  });
  if (hs.remote) $('#rt-addwatch').classList.add('hidden');
  $('#rt-watch').addEventListener('click', (e) => {
    const b = e.target.closest('[data-rmw]');
    if (b) save({ watch: s.cfg.watch.filter((_, i) => i !== +b.dataset.rmw) });
  });
  let armRun = false;
  $('#rt-runnow').addEventListener('click', async () => {
    if (!armRun) { armRun = true; $('#rt-runnow').textContent = 'SURE? MOVES EXISTING FILES'; setTimeout(() => { armRun = false; $('#rt-runnow').textContent = "SORT WHAT'S THERE NOW"; }, 3000); return; }
    armRun = false;
    $('#rt-runnow').textContent = "SORT WHAT'S THERE NOW";
    try { const done = await call('routerRunNow'); toast(`ROUTED ${done.length} FILE${done.length === 1 ? '' : 'S'}`); load(); }
    catch (e) { toast(e.message, true); }
  });
  $('#rt-test').addEventListener('input', async (e) => {
    const v = e.target.value.trim();
    if (!v) { $('#rt-testout').textContent = ''; return; }
    const r = await call('routerTest', v);
    $('#rt-testout').textContent = r.rule ? `→ ${r.rule}: ${r.dest}\\${r.newName}` : 'no enabled rule matches that file type';
  });

  // activity
  $('#rt-loglist').addEventListener('click', async (e) => {
    const u = e.target.closest('[data-undo]'), r = e.target.closest('[data-reveal]');
    try {
      if (u) { await call('routerUndo', u.dataset.undo); toast('MOVED BACK'); load(); }
      if (r) await call('routerReveal', r.dataset.reveal);
    } catch (er) { toast(er.message, true); }
  });

  hs.on('routed', (e) => { toast(`${e.glyph || '⇶'} ${e.rule} · ${e.newName}`); load(); });
  hs.on('router', () => { if (window.hsSecOpen?.('router')) load(); });
  hs.on('router-error', (m) => toast(`ROUTER: ${m}`, true));
  HS.onView(() => { if (window.hsSecOpen?.('router')) load(); });
  document.addEventListener('hs-sec', (e) => { if (e.detail.name === 'router' && e.detail.open) load(); });
  // ================= PIPELINE: routed video -> HAP .mov in File Router Final (see src/vidpipe.js) =================
  let pl = null;
  const grid = hs.remote ? null : document.querySelector('#view-router .router-grid');
  if (grid) {
    const card = document.createElement('div');
    card.className = 'panel rt-pipe';
    card.innerHTML = `<div class="panel-head"><span class="glyph">▶</span> PIPELINE · VIDEO → RESOLUME <label class="switch right" title="Convert routed videos automatically"><input type="checkbox" id="pl-enabled" /><span></span></label></div>
      <div class="tune">
        <p class="pl-chain"><b>grqz download</b> → <b>router</b> → <b>HAP .mov in File Router Final</b> → <b>drag into Resolume</b>. Every video that lands in a watched folder converts on its own, one at a time, in the background.</p>
        <div id="pl-ff" class="pl-ff hidden"></div>
        <div class="pl-row"><label>FORMAT</label><select id="pl-fmt" class="rt-input"><option value="hap">HAP (smallest, fast)</option><option value="hap_q">HAP Q (best quality, bigger)</option><option value="hap_alpha">HAP ALPHA (keeps transparency)</option></select></div>
        <div class="pl-row"><label>FINAL FOLDER</label><div class="rt-folder"><span id="pl-final" title=""></span><button id="pl-open" title="Open in Explorer">OPEN FOLDER</button></div></div>
        <div id="pl-queue" class="pl-queue"></div>
        <div class="pl-btns"><button class="act" id="pl-waiting" title="Convert everything already sitting in the To Convert folder">CONVERT WAITING</button><button class="act danger" id="pl-cancel">CANCEL ALL</button></div>
        <p class="dim tiny">Originals move to Video\\Converted originals after a good conversion. Nothing is deleted or overwritten. Needs ffmpeg (free).</p>
      </div>`;
    grid.parentNode.insertBefore(card, grid);
  }
  const plRender = (next) => {
    if (next) pl = next;
    if (!pl || !grid) return;
    $('#pl-enabled').checked = pl.enabled;
    $('#pl-fmt').value = pl.hapFormat;
    $('#pl-final').textContent = pl.finalDir;
    $('#pl-final').title = pl.finalDir;
    const ff = $('#pl-ff');
    ff.classList.toggle('hidden', !!pl.ffmpeg);
    if (!pl.ffmpeg) ff.innerHTML = `<b>ffmpeg not found.</b> It does the converting. Open a terminal and run <code>${esc(pl.installCmd)}</code> <button class="chip mini" id="pl-copy">COPY</button>, then restart HYPERSPACE.`;
    const last = pl.log[0];
    $('#pl-queue').innerHTML = pl.queue.length ? pl.queue.map((q) => `<div class="pl-item"><span class="pl-name" title="${esc(q.name)}">${esc(q.name)}</span>
      <div class="pl-bar"><i style="width:${q.state === 'encoding' ? q.percent : 0}%"></i></div>
      <em>${q.state === 'encoding' ? `${Math.floor(q.percent)}%${q.eta != null ? ` · ${q.eta >= 60 ? Math.round(q.eta / 60) + ' min' : q.eta + ' s'} left` : ''}` : 'waiting'}</em>
      <button data-plx="${esc(q.id)}" title="Cancel this one">✕</button></div>`).join('')
      : `<div class="dim tiny">Nothing converting. ${last ? `Last: ${last.type === 'done' ? `${esc(last.name)} ✓` : `${esc(last.name || '')} failed: ${esc(last.message || '')}`}` : 'Drop an .mp4 in a watched folder.'}</div>`;
  };
  async function plLoad() { try { plRender(await call('pipeGet')); } catch {} }
  const plSave = async (patch) => { try { plRender(await call('pipeSet', patch)); } catch (e) { toast(e.message, true); } };
  function copyText(t) {
    try { navigator.clipboard.writeText(t).then(() => toast(`COPIED: ${t}`), () => toast('COPY FAILED: SELECT THE COMMAND AND PRESS CTRL+C', true)); } catch { toast('COPY FAILED', true); }
  }
  if (grid) {
    $('#pl-enabled').addEventListener('change', (e) => plSave({ enabled: e.target.checked }));
    $('#pl-fmt').addEventListener('change', (e) => plSave({ hapFormat: e.target.value }));
    $('#pl-open').addEventListener('click', () => call('pipeOpenFinal').catch((e) => toast(e.message, true)));
    $('#pl-waiting').addEventListener('click', async () => {
      try { const n = await call('pipeConvertWaiting'); toast(n ? `CONVERTING ${n} VIDEO${n === 1 ? '' : 'S'}` : 'NOTHING WAITING IN TO CONVERT'); } catch (e) { toast(e.message, true); }
    });
    $('#pl-cancel').addEventListener('click', () => call('pipeCancel').catch(() => {}));
    grid.parentNode.querySelector('.rt-pipe').addEventListener('click', (e) => {
      const x = e.target.closest('[data-plx]');
      if (x) call('pipeCancel', x.dataset.plx).catch(() => {});
      if (e.target.id === 'pl-copy') copyText(pl.installCmd);
    });
  }

  // ---- tips that pop up (one at a time; "don't show again" per tip, kept in localStorage 'hs-router-tips') ----
  const TIPS = {
    first: { text: 'Drop an .mp4 into Downloads or grqz-downloads and watch it go: it is sorted, converted, and lands in File Router Final.' },
    off: { text: 'The router is off. Turn it on and new downloads route and convert automatically.', btn: ['TURN ON', () => { $('#rt-enabled').checked = true; save({ enabled: true }); }] },
    ffmpeg: { text: 'Converting needs ffmpeg. Run  winget install Gyan.FFmpeg  in a terminal, then restart HYPERSPACE.', btn: ['COPY COMMAND', () => copyText('winget install Gyan.FFmpeg')] },
    start: { text: 'Converting to HAP. It is huge on disk but plays smooth in Resolume (the GPU does the work).' },
    done: { text: 'Done! Drag it from File Router Final into Resolume, or add that folder as a Resolume Browser favourite.', btn: ['OPEN FOLDER', () => call('pipeOpenFinal').catch(() => {})] },
  };
  const tipsSeen = () => { try { return JSON.parse(localStorage.getItem('hs-router-tips') || '{}'); } catch { return {}; } };
  let tipQ = [], tipEl = null, tipT = null;
  function tip(id) {
    if (!TIPS[id] || tipsSeen()[id] || tipQ.includes(id) || tipEl?.dataset.id === id) return;
    tipQ.push(id);
    if (!tipEl) tipNext();
  }
  function tipClose(never) {
    if (never && tipEl) { const t = tipsSeen(); t[tipEl.dataset.id] = 1; try { localStorage.setItem('hs-router-tips', JSON.stringify(t)); } catch {} }
    clearTimeout(tipT);
    const el = tipEl;
    tipEl = null;
    if (el) { el.classList.remove('show'); setTimeout(() => el.remove(), 300); }
    setTimeout(tipNext, 400);
  }
  function tipNext() {
    if (tipEl) return;
    const id = tipQ.shift();
    if (!id) return;
    const d = TIPS[id];
    tipEl = document.createElement('div');
    tipEl.className = 'rt-tip';
    tipEl.dataset.id = id;
    tipEl.innerHTML = `<div class="rt-tip-k">◈ TIP</div><div class="rt-tip-t">${esc(d.text)}</div><div class="rt-tip-b">${d.btn ? `<button class="chip mini" data-go>${esc(d.btn[0])}</button>` : ''}<button class="chip mini" data-never>DON'T SHOW AGAIN</button><button class="chip mini" data-x>✕</button></div>`;
    tipEl.addEventListener('click', (e) => {
      if (e.target.closest('[data-go]')) { d.btn[1](); tipClose(false); }
      else if (e.target.closest('[data-never]')) tipClose(true);
      else if (e.target.closest('[data-x]')) tipClose(false);
    });
    tipEl.addEventListener('mouseenter', () => clearTimeout(tipT));
    tipEl.addEventListener('mouseleave', () => { clearTimeout(tipT); tipT = setTimeout(() => tipClose(false), 6000); });
    document.body.appendChild(tipEl);
    requestAnimationFrame(() => tipEl?.classList.add('show'));
    tipT = setTimeout(() => tipClose(false), 16000);
  }
  // right moments: the page opens (first / router off / no ffmpeg), a conversion starts, a conversion finishes
  let tipOpenDone = false;
  function tipsOnOpen() {
    if (!s || !pl || !window.hsSecOpen?.('router')) return;
    if (!s.cfg.enabled) tip('off');
    else if (!tipOpenDone) tip('first');
    if (!pl.ffmpeg) tip('ffmpeg');
    tipOpenDone = true;
  }
  hs.on('pipe', (n) => plRender(n));
  hs.on('pipe-event', (e) => {
    if (e.type === 'missing') tip('ffmpeg');
    if (e.type === 'start') tip('start');
    if (e.type === 'done') tip('done');
    if (e.type === 'error') toast(`CONVERT FAILED: ${e.name || ''} ${e.message || ''}`, true);
  });
  const baseLoad = load;
  load = async () => { await baseLoad(); if (!pl) await plLoad(); tipsOnOpen(); };
  plLoad();

  load();
})();
