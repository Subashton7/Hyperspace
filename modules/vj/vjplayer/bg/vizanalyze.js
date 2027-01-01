'use strict';
/* vizanalyze.js: VJ VISUALIZER analysis (plain Node, no Electron, so the app and a one-off batch run share it).
   One low-res ffmpeg pass over the picture + one over the sound gives a "feature curve" every STEP seconds:
     bri = brightness, sat = colour, mot = movement between pictures, fla = flashes (sudden brightness jumps),
     rms = loudness, bass = low end, flux = hits/onsets (only when the sound is not silent).
   The curves are saved as one small JSON per video (key = path + size + modified time), outside AppData.
   Turning curves into CHILL / BUILD / DROP... sections is done by vizlabel.js, so labels can be re-tuned without re-analysing. */
const fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const { spawn } = require('child_process');

const VERSION = 1;
const STEP = 0.5;          // seconds per feature value
const VFPS = 4;            // pictures looked at per second
const AR = 8000;           // sound sample rate for analysis
const SILENT_DB = -50;     // whole-track loudness below this = treat as no sound (loop packs carry dead audio)

function defaultDir() { return process.env.VJ_VIZ_DIR || path.join(os.homedir(), 'Documents', 'VJ Player', 'Visualizer'); }
function keyFor(src, st) { return crypto.createHash('sha1').update(String(src).toLowerCase() + '|' + st.size + '|' + Math.round(st.mtimeMs)).digest('hex').slice(0, 16); }
function statOf(src) { try { const st = fs.statSync(src); return st.isFile() ? st : null; } catch (e) { return null; } }
function cachePath(dir, src) { const st = statOf(src); return st ? path.join(dir, keyFor(src, st) + '.json') : null; }
function readCached(dir, src) { const p = cachePath(dir, src); if (!p) return null; try { const j = JSON.parse(fs.readFileSync(p, 'utf8')); return j.v === VERSION ? j : null; } catch (e) { return null; } }

let findTool = (n) => n;
try { findTool = require('./convert.js').findTool || findTool; } catch (e) {}

