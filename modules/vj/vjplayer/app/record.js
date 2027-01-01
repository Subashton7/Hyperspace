/* record.js: record what the output shows to a video file + save a still picture (2026-11-29).
   Page side. The background side (recmain.js) owns the folder, file names and disk checks. Row lives in the Output panel. */
(function () {
  const VJ = window.VJ; if (!VJ) return;
  const QUAL = { small: 'Small', good: 'Good', best: 'Best' }, LIMITS = [5, 15, 30, 60, 0];
  const BASE_1080 = { small: 4e6, good: 8e6, best: 16e6 }; // bits per second at 1920x1080, scaled by picture size
  const MIN_FREE_STOP = 3 * 1024 * 1024 * 1024;
  const api = () => (window.vjapi && typeof window.vjapi.rec === 'function' ? window.vjapi : null);
  const cfg = () => { const S = VJ.S; if (!S.record || typeof S.record !== 'object') S.record = {}; if (!QUAL[S.record.quality]) S.record.quality = 'good'; if (typeof S.record.maxMin !== 'number' || !(S.record.maxMin >= 0)) S.record.maxMin = 30; return S.record; };
  const fmtT = (s) => { s = Math.floor(s); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
  const fmtB = (b) => b >= 1e9 ? (b / 1e9).toFixed(2) + ' GB' : b >= 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB';
  const fmtFree = (b) => (b == null || b < 0) ? '' : ' · ' + (b / 1073741824 >= 10 ? Math.round(b / 1073741824) : (b / 1073741824).toFixed(1)) + ' GB free';
  // MP4 (H.264) first: not a Google format (the maker's rule) and it costs the live picture least. Measured 2026-11-29 at 1080p, fed ~30 pictures a second: app 57 of 60 fps, largest gap in the file 0.16 s (WebM VP9 fed every frame: app 42 fps). WebM only if MP4 cannot be made.
  const MIMES = ['video/mp4;codecs=avc1.640033', 'video/mp4;codecs=avc1.64002A', 'video/mp4;codecs=avc1.4D002A', 'video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=avc1', 'video/mp4;codecs=h264', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  // about 30 pictures a second, handed over from the app's own frame loop (measured 2026-11-29: the automatic 60 fps capture stalled up to 2.5 s and slowed the app; every frame slowed it too)
  let feedTrack = null, feedAt = 0; VJ.onFrame((now) => { if (feedTrack && now - feedAt >= 32) { feedAt = now; try { feedTrack.requestFrame(); } catch (e) { feedTrack = null; } } });
  function pickMime() { try { for (const m of MIMES) if (MediaRecorder.isTypeSupported(m)) return m; } catch (e) {} return ''; }

  let rec = null; // the running recording
  let ui = null, last = null, busy = '', msg = '', tick = 0;

  function paint() {
    if (!ui || !document.body.contains(ui.row)) return;
    const on = !!rec;
    ui.btn.classList.toggle('rec-on', on); ui.btn.disabled = busy === 'finishing';
    if (on) { const t = (performance.now() - rec.t0) / 1000; ui.btn.textContent = '■ ' + fmtT(t); ui.status.textContent = fmtT(t) + ' · ' + fmtB(rec.bytes) + fmtFree(rec.free) + (rec.limitMin ? ' · stops at ' + (rec.limitMin >= 1 ? rec.limitMin + ' min' : Math.round(rec.limitMin * 60) + ' s') : '') + (msg ? ' · ' + msg : ''); }
    else { ui.btn.textContent = '● Record'; ui.status.textContent = busy === 'finishing' ? 'Finishing the file…' : msg; }
    ui.still.disabled = busy === 'finishing' || busy === 'still';
    ui.show.style.display = !on && !busy && last ? '' : 'none';
  }
  function say(t) { msg = t; paint(); }

  async function start() {
    const A = api(); if (!A) return { ok: false, error: 'no vjapi' };
    if (rec || busy) return { ok: false, error: 'busy' };
    const comp = VJ.comp; if (!comp || !comp.captureStream || typeof MediaRecorder === 'undefined') { say('This computer cannot record the picture.'); return { ok: false, error: 'unsupported' }; }
    busy = 'starting';
    const mime = pickMime(); const ext = /mp4/.test(mime) ? '.mp4' : '.webm';
    let r; try { r = await A.rec('start', { ext }); } catch (e) { r = { ok: false, error: e.message }; }
    if (!r || !r.ok) { busy = ''; say((r && r.error) || 'Could not start recording.'); return r || { ok: false }; }
    const c = cfg(), px = comp.width * comp.height, bps = Math.round(Math.max(1.5e6, BASE_1080[c.quality] * px / 2073600));
    const fps = (VJ.S.perf && VJ.S.perf.fpsCap) || 60;
    let stream, mr;
    try {
      stream = comp.captureStream(0); const vtrack = stream.getVideoTracks()[0]; feedTrack = vtrack && vtrack.requestFrame ? vtrack : null; if (!feedTrack) { stream.getTracks().forEach(t => t.stop()); stream = comp.captureStream(fps); }
      mr = new MediaRecorder(stream, Object.assign({ videoBitsPerSecond: bps }, mime ? { mimeType: mime } : {}));
    } catch (e) { await A.rec('stop', r.id); busy = ''; say('Could not start recording: ' + e.message); return { ok: false, error: e.message }; }
    msg = '';
    rec = { id: r.id, file: r.file, mr, stream, mime: mr.mimeType || mime, ext, t0: performance.now(), bytes: 0, free: r.free, queue: Promise.resolve(), limitMin: c.maxMin, reason: '', fps, bps };
    busy = '';
    const me = rec;
    mr.ondataavailable = (ev) => { if (!ev.data || !ev.data.size) return; me.queue = me.queue.then(async () => { const buf = await ev.data.arrayBuffer(); const x = await A.rec('chunk', me.id, buf); if (x && x.ok) { me.bytes = x.bytes; me.free = x.free; if (x.free >= 0 && x.free < MIN_FREE_STOP && !me.reason && rec === me) stop('the drive is nearly full'); } else if (!me.reason && rec === me) stop('writing to the drive failed' + (x && x.error ? ' (' + x.error + ')' : '')); }).catch(() => {}); };
    mr.onerror = () => { if (rec === me && !me.reason) stop('the recorder reported a problem'); };
    mr.start(1000);
    clearInterval(tick); tick = setInterval(() => {
      if (!rec) return clearInterval(tick);
      const t = (performance.now() - rec.t0) / 1000;
      if (rec.limitMin > 0 && t >= rec.limitMin * 60 && !rec.reason) stop('the longest-recording limit (' + (rec.limitMin >= 1 ? rec.limitMin + ' minutes' : Math.round(rec.limitMin * 60) + ' seconds') + ') was reached');
      paint();
    }, 250);
    paint();
    return { ok: true, file: r.file, mime: rec.mime };
  }

  async function stop(reason) {
    const me = rec; const A = api(); if (!me || !A) return { ok: false, error: 'not recording' };
    me.secs = (performance.now() - me.t0) / 1000; // length recorded = up to the moment of stopping (finishing the file comes after)
    me.reason = typeof reason === 'string' ? reason : (me.reason || ''); rec = null; busy = 'finishing'; clearInterval(tick); msg = ''; paint();
    try {
      if (me.mr.state !== 'inactive') { const done = new Promise(res => { me.mr.onstop = () => res(); }); me.mr.stop(); await done; }
      feedTrack = null; me.stream.getTracks().forEach(t => t.stop());
      await new Promise(r => setTimeout(r, 30)); await me.queue;
      const s = await A.rec('stop', me.id);
      if (!s || !s.ok) throw new Error((s && s.error) || 'stop failed');
      const file = s.file; let bytes = s.bytes, fx = null;
      try { fx = await A.rec('fix', file); if (fx && fx.ok && fx.fixed) bytes = fx.bytes; } catch (e) {}
      last = { file, bytes, mime: me.mime, fix: fx, seconds: me.secs, reason: me.reason };
      busy = ''; msg = 'Saved: ' + file + ' (' + fmtB(bytes) + ')' + (me.reason ? ' · stopped because ' + me.reason : ''); paint();
      return Object.assign({ ok: true }, last);
    } catch (e) { busy = ''; msg = 'The recording stopped with a problem: ' + e.message; paint(); return { ok: false, error: e.message }; }
  }

  async function still() {
    const A = api(); const comp = VJ.comp; if (!A || !comp || busy === 'still' || busy === 'finishing') return { ok: false };
    busy = 'still'; paint();
    try {
      const blob = await new Promise((res, rej) => comp.toBlob(b => b ? res(b) : rej(new Error('no picture')), 'image/png'));
      const r = await A.rec('still', await blob.arrayBuffer());
      busy = '';
      if (!r || !r.ok) { say((r && r.error) || 'Could not save the picture.'); return r || { ok: false }; }
      last = { file: r.file, bytes: r.bytes, still: true };
      msg = 'Saved: ' + r.file + ' (' + fmtB(r.bytes) + ')'; paint();
      return { ok: true, file: r.file, bytes: r.bytes, width: comp.width, height: comp.height };
    } catch (e) { busy = ''; say('Could not save the picture: ' + e.message); return { ok: false, error: e.message }; }
  }

  function buildUI(panel, hasApi) {
    if (!panel) return null;
    const old = panel.querySelector('.rec-row'); if (old) old.remove();
    const row = VJ.el('div', 'rec-row'); const anchor = panel.querySelector('.row');
    if (anchor) anchor.after(row); else panel.appendChild(row);
    if (hasApi === undefined) hasApi = !!api();
    if (!hasApi) { row.appendChild(VJ.el('div', 'hint rec-none', 'Recording needs the desktop VJ Player')); ui = null; return row; }
    const c = cfg();
    const top = VJ.el('div', 'rec-top');
    const btn = VJ.el('button', 'rec-btn', '● Record'); btn.title = 'Record what the output shows to a video file. Click again to stop.';
    const st = VJ.el('button', 'rec-still', 'Still'); st.title = 'Save the current output as a picture';
    const opt = VJ.el('a', 'rec-optlink', 'Options'); opt.href = '#'; opt.setAttribute('role', 'button');
    top.append(btn, st, opt);
    const status = VJ.el('div', 'rec-status hint', ''); const show = VJ.el('button', 'rec-show', 'Show in folder'); show.style.display = 'none';
    const o = VJ.el('div', 'rec-opts'); o.style.display = 'none';
    const q = document.createElement('select'); q.className = 'rec-q';
    for (const k in QUAL) { const op = document.createElement('option'); op.value = k; op.textContent = QUAL[k]; q.appendChild(op); }
    const m = document.createElement('select'); m.className = 'rec-m';
    const lims = LIMITS.slice(); if (lims.indexOf(c.maxMin) < 0) lims.unshift(c.maxMin);
    for (const v of lims) { const op = document.createElement('option'); op.value = v; op.textContent = v === 0 ? 'No limit' : v < 1 ? Math.round(v * 60) + ' seconds' : v + ' minutes'; m.appendChild(op); }
    q.value = c.quality; m.value = String(c.maxMin);
    q.onchange = () => { cfg().quality = q.value; VJ.changed(); };
    m.onchange = () => { cfg().maxMin = +m.value; VJ.changed(); };
    o.append(VJ.el('label', null, 'Quality'), q, VJ.el('label', null, 'Longest recording'), m);
    opt.onclick = (ev) => { ev.preventDefault(); o.style.display = o.style.display === 'none' ? '' : 'none'; };
    btn.onclick = () => { if (rec) stop(); else start(); };
    st.onclick = () => { still(); };
    show.onclick = async () => { if (last && api()) await api().rec('show', last.file); };
    row.append(top, status, show, o);
    ui = { row, btn, still: st, status, show, q, m };
    paint(); return row;
  }

  const css = document.createElement('style');
  css.textContent = '.rec-row{margin-top:8px}.rec-top{display:flex;gap:6px;align-items:center}.rec-btn.rec-on{background:#c0182a;border-color:#ff4458;color:#fff}.rec-optlink{margin-left:auto;font-size:11px;opacity:.75;cursor:pointer;text-decoration:underline}.rec-status{min-height:14px;margin-top:4px;word-break:break-all}.rec-show{margin-top:4px;font-size:11px}.rec-opts{display:grid;grid-template-columns:auto 1fr;gap:6px 8px;align-items:center;margin-top:6px;font-size:12px}.rec-opts select{min-width:0}';
  document.head.appendChild(css);

  VJ.record = {
    start, stop: () => stop(), still, isRecording: () => !!rec,
    status: () => ({ recording: !!rec, busy, seconds: rec ? (performance.now() - rec.t0) / 1000 : 0, bytes: rec ? rec.bytes : 0, free: rec ? rec.free : null, file: rec ? rec.file : (last && last.file), mime: rec ? rec.mime : (last && last.mime), message: msg, last }),
    _buildUI: buildUI
  };

  const panel = document.querySelector('#right .panel');
  try { buildUI(panel); } catch (e) { console.error('record.js UI', e); }
  VJ.on('load', () => { try { const c = cfg(); if (ui) { ui.q.value = c.quality; if (![...ui.m.options].some(o => o.value === String(c.maxMin))) buildUI(panel); else ui.m.value = String(c.maxMin); } } catch (e) {} });
  window.addEventListener('beforeunload', () => { try { if (rec && rec.mr.state !== 'inactive') rec.mr.stop(); } catch (e) {} });
})();
