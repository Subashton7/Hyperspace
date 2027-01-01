// GUITAR on the phone (modules/guitar): one read-only call, phoneGuitar(). It sends the module's own teaching material, worked out
// from lessons.js and theory.js: the lesson path, the built-in songs (chords over words), chord shapes, the tunings. It takes
// no input and reads nothing of the player's: the personal plan, ticks, practice log and best scores live in the laptop window's
// own storage (localStorage "hs-guitar-v1"), which the main process cannot read, so they are NOT on the phone. No tab search
// and no internet from here. The microphone tuner is not here (a phone page on http cannot use the microphone).
// Looked up by name when called: a laptop without the GUITAR module says "no such call" and the phone hides the page.
const path = require('path');
const TYPES = [['', 'MAJOR'], ['m', 'MINOR'], ['7', '7TH'], ['m7', 'MINOR 7'], ['maj7', 'MAJOR 7'], ['sus2', 'SUS 2'], ['sus4', 'SUS 4'], ['add9', 'ADD 9'], ['5', 'POWER'], ['6', '6TH'], ['m6', 'MINOR 6'], ['dim', 'DIM'], ['aug', 'AUG']];
const s = (v, n) => String(v == null ? '' : v).slice(0, n);

function build(dir) {
  const LS = require(path.join(dir, 'lessons.js')), G = require(path.join(dir, 'theory.js'));
  const chords = {};
  const add = (name) => {
    if (chords[name]) return;
    const c = G.parseChord(name); if (!c) return;
    chords[name] = G.shapesFor(c.root, c.family).slice(0, 3).map((x) => ({ f: x.frets.map((n) => +n | 0), d: x.d, b: x.barre || 0, o: x.open ? 1 : 0 }));
  };
  const lessons = LS.LESSONS.map((l) => {
    (l.chords || []).forEach(add);
    return { id: s(l.id, 40), stage: l.stage, title: s(l.title, 80), mins: l.mins | 0, why: s(l.why, 400), steps: (l.steps || []).slice(0, 12).map((x) => s(x, 500)), chords: (l.chords || []).slice(0, 8).map((x) => s(x, 12)),
      drill: l.drill ? s(l.drill.kind, 20) : '', song: l.song ? s(l.song, 40) : '', scale: l.scale ? `${s(l.scale.key, 4)} ${s(l.scale.type, 20)}` : '' };
  });
  const songs = LS.SONGS.map((so) => {
    const p = G.parse(so.text, { key: so.key });
    p.lines.forEach((ln) => { if (ln.kind === 'chords') ln.chords.forEach((c) => add(c.name)); });
    return { id: s(so.id, 40), title: s(so.title, 80), artist: s(so.artist, 80), key: s(so.key, 6), bpm: so.bpm | 0, feel: s(so.feel, 120),
      lines: p.lines.slice(0, 200).map((ln) => (ln.kind === 'chords' ? { k: 'c', ch: ln.chords.map((c) => ({ n: s(c.name, 12), c: c.col | 0 })), ly: ln.lyric == null ? '' : s(ln.lyric, 200) } : ln.kind === 'section' ? { k: 's', t: s(ln.text, 40) } : ln.kind === 'blank' ? { k: 'b' } : { k: 't', t: s(ln.text || '', 200) })) };
  });
  const roots = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((pc) => G.nameOf(pc));
  for (const r of roots) for (const [suf] of TYPES) add(r + suf);
  return { lessons, songs, chords, roots, types: TYPES.map(([suf, label]) => ({ suf, label })), tunings: G.TUNINGS.map((t) => ({ id: s(t.id, 20), name: s(t.name, 30), notes: t.notes.map((x) => s(x, 4)) })),
    stages: ['FIRST SOUNDS', 'RHYTHM AND SONGS', 'LEAD AND COLOUR', 'GOING FURTHER'] };
}

module.exports = function phoneGuitar({ api, dir }) {
  let built = null;
  return {
    phoneGuitar: async () => {
      if (typeof api.guitarSources !== 'function') throw new Error('no such call'); // the guitar module is not installed
      if (!built) built = build(dir || path.join(__dirname, '..', 'modules', 'guitar'));
      return { t: Date.now(), ...built };
    },
  };
};
module.exports.build = build;