const kids = new Set();
function run(args, onData, onErr) {
  return new Promise((res) => {
    const p = spawn(findTool('ffmpeg'), args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    kids.add(p);
    try { os.setPriority(p.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (e) {}
    let err = '';
    p.stdout.on('data', onData);
    p.stderr.on('data', (d) => { err += d; if (onErr) onErr(String(d)); if (err.length > 20000) err = err.slice(-8000); });
    p.on('error', (e) => { kids.delete(p); res({ code: -1, err: String(e) }); });
    p.on('close', (code) => { kids.delete(p); res({ code, err }); });
  });
}
function killAll() { for (const p of kids) { try { p.kill(); } catch (e) {} } kids.clear(); }

function probe(src) {
  return new Promise((res) => {
    const p = spawn(findTool('ffprobe'), ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type', '-of', 'json', src], { windowsHide: true });
    kids.add(p);
    let out = ''; p.stdout.on('data', d => out += d); p.on('error', () => { kids.delete(p); res(null); });
    p.on('close', () => { kids.delete(p); try { const j = JSON.parse(out); res({ dur: +j.format.duration || 0, audio: (j.streams || []).some(s => s.codec_type === 'audio'), video: (j.streams || []).some(s => s.codec_type === 'video') }); } catch (e) { res(null); } });
  });
}

/* ---- picture pass: 32x18 RGB at VFPS -> per-step brightness / colour / movement / flash (0..255) ---- */
async function videoPass(src, dur, onPct, pre) {
  const W = 32, H = 18, FB = W * H * 3, per = Math.round(STEP * VFPS);
  const n = Math.max(1, Math.ceil(dur / STEP));
  const bri = new Array(n).fill(0), sat = new Array(n).fill(0), mot = new Array(n).fill(0), fla = new Array(n).fill(0), cnt = new Array(n).fill(0);
  let buf = Buffer.alloc(0), frame = 0, prev = null, prevL = null;
  const r = await run(['-hide_banner', '-v', 'error', '-threads', '2', '-i', src, '-map', '0:v:0', '-an', '-vf', `${pre || ''}fps=${VFPS},scale=${W}:${H}:flags=area,format=rgb24`, '-f', 'rawvideo', 'pipe:1'], (d) => {
    buf = buf.length ? Buffer.concat([buf, d]) : d;
    while (buf.length >= FB) {
      const f = buf.subarray(0, FB); buf = buf.subarray(FB);
      let L = 0, Sx = 0, M = 0;
      for (let i = 0; i < FB; i += 3) {
        const R = f[i], G = f[i + 1], B = f[i + 2];
        const mx = Math.max(R, G, B), mn = Math.min(R, G, B);
        L += 0.299 * R + 0.587 * G + 0.114 * B; Sx += mx - mn;
        if (prev) M += Math.abs(R - prev[i]) + Math.abs(G - prev[i + 1]) + Math.abs(B - prev[i + 2]);
      }
      const px = W * H; L /= px; Sx /= px; M = prev ? M / (px * 3) : 0;
      const k = Math.min(n - 1, Math.floor(frame / per));
      bri[k] += L; sat[k] += Sx; mot[k] += M; cnt[k]++;
      if (prevL != null) fla[k] = Math.max(fla[k], Math.abs(L - prevL));
      prev = Buffer.from(f); prevL = L; frame++;
      if (onPct && frame % 40 === 0) onPct(Math.min(0.99, frame / (dur * VFPS)));
    }
  });
  if (!frame && !pre) return videoPass(src, dur, onPct, 'setparams=colorspace=bt709:range=pc,'); // e.g. DXV packs in YCgCo colours: tag them so the scaler accepts them (colours a bit off, energy fine)
  if (!frame) return { ok: false, err: (r.err || 'no pictures').trim().split('\n').pop() };
  for (let k = 0; k < n; k++) { if (cnt[k]) { bri[k] /= cnt[k]; sat[k] /= cnt[k]; mot[k] /= cnt[k]; } else if (k) { bri[k] = bri[k - 1]; sat[k] = sat[k - 1]; mot[k] = mot[k - 1]; fla[k] = fla[k - 1]; } }
  return { ok: true, bri, sat, mot, fla };
}

/* ---- sound pass: mono 8 kHz -> per-step loudness (dB), bass (dB), onset flux ---- */
async function audioPass(src, dur) {
  const SP = Math.round(AR * STEP), SUB = AR / 20; // 50 ms sub-windows for onsets
  const n = Math.max(1, Math.ceil(dur / STEP));
  const rms = new Array(n).fill(-90), bass = new Array(n).fill(-90), flux = new Array(n).fill(0);
  let carry = Buffer.alloc(0), idx = 0, lp = 0, sq = 0, bq = 0, subSq = 0, subN = 0, lastSub = 0, fl = 0, total = 0, totalN = 0;
  const a = 1 - Math.exp(-2 * Math.PI * 150 / AR); // one-pole low-pass ~150 Hz
  const r = await run(['-hide_banner', '-v', 'error', '-i', src, '-map', '0:a:0', '-vn', '-ac', '1', '-ar', String(AR), '-f', 's16le', 'pipe:1'], (d) => {
    const b = carry.length ? Buffer.concat([carry, d]) : d; const usable = b.length & ~1;
    for (let o = 0; o < usable; o += 2) {
      const x = b.readInt16LE(o) / 32768; lp += a * (x - lp);
      sq += x * x; bq += lp * lp; subSq += x * x; subN++;
      if (subN >= SUB) { const s = Math.sqrt(subSq / subN); fl += Math.max(0, s - lastSub); lastSub = s; subSq = 0; subN = 0; }
      idx++;
      if (idx % SP === 0) {
        const k = idx / SP - 1; if (k < n) { rms[k] = 10 * Math.log10(sq / SP + 1e-9); bass[k] = 10 * Math.log10(bq / SP + 1e-9); flux[k] = fl; }
        total += sq; totalN += SP; sq = 0; bq = 0; fl = 0;
      }
    }
    carry = b.subarray(usable);
  });
  if (!totalN) return { ok: false, silent: true, err: r.err };
  const db = 10 * Math.log10(total / totalN + 1e-9);
  return { ok: true, silent: db < SILENT_DB, db, rms, bass, flux };
}

const q = (arr, f) => arr.map(v => Math.round(f(v)));
async function analyze(src, opts = {}) {
  const dir = opts.dir || defaultDir();
  const st = statOf(src); if (!st) return { ok: false, status: 'missing', err: 'File not found (drive unplugged?)' };
  const t0 = Date.now();
  const pr = await probe(src); if (!pr || !pr.video || !(pr.dur > 0)) return { ok: false, status: 'broken', err: 'Cannot read this file' };
  const v = await videoPass(src, pr.dur, opts.onPct); if (!v.ok) return { ok: false, status: 'broken', err: v.err };
  let au = null; if (pr.audio && !opts.noAudio) { au = await audioPass(src, pr.dur); if (!au.ok) au = null; }
  const sound = !!(au && !au.silent);
  const out = {
    v: VERSION, src, name: path.basename(src).replace(/\.[^.]+$/, ''), size: st.size, mtime: Math.round(st.mtimeMs), dur: pr.dur, step: STEP,
    sound, soundDb: au ? Math.round(au.db * 10) / 10 : null, analyzedAt: Date.now(), took: Date.now() - t0,
    f: {
      bri: q(v.bri, x => x), sat: q(v.sat, x => x), mot: q(v.mot, x => Math.min(255, x * 4)), fla: q(v.fla, x => Math.min(255, x * 2)),
      rms: sound ? q(au.rms, x => Math.max(0, Math.min(255, (x + 70) * 3.4))) : null,   // 0 = -70 dB, 255 = +5 dB
      bass: sound ? q(au.bass, x => Math.max(0, Math.min(255, (x + 70) * 3.4))) : null,
      flux: sound ? q(au.flux, x => Math.min(255, x * 60)) : null
    }
  };
  fs.mkdirSync(dir, { recursive: true });
  const p = path.join(dir, keyFor(src, st) + '.json'), tmp = p + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(out)); fs.renameSync(tmp, p);
  return { ok: true, status: 'done', data: out };
}

module.exports = { VERSION, STEP, analyze, readCached, cachePath, defaultDir, killAll, statOf };

/* batch: node vizanalyze.js <list.txt with one path per line>   (skips files already analysed) */
if (require.main === module) {
  (async () => {
    const list = fs.readFileSync(process.argv[2], 'utf8').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    const dir = defaultDir(); let i = 0;
    for (const src of list) {
      i++;
      if (readCached(dir, src)) { console.log(`[${i}/${list.length}] cached  ${path.basename(src)}`); continue; }
      const r = await analyze(src, { dir });
      console.log(`[${i}/${list.length}] ${r.status.padEnd(7)} ${path.basename(src)}${r.ok ? '  ' + Math.round(r.data.dur) + 's in ' + Math.round(r.data.took / 1000) + 's' + (r.data.sound ? ' +sound' : '') : '  ' + (r.err || '')}`);
    }
  })();
}
