// VISUALS (MUSIC > VISUALS) reaction check, run by the RED PILL test driver (hidden, off-screen, throwaway profile, no sound, core not needed):
//   QUIET=1 node scripts/redpill-test/driver.js scripts/test-vj-react.js --profile <empty folder> --env VJ_OUT=<folder>
// It sends SYNTHETIC 'audio' events (what HyperCore sends) into the real VISUALS page: silence, then a 120 bpm beat, then silence
// again, and measures the rendered frames (mean brightness, how much that brightness moves, frame-to-frame change).
// Real-device capture is NOT exercised here (a synthetic event is not WASAPI).
const fs = require('fs'), path = require('path');
module.exports = async (h) => {
  const list = [], ok = (name, pass, detail) => list.push({ name, pass: !!pass, detail: pass ? undefined : String(detail) });
  const J = async (x) => JSON.parse(await h.js(`JSON.stringify(${x})`));
  const out = process.env.VJ_OUT;
  await h.wait(7000);
  await h.js(`document.querySelectorAll('#rp, #hsw').forEach((e) => e.remove())`);
  await h.js(`showView('vj')`); await h.wait(3500);
  ok('VISUALS is showing', await h.js(`HS.inVJ()`), await h.js('HS.view'));
  const send = (d) => h.win.webContents.send('ev', 'audio', d);
  const spec = (k) => Array.from({ length: 48 }, (_, i) => Math.round(255 * Math.max(0, k * (1 - i / 60))));
  const SILENT = { b: [0, 0, 0, 0], s: spec(0), beat: false, n: 0, silent: true, lv: 0, dev: 'Test Speakers', fb: false, err: null };
  let t0 = 0, beatN = 0;
  const music = (t) => { const ph = (t % 500) / 500, pulse = Math.exp(-ph * 4), beat = ph < 0.032; if (beat) beatN++; // 120 bpm kick
    return { b: [0.35 + 0.6 * pulse, 0.45 + 0.2 * pulse, 0.3 + 0.1 * pulse, 0.4 + 0.3 * pulse], s: spec(0.4 + 0.6 * pulse), beat, n: beatN, silent: false, lv: 0.12 + 0.1 * pulse, dev: 'Test Speakers', fb: false, err: null }; };
  const frames = async (kind, ms) => {
    const r = await J(`(() => { const b = document.getElementById('vj-stage').getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; })()`);
    const feed = setInterval(() => send(kind === 'music' ? music(Date.now() - t0) : SILENT), 16);
    const end = Date.now() + ms, lum = [], diffs = []; let prev = null;
    while (Date.now() < end) {
      const img = await h.win.webContents.capturePage({ x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.w), height: Math.round(r.h) });
      const sz = img.getSize(), bm = img.toBitmap(), step = 4 * 7; let s = 0, n = 0; const cur = new Uint8Array(Math.ceil(bm.length / step));
      for (let i = 0, k = 0; i < bm.length; i += step, k++) { const y = (bm[i] * 0.114 + bm[i + 1] * 0.587 + bm[i + 2] * 0.299); cur[k] = y; s += y; n++; }
      lum.push(s / n);
      if (prev) { let d = 0; for (let k = 0; k < cur.length; k++) d += Math.abs(cur[k] - prev[k]); diffs.push(d / cur.length); }
      prev = cur;
    }
    clearInterval(feed);
    const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length, sd = (a) => Math.sqrt(mean(a.map((x) => (x - mean(a)) ** 2)));
    return { frames: lum.length, meanLuma: +mean(lum).toFixed(3), lumaSd: +sd(lum).toFixed(3), motion: +mean(diffs).toFixed(3) };
  };
  const result = {};
  const run = async (name, patch) => {
    await h.js(`HS_VJ_SET(${JSON.stringify(patch)})`); await h.wait(600);
    t0 = Date.now(); beatN = 0;
    const s1 = await frames('silence', 3500), s2 = await frames('silence', 3500), m = await frames('music', 5000); // (two silences BEFORE the music: afterwards the bands are still easing down, so a silence after it is not a clean baseline)
    const rel = (a, b) => (a === 0 ? 0 : +(Math.abs(b - a) / Math.abs(a)).toFixed(3));
    result[name] = { silence1: s1, silence1b: s2, music: m,
      musicVsSilence: { luma: +(m.meanLuma - (s1.meanLuma + s2.meanLuma) / 2).toFixed(3), lumaSd: +(m.lumaSd - (s1.lumaSd + s2.lumaSd) / 2).toFixed(3), motionRel: rel((s1.motion + s2.motion) / 2, m.motion), lumaRel: rel((s1.meanLuma + s2.meanLuma) / 2, m.meanLuma) },
      noiseFloor: { luma: +Math.abs(s1.meanLuma - s2.meanLuma).toFixed(3), lumaSd: +Math.abs(s1.lumaSd - s2.lumaSd).toFixed(3), motionRel: rel(s1.motion, s2.motion) } };
    if (out) fs.writeFileSync(path.join(out, name + '.json'), JSON.stringify(result[name], null, 1));
  };
  if (process.env.VJ_AS_LOADED) { // a profile seeded with a real user's saved vj + lite settings: measure them as loaded (after the migration), then with sensitivity put back to what was saved
    result.loadedSettings = JSON.parse(await h.js(`hs.call('config').then((c) => JSON.stringify({ sens: c.vj && c.vj.sensitivity, sensFix: c.vj && c.vj.sensFix, beatFx: c.vj && c.vj.beatFx, theme: c.vj && c.vj.theme, lite: c.lite }))`));
    await run('as-loaded', {});
    await run('before-the-fix-sens-0.2', { sensitivity: 0.2 });
    return { checks: list, result };
  }
  await run('default', { sensitivity: 1, beatFx: false });
  await run('saved-sens-0.2', { sensitivity: 0.2, beatFx: false });
  await run('follow-beat-on', { sensitivity: 1, beatFx: true });
  // status text for synthetic states
  await h.js(`HS_VJ_SET({ sensitivity: 1, beatFx: false })`);
  const states = {};
  await h.js(`HS_VJ_HEAR_PIN({ coreOnline: true, device: 'Test Speakers', error: '' })`); const feed = setInterval(() => send(music(Date.now() - t0)), 16); await h.wait(1500);
  states.hearing = await J(`HS_VJ_HEAR()`); if (out) { await h.shot(path.join(out, 'vj-hearing.png'), 1000); }
  await h.js(`HS_VJ_SET({ sensitivity: 0.2 })`); await h.wait(500); states.lowSens = await J(`(() => { const w = document.querySelector('#vj-hear .vj-hear-warn'); return { hidden: w.hidden, text: w.textContent }; })()`); if (out) await h.shot(path.join(out, 'vj-lowsens.png'), 1000);
  await h.js(`HS_VJ_SET({ sensitivity: 1 })`);
  clearInterval(feed); const q = setInterval(() => send(SILENT), 16); await h.wait(5000); states.quiet = await J(`HS_VJ_HEAR()`); clearInterval(q);
  await h.wait(3000); states.noData = await J(`HS_VJ_HEAR()`);
  await h.js(`HS_VJ_HEAR_PIN({ coreOnline: false })`); await h.wait(300); states.coreOff = await J(`HS_VJ_HEAR()`); if (out) await h.shot(path.join(out, 'vj-helper-off.png'), 1000);
  await h.js(`HS_VJ_HEAR_PIN({ coreOnline: true, error: 'The device is in use' })`); await h.wait(300); states.error = await J(`HS_VJ_HEAR()`);
  await h.js(`HS_VJ_HEAR_PIN(null); HS_VJ_SET({ listen: false })`); await h.wait(300); states.off = await J(`HS_VJ_HEAR()`); await h.js(`HS_VJ_SET({ listen: true })`);
  ok('status: hearing', states.hearing.k === 'ok' && /Hearing: Test Speakers/.test(states.hearing.t), JSON.stringify(states.hearing));
  ok('status: low sensitivity warning shows', states.lowSens.hidden === false && /SENSITIVITY is very low/.test(states.lowSens.text), JSON.stringify(states.lowSens));
  ok('status: no sound', states.quiet.k === 'quiet' && /No sound coming from Test Speakers/.test(states.quiet.t), JSON.stringify(states.quiet));
  ok('status: helper off', states.coreOff.k === 'bad' && /Sound helper not running/.test(states.coreOff.t) && states.coreOff.fix, JSON.stringify(states.coreOff));
  ok('status: error shown', states.error.k === 'bad' && /Cannot listen: The device is in use/.test(states.error.t), JSON.stringify(states.error));
  ok('status: listening off', states.off.k === 'off', JSON.stringify(states.off));
  const d = result.default.musicVsSilence, nf = result.default.noiseFloor;
  ok('default settings: the music visibly changes the picture (brightness at least +25% and swinging, motion at least 1.5x, far above the silence-vs-silence noise)', d.lumaRel >= 0.25 && result.default.music.lumaSd > 1 && d.motionRel >= 0.5 && d.lumaRel > (nf.luma / Math.max(1, result.default.silence1.meanLuma)) * 5 + 0.1, JSON.stringify({ d, nf, music: result.default.music, silence: result.default.silence1 }));
  // does the hearing box cover anything? it sits between the controls header and the controls
  const lay = await J(`(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(), a = r('#vj-hear'), c = r('#vj-controls'), st = r('#vj-stage'); return { hearTop: a.top, hearBottom: a.bottom, ctrlTop: c.top, overlapsControls: a.bottom > c.top + 1, overlapsStage: a.left < st.right && a.right > st.left && a.top < st.bottom && a.bottom > st.top, h: a.height }; })()`);
  ok('the hearing box covers nothing (not the stage, not the controls)', !lay.overlapsControls && !lay.overlapsStage && lay.h > 10, JSON.stringify(lay));
  return { checks: list, result, states, lay };
};
