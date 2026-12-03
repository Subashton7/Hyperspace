// ROUTING MAP recorder (2026-12-02). Every place HYPERSPACE picks which chip does a piece of work (the CPU, the built-in
// graphics, or the graphics card) writes one line here: the job, where it went, where it used to go (the old default),
// why, and when. The ROUTING MAP box (renderer/route-map.js, opened from DEEP SCAN) draws them.
// Plain Node, no Electron, so src/phone-jobs.js can use it in its tests too. Only the last 200 are kept, in memory.
const MAX = 200;
const entries = [];
let seq = 0;
const LANES = ['cpu', 'igpu', 'gpu'];

// route({ job, to, was, why, key }): to/was are 'cpu' | 'igpu' | 'gpu'. `key` (optional) lets a repeating job
// (a new SHRINK every few minutes) refresh one line with a counter instead of filling the list with copies.
function route(e) {
  try {
    if (!e || !LANES.includes(e.to)) return;
    const was = LANES.includes(e.was) ? e.was : e.to;
    const now = Date.now();
    const last = e.key && entries.find((x) => x.key === e.key && x.to === e.to && x.why === e.why);
    if (last) { last.count++; last.t = now; entries.splice(entries.indexOf(last), 1); entries.push(last); return; }
    entries.push({ id: ++seq, t: now, job: String(e.job || '?').slice(0, 80), to: e.to, was, why: String(e.why || '').slice(0, 300), key: e.key || null, count: 1 });
    if (entries.length > MAX) entries.splice(0, entries.length - MAX);
  } catch { /* a log must never break the job */ }
}

// What the box shows: newest first, plus the standing rules (the app's usual choices, true before any job runs).
const RULES = [
  { id: 'ui', job: 'Drawing the HYPERSPACE window', to: 'igpu', was: 'gpu', why: 'The laptop screen is wired to the built-in graphics. Drawing there uses about 18% instead of 50%, and leaves the graphics card free for games.' },
  { id: 'ui-wall', job: 'Drawing with Spout or the live wallpaper on', to: 'gpu', was: 'gpu', why: 'They render 4K video off-screen, which the built-in graphics cannot carry, so the card stays.' },
  { id: 'lite', job: 'Drawing in LITE mode', to: 'cpu', was: 'igpu', why: 'LITE switches the graphics process off. It is the biggest single memory saving when the laptop is busy.' },
  { id: 'safe', job: 'Drawing after a graphics crash (safe drawing)', to: 'cpu', was: 'gpu', why: 'If the graphics process dies, HYPERSPACE restarts and draws in software so it stays up.' },
  { id: 'shrink', job: 'Phone SHRINK (smaller video copy)', to: 'gpu', was: 'cpu', why: 'The graphics card has a free video encoder, about 5x faster, and the CPU stays cool. Falls back to the CPU if the card is missing.' },
  { id: 'vjconv', job: 'VJ PLAYER clip conversion', to: 'gpu', was: 'cpu', why: 'Same free video encoder on the card: faster, and the CPU stays free for the show. Clips with see-through parts still use the CPU (no card version).' },
  { id: 'hap', job: 'HAP video encode (VIDEO BENCH)', to: 'cpu', was: 'cpu', why: 'The HAP format has no graphics-card encoder, so it runs on the CPU at low priority.' },
  { id: 'spout', job: 'Spout texture to Resolume / OBS', to: 'gpu', was: 'gpu', why: 'The picture must sit on the same graphics chip as the program receiving it. It prefers the card and falls back to the other chip.' },
  { id: 'audio', job: 'Phone AUDIO (clip to MP3)', to: 'cpu', was: 'cpu', why: 'MP3 encoding has no graphics-card version, and it is quick anyway.' },
  { id: 'telemetry', job: 'Reading CPU / card temperatures', to: 'cpu', was: 'cpu', why: 'Sensor reads are tiny and run on the CPU (HyperCore helper).' },
];

function snapshot(live) {
  return { entries: entries.slice().reverse(), rules: RULES, live: live || null, now: Date.now() };
}

module.exports = { route, snapshot, RULES, _entries: entries };
