'use strict';
// Fingerprint + match worker for Now Playing (offline, Shazam-style constellation hashing).
// Input audio is 8 kHz mono float. Commands: fp (make hashes), build (load index from IndexedDB), match (name a clip).
const SR = 8000, N = 512, HOP = 256, FPS = SR / HOP;      // 31.25 frames per second
const LO = 3, HI = 250, NB = HI - LO + 1;                  // bins 3..250 (about 47 Hz to 3.9 kHz)
const K_PER_SEC = 7, FAN = 3, DT_MIN = 2, DT_MAX = 100;
const HASH_BITS = 23;
const TBITS = 18, TMASK = (1 << TBITS) - 1;
const BIN = 4;                                             // offset histogram bin, frames (128 ms)
const RATES = [0.90, 0.92, 0.94, 0.96, 0.98, 1.0, 1.02, 1.04, 1.06, 1.08, 1.10];

// ---------- FFT (radix 2, in place)
const win = new Float32Array(N), cosT = new Float32Array(N / 2), sinT = new Float32Array(N / 2), rev = new Uint16Array(N);
for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1));
for (let i = 0; i < N / 2; i++) { cosT[i] = Math.cos(2 * Math.PI * i / N); sinT[i] = -Math.sin(2 * Math.PI * i / N); }
for (let i = 0; i < N; i++) { let r = 0, x = i; for (let b = 0; b < 9; b++) { r = (r << 1) | (x & 1); x >>= 1; } rev[i] = r; }
const re = new Float32Array(N), im = new Float32Array(N);
function fft() {
  for (let i = 0; i < N; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let size = 2; size <= N; size <<= 1) {
    const half = size >> 1, step = N / size;
    for (let i = 0; i < N; i += size) {
      for (let j = 0, k = 0; j < half; j++, k += step) {
        const a = i + j, b = a + half;
        const tr = re[b] * cosT[k] - im[b] * sinT[k], ti = re[b] * sinT[k] + im[b] * cosT[k];
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
      }
    }
  }
}

// ---------- landmarks: constellation peaks paired with the next few peaks
function landmarks(x) {
  const frames = Math.max(0, Math.floor((x.length - N) / HOP) + 1);
  if (frames < 8) return { n: 0, f1: [], f2: [], dt: [], t1: [] };
  const S = new Float32Array(frames * NB), mu = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    const o = f * HOP; for (let i = 0; i < N; i++) { re[i] = x[o + i] * win[i]; im[i] = 0; }
    fft(); let sum = 0;
    for (let b = 0; b < NB; b++) { const k = b + LO; const v = Math.log(re[k] * re[k] + im[k] * im[k] + 1e-6); S[f * NB + b] = v; sum += v; }
    mu[f] = sum / NB;
  }
  // max filter over frequency (+-6 bins), then over time (+-2 frames): a point is a peak when it equals its neighbourhood max
  const A = new Float32Array(frames * NB);
  for (let f = 0; f < frames; f++) { const o = f * NB; for (let b = 0; b < NB; b++) { let m = -1e9; const a = Math.max(0, b - 6), z = Math.min(NB - 1, b + 6); for (let q = a; q <= z; q++) if (S[o + q] > m) m = S[o + q]; A[o + b] = m; } }
  const cand = [];
  for (let f = 0; f < frames; f++) {
    const o = f * NB, f0 = Math.max(0, f - 2), f1 = Math.min(frames - 1, f + 2);
    for (let b = 0; b < NB; b++) {
      const v = S[o + b]; if (v < mu[f] + 1.0) continue;
      let ok = true; for (let q = f0; q <= f1; q++) if (A[q * NB + b] > v) { ok = false; break; }
      if (ok) cand.push([f, b + LO, v]);
    }
  }
  // keep the strongest K per second
  const per = Math.round(FPS), byBlock = new Map();
  for (const c of cand) { const k = Math.floor(c[0] / per); let a = byBlock.get(k); if (!a) byBlock.set(k, a = []); a.push(c); }
  const peaks = [];
  byBlock.forEach(a => { a.sort((p, q) => q[2] - p[2]); for (let i = 0; i < Math.min(K_PER_SEC, a.length); i++) peaks.push(a[i]); });
  peaks.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const f1 = [], f2 = [], dt = [], t1 = [];
  for (let i = 0; i < peaks.length; i++) {
    let n = 0;
    for (let j = i + 1; j < peaks.length && n < FAN; j++) {
      const d = peaks[j][0] - peaks[i][0]; if (d > DT_MAX) break; if (d < DT_MIN) continue;
      if (Math.abs(peaks[j][1] - peaks[i][1]) < 2) continue; // sustained notes make useless, over-common hashes
      f1.push(peaks[i][1]); f2.push(peaks[j][1]); dt.push(d); t1.push(peaks[i][0]); n++;
    }
  }
  return { n: f1.length, f1, f2, dt, t1 };
}
const hashOf = (a, b, d) => ((a << 15) | (b << 7) | d) >>> 0;

