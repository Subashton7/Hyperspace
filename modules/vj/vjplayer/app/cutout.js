'use strict';
// PERSON CUT-OUT (2026-11-26, Instagram round 1, item 4): gives any effect a soft, steady mask of the people in a
// picture (a camera, a video clip, a layer). Other effects build on this: Window swarm (segcam.js) is the first.
//
// How it works:
//   1. A small copy of the picture is made (256 pixels wide). That is all the model ever sees.
//   NOTE 2026-11-26: NO people model is installed. the maker does not want anything from Google in VJ Player, so the MediaPipe
//   files were taken out again and deleted. The loader below stays for a
//   future model from another maker; until then only BRIGHT SHAPES works. Any new model needs the user's yes, naming who makes it.
//   2. PEOPLE: a small on-device model (MediaPipe "selfie segmenter", files in the cutout/ folder next to this file)
//      marks which pixels are a person. Nothing is sent anywhere and nothing is downloaded while the app runs.
//      BRIGHT SHAPES: no model, anything bright on a dark picture counts (dancers on black, logos, test pictures).
//      It is also what you get when the model files are not installed.
//   3. The mask is smoothed over time (small flicker at the edges is ironed out, real movement passes straight
//      through) and handed out as a plain small array, so every effect can load it into its own graphics context.
//   4. A coarse map (64 wide) of where the person is, where they moved lately, their outline box and where the head
//      probably is comes with it, for effects that place things on a body.
// The work is spread out: at most 30 masks a second per picture, never more than one at a time, and the app's frame
// never waits for a mask (effects use the newest one that is ready).
(() => {
  const VJ = window.VJ; if (!VJ) return;
  const MW = 256, GW = 64;                       // mask width, coarse map width
  const info = { model: 'not loaded', why: '', delegate: '', ms: 0, runs: 0, masks: 0, files: 'cutout/', loadMs: 0, warmMs: 0, slowest: 0 };
  const times = [];
  const states = new Map();
  let seg = null, loading = null, tsLast = 0;

  /* ------------------------------------------------------------ the model (local files only) */
  const BASE = new URL('cutout/', document.baseURI).href;
  const readFile = (url) => new Promise((res, rej) => {     // XMLHttpRequest reads local files; fetch() refuses file: addresses
    const x = new XMLHttpRequest(); x.open('GET', url); x.responseType = 'arraybuffer';
    x.onload = () => (x.response && x.response.byteLength ? res(new Uint8Array(x.response)) : rej(new Error('empty file')));
    x.onerror = () => rej(new Error('not found')); x.send();
  });
  function load() {
    if (loading) return loading;
    info.model = 'loading';
    loading = (async () => {
      let model;
      try { model = await readFile(BASE + 'selfie_segmenter_landscape.tflite'); }
      catch (e) { info.model = 'not installed'; info.why = 'the model files are not in the cutout folder'; return null; }
      try {
        // SAFETY LOCK: newer versions of this library carry a usage logger that reports to Google. Read the library's text first
        // and refuse to start it if that reporting code is in there. (The version shipped here, 0.10.21, has none.)
        const code = new TextDecoder().decode(await readFile(BASE + 'vision_bundle.mjs'));
        if (/odml\.pa\.googleapis|\/v1\/log|sendBeacon/.test(code)) { info.model = 'blocked'; info.why = 'this version of the library reports usage to the internet, so it was not started'; console.warn('cutout: ' + info.why); return null; }
        const mp = await import(BASE + 'vision_bundle.mjs');
        // the library fetches its engine file with fetch(), which refuses local files: read it here and hand it over as an in-memory address
        const wasm = URL.createObjectURL(new Blob([await readFile(BASE + 'wasm/vision_wasm_internal.wasm')], { type: 'application/wasm' }));
        const fileset = { wasmLoaderPath: BASE + 'wasm/vision_wasm_internal.js', wasmBinaryPath: wasm };
        const make = (delegate) => mp.ImageSegmenter.createFromOptions(fileset, { baseOptions: { modelAssetBuffer: model, delegate }, runningMode: 'IMAGE', outputCategoryMask: false, outputConfidenceMasks: true });
        const t0 = performance.now(); let sg2;
        try { sg2 = await make('GPU'); info.delegate = 'graphics card'; }
        catch (e) { console.warn('cutout: graphics-card mode failed (' + e.message + '), using the processor'); sg2 = await make('CPU'); info.delegate = 'processor'; }
        info.loadMs = performance.now() - t0;
        // warm-up: the very first mask makes the graphics card build its programs, which can take seconds. Do that here, on a
        // blank picture, so it happens while the model loads and not on the first live frame.
        const t1 = performance.now(), blank = document.createElement('canvas'); blank.width = MW; blank.height = 144; blank.getContext('2d').fillRect(0, 0, MW, 144);
        for (let i = 0; i < 2; i++) { const w = sg2.segment(blank); if (w.confidenceMasks && w.confidenceMasks.length) w.confidenceMasks[w.confidenceMasks.length - 1].getAsFloat32Array(); if (w.close) w.close(); }
        info.warmMs = performance.now() - t1;
        seg = sg2; info.model = 'ready'; info.why = '';
      } catch (e) { info.model = 'error'; info.why = String(e && e.message || e); console.warn('cutout: the person model did not start: ' + info.why); seg = null; }
      return seg;
    })();
    return loading;
  }

  /* ------------------------------------------------------------ one mask */
  function stateFor(key, w, h) {
    let st = states.get(key);
    if (!st || st.w !== w || st.h !== h) {
      const gh = Math.max(2, Math.round(GW * h / w));
      st = { w, h, gw: GW, gh, data: new Uint8Array(w * h), f: new Float32Array(w * h), raw: new Float32Array(w * h), was: new Float32Array(w * h), t1: new Float32Array(w * h), t2: new Float32Array(w * h), grid: new Float32Array(GW * gh), gridPrev: new Float32Array(GW * gh), motion: new Float32Array(GW * gh),
        version: 0, busy: false, lastReq: 0, tMask: 0, used: 0, mode: '', area: 0, box: null, head: null, lag: 0 };
      states.set(key, st);
    }
    return st;
  }
  let small = null, sg = null;
  function brightMask(st, bm, cut) {            // no model: bright = in, dark = out
    if (!small) { small = document.createElement('canvas'); sg = small.getContext('2d', { willReadFrequently: true }); }
    if (small.width !== st.w || small.height !== st.h) { small.width = st.w; small.height = st.h; }
    sg.globalCompositeOperation = 'copy'; sg.drawImage(bm, 0, 0, st.w, st.h);
    const d = sg.getImageData(0, 0, st.w, st.h).data, raw = st.raw, lo = cut * 255, k = 1 / (0.12 * 255);
    for (let i = 0, j = 0; i < raw.length; i++, j += 4) { const mx = Math.max(d[j], d[j + 1], d[j + 2]) * (d[j + 3] / 255); let v = (mx - lo) * k; raw[i] = v < 0 ? 0 : v > 1 ? 1 : v * v * (3 - 2 * v); }
  }
  function personMask(st, bm) {
    const t0 = performance.now();
    const r = seg.segment(bm), masks = r.confidenceMasks; if (!masks || !masks.length) { if (r.close) r.close(); return false; }
    const m = masks[masks.length - 1], a = m.getAsFloat32Array(), mw = m.width, mh = m.height, raw = st.raw;   // the last mask is "person"
    if (mw === st.w && mh === st.h) raw.set(a);
    else for (let y = 0; y < st.h; y++) { const sy = Math.min(mh - 1, (y * mh / st.h) | 0) * mw; for (let x = 0; x < st.w; x++) raw[y * st.w + x] = a[sy + Math.min(mw - 1, (x * mw / st.w) | 0)]; }
    if (r.close) r.close();
    const ms = performance.now() - t0; times.push(ms); if (times.length > 61) times.shift(); if (ms > info.slowest) info.slowest = ms; info.runs++;
    if (info.runs % 10 === 1) info.ms = times.slice().sort((x, y) => x - y)[times.length >> 1];   // the typical (middle) cost of the last 60 masks
    return true;
  }
  function finish(st, now) {
    // smoothing over time: small differences (edge flicker, noise) are eased in over ~110 ms. A big difference (real movement) goes
    // straight through, but only once it has been there for two masks in a row, and "big" is judged on a small neighbourhood
    // (5x5), not on single pixels: so noise never gets through, and a moving edge moves as one clean line, not as speckle.
    const dt = st.tMask ? Math.min(250, Math.max(1, now - st.tMask)) : 1e6; st.tMask = now;
    const k0 = st.version && !st.restart ? 1 - Math.exp(-Math.min(dt, 50) / 110) : 1, f = st.f, raw = st.raw, was = st.was, data = st.data, n = f.length, W = st.w, H = st.h, t1 = st.t1, t2 = st.t2;
    for (let y = 0; y < H; y++) { const o = y * W; let acc = 0;                    // across: sum of 5
      for (let x = -2; x < W; x++) { if (x + 2 < W) acc += raw[o + x + 2] - f[o + x + 2]; if (x - 3 >= 0) acc -= raw[o + x - 3] - f[o + x - 3]; if (x >= 0) t1[o + x] = acc; } }
    for (let x = 0; x < W; x++) { let acc = 0;                                      // down: sum of 5, then the average of the 25
      for (let y = -2; y < H; y++) { if (y + 2 < H) acc += t1[(y + 2) * W + x]; if (y - 3 >= 0) acc -= t1[(y - 3) * W + x]; if (y >= 0) t2[y * W + x] = acc * 0.04; } }
    for (let i = 0; i < n; i++) { const d = raw[i] - f[i], b = t2[i], b1 = was[i]; let k = k0;
      if (b * b1 > 0) { const m = Math.min(b < 0 ? -b : b, b1 < 0 ? -b1 : b1); k = k0 + (1 - k0) * (m - 0.06) * 7; if (k < k0) k = k0; else if (k > 1) k = 1; }
      const v = f[i] + d * k; f[i] = v; was[i] = b; data[i] = v * 255 + 0.5; }
    // coarse map, movement, outline box
    const gw = st.gw, gh = st.gh, bx = st.w / gw, by = st.h / gh, grid = st.grid, prev = st.gridPrev, mo = st.motion, fade = Math.exp(-dt / 260);
    prev.set(grid); let area = 0, x0 = gw, x1 = -1, y0 = gh, y1 = -1;
    for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
      let s = 0, c = 0; const ys = (gy * by) | 0, ye = Math.max(ys + 1, ((gy + 1) * by) | 0), xs = (gx * bx) | 0, xe = Math.max(xs + 1, ((gx + 1) * bx) | 0);
      for (let y = ys; y < ye; y++) { const o = y * st.w; for (let x = xs; x < xe; x++) { s += f[o + x]; c++; } }
      const v = s / c, j = gy * gw + gx; grid[j] = v; area += v;
      mo[j] = Math.min(1, mo[j] * fade + (st.version ? Math.abs(v - prev[j]) * 2.2 : 0));
      if (v > 0.5) { if (gx < x0) x0 = gx; if (gx > x1) x1 = gx; if (gy < y0) y0 = gy; if (gy > y1) y1 = gy; }
    }
    st.area = area / (gw * gh);
    if (x1 < 0) { st.box = null; st.head = null; }
    else {
      st.box = { x: x0 / gw, y: y0 / gh, w: (x1 - x0 + 1) / gw, h: (y1 - y0 + 1) / gh };
      // head guess: the top part of the outline (about a fifth of its height, at least 3 rows)
      const rows = Math.max(3, Math.round((y1 - y0 + 1) * 0.22)); let sx = 0, sw = 0, hx0 = gw, hx1 = -1, yEnd = Math.min(y1, y0 + rows - 1);
      // only the columns joined to the topmost point count (a raised hand next to the head is not the head)
      let top = -1; for (let gx = x0; gx <= x1 && top < 0; gx++) if (grid[y0 * gw + gx] > 0.5) top = gx;
      let lo = top, hi = top;
      for (let gy = y0; gy <= yEnd; gy++) { let a = lo, b = hi; while (a > x0 && grid[gy * gw + a - 1] > 0.5) a--; while (b < x1 && grid[gy * gw + b + 1] > 0.5) b++;
        if (b - a > (hi - lo) * 2.2 + 3 && gy > y0 + 1) { yEnd = gy - 1; break; }       // it suddenly got much wider: shoulders, stop
        lo = a; hi = b; for (let gx = a; gx <= b; gx++) { const v = grid[gy * gw + gx]; sx += gx * v; sw += v; } if (a < hx0) hx0 = a; if (b > hx1) hx1 = b; }
      st.head = sw > 0 ? { x: (sx / sw + 0.5) / gw, y: (y0 + (yEnd - y0 + 1) / 2) / gh, w: (hx1 - hx0 + 1) / gw, h: (yEnd - y0 + 1) / gh } : null;
    }
    st.restart = false; st.version++; info.masks++;
  }
  async function run(st, src, now, opts) {
    let bm = null;
    try {
      bm = await createImageBitmap(src, { resizeWidth: st.w, resizeHeight: st.h, resizeQuality: 'low' });
      let mode = opts.mode === 'bright' ? 'bright' : 'person';
      if (mode === 'person' && !seg) mode = 'bright';             // only reached when the model is not installed or failed to start
      if (mode === 'person' && !personMask(st, bm)) mode = 'bright';
      if (mode === 'bright') brightMask(st, bm, opts.cut == null ? 0.12 : opts.cut);
      if (st.mode !== mode) { st.mode = mode; st.restart = true; st.was.fill(0); }       // switched: take the new mask as it is, no blending with the old kind
      st.lag = performance.now() - now;
      finish(st, performance.now());
    } catch (e) { if (!st.err) { st.err = 1; console.warn('cutout: ' + (e && e.message || e)); } }
    finally { if (bm && bm.close) bm.close(); st.busy = false; }
  }
  // The newest mask for this picture (or null while the first one is still being made).
  //   src: a canvas or video. key: any text that tells this user of the mask apart from others. opts: { mode: 'person' | 'bright', cut }
  // Returns { data (0..255, w*h, row 0 = top), w, h, version, mode, area, box, head, grid, motion, gw, gh, lag }
  function mask(src, key, now, opts) {
    opts = opts || {};
    const sw = src.videoWidth || src.width, sh = src.videoHeight || src.height; if (!sw || !sh) return null;
    const st = stateFor(key, MW, Math.max(16, Math.round(MW * sh / sw / 2) * 2));
    st.used = now;
    // people were asked for and the model is still getting ready: hand out nothing (the effect stays black) rather than a wrong mask of the whole room
    if (opts.mode !== 'bright' && !seg && (info.model === 'not loaded' || info.model === 'loading')) { load(); return null; }
    if (opts.mode !== 'bright' && seg && st.mode === 'bright' && !st.busy) { st.version = 0; st.mode = ''; }   // an old bright-shapes mask is not shown as people
    if (!st.busy && now - st.lastReq >= 31) { st.busy = true; st.lastReq = now; run(st, src, now, opts); }
    return st.version && (opts.mode === 'bright' ? st.mode === 'bright' : true) ? st : null;
  }
  VJ.onFrame((now) => { states.forEach((st, key) => { if (!st.busy && now - st.used > 3000) states.delete(key); }); });
  VJ.cutout = { info, mask, load, ready: () => !!seg, release: (key) => states.delete(key), count: () => states.size };
})();
