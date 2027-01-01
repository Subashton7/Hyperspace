'use strict';
// VJ Player: clip grid, layers, master output. No watermark, ever.

const $ = (s, r = document) => r.querySelector(s);
const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };

const BLENDS = [['Normal', 'source-over'], ['Add', 'lighter'], ['Screen', 'screen'], ['Multiply', 'multiply'], ['Overlay', 'overlay'], ['Difference', 'difference'], ['Lighten', 'lighten'], ['Darken', 'darken']];
const RES = { '640x360': [640, 360], '1280x720': [1280, 720], '1920x1080': [1920, 1080] };

/* ============================== state ============================== */
let uid = 1;
const newLayer = (n, cols, nd = 1) => { const arr = Array(cols).fill(null); const decks = [arr]; for (let i = 1; i < nd; i++) decks.push(Array(cols).fill(null)); return {
  name: 'Layer ' + n, opacity: 1, blend: 'source-over', bypass: false, solo: false, active: -1, react: { src: 'beat', opacity: 0, scale: 0 },
  fx: { brightness: 100, contrast: 100, saturate: 100, hue: 0, blur: 0, invert: 0 },
  clips: decks[0], decks, chain: [], group: null, color: null, live: null, lives: [], activeDeck: 0
}; };
let S = fresh();
function fresh() {
  return { bpm: 120, master: 1, speed: 1, res: '1280x720', cols: 8, layers: [1, 2, 3, 4].map(n => newLayer(n, 8)), library: [], sel: { type: 'comp' }, crops: {}, beatMode: 'audio', perf: { scale: 1, fpsCap: 60, auto: false, maxVideos: 3, unloadHidden: true }, decks: [{ name: 'Deck 1' }], deck: 0, groups: [], thumb: 112, sprites: [], auto: { beats: 16 }, fade: { beats: 0 }, audioIn: { deviceId: '', gain: 1, sens: 1, autoBpm: true, on: false }, features: { audio: true, beatsync: true, react: true, fx: true, sprites: true, autopilot: false, launchpad: true } };
}
let tab = 'lib';
const SOURCES = {};            // clip.kind -> { label, create(clip) -> canvas|video, start?, stop?, tick? }
const TABS = new Map();        // extra bottom tabs registered by modules
const hooks = { frame: [], draw: [], beat: [] };
const bus = {};
const BASE_TABS = [['lib', 'Library'], ['clip', 'Clip'], ['layer', 'Layer'], ['comp', 'Composition'], ['feat', 'Features']];
const F = (n) => S.features[n] !== false;
const EFFECTS = {};            // effect id -> { label, params:[{key,label,min,max,step,def}], apply(src,W,H,p,now,key)->canvas, reset?(key) }
const PARAMS = new Map();      // param key -> { label, min, max, step, apply(v), el }  (MIDI learn targets)
let paramCtx = 'x';
const GROUP_COLORS = ['#ff3d9a', '#19d3e6', '#b06cff', '#35e08a', '#ffb02e', '#4d8dff'];
function normalize() {
  S.beatMode = 'audio'; // no metronome any more: a project saved with it ON loads with it off
  if (!S.perf) S.perf = fresh().perf;
  // videos decoding at once: 3 is the safe default (6 crashed the graphics card); an old project still on the old default 6 comes down to 3
  if (!S.perf.maxVideosSet && (!(S.perf.maxVideos > 0) || S.perf.maxVideos > 3)) S.perf.maxVideos = 3;
  if (S.perf && S.perf.fpsCap === 0 && !S.perf.userSet) S.perf.fpsCap = 60; // 60 is smooth and light; unlimited = redraw at the screen's full rate (144 Hz here) for no visible gain
  // inside HYPERSPACE a project saved by the standalone VJ Player still has file:/// links: point them at vjplayer://media/
  if (window.vjapi && window.vjapi.mediaUrl) [...(S.library || []), ...S.layers.flatMap(L => (L.decks || [L.clips || []]).flat())].forEach(c => { if (c && typeof c.url === 'string' && /^file:\/\/\//i.test(c.url)) c.url = window.vjapi.mediaUrl(urlToPath(c.url)); });
  if (!S.decks || !S.decks.length) S.decks = [{ name: 'Deck 1' }];
  S.deck = Math.max(0, Math.min(S.deck || 0, S.decks.length - 1));
  S.groups = S.groups || [];
  S.layers.forEach(L => {
    if (!L.decks) L.decks = [L.clips || []];
    while (L.decks.length < S.decks.length) L.decks.push([]);
    L.decks.forEach(d => { while (d.length < S.cols) d.push(null); });
    L.clips = L.decks[S.deck]; L.chain = L.chain || []; L.live = null; L.lives = []; L.active = -1; L.activeDeck = S.deck;
  });
}
let blackout = false;

/* ============================== media ============================== */
const mediaCache = new Map(); // clip id -> <video>|<img>
const thumbCache = new Map(); // clip id -> small canvas
function fileUrl(file) {
  if (window.vjapi) {
    if (window.vjapi.mediaUrl) return window.vjapi.mediaUrl(window.vjapi.pathFor(file)); // inside HYPERSPACE: files come through its own vjplayer:// link
    const p = window.vjapi.pathFor(file).replace(/\\/g, '/');
    return 'file:///' + encodeURI(p).replace(/#/g, '%23').replace(/\?/g, '%3F');
  }
  return URL.createObjectURL(file);
}
function kindOf(file) { return file.type.startsWith('image') ? 'image' : 'video'; }
function mediaFor(clip) {
  let m = mediaCache.get(clip.id);
  if (m) return m;
  if (SOURCES[clip.kind]) m = SOURCES[clip.kind].create(clip);
  else if (clip.kind === 'image') { m = new Image(); m.src = clip.url; }
  else { m = document.createElement('video'); m._vjPlain = true; m.muted = true; m.loop = clip.loop; m.playsInline = true; m.preload = 'auto'; m.addEventListener('playing', () => { clip._gpuRetries = 0; }); m.addEventListener('loadedmetadata', () => { if (!m.videoWidth && mediaCache.get(clip.id) === m && !m._vjUnloaded) videoFailedNow(clip, 'No picture: this video format (e.g. DXV or HAP) has to be converted first'); }); m.addEventListener('error', () => { if (mediaCache.get(clip.id) === m && !m._vjUnloaded) videoFailed(clip, (m.error && m.error.message) || 'Cannot play this file'); }); m.src = clip.url; }
  mediaCache.set(clip.id, m);
  return m;
}
function ready(m) { if (m instanceof HTMLCanvasElement) return m.width > 0; return m instanceof HTMLVideoElement ? m.readyState >= 2 : m.complete && m.naturalWidth > 0; }
function dims(m) { if (m instanceof HTMLCanvasElement) return [m.width, m.height]; return m instanceof HTMLVideoElement ? [m.videoWidth, m.videoHeight] : [m.naturalWidth, m.naturalHeight]; }

function kid(str) { let h = 5381; for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0; return 'k' + (h >>> 0).toString(36); }
function thumbKey(clip) { return SOURCES[clip.kind] ? 'src|' + clip.id : clip.kind + '|' + (clip.url || clip.id) + '|' + JSON.stringify(cropOf(clip) || 0); }
// thumbnails are cached on disk (IndexedDB), shared by every copy of a file, and made two at a time, so opening a big project is quick and light
const HEAVY_BYTES = 120 * 1048576, heavyUrls = new Set(); // converted files bigger than this are never opened: they are re-converted from the original first
let thumbDBp = null;
function thumbDB() { return thumbDBp || (thumbDBp = new Promise((res) => { try { const r = indexedDB.open('vjthumbs', 1); r.onupgradeneeded = () => r.result.createObjectStore('t'); r.onsuccess = () => res(r.result); r.onerror = () => res(null); } catch (e) { res(null); } })); }
async function dbGet(k) { const db = await thumbDB(); if (!db) return null; return new Promise(res => { try { const q = db.transaction('t').objectStore('t').get(k); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); } catch (e) { res(null); } }); }
async function dbPut(k, v) { const db = await thumbDB(); if (!db) return; try { db.transaction('t', 'readwrite').objectStore('t').put(v, k); } catch (e) {} }
async function dbClear() { const db = await thumbDB(); if (!db) return; try { db.transaction('t', 'readwrite').objectStore('t').clear(); } catch (e) {} }
const thumbQ = []; let thumbBusy = 0;
function thumbPump() { if (thumbBusy >= 1 || !thumbQ.length) return; const playingVids = S.layers.reduce((n, L) => n + L.lives.filter(e => e.clip.kind === 'video').length, 0); if (playingVids >= maxVideos()) { setTimeout(thumbPump, 1500); return; } const job = thumbQ.shift(); thumbBusy++; job().catch(() => {}).then(() => { thumbBusy--; setTimeout(thumbPump, playingVids ? 400 : 60); }); } // one at a time; waits only when every video decoder is busy playing
const kidKey = new Map(), strips = new Map(); // tile id -> thumb key; thumb key -> { img, n }
function loadStrip(key, url, n) { const im = new Image(); im.onload = () => strips.set(key, { img: im, n: n || 8 }); im.src = url; }
let stripFrame = 0;
setInterval(() => {
  if (S.perf && S.perf.tilePreviews === false) return;
  stripFrame++;
  document.querySelectorAll('[data-tk]').forEach((tile, idx) => {
    if (hover.slot === tile) return; // the real video is playing there while you hover
    const key = kidKey.get(tile.dataset.tk); const st = key && strips.get(key); if (!st) return;
    const cv = tile.querySelector('canvas'); if (!cv) return;
    const f = (stripFrame + idx) % st.n, fw = st.img.width / st.n;
    cv.getContext('2d').drawImage(st.img, f * fw, 0, fw, st.img.height, 0, 0, cv.width, cv.height);
  });
}, 220);
function paintTiles(key) { const id = kid(key); const c = thumbCache.get(key); if (!c) return; document.querySelectorAll(`[data-tk="${id}"] canvas`).forEach(cv => cv.getContext('2d').drawImage(c, 0, 0)); }
function thumbFor(clip) {
  const key = thumbKey(clip);
  if (thumbCache.has(key)) return thumbCache.get(key);
  const c = document.createElement('canvas'); c.width = 224; c.height = 140;
  const g = c.getContext('2d'); g.fillStyle = '#0b0d10'; g.fillRect(0, 0, 224, 140);
  thumbCache.set(key, c);
  if (SOURCES[clip.kind]) {
    g.fillStyle = '#14202a'; g.fillRect(0, 0, 224, 140); g.textAlign = 'center';
    g.fillStyle = '#19d3e6'; g.font = 'bold 20px Segoe UI'; g.fillText((SOURCES[clip.kind].label || clip.kind).toUpperCase(), 112, 66);
    g.fillStyle = '#d7dce4'; g.font = '14px Segoe UI'; g.fillText(String(clip.name || '').slice(0, 24), 112, 94);
    return c;
  }
  { // placeholder: the clip's name, so you know which tile is which even before its picture is made
    g.fillStyle = '#07120c'; g.fillRect(0, 0, 224, 140); g.textAlign = 'center'; g.fillStyle = '#8fd9a8'; g.font = '600 15px Segoe UI';
    const words = String(clip.name || '').replace(/[_]+/g, ' ').split(/\s+/); const lines = ['']; words.forEach(w => { const t = (lines[lines.length - 1] + ' ' + w).trim(); if (g.measureText(t).width > 200 && lines[lines.length - 1]) lines.push(w); else lines[lines.length - 1] = t; });
    lines.slice(0, 4).forEach((t, i, a) => g.fillText(t.slice(0, 30), 112, 70 - (a.length - 1) * 10 + i * 20));
  }
  thumbQ.push(() => new Promise(async (resolve) => {
    kidKey.set(kid(key), key);
    const cached = await dbGet('v2|' + key);
    if (cached && cached.t) { const img = new Image(); img.onload = () => { g.drawImage(img, 0, 0); paintTiles(key); if (cached.s) loadStrip(key, cached.s, cached.n); resolve(); }; img.onerror = () => resolve(); img.src = cached.t; return; }
    { const old = await dbGet(key); if (typeof old === 'string') await new Promise(ok => { const im = new Image(); im.onload = () => { g.drawImage(im, 0, 0); paintTiles(key); ok(); }; im.onerror = ok; im.src = old; }); }
    if (clip.kind !== 'image' && window.vjapi && window.vjapi.exists && /converted|VJ(%20| )Player(%20| )cache/i.test(String(clip.url)) && !/subashton/i.test(String(clip.src || ''))) {
      try { const ex = await window.vjapi.exists(urlToPath(clip.url)); if (ex.ok && ex.size > HEAVY_BYTES) { heavyUrls.add(clip.url); if (clip.src) convertWhenIdle(clip); else markFailed(clip, 'This converted file is too large to open safely'); resolve(); return; } } catch (e) {}
    }
    const draw = (m) => { g.fillStyle = '#0b0d10'; g.fillRect(0, 0, 224, 140); drawFit(g, m, 224, 140, 'contain', cropOf(clip)); try { dbPut('v2|' + key, { t: c.toDataURL('image/jpeg', 0.75) }); } catch (e) {} paintTiles(key); };
    if (clip.kind === 'image') {
      const im = new Image(); im.onload = () => { draw(im); resolve(); }; im.onerror = () => { videoFailed(clip, 'The picture could not be opened'); resolve(); }; im.src = clip.url; return;
    }
    const v = document.createElement('video'); v.muted = true; v.preload = 'auto'; v.playsInline = true;
    const N = 8, FW = 112, FH = 70; const strip = document.createElement('canvas'); strip.width = FW * N; strip.height = FH; const sg = strip.getContext('2d');
    const probe = document.createElement('canvas'); probe.width = 32; probe.height = 20; const pg = probe.getContext('2d', { willReadFrequently: true });
    let done = false, k = 0, got = 0, best = -1, times = []; const frames = []; // each frame + how bright/busy it is
    const score = () => { pg.drawImage(v, 0, 0, 32, 20); const d = pg.getImageData(0, 0, 32, 20).data; let sum = 0, sq = 0; for (let q = 0; q < d.length; q += 4) { const y = d[q] * 0.3 + d[q + 1] * 0.59 + d[q + 2] * 0.11; sum += y; sq += y * y; } const n = d.length / 4, mean = sum / n; return mean + Math.sqrt(Math.max(0, sq / n - mean * mean)); }; // bright AND detailed beats plain black
    const finish = (ok, why) => {
      if (done) return; done = true; clearTimeout(tm); v.removeAttribute('src'); v.load();
      if (ok && got) { try { const keep = frames.filter(f => f.sc >= best * 0.3); const use = keep.length ? keep : frames; strip.width = FW * use.length; use.forEach((f, q) => sg.drawImage(f.cv, q * FW, 0)); const t = c.toDataURL('image/jpeg', 0.75), st = strip.toDataURL('image/jpeg', 0.7); dbPut('v2|' + key, { t, s: st, n: use.length }); loadStrip(key, st, use.length); } catch (e) {} paintTiles(key); } // black / empty moments are left out of the moving preview
      resolve(); if (!ok && !got) videoFailed(clip, why);
    };
    const tm = setTimeout(() => finish(got > 0, 'Took too long to open (the file may be damaged or on a slow drive)'), 25000);
    const next = () => { if (k >= times.length) return finish(true); try { v.currentTime = times[k]; } catch (e) { finish(got > 0, 'Cannot seek'); } };
    v.addEventListener('loadedmetadata', () => { if (!v.videoWidth) return finish(false, 'No picture: this video format (e.g. DXV or HAP) has to be converted first'); const d = isFinite(v.duration) && v.duration > 0 ? v.duration : 2; for (let q = 0; q < N; q++) times.push(Math.min(d - 0.05, Math.max(0.05, d * (q + 0.5) / N))); next(); });
    v.addEventListener('seeked', () => {
      if (done) return;
      try {
        const fc = document.createElement('canvas'); fc.width = FW; fc.height = FH; const fg = fc.getContext('2d'); fg.fillStyle = '#000'; fg.fillRect(0, 0, FW, FH); drawFit(fg, v, FW, FH, 'contain', cropOf(clip)); got++;
        const sc = score(); frames.push({ cv: fc, sc }); if (sc > best) { best = sc; g.fillStyle = '#0b0d10'; g.fillRect(0, 0, 224, 140); drawFit(g, v, 224, 140, 'contain', cropOf(clip)); paintTiles(key); }
      } catch (e) {}
      k++; next();
    });
    v.addEventListener('error', () => finish(got > 0, (v.error && v.error.message) || 'Cannot play this file'));
    v.src = clip.url;
  }));
  thumbPump();
  return c;
}
/* ---- failed clips: tracked, shown on the tile, retryable */
const failed = new Map(); // source key -> { reason, clip }
const clipKey = (clip) => clip.src || clip.url || clip.id;
function markFailed(clip, reason) { failed.set(clipKey(clip), { reason: reason || 'Unknown problem', clip, at: performance.now() }); refreshFailed(); if (tab === 'load') renderTab(); }
function refreshFailed() {
  document.querySelectorAll('.slot.full').forEach(sl => {
    const clip = S.layers[+sl.dataset.l] && S.layers[+sl.dataset.l].clips[+sl.dataset.c]; if (!clip) return;
    const f = failed.get(clipKey(clip)); sl.classList.toggle('failed', !!f); sl.title = f ? 'Did not load: ' + f.reason + ' (click to retry)' : '';
    const nm = sl.querySelector('.nm'); if (nm && f && !converting.has(clip.src)) nm.textContent = 'FAILED \u00b7 click to retry';
  });
}
function videoFailed(clip, why) {
  if (clip.kind === 'image' || SOURCES[clip.kind]) { markFailed(clip, why); return; }
  // A GPU crash makes every playing video throw an error at once. Wait a moment: if the GPU was just lost, the file is fine,
  // so reload it (up to 3 times) instead of converting it again or marking it failed.
  const url = clip.url;
  setTimeout(() => {
    if (clip.url !== url) return; // the error came from a file this clip no longer uses (e.g. the original, now converted)
    if (gpuRecent() && (clip._gpuRetries = (clip._gpuRetries || 0) + 1) <= 3) { reloadVideo(clip); return; }
    videoFailedNow(clip, why);
  }, 1500);
}
/* ---- live playback for files the engine cannot show (DXV, HAP...): ffmpeg unpacks them in real time into a canvas,
   so the tile plays at once; the proper converted copy is still made and replaces it when it is ready */
const dxvRuns = new Map(); // id -> { clip, cv, busy }
function startDxv(clip) {
  const api = window.vjapi; if (!api || !api.dxvStart || !clip.src) return false;
  let cv = mediaCache.get(clip.id);
  if (!(cv && cv._dxv)) { const old = cv; cv = document.createElement('canvas'); cv.width = 0; cv.height = 0; cv._dxv = 'dxv_' + clip.id; mediaCache.set(clip.id, cv); if (old instanceof HTMLVideoElement) { old._vjUnloaded = true; old.removeAttribute('src'); try { old.load(); } catch (e) {} } }
  if (dxvRuns.has(cv._dxv)) return true;
  dxvRuns.set(cv._dxv, { clip, cv, busy: false });
  api.dxvStart(cv._dxv, clip.src, { height: 540, fps: 30 }).then(r => { if (!r || !r.ok) { dxvRuns.delete(cv._dxv); if (r && r.error !== 'stopped') console.warn('live playback: ' + (r && r.error)); } });
  setStatus(clip.src, 'Playing live · converting…');
  return true;
}
function stopDxv(cv) { if (!cv || !cv._dxv || !dxvRuns.has(cv._dxv)) return; dxvRuns.delete(cv._dxv); try { window.vjapi.dxvStop(cv._dxv); } catch (e) {} }
if (window.vjapi && window.vjapi.onDxvFrame) {
  window.vjapi.onDxvFrame((id, bytes) => {
    const r = dxvRuns.get(id); if (!r || r.busy) return; // still drawing the last one: skip this frame rather than fall behind
    r.busy = true;
    createImageBitmap(new Blob([bytes], { type: 'image/jpeg' })).then(bm => { const cv = r.cv; if (cv.width !== bm.width || cv.height !== bm.height) { cv.width = bm.width; cv.height = bm.height; } cv.getContext('2d').drawImage(bm, 0, 0); bm.close(); }).catch(() => {}).then(() => { r.busy = false; });
  });
  setInterval(() => { for (const [id, r] of dxvRuns) if (mediaCache.get(r.clip.id) !== r.cv || !isLiveClip(r.clip)) stopDxv(r.cv); }, 2000); // tile off, clip converted or removed: stop its ffmpeg
}
const cacheChecked = new WeakSet();
function videoFailedNow(clip, why) {
  // (2026-12-03) its converted copy was deleted (cache cleaned / drive swapped): forget it and convert again, instead of "still will not play"
  if (clip.converted && clip.src && window.vjapi && window.vjapi.exists && !cacheChecked.has(clip)) {
    cacheChecked.add(clip);
    Promise.all([window.vjapi.exists(urlToPath(clip.url)), window.vjapi.exists(clip.src)]).then(([cv, orig]) => {
      if (!cv.ok && orig.ok) { allClips().filter(c => c.src === clip.src).forEach(c => { c.converted = false; }); failed.delete(clipKey(clip)); changed(); }
      videoFailedNow(clip, why);
    }).catch(() => videoFailedNow(clip, why));
    return;
  }
  if (clip.src && !clip.converted && isLiveClip(clip)) startDxv(clip);
  if (clip.src && window.vjapi && !clip.converted) { if (S.layers.some(L => L.lives.some(e => e.clip.id === clip.id))) convertClip(clip); else convertWhenIdle(clip); } // a clip that is not playing converts in the background, when nothing else is
  else markFailed(clip, clip.converted ? 'Converted copy still will not play: ' + (why || '') : (why || 'Cannot play this file'));
}
function retryClip(clip) {
  const k = clipKey(clip); failed.delete(k);
  allClips().filter(c => clipKey(c) === k).forEach(c => { c.converted = false; mediaCache.delete(c.id); thumbCache.delete(thumbKey(c)); });
  buildGrid(); renderTab();
  allClips().filter(c => clipKey(c) === k && isLiveClip(c)).forEach(c => startMedia(c, true)); // tiles that are ON play again
}
function retryAllFailed() { const list = [...failed.values()].map(f => f.clip); failed.clear(); list.forEach(clip => { allClips().filter(c => clipKey(c) === clipKey(clip)).forEach(c => { c.converted = false; mediaCache.delete(c.id); thumbCache.delete(thumbKey(c)); }); }); buildGrid(); renderTab(); allClips().filter(c => isLiveClip(c) && !mediaCache.has(c.id)).forEach(c => startMedia(c, true)); return list.length; }
function makeClip(file) {
  const clip = { id: 'c' + (uid++) + '_' + Date.now().toString(36), name: file.name.replace(/\.[^.]+$/, ''), url: fileUrl(file), src: window.vjapi ? window.vjapi.pathFor(file) : '', kind: kindOf(file), loop: true, speed: 1, fit: 'contain' };
  return clip;
}
/* Videos Chromium can't play (ProRes .mov etc.) get converted once by ffmpeg and cached. */
const converting = new Set();
function copyClip(c) { const k = { ...c, id: 'c' + (uid++) + '_' + Date.now().toString(36) }; if (c.chain) k.chain = JSON.parse(JSON.stringify(c.chain)); return k; }
function allClips() { const a = [...S.library]; S.layers.forEach(L => L.decks.forEach(d => d.forEach(c => c && a.push(c)))); return a; }
function setStatus(src, txt) {
  S.layers.forEach((L, l) => L.clips.forEach((c, i) => {
    if (c && c.src === src) { const n = document.querySelector(`.slot[data-l="${l}"][data-c="${i}"] .nm`); if (n) n.textContent = txt || c.name; }
  }));
}
// Background conversions wait until nothing is playing, then run one at a time, so converting never makes playback stutter.
const bgQueue = []; let bgTimer = 0;
function convertWhenIdle(clip) {
  if (!clip.src || converting.has(clip.src) || bgQueue.some(c => c.src === clip.src)) return;
  bgQueue.push(clip);
  if (!bgTimer) bgTimer = setInterval(() => {
    if (!bgQueue.length) { clearInterval(bgTimer); bgTimer = 0; return; }
    if (converting.size > 0) return;                                   // one at a time
    if (S.layers.some(L => L.lives.length)) return;                    // something is playing: wait
    bgRunning = bgQueue.shift(); convertClip(bgRunning);
  }, 2500);
}
let bgRunning = null;
// the moment something starts playing, a background conversion is cancelled and goes back in the queue (it restarts when nothing is playing)
function cancelBackgroundConvert() { if (bgRunning && converting.has(bgRunning.src) && window.vjapi && window.vjapi.convertCancel) { const c = bgRunning; bgRunning = null; window.vjapi.convertCancel(); setTimeout(() => convertWhenIdle(c), 500); } }
async function convertClip(clip) {
  if (!window.vjapi || !clip.src || converting.has(clip.src)) return;
  const ex = window.vjapi.exists ? await window.vjapi.exists(clip.src) : { ok: true };
  if (!ex.ok) { markFailed(clip, 'File not found: it was moved, renamed or is on a drive that is not plugged in (' + clip.src + ')'); return; }
  converting.add(clip.src); setStatus(clip.src, 'Waiting\u2026');
  const r = await window.vjapi.convert(clip.src);
  converting.delete(clip.src);
  if (!r.ok && /cancelled/.test(String(r.error))) { setStatus(clip.src, ''); return; }
  if (!r.ok) { setStatus(clip.src, ''); markFailed(clip, 'Conversion failed: ' + r.error + (/ffmpeg|ffprobe/i.test(String(r.error)) ? ' (press GET FFMPEG on the Load report tab)' : '')); return; }
  failed.delete(clipKey(clip));
  allClips().filter(c => c.src === clip.src).forEach(c => { c.url = r.url; c.converted = true; mediaCache.delete(c.id); thumbCache.delete(thumbKey(c)); });
  changed(); buildGrid(); renderTab();
  allClips().filter(c => c.src === clip.src && isLiveClip(c)).forEach(c => startMedia(c, true)); // the old <video> was thrown away: start the new one
}
if (window.vjapi) window.vjapi.onProgress((src, pct) => setStatus(src, 'Converting… ' + pct + '%'));

function thumbNode(clip, cls) {
  const d = el('div', cls); d.dataset.clip = clip.id; d.dataset.tk = kid(thumbKey(clip)); kidKey.set(d.dataset.tk, thumbKey(clip));
  const cv = el('canvas'); cv.width = 224; cv.height = 140; d.appendChild(cv);
  cv.getContext('2d').drawImage(thumbFor(clip), 0, 0);
  return d;
}

/* ============================== playback ============================== */
const lastUsed = new Map(); // clip id -> ms, used to free idle video memory
function startMedia(clip, restart) {
  const m = mediaFor(clip); lastUsed.set(clip.id, performance.now());
  if (m && m._dxv) { startDxv(clip); return; }
  const sp = SOURCES[clip.kind]; if (sp && sp.start) sp.start(clip, m);
  if (m instanceof HTMLVideoElement) {
    m.loop = clip.loop && !(clip.loopOn && clip.loopOut > clip.loopIn);
    if (restart !== false) { try { m.currentTime = clip.loopOn && clip.loopIn > 0 ? clip.loopIn : 0; } catch (e) {} }
    if (restart !== false && clip._cueFrac != null) { // a start point set by scrubbing the stopped tile (tilegroups.js), used once
      const f = clip._cueFrac; delete clip._cueFrac; const go = () => { try { m.currentTime = Math.min(m.duration - 0.05, f * m.duration); } catch (e) {} };
      if (m.duration > 0) go(); else m.addEventListener('loadedmetadata', go, { once: true });
    }
    m.playbackRate = clipRate(clip, m); m.play().catch(() => {});
  }
}
function haltMedia(clip) {
  const m = mediaCache.get(clip.id); const sp = SOURCES[clip.kind]; if (sp && sp.stop) sp.stop(clip, m);
  if (m && m._dxv) stopDxv(m);
  if (m instanceof HTMLVideoElement) m.pause();
}
let seqCounter = 0; // every live entry gets a higher number when it is turned on: first picked = bottom, last picked = top
const mkEntry = (clip, c) => ({ clip, deck: S.deck, c, seq: ++seqCounter, fin: fadeMs() ? performance.now() : 0 });
/* Fades (2026-11-29): a tile switched on or off by a click, a pad or a Look eases in / out over S.fade.beats beats. The length comes from the BPM number,
   so it also works in silence (no beat clock needed). 0 = hard cut, as before. An entry that is fading out stays in its list (still drawn) with e.fout set, and is really removed by sweepFades(). */
function fadeMs() { const b = S.fade && +S.fade.beats || 0; return b > 0 ? b * 60000 / Math.max(40, S.bpm || 120) : 0; }
function fadeK(e, now) { let k = 1; if (e.fin) { const d = e.fdur || fadeMs(); const x = d > 0 ? (now - e.fin) / d : 1; if (x >= 1) e.fin = 0; else k = Math.max(0, x); } if (e.fout) { const d = e.fdur || fadeMs() || 1; k *= Math.max(0, 1 - (now - e.fout) / d); } return k * k * (3 - 2 * k); }
function fadeOutEntry(e) { if (e.fout) return true; const d = fadeMs(); if (!d) return false; const now = performance.now(); const k = e.fin ? Math.min(1, (now - e.fin) / d) : 1; e.fin = 0; e.fdur = d; e.fout = now - (1 - k) * d; return true; }
function fadeBackIn(e) { const now = performance.now(); const d = e.fdur || fadeMs() || 1; const k = Math.max(0, 1 - (now - e.fout) / d); e.fout = 0; e.fdur = 0; const d2 = fadeMs(); e.fin = d2 ? now - k * d2 : 0; }
function sweepFades(now) {
  let gone = false;
  for (let l = 0; l < S.layers.length; l++) { const L = S.layers[l]; for (let i = L.lives.length - 1; i >= 0; i--) { const e = L.lives[i]; if (e.fout && now - e.fout >= (e.fdur || 1)) { haltMedia(e.clip); L.lives.splice(i, 1); syncPrimary(L); gone = true; emit('stop', { l }); } } }
  for (let i = freeLives.length - 1; i >= 0; i--) { const e = freeLives[i]; if (e.fout && now - e.fout >= (e.fdur || 1)) { haltMedia(e.clip); layerCv.delete(e.seq); freeLives.splice(i, 1); gone = true; } }
  if (gone) { refreshLive(); emit('state'); }
}
/* Free entries: clips that play without a slot in the clip grid (the Patterns tab keeps its own grid of tiles). They are drawn, stacked,
   shown in the Layers panel and stopped like any other live clip, but belong to no row: no row opacity, bypass, solo or row effects. */
const freeLives = [];
const FREE_LAYER = { name: 'Patterns', opacity: 1, blend: 'source-over', bypass: false, solo: false, react: null, fx: { brightness: 100, contrast: 100, saturate: 100, hue: 0, blur: 0, invert: 0 }, chain: [], group: null };
const freeIsLive = (clip) => freeLives.some(e => e.clip === clip && !e.fout);
function freeToggle(clip) {
  const i = freeLives.findIndex(e => e.clip === clip);
  if (i >= 0 && freeLives[i].fout) { fadeBackIn(freeLives[i]); emit('state'); return true; }
  if (i >= 0 && fadeOutEntry(freeLives[i])) { emit('state'); return false; }
  if (i >= 0) { haltMedia(clip); layerCv.delete(freeLives[i].seq); freeLives.splice(i, 1); emit('state'); return false; }
  if (clip.lblend == null) clip.lblend = 'lighter';   // Add: it glows over whatever videos are playing (change it in the Layers panel)
  clip.loff = false; freeLives.push({ clip, deck: -1, c: -1, seq: ++seqCounter, free: true, fin: fadeMs() ? performance.now() : 0 }); startMedia(clip, true); emit('state'); return true;
}
function freeStopAll() { if (!freeLives.length) return; freeLives.forEach(e => { haltMedia(e.clip); layerCv.delete(e.seq); }); freeLives.length = 0; emit('state'); }
function syncPrimary(L) { let e = null; for (const x of L.lives) if (!e || x.seq > e.seq) e = x; if (e) { L.active = e.c; L.live = e.clip; L.activeDeck = e.deck; } else { L.active = -1; L.live = null; } }
function liveIdx(L, c, deck) { return L.lives.findIndex(x => x.c === c && x.deck === deck); }
// trigger(l,c): swap this ROW to that clip (used by auto-pilot). {add:true} stacks it on top of what is already playing. {restart:true} restarts it.
function trigger(l, c, opts = {}) {
  const L = S.layers[l]; const clip = L && L.clips[c]; if (!clip) return;
  if (heavyUrls.has(clip.url)) { setStatus(clip.src, 'Slimming this clip first\u2026'); convertClip(clip); return; }
  const at = liveIdx(L, c, S.deck);
  if (at >= 0 && L.lives[at].fout) fadeBackIn(L.lives[at]);
  if (opts.add) {
    if (at >= 0) { if (opts.restart) startMedia(clip, true); return; }
    if (clip.lblend == null && S.layers.some(X => X.lives.length)) clip.lblend = 'lighter'; // stacked on top of something: Add, so both stay visible (change it in the Layers panel)
  cancelBackgroundConvert(); clip.loff = false; L.lives.push(mkEntry(clip, c)); startMedia(clip, true);
  } else {
    if (at >= 0 && L.lives.length === 1) { if (opts.restart) startMedia(clip, true); return; } // already playing alone: leave it
    L.lives.forEach((e, i) => { if (i !== at) haltMedia(e.clip); });
    if (at >= 0) L.lives = [L.lives[at]]; else { clip.loff = false; L.lives = [mkEntry(clip, c)]; startMedia(clip, true); }
  }
  syncPrimary(L); refreshLive(); emit('trigger', { l, c });
}
// toggleClip(l,c): the tile click. Off -> on (stacked on top), on -> off. Returns true when it is now on.
function toggleClip(l, c) {
  const L = S.layers[l]; const clip = L && L.clips[c]; if (!clip) return false;
  const i = liveIdx(L, c, S.deck);
  if (i >= 0 && L.lives[i].fout) { fadeBackIn(L.lives[i]); refreshLive(); emit('trigger', { l, c }); return true; }
  if (i >= 0 && fadeOutEntry(L.lives[i])) { refreshLive(); emit('state'); return false; }
  if (i >= 0) { haltMedia(L.lives[i].clip); L.lives.splice(i, 1); syncPrimary(L); refreshLive(); emit('stop', { l }); return false; }
  if (heavyUrls.has(clip.url)) { setStatus(clip.src, 'Slimming this clip first…'); convertClip(clip); return false; } // too big to open safely: make the slim copy now (it plays when you click again)
  if (clip.lblend == null && S.layers.some(X => X.lives.length)) clip.lblend = 'lighter'; // stacked on something already playing: Add, so both stay visible (change it in the Layers panel)
  cancelBackgroundConvert(); clip.loff = false; L.lives.push(mkEntry(clip, c)); startMedia(clip, true); syncPrimary(L); refreshLive(); emit('trigger', { l, c }); return true;
}
function removeEntry(l, e) {
  if (l === -1) { const k = freeLives.indexOf(e); if (k >= 0) { haltMedia(e.clip); layerCv.delete(e.seq); freeLives.splice(k, 1); emit('state'); } return; }
  const L = S.layers[l]; if (!L) return; const i = L.lives.indexOf(e); if (i < 0) return;
  haltMedia(e.clip); L.lives.splice(i, 1); syncPrimary(L); refreshLive(); emit('stop', { l });
}
function stackEntries() { const out = []; S.layers.forEach((L, l) => L.lives.forEach(e => out.push({ l, e }))); freeLives.forEach(e => out.push({ l: -1, e })); out.sort((a, b) => a.e.seq - b.e.seq); return out; }
function moveInStack(e, dir) {
  const list = stackEntries().map(x => x.e); const i = list.indexOf(e), j = i + dir; if (i < 0 || j < 0 || j >= list.length) return;
  const t = list[i].seq; list[i].seq = list[j].seq; list[j].seq = t; emit('state');
}
function dropInStack(fromSeq, toSeq) {
  const list = stackEntries().map(x => x.e); const a = list.find(x => x.seq === fromSeq), b = list.find(x => x.seq === toSeq); if (!a || !b || a === b) return;
  list.splice(list.indexOf(a), 1); list.splice(list.indexOf(b) + (a.seq < b.seq ? 1 : 0), 0, a);
  list.forEach((x, k) => { x.seq = k + 1; }); seqCounter = Math.max(seqCounter, list.length); emit('state');
}
function stopLayer(l, refresh = true) {
  const L = S.layers[l]; if (!L || !L.lives.length) return;
  L.lives.forEach(e => haltMedia(e.clip)); L.lives = []; syncPrimary(L);
  if (refresh) refreshLive();
  emit('stop', { l });
}
function stopClip(l, c) {
  const L = S.layers[l]; if (!L) return; const i = liveIdx(L, c, S.deck); if (i < 0) return;
  haltMedia(L.lives[i].clip); L.lives.splice(i, 1); syncPrimary(L); refreshLive(); emit('stop', { l });
}
// column header: all of that column's clips on, or (when they are all on already) all off
function triggerColumn(c) {
  const rows = []; S.layers.forEach((L, l) => { if (L.clips[c]) rows.push(l); }); if (!rows.length) return;
  const isOn = (l) => { const L = S.layers[l], i = liveIdx(L, c, S.deck); return i >= 0 && !L.lives[i].fout; };
  const allOn = rows.every(isOn);
  rows.forEach(l => { const on = isOn(l); if (allOn ? on : !on) toggleClip(l, c); });
}

/* ============================== render loop ============================== */
const comp = document.createElement('canvas'); const cctx = comp.getContext('2d');
const prev = $('#prev'); const pctx = prev.getContext('2d');
let outWin = null;
function setRes() { const [w, h] = RES[S.res] || RES['1280x720']; const k = (S.perf && S.perf.scale) || 1; comp.width = Math.round(w * k); comp.height = Math.round(h * k); }

function filterStr(fx) {
  const p = [];
  if (fx.brightness !== 100) p.push(`brightness(${fx.brightness}%)`);
  if (fx.contrast !== 100) p.push(`contrast(${fx.contrast}%)`);
  if (fx.saturate !== 100) p.push(`saturate(${fx.saturate}%)`);
  if (fx.hue) p.push(`hue-rotate(${fx.hue}deg)`);
  if (fx.blur) p.push(`blur(${fx.blur}px)`);
  if (fx.invert) p.push(`invert(${fx.invert}%)`);
  return p.length ? p.join(' ') : 'none';
}
function cropOf(clip) { const k = clip.src || clip.url; return (k && S.crops && S.crops[k]) || clip.crop || null; }
function drawFit(g, m, W, H, fit, crop) {
  const [w, h] = dims(m); if (!w || !h) return;
  let sx = 0, sy = 0, sw = w, sh = h;
  if (crop && crop.w > 0 && crop.h > 0) { sx = crop.x * w; sy = crop.y * h; sw = crop.w * w; sh = crop.h * h; }
  let dw = W, dh = H;
  if (fit !== 'stretch') { const k = fit === 'cover' ? Math.max(W / sw, H / sh) : Math.min(W / sw, H / sh); dw = sw * k; dh = sh * k; }
  g.drawImage(m, sx, sy, sw, sh, (W - dw) / 2, (H - dh) / 2, dw, dh);
}
function emit(ev, a) { (bus[ev] || []).forEach(f => { try { f(a); } catch (e) { console.error(ev, e); } }); }
function clipRate(clip, m) {
  let r = clip.speed * S.speed;
  if (F('beatsync') && clip.beats > 0 && m && m.duration && isFinite(m.duration)) r = m.duration / (clip.beats * 60 / S.bpm) * S.speed;
  return Math.min(16, Math.max(0.0625, r));
}
function chainOf(clip, L) { return (clip.chain || []).concat(L.chain || []).filter(e => e.on !== false && EFFECTS[e.id]); }
const layerCv = new Map(); // live entry seq -> canvas
function runChain(chain, m, clip, W, H, now, li) {
  let lc = layerCv.get(li); if (!lc || lc.width !== W || lc.height !== H) { lc = document.createElement('canvas'); lc.width = W; lc.height = H; layerCv.set(li, lc); }
  const lg = lc.getContext('2d'); lg.globalCompositeOperation = 'source-over'; lg.globalAlpha = 1; lg.filter = 'none'; lg.clearRect(0, 0, W, H);
  drawFit(lg, m, W, H, clip.fit, cropOf(clip));
  let cur = lc;
  chain.forEach((e, k) => {
    const fx = EFFECTS[e.id]; const p = {}; (fx.params || []).forEach(q => { p[q.key] = q.def; }); Object.assign(p, e.p || {});
    try { const out = fx.apply(cur, W, H, p, now, li + ':' + k + ':' + e.id); if (out) cur = out; } catch (er) { console.error('effect', e.id, er); }
  });
  return cur;
}
function reactVal(src) { const a = VJ.audio; if (src === 'beat') return beatClock.pulse; return F('audio') ? (a[src] || 0) : 0; }
const perf = { fps: 0, frameMs: 0, renderMs: 0, slow: 0 };
const renderList = [];
function renderComp(now) {
  const t0 = performance.now();
  const W = comp.width, H = comp.height, g = cctx;
  g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.filter = 'none';
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  if (blackout) return;
  const solo = S.layers.some(L => L.solo);
  const list = renderList; list.length = 0;
  for (let i = 0; i < S.layers.length; i++) { const L = S.layers[i]; for (let k = 0; k < L.lives.length; k++) { const e = L.lives[k]; e._l = i; list.push(e); } }
  for (let k = 0; k < freeLives.length; k++) { freeLives[k]._l = -1; list.push(freeLives[k]); }
  list.sort((a, b) => a.seq - b.seq); // first picked = bottom, last picked = top
  const rowFx = [];
  for (let n = 0; n < list.length; n++) {
    const e = list[n]; const i = e._l; const L = i < 0 ? FREE_LAYER : S.layers[i]; const clip = e.clip;
    if (L.bypass || (solo && !L.solo) || clip.loff) continue;
    let ri = rowFx[i];
    if (!ri) {
      let gop = 1, skip = false;
      if (L.group) { const gr = S.groups.find(x => x.id === L.group); if (gr) { if (!gr.on) skip = true; gop = gr.opacity; } }
      let rop = L.opacity * S.master * gop, sc = 1;
      if (F('react') && L.react && (L.react.opacity || L.react.scale)) { const ev = reactVal(L.react.src); rop *= 1 - L.react.opacity + L.react.opacity * ev; sc = 1 + L.react.scale * ev * 0.35; }
      ri = rowFx[i] = { skip, op: rop, sc };
    }
    if (ri.skip) continue;
    const m = mediaFor(clip);
    const sp = SOURCES[clip.kind]; if (sp && sp.tick) { try { sp.tick(clip, m, now); } catch (er) { if (!clip._tickErr) { clip._tickErr = 1; console.warn('layer ' + clip.name + ': ' + er.message); } } }
    if (!ready(m)) continue;
    if (m instanceof HTMLVideoElement) { const r = clipRate(clip, m); if (Math.abs(m.playbackRate - r) > 0.001) m.playbackRate = r; }
    g.globalAlpha = ri.op * (clip.lop == null ? 1 : clip.lop) * (e.fin || e.fout ? fadeK(e, now) : 1);
    g.globalCompositeOperation = clip.lblend && clip.lblend !== 'source-over' ? clip.lblend : L.blend;
    g.filter = F('fx') ? filterStr(L.fx) : 'none';
    let cur = null;
    if (F('fx')) { const chain = chainOf(clip, L); if (chain.length) cur = runChain(chain, m, clip, W, H, now, e.seq); }
    const crop = cropOf(clip);
    const paint = () => { if (cur) g.drawImage(cur, 0, 0, W, H); else drawFit(g, m, W, H, clip.fit, crop); };
    if (ri.sc !== 1) { g.save(); g.translate(W / 2, H / 2); g.scale(ri.sc, ri.sc); g.translate(-W / 2, -H / 2); paint(); g.restore(); }
    else paint();
  }
  if (layerCv.size > 16) { const keep = new Set(list.map(x => x.seq)); layerCv.forEach((v, k) => { if (!keep.has(k)) layerCv.delete(k); }); }
  g.globalAlpha = S.master; g.globalCompositeOperation = 'source-over'; g.filter = 'none';
  hooks.draw.forEach(f => { try { f(g, W, H, now); } catch (e) { console.error(e); } });
  g.globalAlpha = 1;
  perf.renderMs += (performance.now() - t0 - perf.renderMs) * 0.1;
}
/* Beat clock (the maker 2026-11-11: no metronome, no internal BPM clock, no auto-beat).
   Beats come only from kicks heard on the audio input (your decks). The one exception is a MIDI clock that is
   really arriving right now (link.js stamps beatClock.extAt on every MIDI tick or OSC beat/phase message); the moment it stops, so do the beats. */
const beatClock = { phase: 0, count: 0, pulse: 0, last: performance.now(), extAt: 0 };
function stepBeat(now) {
  const dt = Math.min(0.1, (now - beatClock.last) / 1000); beatClock.last = now;
  const a = VJ.audio;
  // OSC beats can be one message per beat (Beat Link Trigger), so its 'still arriving' window is 2.5 beats, not 500 ms
  const extSrc = S.sync && S.sync.source, extWin = extSrc === 'osc' ? Math.max(1000, 150000 / Math.max(40, S.bpm)) : 500;
  const ext = (extSrc === 'midi' || extSrc === 'osc') && beatClock.extAt && now - beatClock.extAt < extWin;
  if (!ext) {
    // beats come only from the kicks heard on the audio input (your decks)
    if (a.kick && F('audio')) { beatClock.count++; beatClock.lastKickT = now; fireBeat(); }
    const since = now - (beatClock.lastKickT || -1e9);
    beatClock.phase = Math.min(0.999, Math.max(0, since / (60000 / Math.max(40, S.bpm))));
    beatClock.pulse = beatClock.lastKickT ? Math.exp(-beatClock.phase * 4) : 0;
    return;
  }
  beatClock.phase += dt * S.bpm / 60;
  if (a.kick && F('audio') && S.audioIn.autoBpm) { const e = beatClock.phase < 0.5 ? beatClock.phase : beatClock.phase - 1; beatClock.phase -= e * 0.4; }
  if (beatClock.phase >= 1) {
    // OSC that sends one message per beat (Beat Link Trigger, taps): wait for that message rather than guess the beat;
    // a lost packet still gets its beat 1.3 beats after the last one
    if (beatClock.hold && !beatClock.onsetDue && extSrc === 'osc' && now - beatClock.extAt < 1.3 * 60000 / Math.max(40, S.bpm)) beatClock.phase = 0.9999;
    else { beatClock.phase = Math.min(0.5, beatClock.phase - 1); beatClock.onsetDue = false; beatClock.count++; fireBeat(); }
  }
  if (beatClock.phase < 0) beatClock.phase += 1;
  beatClock.pulse = Math.exp(-beatClock.phase * 4);
}
function fireBeat() {
  const b = $('#beat'); b.classList.add('on'); setTimeout(() => b.classList.remove('on'), 90);
  hooks.beat.forEach(f => { try { f(beatClock.count); } catch (e) { console.error(e); } });
  if (F('autopilot') && S.auto.beats > 0 && beatClock.count % S.auto.beats === 0) autoStep();
}
function autoStep() {
  S.layers.forEach((L, l) => {
    if (L.bypass) return;
    const idx = L.clips.map((c, i) => c ? i : -1).filter(i => i >= 0 && i !== L.active);
    if (idx.length && (L.active >= 0 || idx.length > 1)) trigger(l, idx[Math.floor(Math.random() * idx.length)]);
  });
}
function blit(target, ctx2) { ctx2.drawImage(comp, 0, 0, target.width, target.height); }

let frames = 0, lastFps = performance.now(), lastDraw = 0, nextDraw = 0, goodSecs = 0, tick = 0;
const barEls = new Map();
function updateBars() {
  barEls.forEach(b => { b.style.width = '0'; });
  S.layers.forEach((L, l) => L.lives.forEach(e => {
    if (e.deck !== S.deck) return; const b = barEls.get(l + ':' + e.c); const m = mediaCache.get(e.clip.id);
    if (b && m instanceof HTMLVideoElement && m.duration) b.style.width = (m.currentTime / m.duration * 100) + '%';
  }));
}
function loop(now) {
  const cap = S.perf.fpsCap;
  if (cap) { const iv = 1000 / cap; if (now < nextDraw - 4) { requestAnimationFrame(loop); return; } nextDraw = Math.max(nextDraw + iv, now - iv); } // keeps an average of exactly `cap` fps whatever the screen's refresh rate
  lastDraw = now;
  const t0 = performance.now();
  hooks.frame.forEach(f => { try { f(now); } catch (e) { console.error(e); } });
  stepBeat(now);
  sweepFades(now);
  renderComp(now);
  blit(prev, pctx);
  if (outWin && !outWin.closed) {
    try {
      const oc = outWin.document.getElementById('c');
      if (oc) { if (oc.width !== comp.width || oc.height !== comp.height) { oc.width = comp.width; oc.height = comp.height; } oc.getContext('2d').drawImage(comp, 0, 0); }
    } catch (e) { /* output window not ready yet */ }
  } else if (outWin) { outWin = null; $('#btnOutput').textContent = 'Open output window'; }
  if ((++tick & 3) === 0) updateBars();
  if ((tick & 15) === 0) enforceVideoCap();
  drawHover(now);
  const dt = performance.now() - t0; perf.frameMs += (dt - perf.frameMs) * 0.1; if (dt > 25) perf.slow++;
  frames++;
  if (now - lastFps >= 1000) {
    perf.fps = frames; $('#fps').textContent = frames; frames = 0; lastFps = now;
    if (S.perf.auto && !(VJ.record && VJ.record.isRecording && VJ.record.isRecording())) { // auto-quality (never while recording: the file must keep one picture size): lower the render size when the frame rate drops, raise it back when there's headroom
      const target = cap || 60;
      if (perf.fps < target * 0.85 && S.perf.scale > 0.5) { S.perf.scale = Math.max(0.5, +(S.perf.scale - 0.1).toFixed(2)); setRes(); goodSecs = 0; }
      else if (perf.fps >= target * 0.98 && S.perf.scale < 1 && ++goodSecs >= 6) { S.perf.scale = Math.min(1, +(S.perf.scale + 0.05).toFixed(2)); setRes(); goodSecs = 0; }
    }
  }
  requestAnimationFrame(loop);
}
/* Tile previews: hover a clip to watch it in its own tile and in the Preview monitor without sending it to the output. */
const hover = { clip: null, slot: null, media: null };
const hoverCache = new Map(); // clip id -> <video>, at most 3 kept
function isLiveClip(clip) { return S.layers.some(L => L.lives.some(x => x.clip.id === clip.id)) || freeLives.some(x => x.clip.id === clip.id); }
function previewMedia(clip) {
  if (heavyUrls.has(clip.url)) return null;
  if (clip.kind === 'image' || SOURCES[clip.kind]) return mediaFor(clip);
  if (isLiveClip(clip)) return mediaFor(clip);
  if (S.layers.reduce((n, L) => n + L.lives.length, 0) >= Math.min(3, maxVideos())) return null; // enough videos are already decoding: don't add another (the preview is a decoder too)
  let v = hoverCache.get(clip.id);
  if (!v) {
    v = document.createElement('video'); v.muted = true; v.loop = true; v.playsInline = true; v.preload = 'auto'; v.src = clip.url; hoverCache.set(clip.id, v);
    while (hoverCache.size > 1) { const k = hoverCache.keys().next().value; const o = hoverCache.get(k); o.pause(); o.removeAttribute('src'); o.load(); hoverCache.delete(k); }
  }
  return v;
}
function hoverStart(slot, clip) {
  hover.clip = clip; hover.slot = slot; hover.media = previewMedia(clip);
  if (hover.media instanceof HTMLVideoElement && hover.media.paused) hover.media.play().catch(() => {});
  const sp = SOURCES[clip.kind]; if (sp && sp.start && !isLiveClip(clip)) { try { sp.start(clip, hover.media); } catch (e) {} }
  const cl = $('#cuelabel'); if (cl) cl.textContent = '· ' + clip.name;
}
function hoverEnd(clip) {
  if (hover.clip !== clip) return;
  const sp = SOURCES[clip.kind];
  if (hover.media instanceof HTMLVideoElement && !isLiveClip(clip)) hover.media.pause();
  if (sp && sp.stop && !isLiveClip(clip)) { try { sp.stop(clip, hover.media); } catch (e) {} }
  const cv = hover.slot && hover.slot.querySelector('canvas'); if (cv) { const g = cv.getContext('2d'); g.clearRect(0, 0, cv.width, cv.height); g.drawImage(thumbFor(clip), 0, 0); }
  hover.clip = hover.slot = hover.media = null;
  const cl = $('#cuelabel'); if (cl) cl.textContent = '';
}
const cueCv = () => $('#cue');
function drawHover(now) {
  const clip = hover.clip || (S.sel.type === 'clip' ? (S.layers[S.sel.l] && S.layers[S.sel.l].clips[S.sel.c]) : null);
  const cue = cueCv(); if (!clip || !cue) { if (cue && !clip && cue._dirty) { cue.getContext('2d').clearRect(0, 0, cue.width, cue.height); cue._dirty = false; } return; }
  const m = hover.clip ? hover.media : previewMedia(clip);
  if (!hover.clip && m instanceof HTMLVideoElement && m.paused && !document.hidden) m.play().catch(() => {});
  const sp = SOURCES[clip.kind]; if (sp && sp.tick && !isLiveClip(clip)) sp.tick(clip, m, now);
  if (!m || !ready(m)) return;
  const cg = cue.getContext('2d'); cg.fillStyle = '#000'; cg.fillRect(0, 0, cue.width, cue.height); drawFit(cg, m, cue.width, cue.height, 'contain', cropOf(clip)); cue._dirty = true;
  if (hover.clip && hover.slot) { const cv = hover.slot.querySelector('canvas'); if (cv) { const g = cv.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, cv.width, cv.height); drawFit(g, m, cv.width, cv.height, 'contain', cropOf(clip)); } }
}
function releaseIdleMedia(all) {
  let n = 0; const now = performance.now();
  mediaCache.forEach((m, id) => {
    if (!(m instanceof HTMLVideoElement)) return;
    const live = S.layers.some(L => L.lives.some(x => x.clip.id === id)) || freeLives.some(x => x.clip.id === id);
    if (live) return;
    if (all || now - (lastUsed.get(id) || 0) > 60000) { m.pause(); m.removeAttribute('src'); m.load(); mediaCache.delete(id); n++; }
  });
  hoverCache.forEach((v, k) => { if (!hover.clip || hover.clip.id !== k) { v.pause(); v.removeAttribute('src'); v.load(); hoverCache.delete(k); } });
  return n;
}
setInterval(() => { if (mediaCache.size > 8) releaseIdleMedia(false); }, 30000);

/* ---- How many videos may decode at once. Each 1080p video uses its own GPU decoder; too many at once can crash the GPU.
   Visible clips that were picked most recently play; hidden ones (layer off, opacity 0, group off, solo elsewhere, blackout)
   and the oldest ones beyond the limit pause on their last frame and carry on as soon as there is room again. */
// capDrop: lowered after repeated GPU crashes, for this session only (never saved into the project)
let capDrop = 0;
// A clip that stays hidden / over the limit for UNLOAD_MS also lets go of its decoder (unloaded); it reloads where it was when it is shown again.
const UNLOAD_MS = 12000;
const maxSetting = () => Math.max(1, (S.perf && S.perf.maxVideos) || 3);
const maxVideos = () => Math.max(Math.min(2, maxSetting()), maxSetting() - capDrop);
function setMaxVideos(n) { S.perf.maxVideos = Math.max(1, +n || 3); S.perf.maxVideosSet = true; capDrop = 0; changed(); enforceVideoCap(); }
let cappedCount = 0;
function enforceVideoCap() {
  const cap = maxVideos(), solo = S.layers.some(L => L.solo), vids = [];
  S.layers.forEach(L => L.lives.forEach(e => {
    const m = mediaCache.get(e.clip.id); if (!(m instanceof HTMLVideoElement) || !m._vjPlain) return;
    if (m.paused && !m._vjCapped) return; // paused by you (transport, reverse): leave it alone
    const gr = L.group ? S.groups.find(x => x.id === L.group) : null;
    const op = L.opacity * S.master * (gr ? gr.opacity : 1) * (e.clip.lop == null ? 1 : e.clip.lop);
    const hidden = blackout || L.bypass || (solo && !L.solo) || e.clip.loff || (gr && !gr.on) || op <= 0.001;
    vids.push({ e, m, hidden });
  }));
  vids.sort((a, b) => (a.hidden - b.hidden) || (b.e.seq - a.e.seq));
  let n = 0, capped = 0;
  vids.forEach(v => {
    if (!v.hidden && n < cap) {
      n++;
      if (v.m._vjUnloaded) { freshVideo(v.e.clip, v.m._vjSavedT || 0, false); return; } // was unloaded: build it again where it stopped
      if (v.m._vjCapped) { v.m._vjCapped = false; v.m._vjCappedAt = 0; v.m.play().catch(() => {}); } unstick(v.e.clip, v.m);
    } else {
      capped++; const t = performance.now();
      if (!v.m.paused) { v.m.pause(); v.m._vjCapped = true; v.m._vjCappedAt = t; }
      else if (v.m._vjCapped && !v.m._vjCappedAt) v.m._vjCappedAt = t;
      // hidden for a while: free its decoder completely (a paused video still holds one)
      if (v.m._vjCapped && !v.m._vjUnloaded && S.perf.unloadHidden !== false && t - v.m._vjCappedAt > UNLOAD_MS) {
        v.m._vjSavedT = v.m.currentTime || 0; v.m._vjUnloaded = true; v.m.removeAttribute('src'); v.m.load();
      }
    }
  });
  cappedCount = capped;
}

// Stall watchdog: with many videos at once a decoder can stall (it says 'playing' but the picture stops).
// After 2 s without moving it gets a tiny seek to wake it up; after 3 tries in a row the video is rebuilt.
function unstick(clip, m) {
  const now = performance.now();
  if (m.paused || m.seeking || m.ended || !m.duration || m.currentTime !== m._vjLastT) {
    if (m._vjNudgeT != null && Math.abs(m.currentTime - m._vjNudgeT) > 0.3) { m._vjNudges = 0; m._vjNudgeT = null; } // it really moves again
    m._vjLastT = m.currentTime; m._vjMovedAt = now; return;
  }
  if (now - (m._vjMovedAt || now) < 2000) return;
  m._vjMovedAt = now;
  if ((m._vjNudges = (m._vjNudges || 0) + 1) > 3) { m._vjNudges = 0; m._vjNudgeT = null; reloadVideo(clip); return; }
  try { const t = m.currentTime + 0.04 < m.duration ? m.currentTime + 0.04 : 0; m._vjNudgeT = t; m.currentTime = t; } catch (e) {}
  m.play().catch(() => {});
}

/* ---- GPU loss recovery. If the GPU process crashes, Chromium restarts it, but every <video> is left broken.
   We notice (message from main.js, or a canvas losing its context), wait a moment, then rebuild the videos where they were. */
let gpuLostAt = -1e9, gpuLosses = [], gpuTimer = 0;
const gpuRecent = () => performance.now() - gpuLostAt < 20000;
function noteGpuLost(why) {
  const now = performance.now();
  if (now - gpuLostAt > 3000) {
    gpuLosses = gpuLosses.filter(t => now - t < 120000); gpuLosses.push(now);
    // two crashes within two minutes: the GPU is overloaded, so decode one video fewer from now on
    if (gpuLosses.length >= 2 && maxVideos() > 2) { capDrop++; console.warn('GPU crashed again: now playing at most ' + maxVideos() + ' videos at once (until restart)'); }
    console.warn('GPU lost (' + why + '): rebuilding videos');
  }
  gpuLostAt = now;
  clearTimeout(gpuTimer); gpuTimer = setTimeout(rebuildVideos, 1500);
}
function freshVideo(clip, t, wasPaused) {
  const m = mediaCache.get(clip.id);
  if (m) { m.pause(); m.removeAttribute('src'); m.load(); mediaCache.delete(clip.id); }
  if (!isLiveClip(clip)) return;
  startMedia(clip, false); const v = mediaCache.get(clip.id); if (!(v instanceof HTMLVideoElement)) return;
  if (t > 0) v.addEventListener('loadedmetadata', () => { try { v.currentTime = v.duration ? t % v.duration : t; } catch (e) {} }, { once: true });
  if (wasPaused) v.pause();
}
function reloadVideo(clip) {
  allClips().filter(c => clipKey(c) === clipKey(clip)).forEach(c => { const m = mediaCache.get(c.id); freshVideo(c, m ? m.currentTime || 0 : 0, m ? m.paused && !m._vjCapped : false); });
}
function rebuildVideos() {
  const clips = new Map(); allClips().forEach(c => clips.set(c.id, c));
  [...mediaCache.entries()].forEach(([id, m]) => {
    if (!(m instanceof HTMLVideoElement) || !m._vjPlain) return; const c = clips.get(id);
    if (c) freshVideo(c, m.currentTime || 0, m.paused && !m._vjCapped); else { m.pause(); m.removeAttribute('src'); m.load(); mediaCache.delete(id); }
  });
  hoverCache.forEach(v => { v.pause(); v.removeAttribute('src'); v.load(); }); hoverCache.clear();
  if (hover.clip) hover.media = previewMedia(hover.clip);
  // clips that were marked failed while the GPU was down get another go
  [...failed.values()].forEach(f => { if (Math.abs(gpuLostAt - (f.at || -1e9)) < 30000) retryClip(f.clip); });
}
['#prev', '#cue'].forEach(q => { const c = $(q); if (c) c.addEventListener('contextlost', () => noteGpuLost('preview canvas')); }); // 2D canvases restore themselves: no preventDefault
comp.addEventListener('contextlost', () => noteGpuLost('mix canvas'));
if (window.vjapi && window.vjapi.onGpuLost) window.vjapi.onGpuLost((reason, code) => noteGpuLost('GPU process ' + reason + ' ' + code));

/* ============================== grid UI ============================== */
const grid = $('#grid');
function buildDeckBar() {
  const bar = $('#deckbar'); if (!bar) return; bar.innerHTML = '';
  S.decks.forEach((d, i) => {
    const b = el('button', 'deck' + (i === S.deck ? ' on' : ''), d.name); b.title = 'Click to open · double-click to rename · right-click for more';
    b.onclick = () => switchDeck(i);
    b.ondblclick = () => { const v = prompt('Deck name', d.name); if (v) { d.name = v; changed(); buildDeckBar(); } };
    b.oncontextmenu = (e) => { e.preventDefault(); ctxMenu(e.clientX, e.clientY, [['Rename', () => b.ondblclick()], ['Duplicate deck', () => duplicateDeck(i)], ['Delete deck', () => deleteDeck(i)]]); };
    bar.appendChild(b);
  });
  const add = el('button', 'deck add', '+ Deck'); add.onclick = addDeck; bar.appendChild(add);
}
function switchDeck(d) {
  if (d === S.deck || d < 0 || d >= S.decks.length) return;
  S.deck = d; S.layers.forEach(L => { L.clips = L.decks[d]; }); S.sel = { type: 'comp' };
  changed(); buildDeckBar(); buildGrid(); renderTab(); emit('deck', d); emit('state');
}
function addDeck() { S.decks.push({ name: 'Deck ' + (S.decks.length + 1) }); S.layers.forEach(L => L.decks.push(Array(S.cols).fill(null))); switchDeck(S.decks.length - 1); }
function duplicateDeck(i) {
  S.decks.splice(i + 1, 0, { name: S.decks[i].name + ' copy' });
  S.layers.forEach(L => { L.decks.splice(i + 1, 0, L.decks[i].map(c => c ? copyClip(c) : null)); L.lives.forEach(e => { if (e.deck > i) e.deck++; }); });
  switchDeck(i + 1); buildDeckBar();
}
function deleteDeck(i) {
  if (S.decks.length < 2) { alert('A composition needs at least one deck.'); return; }
  if (!confirm('Delete deck "' + S.decks[i].name + '" and its clips?')) return;
  S.layers.forEach((L) => { L.lives = L.lives.filter(e => { if (e.deck === i) { haltMedia(e.clip); return false; } if (e.deck > i) e.deck--; return true; }); syncPrimary(L); L.decks.splice(i, 1); });
  S.decks.splice(i, 1); S.deck = Math.min(S.deck, S.decks.length - 1); S.layers.forEach(L => { L.clips = L.decks[S.deck]; });
  S.sel = { type: 'comp' }; changed(); buildDeckBar(); buildGrid(); renderTab(); emit('deck', S.deck);
}
function buildGrid() {
  barEls.clear(); grid.innerHTML = '';
  grid.style.setProperty('--sw', (S.thumb || 112) + 'px'); grid.style.gridTemplateColumns = `168px repeat(${S.cols}, var(--sw))`;
  grid.appendChild(el('div', 'corner'));
  for (let c = 0; c < S.cols; c++) {
    const h = el('div', 'colhead'); h.dataset.col = c;
    const b = el('button', null, '▶'); b.title = 'Trigger whole column'; b.onclick = () => triggerColumn(c);
    h.append(b, el('span', null, 'Col ' + (c + 1)));
    grid.appendChild(h);
  }
  S.layers.forEach((L, l) => {
    const lh = el('div', 'lhead' + (S.sel.type === 'layer' && S.sel.l === l ? ' sel' : '') + (L.bypass ? ' off' : ''));
    lh.dataset.l = l;
    const l1 = el('div', 'l1');
    const grip = el('span', 'grip', '\u2807'); grip.draggable = true; grip.title = 'Drag to reorder layers';
    grip.ondragstart = (e) => { e.dataTransfer.setData('text/vj-layer', String(l)); e.dataTransfer.effectAllowed = 'move'; };
    lh.ondragover = (e) => { if (e.dataTransfer.types.includes('text/vj-layer')) { e.preventDefault(); lh.classList.add('over'); } };
    lh.ondragleave = () => lh.classList.remove('over');
    lh.ondrop = (e) => { const f = e.dataTransfer.getData('text/vj-layer'); if (f === '') return; e.preventDefault(); lh.classList.remove('over'); moveLayer(+f, l); };
    const gr = L.group && S.groups.find(x => x.id === L.group); if (gr) lh.style.borderLeft = '4px solid ' + GROUP_COLORS[S.groups.indexOf(gr) % GROUP_COLORS.length];
    const nm = el('div', 'name', L.name); nm.title = 'Click to select layer · double-click to rename';
    nm.onclick = () => select({ type: 'layer', l });
    nm.ondblclick = () => { const v = prompt('Layer name', L.name); if (v) { L.name = v; changed(); buildGrid(); renderTab(); } };
    const bp = el('button', 'mini pwr' + (L.bypass ? '' : ' live'), '\u23fb'); bp.title = 'Layer on / off'; bp.dataset.tkey = 'layerpower:' + l;
    bp.onclick = () => { L.bypass = !L.bypass; bp.classList.toggle('live', !L.bypass); lh.classList.toggle('off', L.bypass); changed(); emit('state'); };
    const so = el('button', 'mini' + (L.solo ? ' on' : ''), 'S'); so.title = 'Solo layer';
    so.onclick = () => { L.solo = !L.solo; so.classList.toggle('on', L.solo); changed(); };
    const x = el('button', 'mini', '■'); x.title = 'Stop this layer'; x.onclick = () => stopLayer(l);
    l1.append(grip, nm, bp, so, x);
    const op = el('input'); op.type = 'range'; op.min = 0; op.max = 1; op.step = 0.01; op.value = L.opacity;
    op.oninput = () => { L.opacity = +op.value; changed(); if (tab === 'layer' && !quietChange) renderTab(); };
    op.dataset.pkey = 'layerop:' + l; PARAMS.set('layerop:' + l, { label: L.name + ' opacity', min: 0, max: 1, step: 0.01, el: op, apply: (val) => { op.value = val; op.oninput(); } });
    op.title = 'Layer opacity';
    lh.append(l1, op);
    grid.appendChild(lh);
    for (let c = 0; c < S.cols; c++) grid.appendChild(buildSlot(l, c));
  });
  { // row tools under the last row
    const foot = el('div', 'rowtools'); foot.style.gridColumn = '1 / -1';
    const b = (t, tip, fn, cls) => { const x = el('button', cls || null, t); x.title = tip; x.onclick = fn; foot.appendChild(x); return x; };
    b('+ Row', 'Add one more row at the bottom', () => addRows(1), 'accent');
    b('+ 4 rows', 'Add four rows', () => addRows(4));
    b('\u2212 Last row', 'Remove the bottom row', removeLastRow);
    b('Match Launchpad (8 \u00d7 8)', 'Make the grid 8 rows by 8 columns, like a Launchpad Mini', matchLaunchpad);
    foot.appendChild(el('span', 'rowinfo', S.layers.length + ' rows \u00b7 ' + S.cols + ' columns' + (S.layers.length > 8 || S.cols > 8 ? ' \u00b7 the Launchpad shows 8 \u00d7 8 at a time; use its arrows to scroll' : '')));
    grid.appendChild(foot);
  }
  refreshLive();
}
function buildSlot(l, c) {
  const L = S.layers[l]; const clip = L.clips[c];
  let s;
  if (clip) {
    s = thumbNode(clip, 'slot full'); s.dataset.clip = clip.id;
    const bar = el('div', 'bar'); barEls.set(l + ':' + c, bar); s.append(el('div', 'nm', clip.name), bar);
    s.draggable = true;
    s.ondragstart = (e) => { e.dataTransfer.setData('text/vj-clip', l + ',' + c); e.dataTransfer.effectAllowed = 'move'; };
    // click = turn this clip on or off; every tile that is on stacks in the order it was picked (see the Layers panel)
    s.onclick = () => {
      if (failed.has(clipKey(clip))) { retryClip(clip); return; }
      toggleClip(l, c);
      select({ type: 'clip', l, c });
    };
    s.onmouseenter = () => hoverStart(s, clip); s.onmouseleave = () => hoverEnd(clip);
    s.oncontextmenu = (e) => { e.preventDefault(); ctxMenu(e.clientX, e.clientY, [['Restart', () => { if (VJ.isLive(l, c)) startMedia(clip, true); }], ['Stop this clip', () => stopClip(l, c)], ['Stop layer', () => stopLayer(l)], ['Remove clip', () => removeClip(l, c)]]); };
  } else {
    s = el('div', 'slot'); s.append(el('div', 'plus', '+'));
    s.title = 'Drop a video/image here, or click to browse';
    s.onclick = () => browse((files) => placeFiles(files, l, c));
  }
  s.dataset.l = l; s.dataset.c = c; s.appendChild(el('span', 'ix', (l + 1) + '.' + (c + 1))); // row.column, shown by visuals.css
  if (clip && failed.has(clipKey(clip))) s.classList.add('failed');
  s.ondragover = (e) => { e.preventDefault(); s.classList.add('over'); };
  s.ondragleave = () => s.classList.remove('over');
  s.ondrop = (e) => { e.preventDefault(); s.classList.remove('over'); onDrop(e, l, c); };
  return s;
}
function refreshLive() {
  document.querySelectorAll('.slot').forEach(s => {
    const l = +s.dataset.l, c = +s.dataset.c;
    s.classList.toggle('live', liveIdx(S.layers[l], c, S.deck) >= 0);
    s.classList.toggle('sel', S.sel.type === 'clip' && S.sel.l === l && S.sel.c === c);
  });
  document.querySelectorAll('.colhead').forEach(h => {
    const c = +h.dataset.col; h.classList.toggle('lit', S.layers.some(L => liveIdx(L, c, S.deck) >= 0));
  });
  emit('state');
}
function removeClip(l, c) { stopIfActive(l, c); S.layers[l].clips[c] = null; if (S.sel.type === 'clip' && S.sel.l === l && S.sel.c === c) S.sel = { type: 'comp' }; changed(); buildGrid(); renderTab(); }
function stopIfActive(l, c) { const L = S.layers[l]; const i = liveIdx(L, c, S.deck); if (i >= 0) { haltMedia(L.lives[i].clip); L.lives.splice(i, 1); syncPrimary(L); } }

function onDrop(e, l, c) {
  const mv = e.dataTransfer.getData('text/vj-clip');
  const lib = e.dataTransfer.getData('text/vj-lib');
  if (mv) {
    const [fl, fc] = mv.split(',').map(Number); if (fl === l && fc === c) return;
    const a = S.layers[fl], b = S.layers[l];
    stopIfActive(fl, fc); stopIfActive(l, c);
    const tmp = b.clips[c]; b.clips[c] = a.clips[fc]; a.clips[fc] = tmp;
    changed(); buildGrid(); return;
  }
  if (lib) { const clip = S.library.find(x => x.id === lib); if (clip) { S.layers[l].clips[c] = copyClip(clip); changed(); buildGrid(); } return;
  }
  const files = [...e.dataTransfer.files].filter(f => /^(video|image)\//.test(f.type));
  if (files.length) placeFiles(files, l, c);
}
function placeFiles(files, l, c) {
  files = [...files].filter(f => /^(video|image)\//.test(f.type));
  let cc = c;
  files.forEach(f => {
    while (cc >= S.cols) addColumn(true);
    const clip = makeClip(f);
    S.library.push(clip);
    S.layers[l].clips[cc] = copyClip(clip);
    cc++;
  });
  changed(); buildGrid(); renderTab();
}
function addColumn(silent) { S.cols++; S.layers.forEach(L => L.decks.forEach(d => d.push(null))); if (!silent) { changed(); buildGrid(); } }
function moveLayer(from, to) {
  if (from === to || from < 0 || to < 0 || from >= S.layers.length || to >= S.layers.length) return;
  const [L] = S.layers.splice(from, 1); S.layers.splice(to, 0, L); S.sel = { type: 'comp' }; changed(); buildGrid(); renderTab(); emit('state');
}
function addRows(n = 1) {
  for (let i = 0; i < n; i++) { const nl = newLayer(S.layers.length + 1, S.cols, S.decks.length); nl.clips = nl.decks[S.deck]; S.layers.push(nl); } // new rows go at the bottom, like the pads
  changed(); buildGrid(); emit('state'); renderTab();
}
function removeLastRow() {
  if (S.layers.length <= 1) return;
  const L = S.layers[S.layers.length - 1];
  if (L.decks.some(d => d.some(c => c)) && !confirm('The last row has clips in it. Remove the row and those clips from the grid? (Your original files are not touched.)')) return;
  stopLayer(S.layers.length - 1, false); S.layers.pop();
  if (S.sel && S.sel.l != null && S.sel.l >= S.layers.length) S.sel = { type: 'comp' };
  changed(); buildGrid(); emit('state'); renderTab();
}
function matchLaunchpad() { // a Launchpad Mini is 8 pads across and 8 down
  while (S.layers.length < 8) { const nl = newLayer(S.layers.length + 1, S.cols, S.decks.length); nl.clips = nl.decks[S.deck]; S.layers.push(nl); }
  while (S.cols < 8) addColumn(true);
  while (S.layers.length > 8) { const L = S.layers[S.layers.length - 1]; if (L.lives.length || L.decks.some(d => d.some(c => c))) break; S.layers.pop(); }
  if (S.sel && S.sel.l != null && S.sel.l >= S.layers.length) S.sel = { type: 'comp' };
  changed(); buildGrid(); emit('state'); renderTab();
}
function addLayer() { { const nl = newLayer(S.layers.length + 1, S.cols, S.decks.length); nl.clips = nl.decks[S.deck]; S.layers.unshift(nl); } if (S.sel.type !== 'comp') S.sel = { ...S.sel, l: (S.sel.l ?? 0) + 1 }; changed(); buildGrid(); }

function browse(cb) {
  const p = $('#filepick'); p.value = '';
  p.onchange = () => { if (p.files.length) cb([...p.files]); };
  p.click();
}
function ctxMenu(x, y, items) {
  const m = $('#ctx'); m.innerHTML = '';
  items.forEach(([t, fn]) => { const b = el('button', null, t); b.onclick = () => { m.hidden = true; fn(); }; m.appendChild(b); });
  m.style.left = x + 'px'; m.style.top = y + 'px'; m.hidden = false;
}
addEventListener('click', () => { $('#ctx').hidden = true; });
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => e.preventDefault());

/* ============================== bottom panel ============================== */
function select(sel) {
  S.sel = sel;
  if (sel.type === 'clip') tab = 'clip'; else if (sel.type === 'layer') tab = 'layer';
  buildGridHeadersOnly(); refreshLive(); renderTabs(); renderTab();
}
function buildGridHeadersOnly() { document.querySelectorAll('.lhead').forEach(h => h.classList.toggle('sel', S.sel.type === 'layer' && S.sel.l === +h.dataset.l)); }
function renderTabs() {
  const t = $('#tabs'); t.innerHTML = '';
  const extra = [...TABS.values()], pair = (x) => [x.id, x.label];
  BASE_TABS.slice(0, 1).concat(extra.filter(x => x.front).map(pair), BASE_TABS.slice(1), extra.filter(x => !x.front).map(pair)).forEach(([id, label]) => { const b = el('button', id === tab ? 'on' : null, label); b.dataset.tab = id; t.appendChild(b); });
}
$('#tabs').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; tab = b.dataset.tab; renderTabs(); renderTab(); };

function slider(parent, label, min, max, step, get, set, fmt = v => v, key) {
  const r = el('div', 'ctlrow'); const inp = el('input'); inp.type = 'range'; inp.min = min; inp.max = max; inp.step = step; inp.value = get();
  const v = el('div', 'v', fmt(get()));
  inp.oninput = () => { set(+inp.value); v.textContent = fmt(+inp.value); changed(); };
  const pk = key || (paramCtx + '|' + label); inp.dataset.pkey = pk; PARAMS.set(pk, { label, min: +min, max: +max, step: +step, el: inp, apply: (val) => { inp.value = val; inp.oninput(); } });
  r.append(el('label', null, label), inp, v); parent.appendChild(r); return inp;
}
function select_(parent, label, opts, get, set) {
  const r = el('div', 'ctlrow sel'); const s = el('select');
  opts.forEach(([t, v]) => { const o = el('option', null, t); o.value = v; s.appendChild(o); });
  s.value = get(); s.onchange = () => { set(s.value); changed(); };
  r.append(el('label', null, label), s); parent.appendChild(r);
}
function check(parent, label, get, set) {
  const r = el('div', 'ctlrow sel'); const c = el('input'); c.type = 'checkbox'; c.checked = get();
  c.onchange = () => { set(c.checked); changed(); }; c.style.justifySelf = 'start';
  r.append(el('label', null, label), c); parent.appendChild(r);
}
function fxSliders(parent, fx) {
  slider(parent, 'Brightness', 0, 300, 1, () => fx.brightness, v => fx.brightness = v, v => v + '%');
  slider(parent, 'Contrast', 0, 300, 1, () => fx.contrast, v => fx.contrast = v, v => v + '%');
  slider(parent, 'Saturation', 0, 400, 1, () => fx.saturate, v => fx.saturate = v, v => v + '%');
  slider(parent, 'Hue shift', 0, 360, 1, () => fx.hue, v => fx.hue = v, v => v + '°');
  slider(parent, 'Blur', 0, 30, 0.5, () => fx.blur, v => fx.blur = v, v => v + 'px');
  slider(parent, 'Invert', 0, 100, 1, () => fx.invert, v => fx.invert = v, v => v + '%');
}
function renderTab() {
  const body = $('#tabbody'); body.innerHTML = '';
  paramCtx = tab + ':' + (S.sel.l ?? '') + ':' + (S.sel.c ?? '');
  if (TABS.has(tab)) { TABS.get(tab).render(body); return; }
  if (tab === 'feat') { renderFeatures(body); return; }
  if (tab === 'lib') {
    const g = el('div', 'libgrid');
    const add = el('div', 'libitem add', '+ Add files'); add.onclick = () => browse(files => { files.filter(f => /^(video|image)\//.test(f.type)).forEach(f => S.library.push(makeClip(f))); changed(); renderTab(); });
    g.appendChild(add);
    const dupKey = (c) => c.kind + '|' + (c.src || c.url || c.name) + '|' + (c.text || c.scene || '');
    const dups = S.library.length - new Set(S.library.map(dupKey)).size;
    if (dups > 0) { const tidy = el('div', 'libitem add', 'Tidy ' + dups + ' duplicate' + (dups > 1 ? 's' : '')); tidy.title = 'Removes repeated copies from this list (clips already on the grid are not touched)'; tidy.onclick = () => { const seen = new Set(); S.library = S.library.filter(c => { const k = dupKey(c); if (seen.has(k)) return false; seen.add(k); return true; }); changed(); renderTab(); }; g.appendChild(tidy); }
    const rows = new Map();   // source types that ask for a row of their own (st.group) go in a labelled row above the list
    VJ.sourceTypes.forEach(st => {
      const b = el('div', 'libitem add' + (st.kind ? ' tog' : ''), (st.kind ? '' : '+ ') + ((st.group && st.short) || st.label));
      // st.kind = one tile for this source that works like a grid tile: click = on, click again = off (never a second copy)
      const findKind = () => { for (let l = 0; l < S.layers.length; l++) { const c = S.layers[l].clips.findIndex(x => x && x.kind === st.kind); if (c >= 0) return { l, c }; } return null; };
      if (st.kind) { b.dataset.kind = st.kind; b.title = 'Click to switch on, click again to switch off'; const f = findKind(); b.classList.toggle('on', !!f && liveIdx(S.layers[f.l], f.c, S.deck) >= 0); }
      b.onclick = async () => { if (st.kind) { const f = findKind(); if (f) { toggleClip(f.l, f.c); S.sel = { type: 'clip', l: f.l, c: f.c }; refreshLive(); emit('state'); renderTab(); return; } const made = await st.create(); if (made) { made.id = made.id || ('c' + (uid++) + '_' + Date.now().toString(36)); placeAndPlay(made); } return; }
        const clip = await st.create(); if (clip) { clip.id = clip.id || ('c' + (uid++) + '_' + Date.now().toString(36)); S.library.push(clip); changed(); renderTab(); placeAndPlay(clip); } };
      if (st.group) { if (!rows.has(st.group)) rows.set(st.group, { hint: st.groupHint || '', items: [] }); rows.get(st.group).items.push(b); } else g.appendChild(b);
    });
    rows.forEach((r, name) => { const box = el('div', 'librow'); const head = el('div', 'librow-h'); head.append(el('b', null, name), el('span', null, r.hint)); const line = el('div', 'libgrid'); r.items.forEach(b => line.appendChild(b)); box.append(head, line); body.appendChild(box); });
    S.library.forEach(clip => {
      const it = thumbNode(clip, 'libitem'); it.append(el('div', 'nm', clip.name)); it.draggable = true;
      it.ondragstart = (e) => { e.dataTransfer.setData('text/vj-lib', clip.id); e.dataTransfer.effectAllowed = 'copy'; };
      it.title = 'Click to put this on the grid and switch it on (or drag it to a slot)'; it.onclick = () => placeAndPlay(clip);
      it.oncontextmenu = (e) => { e.preventDefault(); ctxMenu(e.clientX, e.clientY, [['Remove from library', () => { S.library = S.library.filter(x => x !== clip); changed(); renderTab(); }]]); };
      g.appendChild(it);
    });
    body.appendChild(g);
    if (!S.library.length) body.appendChild(el('div', 'empty', 'Drop videos or images onto any grid slot (or here with "+ Add files"), then drag them around the grid.'));
    return;
  }
  if (tab === 'clip') {
    if (S.sel.type !== 'clip') { body.appendChild(el('div', 'empty', 'Click a clip in the grid to edit it.')); return; }
    const clip = S.layers[S.sel.l]?.clips[S.sel.c]; if (!clip) { body.appendChild(el('div', 'empty', 'Empty slot.')); return; }
    body.appendChild(el('div', 'ptitle', clip.name));
    const wrap = el('div'); wrap.style.marginTop = '8px'; body.appendChild(wrap);
    check(wrap, 'Loop', () => clip.loop, v => { clip.loop = v; const m = mediaCache.get(clip.id); if (m instanceof HTMLVideoElement) m.loop = v; });
    slider(wrap, 'Speed', 0.1, 4, 0.05, () => clip.speed, v => clip.speed = v, v => v.toFixed(2) + '×');
    slider(wrap, 'Beat loop', 0, 32, 1, () => clip.beats || 0, v => clip.beats = v, v => v ? v + ' beats' : 'off');
    select_(wrap, 'Fit', [['Contain', 'contain'], ['Cover (fill)', 'cover'], ['Stretch', 'stretch']], () => clip.fit, v => clip.fit = v);
    return;
  }
  if (tab === 'layer') {
    const l = S.sel.type === 'layer' ? S.sel.l : (S.sel.type === 'clip' ? S.sel.l : 0); const L = S.layers[l];
    if (!L) return;
    body.appendChild(el('div', 'ptitle', L.name));
    const wrap = el('div'); wrap.style.marginTop = '8px'; body.appendChild(wrap);
    slider(wrap, 'Opacity', 0, 1, 0.01, () => L.opacity, v => { L.opacity = v; const ip = document.querySelector(`.lhead[data-l="${l}"] input[type=range]`); if (ip) ip.value = v; }, v => Math.round(v * 100) + '%');
    select_(wrap, 'Blend mode', BLENDS, () => L.blend, v => L.blend = v);
    select_(wrap, 'Group', [['None', '']].concat(S.groups.map(g => [g.name, g.id])), () => L.group || '', v => { L.group = v || null; buildGrid(); });
    wrap.appendChild(el('div', 'ptitle', 'Effects')).style.margin = '10px 0 6px';
    fxSliders(wrap, L.fx);
    wrap.appendChild(el('div', 'ptitle', 'Audio reaction')).style.margin = '10px 0 6px';
    L.react = L.react || { src: 'beat', opacity: 0, scale: 0 };
    select_(wrap, 'React to', [['Beat', 'beat'], ['Bass', 'bass'], ['Mids', 'mid'], ['Highs', 'high'], ['Level', 'level']], () => L.react.src, v => L.react.src = v);
    slider(wrap, 'Pulse opacity', 0, 1, 0.01, () => L.react.opacity, v => L.react.opacity = v, v => Math.round(v * 100) + '%');
    slider(wrap, 'Pulse size', 0, 1, 0.01, () => L.react.scale, v => L.react.scale = v, v => Math.round(v * 100) + '%');
    return;
  }
  if (tab === 'comp') {
    const wrap = el('div'); body.appendChild(wrap);
    select_(wrap, 'Output resolution', Object.keys(RES).map(k => [k, k]), () => S.res, v => { S.res = v; setRes(); });
    wrap.appendChild(el('div', 'ptitle', 'Layer groups')).style.margin = '4px 0 6px';
    S.groups.forEach((gr, gi) => {
      const r = el('div', 'ctlrow'); r.style.gridTemplateColumns = '130px 1fr 56px 60px';
      const nm = el('label', null, gr.name); nm.style.color = GROUP_COLORS[gi % GROUP_COLORS.length]; nm.style.cursor = 'pointer'; nm.title = 'Click to rename';
      nm.onclick = () => { const v = prompt('Group name', gr.name); if (v) { gr.name = v; changed(); renderTab(); buildGrid(); } };
      const rg = el('input'); rg.type = 'range'; rg.min = 0; rg.max = 1; rg.step = 0.01; rg.value = gr.opacity; rg.oninput = () => { gr.opacity = +rg.value; changed(); };
      rg.dataset.pkey = 'group:' + gr.id; PARAMS.set('group:' + gr.id, { label: gr.name + ' opacity', min: 0, max: 1, step: 0.01, el: rg, apply: (val) => { rg.value = val; rg.oninput(); } });
      const on = el('button', gr.on ? 'on' : '', gr.on ? 'ON' : 'OFF'); on.onclick = () => { gr.on = !gr.on; changed(); renderTab(); };
      const del = el('button', null, 'Delete'); del.onclick = () => { S.layers.forEach(L => { if (L.group === gr.id) L.group = null; }); S.groups.splice(gi, 1); changed(); renderTab(); buildGrid(); };
      r.append(nm, rg, on, del); wrap.appendChild(r);
    });
    const ng = el('button', null, '+ New group'); ng.onclick = () => { S.groups.push({ id: 'g' + Date.now().toString(36), name: 'Group ' + (S.groups.length + 1), opacity: 1, on: true }); changed(); renderTab(); }; wrap.appendChild(ng);
    wrap.appendChild(el('div', 'ptitle', 'Tempo')).style.margin = '14px 0 6px';
    slider(wrap, 'BPM', 40, 240, 0.1, () => S.bpm, v => { S.bpm = v; $('#bpm').value = v.toFixed(1); }, v => v.toFixed(1));
    return;
  }
}

/* ============================== features (click to switch on/off) ============================== */
const FEATURES = [
  ['audio', 'Audio in + beat detection', 'Listens to your decks through the audio interface and follows the beat'],
  ['beatsync', 'Beat-synced loops', 'Clips with a beat length stretch to the tempo'],
  ['react', 'Layer audio reaction', 'Layers pulse to beat, bass, mids or highs'],
  ['fx', 'Layer effects', 'Brightness, contrast, hue, blur and the rest'],
  ['sprites', 'Sprites overlay', 'Show your sprites on top of the layers'],
  ['autopilot', 'Auto-pilot', 'Fires a new clip every N beats'],
  ['launchpad', 'Launchpad MIDI', 'Pads trigger clips and layers'],
  ['pads', 'MPC pads', 'Play visuals on an MPC One (or any pad controller) while the song plays']
];
function toggleRow(parent, title, desc, get, set) {
  const r = el('div', 'feat' + (get() ? ' on' : '')); const pill = el('span', 'pill');
  const t = el('div', 'ft'); t.append(el('b', null, title), el('span', null, desc || ''));
  r.append(pill, t);
  r.onclick = () => { set(!get()); r.classList.toggle('on', get()); changed(); };
  parent.appendChild(r); return r;
}
function renderFeatures(body) {
  const w = el('div', 'featlist');
  FEATURES.forEach(([k, t, d]) => toggleRow(w, t, d, () => F(k), v => { S.features[k] = v; syncChips(); emit('feature', { k, v }); }));
  body.appendChild(w);
  const r = el('div'); r.style.marginTop = '10px'; body.appendChild(r);
  slider(r, 'Auto-pilot every', 1, 64, 1, () => S.auto.beats, v => S.auto.beats = v, v => v + ' beats');
}
function buildChips() {
  const c = $('#chips'); c.innerHTML = '';
  [['audio', 'AUDIO'], ['beatsync', 'BEAT LOOPS'], ['fx', 'FX'], ['sprites', 'SPRITES'], ['autopilot', 'AUTO'], ['launchpad', 'LAUNCHPAD'], ['pads', 'MPC PADS']].forEach(([k, t]) => {
    const b = el('button', 'chip' + (F(k) ? ' on' : ''), t); b.dataset.k = k; b.dataset.tkey = 'feature:' + k; b.title = 'Click to switch ' + t.toLowerCase() + ' on or off';
    b.onclick = () => { S.features[k] = !F(k); syncChips(); changed(); emit('feature', { k, v: F(k) }); if (tab === 'feat') renderTab(); };
    c.appendChild(b);
  });
}
function syncChips() { document.querySelectorAll('#chips .chip').forEach(b => b.classList.toggle('on', F(b.dataset.k))); }

/* ============================== module API (audio, launchpad, sprites, sources plug in here) ============================== */
const VJ = window.VJ = {
  get S() { return S; },
  audio: { running: false, level: 0, bass: 0, mid: 0, high: 0, kick: false, bpmEstimate: 0, ctx: null, node: null },
  beat: beatClock, sourceTypes: [],
  registerSource(kind, spec) { SOURCES[kind] = spec; },
  registerSourceType(st) { VJ.sourceTypes.push(st); if (tab === 'lib') renderTab(); },
  registerTab(id, label, render, opts) { TABS.set(id, { id, label, render, front: !!(opts && opts.front) }); renderTabs(); },
  registerDraw(fn) { hooks.draw.push(fn); }, onFrame(fn) { hooks.frame.push(fn); }, onBeat(fn) { hooks.beat.push(fn); },
  on(ev, fn) { (bus[ev] = bus[ev] || []).push(fn); }, emit,
  trigger, stopLayer, triggerColumn, select, changed, buildGrid, renderTab, refreshLive, feature: F,
  el, slider, check, selectRow: select_, toggleRow, addColumn, addLayer,
  setBlackout(v) { blackout = v; $('#btnBlack').classList.toggle('on', blackout); },
  isBlackout() { return blackout; },
  addClip(clip, l, c) { clip.id = clip.id || ('c' + (uid++) + '_' + Date.now().toString(36)); S.library.push(clip); if (l != null) { while (c >= S.cols) addColumn(true); S.layers[l].clips[c] = copyClip(clip); } changed(); buildGrid(); renderTab(); },
  addRows, removeLastRow, matchLaunchpad,
  fileUrl, kindOf, EFFECTS, PARAMS, GROUP_COLORS,
  urlToPath, gpuLost: (why) => noteGpuLost(why || 'WebGL'), enforceVideoCap, maxVideos: () => maxVideos(), setMaxVideos, cappedCount: () => cappedCount,
  toggleClip, removeEntry, moveInStack, stackEntries, mediaOf: (c) => mediaFor(c), retryAllFailed, failed, dbClear, cropOf, perf, releaseIdleMedia, startMedia, haltMedia, stopClip, thumbFor, hoverStart, hoverEnd, hoverMedia: () => hover.media, ctxMenu,
  liveEntries() { const out = []; S.layers.forEach((L, l) => L.lives.forEach(e => out.push({ l, c: e.c, deck: e.deck, seq: e.seq, clip: e.clip, media: mediaCache.get(e.clip.id) || mediaFor(e.clip) }))); freeLives.forEach(e => out.push({ l: -1, c: -1, deck: -1, seq: e.seq, clip: e.clip, free: true, media: mediaCache.get(e.clip.id) || mediaFor(e.clip) })); return out; },
  free: { toggle: freeToggle, isLive: freeIsLive, stopAll: freeStopAll, count: () => freeLives.length },
  stopAll() { S.layers.forEach((L, i) => stopLayer(i)); freeStopAll(); emit('state'); }, // (2026-12-03) main STOP: clears every layer (top-bar button, MIDI-learnable as v:stopall)
  refreshThumbs() { thumbCache.clear(); buildGrid(); renderTab(); },
  registerEffect(id, spec) { EFFECTS[id] = spec; },
  switchDeck, addDeck, moveLayer, normalize, chainOf, pushRecent,
  isLive(l, c) { const L = S.layers[l]; if (!L) return false; const i = liveIdx(L, c, S.deck); return i >= 0 && !L.lives[i].fout; },
  setParam(key, norm, quiet) { const q = PARAMS.get(key); if (!q) return false; quietChange = !!quiet; try { q.apply(q.min + Math.max(0, Math.min(1, norm)) * (q.max - q.min)); } finally { quietChange = false; } return true; },
  get comp() { return comp; }, outputWindow: () => (outWin && !outWin.closed ? outWin : null),
  fade: { ms: fadeMs, k: fadeK, out: fadeOutEntry, backIn: fadeBackIn, isFadingOut: (e) => !!(e && e.fout) },
  tab: () => tab, showTab(id) { tab = id; renderTabs(); renderTab(); }, tabList: () => [...document.querySelectorAll('#tabs button')].map(b => ({ id: b.dataset.tab, label: b.textContent }))
};

/* ============================== Layers panel: what is on, in the order it was picked ============================== */
(function stackPanel() {
  const right = $('#right'); if (!right) return;
  const panel = el('div', 'panel'); panel.id = 'stackpanel';
  panel.appendChild(el('div', 'ptitle', 'Layers'));
  const mix = el('div', 'stk-mixrow'); mix.append(el('span', null, 'Mix all:'));
  [['Add', 'lighter'], ['Screen', 'screen'], ['Normal', 'source-over']].forEach(([t, v]) => { const b = el('button', 'stk-mini', t); b.title = t === 'Normal' ? 'Each layer covers the ones below (clips with no transparency hide what is under them)' : t + ': layers glow through each other, so every clip stays visible'; b.onclick = () => { S.layers.forEach(L => L.lives.forEach(e => { e.clip.lblend = v; })); changed(); sig = ''; rebuild(); }; mix.appendChild(b); });
  panel.appendChild(mix);
  const list = el('div', 'stk-list'); panel.appendChild(list);
  if (right.children[0]) right.children[0].after(panel); else right.appendChild(panel);
  let sig = '', raf = 0;
  setInterval(() => { // cheap: only flips a class on the rows, no rebuild
    list.querySelectorAll('.stk-row').forEach(r => { const m = mediaCache.get(r.dataset.cid); r.classList.toggle('capped', !!(m && m._vjCapped && !r.classList.contains('off'))); });
  }, 400);
  function rebuild() {
    raf = 0;
    const items = stackEntries().reverse(); // newest on top
    const nsig = items.map(({ l, e }) => e.seq + ':' + e.clip.id + ':' + (e.clip.loff ? 1 : 0) + ':' + (e.clip.lblend || '') + ':' + l + ':' + e.deck).join('|') + '#' + S.layers.map(L => L.name).join(',') + '#' + S.decks.map(d => d.name).join(',');
    if (nsig === sig) return; sig = nsig;
    list.innerHTML = '';
    if (!items.length) { list.appendChild(el('div', 'empty', 'Click tiles to turn them on. They stack here in the order you pick them.')); return; }
    items.forEach(({ l, e }) => {
      const clip = e.clip, L = S.layers[l];
      const row = el('div', 'stk-row' + (clip.loff ? ' off' : ''));
      const grip = el('span', 'grip', '\u2807'); grip.draggable = true; grip.title = 'Drag to reorder';
      grip.ondragstart = (ev) => { ev.dataTransfer.setData('text/vj-stack', String(e.seq)); ev.dataTransfer.effectAllowed = 'move'; };
      row.ondragover = (ev) => { if (ev.dataTransfer.types.includes('text/vj-stack')) { ev.preventDefault(); row.classList.add('over'); } };
      row.ondragleave = () => row.classList.remove('over');
      row.ondrop = (ev) => { const f = ev.dataTransfer.getData('text/vj-stack'); if (f === '') return; ev.preventDefault(); row.classList.remove('over'); dropInStack(+f, e.seq); };
      const th = thumbNode(clip, 'stk-th');
      const info = el('div', 'stk-info'); info.append(el('b', null, clip.name), el('span', null, l < 0 ? 'Patterns tab' : (L ? L.name : '') + ' \u00b7 ' + (S.decks[e.deck] ? S.decks[e.deck].name : '')));
      const sw = el('button', 'stk-sw' + (clip.loff ? '' : ' on'), clip.loff ? 'OFF' : 'ON'); sw.title = 'Hide or show this layer without removing it';
      sw.onclick = () => { clip.loff = !clip.loff; sw.classList.toggle('on', !clip.loff); sw.textContent = clip.loff ? 'OFF' : 'ON'; row.classList.toggle('off', !!clip.loff); changed(); };
      const op = el('input'); op.type = 'range'; op.min = 0; op.max = 1; op.step = 0.01; op.value = clip.lop == null ? 1 : clip.lop; op.title = 'Opacity';
      op.oninput = () => { clip.lop = +op.value; changed(); };
      const pk = 'stack|' + clip.id + '|opacity'; op.dataset.pkey = pk;
      PARAMS.set(pk, { label: clip.name + ' layer opacity', min: 0, max: 1, step: 0.01, el: op, apply: (v) => { op.value = v; op.oninput(); } });
      const bl = el('select'); BLENDS.forEach(([t, v]) => { const o = el('option', null, t); o.value = v; bl.appendChild(o); }); bl.value = clip.lblend || 'source-over';
      bl.onchange = () => { clip.lblend = bl.value; changed(); }; bl.title = 'Blend mode';
      const up = el('button', 'stk-mini', '\u25b2'); up.title = 'Move up'; up.onclick = () => moveInStack(e, 1);
      const dn = el('button', 'stk-mini', '\u25bc'); dn.title = 'Move down'; dn.onclick = () => moveInStack(e, -1);
      const fx = el('button', 'stk-mini', 'FX'); fx.title = 'Effects for this layer';
      if (l < 0) { fx.title = 'Effects for this pattern tile'; if (!VJ.editEffectsOf) fx.style.visibility = 'hidden'; }   // a Patterns tab tile carries its own effects (clip.chain); fx.js opens them
      fx.onclick = () => { if (l < 0) { if (VJ.editEffectsOf) VJ.editEffectsOf(clip); return; } if (e.deck !== S.deck) switchDeck(e.deck); select({ type: 'clip', l, c: e.c }); tab = 'fx'; renderTabs(); renderTab(); };
      const x = el('button', 'stk-mini', '\u2715'); x.title = 'Turn this clip off'; x.onclick = () => removeEntry(l, e);
      const capB = el('span', 'stk-cap', 'PAUSED: video limit'); capB.title = 'Only ' + maxVideos() + ' videos play at once (it protects your graphics card). Turn another video off, or raise the limit in the Performance tab.'; row.dataset.cid = clip.id;
      const top = el('div', 'stk-top'); top.append(grip, th, info, capB, sw);
      const mid = el('div', 'stk-mid'); mid.append(op, bl);
      const bot = el('div', 'stk-bot'); bot.append(up, dn, fx, x);
      // click anywhere on the layer (not on its slider, menu or buttons) = turn it on / off, so you can flip between stacked layers live
      row.title = 'Click the layer to turn it on or off'; row.onclick = (ev) => { if (ev.target.closest('input,select,button,.grip')) return; sw.onclick(); };
      row.append(top, mid, bot); list.appendChild(row);
    });
  }
  const schedule = () => { if (!raf) raf = requestAnimationFrame(rebuild); };
  ['state', 'trigger', 'stop', 'deck', 'load'].forEach(ev => VJ.on(ev, schedule));
  schedule();
})();

/* ---- GET FFMPEG: ffmpeg converts clips Chromium can't play (ProRes, DXV/HAP .mov). It is not bundled; when it is missing the
   Load report shows a box with one button that installs it quietly (winget, no window), shows how it goes, then looks again. */
const ffState = { busy: false, line: '', t0: 0, result: null, found: null };
async function ffCheck() { try { const s = await window.vjapi.ffmpegStatus(); ffState.found = !!s.found; if (s.installing) ffState.busy = true; } catch (e) { ffState.found = null; } return ffState.found; }
if (window.vjapi && window.vjapi.onFfmpegProgress) window.vjapi.onFfmpegProgress((line) => { ffState.line = line; const n = document.getElementById('vjFfLine'); if (n) n.textContent = line; });
async function getFfmpeg() {
  if (ffState.busy || !window.vjapi || !window.vjapi.ffmpegInstall) return;
  ffState.busy = true; ffState.result = null; ffState.line = 'Starting the quiet install\u2026'; ffState.t0 = performance.now(); if (tab === 'load') renderTab();
  let r; try { r = await window.vjapi.ffmpegInstall(); } catch (e) { r = { ok: false, error: String(e.message || e) }; }
  ffState.busy = false; ffState.result = r; await ffCheck();
  if (r.ok) retryAllFailed(); // clips that could not be converted get another go straight away
  if (tab === 'load') renderTab();
}
function ffmpegBox(body) {
  if (!window.vjapi || !window.vjapi.ffmpegStatus) return;
  const box = el('div', 'ffbox'); box.id = 'vjFfBox'; box.style.cssText = 'max-width:560px;margin-bottom:10px;padding:8px 10px;border:1px solid #ffb02e;display:none';
  body.appendChild(box);
  const draw = () => {
    box.innerHTML = '';
    const r = ffState.result;
    if (ffState.found && !ffState.busy && !(r && r.ok)) { box.style.display = 'none'; return; }
    box.style.display = 'block';
    if (r && r.ok && !ffState.busy) { box.style.borderColor = '#35e08a'; box.appendChild(el('div', null, 'ffmpeg is installed. Clips that need converting are being tried again.')); return; }
    box.appendChild(el('b', null, 'ffmpeg is missing'));
    box.appendChild(el('div', 'hint', 'ffmpeg turns clips this player cannot play (ProRes, DXV/HAP .mov) into ones it can. Without it those clips stay FAILED.'));
    const b = el('button', 'accent', ffState.busy ? 'Installing\u2026' : 'GET FFMPEG'); b.id = 'vjGetFfmpeg'; b.disabled = ffState.busy;
    b.title = 'Installs ffmpeg quietly with Windows\' own app installer (winget). No window opens. Takes about 1 to 3 minutes.';
    b.onclick = () => { getFfmpeg(); };
    box.appendChild(b);
    if (ffState.busy) {
      const ln = el('div', 'hint', ffState.line || 'Working\u2026'); ln.id = 'vjFfLine'; box.appendChild(ln);
      const tm = el('div', 'hint'); box.appendChild(tm);
      const tick = () => { if (!tm.isConnected || !ffState.busy) return; tm.textContent = 'Installing quietly \u00b7 ' + Math.round((performance.now() - ffState.t0) / 1000) + ' s (usually 1 to 3 minutes)'; setTimeout(tick, 1000); }; tick();
    } else if (r && !r.ok) { const er = el('div', 'hint', 'Could not install it: ' + (r.error || 'unknown problem')); er.id = 'vjFfErr'; er.style.color = '#ffb02e'; box.appendChild(er); }
  };
  draw(); if (!ffState.busy) ffCheck().then(draw);
}

/* ============================== load report ============================== */
VJ.registerTab('load', 'Load report', (body) => {
  const all = allClips().filter(c => !SOURCES[c.kind]); const keys = new Set(all.map(clipKey));
  const head = el('div', 'hint', keys.size + ' files \u00b7 ' + failed.size + ' failed \u00b7 ' + converting.size + ' converting'); head.style.cssText = 'font-size:13px;margin-bottom:8px'; body.appendChild(head);
  ffmpegBox(body);
  const row = el('div', 'row'); row.style.cssText = 'max-width:560px;margin-bottom:10px';
  const ra = el('button', 'accent', 'Retry all failed'); ra.onclick = () => { ra.textContent = 'Retrying ' + retryAllFailed() + '\u2026'; };
  const rb = el('button', null, 'Rebuild all thumbnails'); rb.onclick = async () => { await dbClear(); thumbCache.clear(); buildGrid(); renderTab(); };
  row.append(ra, rb); body.appendChild(row);
  if (!failed.size) body.appendChild(el('div', 'empty', 'Everything loaded. Any file that fails shows up here with the reason and a Retry button.'));
  failed.forEach((f, k) => {
    const r = el('div', 'ldrow'); const t = el('div', 'ldt'); t.append(el('b', null, f.clip.name), el('span', null, f.reason));
    const b1 = el('button', null, 'Retry'); b1.onclick = () => retryClip(f.clip);
    const b2 = el('button', null, 'Locate\u2026'); b2.onclick = () => browse((files) => {
      const nf = files[0]; const url = fileUrl(nf), src = window.vjapi ? window.vjapi.pathFor(nf) : '';
      allClips().filter(c => clipKey(c) === k).forEach(c => { c.url = url; c.src = src; c.converted = false; }); failed.delete(k); changed(); retryClip(f.clip);
    });
    const b3 = el('button', null, 'Forget'); b3.onclick = () => { failed.delete(k); refreshFailed(); renderTab(); };
    r.append(t, b1, b2, b3); body.appendChild(r);
  });
}, 1);
setTimeout(() => { if (failed.size) retryAllFailed(); }, 9000); // one automatic second try shortly after start-up

/* ============================== heavy converted files: re-convert slimmer + free disk ============================== */
function urlToPath(u) { try { const m = /^vjplayer:\/\/(?:app\/)?media\/(.*)$/i.exec(String(u)); if (m) return decodeURIComponent(m[1]); return decodeURIComponent(String(u).replace(/^file:\/\/\//, '')).replace(/\//g, String.fromCharCode(92)); } catch (e) { return ''; } }
async function optimizeHeavy() {
  if (!window.vjapi || !window.vjapi.exists) return 0;
  const seen = new Set(); let n = 0;
  for (const c of allClips()) {
    if (!c.src || !(c.converted || /converted|VJ%20Player%20cache|VJ Player cache/i.test(String(c.url))) || seen.has(c.src)) continue; seen.add(c.src);
    if (/subashton/i.test(c.src)) continue; // the maker 2026-11-10: never re-compress SUBASHTON logo clips, keep their full-quality copies
    const ex = await window.vjapi.exists(urlToPath(c.url));
    if (!ex.ok) { const o = await window.vjapi.exists(c.src); if (o.ok) { allClips().filter(x => x.src === c.src).forEach(x => { x.converted = false; }); convertWhenIdle(c); n++; } continue; } // (2026-12-03) converted copy deleted: make it again (copies already in the cache come straight back)
    if (ex.ok && ex.size > 20 * 1048576) { if (ex.size > HEAVY_BYTES) heavyUrls.add(c.url); convertWhenIdle(c); n++; } // copies already made by the current converter come straight back from the cache, so only old oversized ones are redone
  }
  return n;
}
async function cacheReport() {
  const list = window.vjapi && window.vjapi.cacheList ? await window.vjapi.cacheList() : [];
  // file name of every converted copy a clip still uses (decoded: inside HYPERSPACE the url is vjplayer://app/media/<whole encoded path>)
  const used = new Set(allClips().map(c => { let u = String(c.url || ''); try { u = decodeURIComponent(u); } catch (e) {} return u.split(/[\\/]/).pop(); }));
  const stale = list.filter(f => !used.has(f.name));
  return { total: list.reduce((a, f) => a + f.size, 0), stale, staleSize: stale.reduce((a, f) => a + f.size, 0) };
}
setTimeout(() => { optimizeHeavy().catch(() => {}); }, 2500); // quietly slim down any oversized converted clip after start-up

setInterval(() => { document.querySelectorAll('#tabbody .libitem.tog').forEach(b => { let on = false; for (let l = 0; l < S.layers.length && !on; l++) { const c = S.layers[l].clips.findIndex(x => x && x.kind === b.dataset.kind); if (c >= 0 && liveIdx(S.layers[l], c, S.deck) >= 0) on = true; } b.classList.toggle('on', on); }); }, 250);
/* ============================== one-click: Library -> grid -> on ============================== */
function placeAndPlay(clip) {
  // pick the row: the selected layer if there is one, else the first row with a free slot in the open deck
  const order = []; if (S.sel && (S.sel.type === 'layer' || S.sel.type === 'clip') && S.layers[S.sel.l]) order.push(S.sel.l);
  S.layers.forEach((L, i) => { if (!order.includes(i)) order.push(i); });
  let l = order.find(i => S.layers[i].clips.some(c => !c));
  if (l == null) { l = order[0]; addColumn(true); }
  let c = S.layers[l].clips.findIndex(x => !x); if (c < 0) { addColumn(true); c = S.layers[l].clips.length - 1; }
  S.layers[l].clips[c] = copyClip(clip);
  S.sel = { type: 'clip', l, c };
  changed(); buildGrid(); renderTab();
  const on = toggleClip(l, c);
  refreshLive(); emit('state');
  return { l, c, on };
}

/* ============================== performance tab ============================== */
VJ.registerTab('perf', 'Performance', (body) => {
  const w = el('div'); const info = el('div', 'hint'); info.style.marginBottom = '8px'; info.style.fontSize = '13px'; w.appendChild(info);
  slider(w, 'Render size', 0.4, 1, 0.05, () => S.perf.scale, v => { S.perf.scale = v; setRes(); }, v => Math.round(v * 100) + '%', 'perf|scale');
  const r = el('div', 'ctlrow sel'); const sel = el('select'); [['Unlimited', 0], ['30 fps', 30], ['60 fps', 60], ['90 fps', 90], ['120 fps', 120]].forEach(([t, v]) => { const o = el('option', null, t); o.value = v; sel.appendChild(o); });
  sel.value = S.perf.fpsCap; sel.onchange = () => { S.perf.fpsCap = +sel.value; S.perf.userSet = true; changed(); }; r.append(el('label', null, 'Frame-rate limit'), sel); w.appendChild(r);
  const mv = el('div', 'ctlrow sel'); const ms = el('select'); [1, 2, 3, 4, 5, 6, 8].forEach(v => { const o = el('option', null, v + (v === 1 ? ' video' : ' videos') + (v === 3 ? ' (safe)' : '')); o.value = v; ms.appendChild(o); });
  ms.value = maxSetting(); ms.title = 'More than this many videos playing at once can crash the graphics card. 3 is the safe choice. Extra (and hidden) clips pause on their last frame until there is room. After repeated GPU crashes it plays one fewer until the app restarts.';
  ms.onchange = () => setMaxVideos(ms.value); mv.append(el('label', null, 'Videos playing at once'), ms); w.appendChild(mv);
  toggleRow(w, 'Unload hidden clips', 'A clip that stays hidden or paused over the limit for ' + (UNLOAD_MS / 1000) + ' s lets go of the graphics card completely, and picks up where it was when shown again', () => S.perf.unloadHidden !== false, v => { S.perf.unloadHidden = v; });
  toggleRow(w, 'Auto-quality', 'Lowers the render size when frames drop, raises it again when there is room', () => S.perf.auto, v => { S.perf.auto = v; if (!v) { S.perf.scale = 1; setRes(); } });
  toggleRow(w, 'Moving previews in the tiles', 'Each tile loops 8 small frames of its clip so you can see what it is (very light)', () => S.perf.tilePreviews !== false, v => { S.perf.tilePreviews = v; if (!v) thumbCache.forEach((c, k) => paintTiles(k)); });
  const hv = el('button', null, 'Slim down heavy clips now'); hv.style.marginTop = '8px'; hv.onclick = async () => { hv.textContent = 'Working…'; const n = await optimizeHeavy(); hv.textContent = n ? n + ' clips are being slimmed in the background' : 'No heavy clips found'; setTimeout(() => hv.textContent = 'Slim down heavy clips now', 2500); }; w.appendChild(hv);
  // CLEAN OLD CACHE: shows how much the converted copies no clip uses any more take up, and asks before deleting anything
  const gb = (b) => b >= 1073741824 ? (b / 1073741824).toFixed(1) + ' GB' : Math.max(1, Math.round(b / 1048576)) + ' MB';
  const dkLabel = (r) => r && r.stale.length ? 'CLEAN OLD CACHE (' + gb(r.staleSize) + ' unused)' : 'CLEAN OLD CACHE';
  const dk = el('button', null, 'CLEAN OLD CACHE'); dk.id = 'vjCleanCache'; dk.style.cssText = 'margin-top:8px;margin-left:8px';
  dk.title = 'Converted copies are kept so clips start fast. This deletes only copies that no clip in your project uses any more. Your original video files are never touched.';
  cacheReport().then(r => { dk.textContent = dkLabel(r); }).catch(() => {});
  dk.onclick = async () => {
    const r = await cacheReport(); if (!r.stale.length) { dk.textContent = 'Nothing to clean'; setTimeout(() => dk.textContent = 'CLEAN OLD CACHE', 2000); return; }
    if (!confirm('Delete ' + r.stale.length + ' old converted copies that no clip uses any more and free ' + gb(r.staleSize) + '?\n\n(All converted copies together: ' + gb(r.total) + '.) Your original files are not touched, and anything needed later is converted again.')) return;
    const d = await window.vjapi.cacheDelete(r.stale.map(f => f.name)); dk.textContent = 'Freed ' + gb(d.freed); setTimeout(() => cacheReport().then(x => { dk.textContent = dkLabel(x); }).catch(() => {}), 3000);
  }; w.appendChild(dk);
  const b = el('button', null, 'Free unused video memory'); b.style.marginTop = '8px'; b.onclick = () => { const n = releaseIdleMedia(true); b.textContent = 'Freed ' + n + ' idle videos'; setTimeout(() => b.textContent = 'Free unused video memory', 1800); }; w.appendChild(b);
  w.appendChild(el('div', 'hint', 'Tips: a lower render size is the biggest speed-up. Effects (kaleidoscope, feedback) cost the most. Heavy jobs like converting run in the background and never block the picture.')).style.marginTop = '10px';
  body.appendChild(w);
  VJ._perfInfo = info;
}, 1);
setInterval(() => {
  const i = VJ._perfInfo; if (!i || !document.body.contains(i)) return;
  const mem = performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) + ' MB' : 'n/a';
  let vids = 0, playing = 0; mediaCache.forEach(m => { if (m instanceof HTMLVideoElement) { vids++; if (!m.paused) playing++; } });
  i.textContent = perf.fps + ' fps · frame ' + perf.frameMs.toFixed(1) + ' ms (draw ' + perf.renderMs.toFixed(1) + ' ms) · slow frames ' + perf.slow + ' · page memory ' + mem + ' · videos loaded ' + vids + ' (' + playing + ' playing' + (cappedCount ? ', ' + cappedCount + ' paused to spare the GPU' : '') + ') · render ' + comp.width + 'x' + comp.height;
}, 500);

/* ============================== master panel ============================== */
function buildMaster() {
  const m = $('#masterCtl'); m.innerHTML = ''; paramCtx = 'master';
  slider(m, 'Master', 0, 1, 0.01, () => S.master, v => S.master = v, v => Math.round(v * 100) + '%');
  slider(m, 'Speed', 0.1, 4, 0.05, () => S.speed, v => S.speed = v, v => v.toFixed(2) + '×');
  const fd = slider(m, 'Fade', 0, 8, 0.5, () => (S.fade && S.fade.beats) || 0, v => { S.fade = Object.assign({}, S.fade, { beats: v }); }, v => v ? v + ' beat' + (v === 1 ? '' : 's') : 'cut'); fd.title = 'Tiles ease in and out over this many beats when you switch them on or off (0 = hard cut)';
  // the same setting as a small picker in the top bar, next to the BPM, so it is always in view (the Master box is often scrolled out of sight)
  let hs = document.getElementById('fadeSel'); if (!hs) { const grp = document.getElementById('btnTap') && document.getElementById('btnTap').parentElement; if (grp) { const lb = el('label', null, 'Fade'); lb.htmlFor = 'fadeSel'; lb.style.marginLeft = '8px'; hs = el('select'); hs.id = 'fadeSel'; hs.dataset.pkey = 'master|Fade'; hs.title = 'Tiles ease in and out over this many beats (cut = straight on and off)'; [['cut', 0], ['1 beat', 1], ['2 beats', 2], ['4 beats', 4], ['8 beats', 8]].forEach(([t, v]) => { const o = el('option', null, t); o.value = v; hs.appendChild(o); }); hs.onchange = () => { S.fade = Object.assign({}, S.fade, { beats: +hs.value }); changed(); const s = document.querySelector('#masterCtl input[data-pkey="master|Fade"]'); if (s) { s.value = +hs.value; s.oninput(); } }; grp.append(lb, hs); } }
  if (hs && !document.getElementById('btnStopAll')) { const sb = el('button', null, '■ STOP ALL'); sb.id = 'btnStopAll'; sb.dataset.vkey = 'stopall'; sb.title = 'Stops every tile on every layer at once. MIDI learn: click this in learn mode, then press a key.'; sb.style.cssText = 'margin-left:8px;border-color:#ff2e5a;color:#ff5c7a;font-weight:700'; sb.onclick = () => VJ.stopAll(); hs.after(sb); }
  if (hs) { const b = (S.fade && S.fade.beats) || 0; if (![...hs.options].some(o => +o.value === b)) { const o = el('option', null, b + ' beats'); o.value = b; hs.appendChild(o); } hs.value = String(b); }
  const fdIn = fd.oninput; fd.oninput = () => { fdIn(); const h = document.getElementById('fadeSel'); if (h) { const b = +fd.value; if (![...h.options].some(o => +o.value === b)) { const o = el('option', null, b + ' beats'); o.value = b; h.appendChild(o); } h.value = String(b); } };
  m.querySelectorAll('.ctlrow').forEach(r => { r.style.gridTemplateColumns = '60px 1fr 46px'; });
}

/* ============================== header ============================== */
let taps = [];
$('#btnTap').onclick = () => {
  const t = performance.now(); if (taps.length && t - taps[taps.length - 1] > 2000) taps = [];
  taps.push(t); if (taps.length > 8) taps.shift();
  if (taps.length >= 2) { const avg = (taps[taps.length - 1] - taps[0]) / (taps.length - 1); S.bpm = Math.min(240, Math.max(40, 60000 / avg)); $('#bpm').value = S.bpm.toFixed(1); changed(); }
};
$('#bpm').onchange = (e) => { S.bpm = Math.min(240, Math.max(40, +e.target.value || 120)); e.target.value = S.bpm.toFixed(1); changed(); };
$('#btnAddLayer').onclick = () => addRows(1);
// (the maker 2026-11-11) the metronome button is gone: visuals follow only real audio. Old projects load with it off (normalize()).
$('#thumb').oninput = (e) => { S.thumb = +e.target.value; grid.style.setProperty('--sw', S.thumb + 'px'); changed(); };
$('#btnFull').onclick = async () => {
  if (!outWin || outWin.closed) $('#btnOutput').onclick();
  if (!window.vjapi) { alert('Fullscreen output needs the desktop app.'); return; }
  await new Promise(r => setTimeout(r, 700));
  const r = await window.vjapi.outputFullscreen(true); if (r && !r.ok) alert(r.error);
};
$('#btnAddCol').onclick = () => addColumn();
$('#btnBlack').onclick = () => { blackout = !blackout; $('#btnBlack').classList.toggle('on', blackout); };
$('#btnOutput').onclick = () => {
  if (outWin && !outWin.closed) { outWin.close(); outWin = null; $('#btnOutput').textContent = 'Open output window'; return; }
  outWin = window.open('output.html', 'vj-output', 'width=960,height=540');
  $('#btnOutput').textContent = 'Close output window';
};
function recentList() { try { return JSON.parse(localStorage.getItem('vj.recent') || '[]'); } catch (e) { return []; } }
function pushRecent(name) {
  try {
    const list = recentList().filter(r => r.name !== name); list.unshift({ name, ts: Date.now(), json: JSON.stringify(serialize()) });
    let out = list.slice(0, 8); while (out.length > 1 && JSON.stringify(out).length > 3e6) out.pop();
    localStorage.setItem('vj.recent', JSON.stringify(out));
  } catch (e) {}
}
$('#btnNew').onclick = () => { if (confirm('Start a new empty composition? It is kept under Recent.')) { pushRecent('Before new - ' + new Date().toLocaleString()); loadState(fresh()); } };
$('#btnRecent').onclick = (e) => {
  const r = recentList(); const b = e.currentTarget.getBoundingClientRect();
  if (!r.length) { ctxMenu(b.left, b.bottom + 2, [['No recent compositions yet', () => {}]]); e.stopPropagation(); return; }
  ctxMenu(b.left, b.bottom + 2, r.map(x => [x.name + '  ·  ' + new Date(x.ts).toLocaleString(), () => { pushRecent('Before opening - ' + new Date().toLocaleString()); try { loadState(JSON.parse(x.json)); } catch (er) { alert('Could not open that one.'); } }]).concat([['Clear recent list', () => localStorage.removeItem('vj.recent')]]));
  e.stopPropagation();
};
$('#btnSave').onclick = () => {
  pushRecent('Saved - ' + new Date().toLocaleString());
  const a = el('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(serialize(), null, 1)], { type: 'application/json' }));
  a.download = 'composition.vjcomp.json'; a.click();
};
$('#btnLoad').onclick = () => { const p = $('#loadpick'); p.value = ''; p.onchange = async () => { if (p.files[0]) { try { loadState(JSON.parse(await p.files[0].text())); } catch (e) { alert('Could not open that file.'); } } }; p.click(); };

/* ============================== save / load ============================== */
function serialize() { const { sel, ...rest } = S; return { ...rest, savedAt: Date.now(), layers: S.layers.map(({ clips, live, lives, ...L }) => L) }; }
let saveT = 0;
function saveNow(sync) {
  let txt; try { txt = JSON.stringify(serialize()); } catch (e) { return; }
  try { localStorage.setItem('vj.state', txt); } catch (e) {}
  if (window.vjapi && window.vjapi.saveState) {
    if (sync) { window.vjapi.saveStateSync(txt); return; }
    window.vjapi.saveState(txt).then(r => { const t = $('#saved'); if (t) t.textContent = r && r.ok ? 'Saved \u2713 ' + new Date().toLocaleTimeString() : 'Save FAILED'; }).catch(() => {});
  } else { const t = $('#saved'); if (t) t.textContent = 'Saved \u2713 ' + new Date().toLocaleTimeString(); }
}
let quietChange = false; // set while a mover drives a slider every frame: those moves must not restart the autosave timer
function changed() { if (quietChange) return; clearTimeout(saveT); saveT = setTimeout(() => saveNow(false), 200); }
addEventListener('beforeunload', () => saveNow(true));
function loadState(s) {
  S = Object.assign(fresh(), s, { sel: { type: 'comp' } });
  normalize();
  S.layers.forEach(L => { L.active = -1; L.react = Object.assign({ src: 'beat', opacity: 0, scale: 0 }, L.react); L.fx = Object.assign({ brightness: 100, contrast: 100, saturate: 100, hue: 0, blur: 0, invert: 0 }, L.fx); while (L.clips.length < S.cols) L.clips.push(null); });
  mediaCache.forEach(m => { if (m instanceof HTMLVideoElement) m.pause(); }); mediaCache.clear(); thumbCache.clear();
  setRes(); $('#bpm').value = S.bpm.toFixed(1); $('#thumb').value = S.thumb || 112; buildChips(); buildDeckBar(); buildGrid(); buildMaster(); renderTabs(); renderTab(); changed(); emit('load');
}

/* ============================== boot ============================== */
(function boot() {
  normalize();
  try { let saved = localStorage.getItem('vj.state'); const disk = window.vjapi && window.vjapi.loadStateSync ? window.vjapi.loadStateSync() : null; if (disk) { try { const a = JSON.parse(disk), b = saved ? JSON.parse(saved) : null; if (!b || (a.savedAt || 0) >= (b.savedAt || 0)) saved = disk; } catch (e) {} } if (saved) { S = Object.assign(fresh(), JSON.parse(saved), { sel: { type: 'comp' } }); normalize(); S.layers.forEach(L => { L.react = Object.assign({ src: 'beat', opacity: 0, scale: 0 }, L.react); }); } } catch (e) { S = fresh(); }
  setRes(); $('#bpm').value = S.bpm.toFixed(1); $('#thumb').value = S.thumb || 112;
  buildChips(); buildDeckBar(); buildGrid(); buildMaster(); renderTabs(); renderTab();
  // start-up wave across the tiles (corner to corner, SUBASHTON colours)
  document.querySelectorAll('#grid .slot').forEach(sl => { sl.style.animationDelay = ((+sl.dataset.l + +sl.dataset.c) * 55) + 'ms'; sl.classList.add('wave'); });
  setTimeout(() => document.querySelectorAll('#grid .slot.wave').forEach(sl => { sl.classList.remove('wave'); sl.style.animationDelay = ''; }), 3500);
  requestAnimationFrame(loop);
})();