// ---------- index (compressed rows): start[h]..start[h+1] -> packed (track << 18 | frame)
let idx = null;
function openDb() {
  return new Promise((ok, bad) => { const r = indexedDB.open('vj-np', 1); r.onupgradeneeded = () => { const d = r.result; if (!d.objectStoreNames.contains('tracks')) d.createObjectStore('tracks', { keyPath: 'k' }); if (!d.objectStoreNames.contains('fp')) d.createObjectStore('fp', { keyPath: 'k' }); }; r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error); });
}
async function build() {
  const db = await openDb(); const rows = [];
  await new Promise((ok, bad) => { const c = db.transaction('fp').objectStore('fp').openCursor(); c.onsuccess = () => { const cur = c.result; if (!cur) return ok(); rows.push(cur.value); cur.continue(); }; c.onerror = () => bad(c.error); });
  db.close();
  const keys = [], bufs = []; let total = 0;
  for (const r of rows) { if (keys.length >= 16383) break; const u = new Uint32Array(r.buf); keys.push(r.k); bufs.push(u); total += u.length >> 1; }
  const start = new Uint32Array((1 << HASH_BITS) + 1), ent = new Uint32Array(total);
  for (const u of bufs) for (let i = 0; i < u.length; i += 2) start[u[i] + 1]++;
  for (let i = 1; i < start.length; i++) start[i] += start[i - 1];
  const fill = start.slice(0, 1 << HASH_BITS);
  bufs.forEach((u, id) => { for (let i = 0; i < u.length; i += 2) ent[fill[u[i]]++] = ((id << TBITS) | (u[i + 1] & TMASK)) >>> 0; });
  idx = { start, ent, keys };
  return { tracks: keys.length, entries: total };
}

// ---------- matching: try tempo / pitch hypotheses, vote for (track, time offset)
function match(x, minVotes) {
  const L = landmarks(x); if (!idx || L.n < 8) return { ok: false, reason: idx ? 'too little sound' : 'no index', landmarks: L.n };
  const { start, ent, keys } = idx; const MASK = (1 << HASH_BITS) - 1;
  const perTrack = new Map(); // track -> {votes, rate, mode, bin}
  for (const r of RATES) for (const mode of (r === 1 ? ['same'] : ['tempo', 'vinyl'])) {
    const fr = mode === 'vinyl' ? 1 / r : 1; const local = new Map();
    for (let i = 0; i < L.n; i++) {
      const fa = L.f1[i] * fr, fb = L.f2[i] * fr, dq = L.dt[i] * r;
      const da = [Math.floor(dq), Math.ceil(dq)]; if (da[0] === da[1]) da.length = 1;
      const fs1 = [Math.round(fa) - 1, Math.round(fa), Math.round(fa) + 1], fs2 = [Math.round(fb) - 1, Math.round(fb), Math.round(fb) + 1];
      const tq = L.t1[i] * r;
      for (const a of fs1) { if (a < LO || a > HI) continue; for (const b of fs2) { if (b < LO || b > HI) continue; for (const d of da) {
        if (d < 1 || d > 127) continue; const h = hashOf(a, b, d) & MASK; const e1 = start[h + 1]; const len = e1 - start[h]; if (len > 60) continue; const w = len <= 6 ? 1 : 6 / len;
        for (let p = start[h]; p < e1; p++) {
          const v = ent[p]; const tr = v >>> TBITS, td = v & TMASK; const bin = Math.floor((td - tq) / BIN) + 8192;
          const key = tr * 16384 + bin; local.set(key, (local.get(key) || 0) + w);
        }
      } } }
    }
    local.forEach((c, key) => {
      const s = c + (local.get(key + 1) || 0); const tr = Math.floor(key / 16384), bin = key - tr * 16384 - 8192;
      const cur = perTrack.get(tr); if (!cur || s > cur.votes) perTrack.set(tr, { votes: s, rate: r, mode, bin });
    });
  }
  let best = null, second = 0;
  perTrack.forEach((v, tr) => { if (!best || v.votes > best.votes) { if (best) second = Math.max(second, best.votes); best = { ...v, tr }; } else if (v.votes > second) second = v.votes; });
  if (!best) return { ok: false, reason: 'no hits', landmarks: L.n };
  const conf = Math.max(0, Math.min(1, 1 - (second + 3) / (best.votes + 3)));
  const ok = best.votes >= (minVotes || 10) && best.votes >= second * 1.8;
  return { ok, key: keys[best.tr], votes: best.votes, second, conf, rate: best.rate, mode: best.mode, offsetSec: best.bin * BIN / FPS, landmarks: L.n };
}

self.onmessage = async (e) => {
  const m = e.data;
  try {
    if (m.cmd === 'fp') {
      const L = landmarks(m.samples); const out = new Uint32Array(L.n * 2);
      for (let i = 0; i < L.n; i++) { out[2 * i] = hashOf(L.f1[i], L.f2[i], L.dt[i]); out[2 * i + 1] = L.t1[i]; }
      self.postMessage({ id: m.id, ok: true, pairs: out.buffer, seconds: m.samples.length / SR }, [out.buffer]);
    } else if (m.cmd === 'build') { self.postMessage({ id: m.id, ok: true, ...(await build()) }); }
    else if (m.cmd === 'match') { self.postMessage({ id: m.id, ...match(m.samples, m.minVotes) }); }
    else self.postMessage({ id: m.id, ok: false, reason: 'unknown command' });
  } catch (err) { self.postMessage({ id: m.id, ok: false, reason: String(err && err.message || err) }); }
};
