// GUITAR module checks.
//   node modules/guitar/test.js            music logic + lesson plan (plain Node, a second)
//   npx electron modules/guitar/test.js    also the real page in a HIDDEN window (show:false, never on screen, no sound,
//                                          no mic: the tuner is fed made-up samples): first-run questions, every tab,
//                                          song simplify slider, tuner reading, saved answers surviving a reload.
const assert = require('assert'), path = require('path'), fs = require('fs'), os = require('os');
const G = require('./theory.js');
const L = require('./lessons.js');

// ---------- chords ----------
{
  assert.strictEqual(G.parseChord('F#m7').family, 'm7');
  assert.strictEqual(G.parseChord('Bbmaj7').root, 10);
  assert.strictEqual(G.parseChord('D/F#').bass, 6);
  assert.strictEqual(G.parseChord('Cadd9').family, 'add9');
  assert.strictEqual(G.parseChord('Am I'), null, 'words are not chords');
  assert.strictEqual(G.parseChord('Hello'), null);
  assert.strictEqual(G.transposeName('Am', 2), 'Bm');
  assert.strictEqual(G.transposeName('F#m7', -2), 'Em7');
  assert.strictEqual(G.transposeName('D/F#', -2), 'C/E');
  assert.ok(G.difficulty('Em') < G.difficulty('F'), 'Em is easier than F');
  assert.ok(G.difficulty('F') < G.difficulty('Bbm'), 'mini F is easier than a barre Bbm');
  // every chord gets some shape, and shapes have six strings
  for (const n of ['C', 'C#m', 'Db7', 'Ebmaj7', 'F#5', 'G#dim', 'Abaug', 'Bm7b5', 'E9', 'A13', 'Dm9', 'Gsus2', 'Bb6', 'Cm6', 'Fadd9', 'Em(add9)', 'B7sus4', 'Cdim7']) {
    const s = G.shapeOf(n);
    assert.ok(s && s.frets.length === 6, 'shape for ' + n);
  }
  // shapes sound the right notes (pitch classes in the chord)
  const pcs = (n) => { const s = G.shapeOf(n); return new Set(s.frets.map((f, i) => (f < 0 ? -1 : (G.OPEN_MIDI[i] + f) % 12)).filter((x) => x >= 0)); };
  assert.deepStrictEqual([...pcs('C')].sort((a, b) => a - b), [0, 4, 7]);
  assert.deepStrictEqual([...pcs('Bbm')].sort((a, b) => a - b), [1, 5, 10]);
  assert.deepStrictEqual([...pcs('F#7')].sort((a, b) => a - b), [1, 4, 6, 10]);
}

// ---------- reading and simplifying ----------
const UG = '[Intro]\n[ch]F#m7[/ch] [ch]A[/ch]  [ch]Esus4[/ch]  [ch]B7sus4[/ch]\n\n[Verse 1]\n[tab][ch]F#m7[/ch]          [ch]A[/ch]\n    Today is gonna be the day[/tab]\n[tab]              [ch]Esus4[/ch]                  [ch]B7sus4[/ch]\nThat they\'re gonna throw it back to you[/tab]\n\n[Riff]\ne|-----------------|\nB|-----------------|\nG|-------2---------|\nD|---4-------4-2---|\nA|-4---4-4---------|\nE|-----------------|';
{
  const song = G.parse(UG, { capo: 0, key: 'F#m' });
  const kinds = song.lines.map((l) => l.kind);
  assert.ok(kinds.includes('section') && kinds.includes('chords') && kinds.includes('tab'));
  const v = song.lines.find((l) => l.kind === 'chords' && l.lyric);
  assert.strictEqual(v.lyric.trim(), 'Today is gonna be the day');
  assert.strictEqual(v.chords[1].name, 'A'); assert.strictEqual(v.chords[1].col, 14, 'chord columns survive the markup');
  assert.deepStrictEqual(G.allChords(song), ['F#m7', 'A', 'Esus4', 'B7sus4', 'F#m7', 'A', 'Esus4', 'B7sus4']);

  // 100 = exactly as written
  const full = G.simplify(song, 100);
  assert.strictEqual(full.lines, song.lines); assert.strictEqual(full.capo, 0); assert.strictEqual(full.changed, 0);
  assert.strictEqual(G.toText(full.lines), G.toText(song.lines));
  // close: extensions kept, 7sus4 kept
  const close = G.simplify(song, 70);
  assert.deepStrictEqual(close.chordsUsed, ['F#m7', 'A', 'Esus4', 'B7sus4']);
  // core: triads, capo that makes it easier, riffs moved to the capo
  const core = G.simplify(song, 50);
  assert.ok(core.chordsUsed.every((n) => /^[A-G][#b]?m?$/.test(n)), 'triads only: ' + core.chordsUsed);
  const cost = (names, k) => names.reduce((a, n) => a + G.difficulty(n), 0);
  assert.ok(cost(core.chordsUsed) <= cost(['F#m', 'A', 'E', 'B']), 'never harder than without a capo');
  assert.ok(core.capo <= 2, 'riff with fret 2 notes allows capo 2 at most');
  const riff = core.lines.filter((l) => l.kind === 'tab').map((l) => l.text);
  assert.strictEqual(riff.length, 6);
  for (const r of riff) assert.strictEqual(r.length, 20, 'riff columns stay lined up');
  // first steps: top line only
  const easy = G.simplify(song, 10);
  const r2 = easy.lines.filter((l) => l.kind === 'tab').map((l) => l.text);
  for (let col = 0; col < 20; col++) assert.ok(r2.filter((r) => /\d/.test(r[col])).length <= 1, 'one note per column at first steps');
  // chords never run into each other after renaming
  for (const l of easy.lines.filter((x) => x.kind === 'chords')) for (let k = 1; k < l.chords.length; k++) assert.ok(l.chords[k].col > l.chords[k - 1].col + l.chords[k - 1].name.length - 1);
}
{
  // a capo'd original: names are shapes, sounding pitch is shape + capo
  const s = G.parse('[ch]Em7[/ch] [ch]G[/ch] [ch]Dsus4[/ch] [ch]A7sus4[/ch]', { capo: 2 });
  assert.strictEqual(G.simplify(s, 100).capo, 2);
  const close2 = G.simplify(s, 70);
  assert.strictEqual(close2.capo, 2, '"Close" keeps the written capo');
  assert.deepStrictEqual(close2.chordsUsed, ['Em7', 'G', 'Dsus4', 'A7sus4'], '"Close" keeps the written shapes');
  const x = G.simplify(s, 40);
  assert.ok(x.chordsUsed.every((n) => G.difficulty(n) <= 2), 'stays in open shapes: ' + x.chordsUsed + ' capo ' + x.capo);
  // flat-key song, barre-heavy: first steps finds a capo with open shapes
  const f = G.parse('Bbm   Gb   Db   Ab\nsome words here to sing');
  const y = G.simplify(f, 10);
  assert.ok(y.capo > 0 && y.chordsUsed.every((n) => G.difficulty(n) <= 2.5), 'Bbm Gb Db Ab -> open shapes with a capo: ' + y.chordsUsed + ' capo ' + y.capo);
  // first steps uses easy stand-ins: F -> Fmaj7 when nothing better
  const z = G.simplify(G.parse('C   F   G   C\nwords'), 5);
  assert.ok(z.chordsUsed.includes('Fmaj7') || z.capo > 0, 'F gets easier at first steps');
}
{
  // ChordPro inline
  const s = G.parse(L.SONGS[0].text);
  const l = s.lines.find((x) => x.kind === 'chords');
  assert.ok(l.lyric.startsWith('Amazing grace'), l.lyric);
  assert.strictEqual(l.chords[0].name, 'G');
  // plain chords over words (pasted)
  const p = G.parse('G        C\nHello there friend\n\nNot a chord line at all');
  assert.strictEqual(p.lines[0].kind, 'chords'); assert.strictEqual(p.lines[0].lyric, 'Hello there friend');
  assert.strictEqual(p.lines[2].kind, 'text');
  // every built-in song reads and simplifies
  for (const song of L.SONGS) { const ps = G.parse(song.text, { key: song.key }); assert.ok(G.allChords(ps).length >= 3, song.id); for (const a of [0, 40, 70, 100]) G.simplify(ps, a); }
  assert.strictEqual(G.parse('<script>alert(1)</script>').lines[0].kind, 'text', 'markup stays plain text');
  const rep2 = G.parse('[ch]Am[/ch]   [ch]E7[/ch]   x2\n[ch]C[/ch]');
  assert.strictEqual(rep2.lines.length, 2, 'a chord line with x2 is one line');
  assert.strictEqual(G.toText(rep2.lines).split('\n')[0], 'Am   E7   x2');
  assert.strictEqual(G.toText(G.simplify(rep2, 0).lines).split('\n')[0].trim().endsWith('x2'), true, 'x2 survives simplifying');
}

// ---------- tuner ----------
{
  const SR = 48000, N = 4096;
  const pluck = (f, opts) => { const o = opts || {}; const b = new Float32Array(N); const H = o.h || [1, 1.6, 0.9, 0.6, 0.4, 0.3]; for (let i = 0; i < N; i++) { let v = 0; H.forEach((a, k) => { v += a * Math.sin(2 * Math.PI * f * (k + 1) * i / SR + k); }); b[i] = 0.08 * v * Math.exp(-i / (SR * 0.8)) + (o.noise || 0) * (Math.random() - 0.5); } return b; };
  for (const [note, f] of [['E2', 82.41], ['A2', 110], ['D3', 146.83], ['G3', 196], ['B3', 246.94], ['E4', 329.63], ['D2', 73.42]]) {
    const r = G.detectPitch(pluck(f, { noise: 0.01 }), SR);
    assert.ok(r, 'detects ' + note);
    const cents = 1200 * Math.log2(r.freq / f);
    assert.ok(Math.abs(cents) < 3, `${note}: ${r.freq.toFixed(2)} Hz is ${cents.toFixed(2)} cents off (octave errors would be ±1200)`);
  }
  // a low E with a weak fundamental (strong 2nd harmonic) must still read E2, not E3
  const weak = G.detectPitch(pluck(82.41, { h: [0.3, 1.5, 1, 0.7, 0.5] }), SR);
  assert.ok(Math.abs(1200 * Math.log2(weak.freq / 82.41)) < 5, 'no octave jump on a thin low E: ' + weak.freq);
  // 10 cents flat reads as flat
  const flat = G.detectPitch(pluck(110 * Math.pow(2, -10 / 1200)), SR);
  const ns = G.nearestString(flat.freq, G.TUNINGS[0]);
  assert.strictEqual(ns.note, 'A2'); assert.ok(ns.cents < -7 && ns.cents > -13, 'cents ' + ns.cents);
  assert.strictEqual(G.detectPitch(new Float32Array(N), SR), null, 'silence = no note');
  assert.strictEqual(G.noteOf(440).name, 'A'); assert.strictEqual(G.noteOf(440).octave, 4);
  assert.strictEqual(G.nearestString(75, G.TUNINGS[1]).note, 'D2', 'drop D');
}

// ---------- scales, tips, links, log ----------
{
  const a = G.neckNotes(9, 'pentMinor', 12);
  assert.ok(a.some((n) => n.string === 0 && n.fret === 5 && n.root), 'A on fret 5 of low E');
  assert.ok(G.keyTips('A minor', { genre: 'Blues', bpm: 70 }).join(' ').includes('fret 5'));
  assert.ok(G.keyTips('G', { genre: 'Country' }).length >= 3);
  assert.deepStrictEqual(G.chordsInKey('C'), ['C', 'F', 'G', 'Am', 'Dm', 'Em']);
  const link = G.backingLink('Blues', 'A minor', 80);
  assert.ok(link.startsWith('https://www.youtube.com/results?search_query=') && link.includes('80%20bpm'));
  const log = [{ date: '2026-12-02', minutes: 10 }, { date: '2026-12-03', minutes: 5 }, { date: '2026-12-04', minutes: 20 }];
  assert.strictEqual(G.streak(log, new Date(2026, 11, 4, 12)), 3);
  assert.strictEqual(G.streak(log, new Date(2026, 11, 5, 12)), 3, 'not yet today: streak still counts');
  assert.strictEqual(G.streak(log, new Date(2026, 11, 7, 12)), 0);
}

// ---------- plan ----------
{
  const p = L.buildPlan({ level: 'new', goal: 'improv', minutes: '15', hand: 'left', music: ['blues'] });
  assert.strictEqual(p.order[0], 'meet'); assert.deepStrictEqual(p.done, []); assert.strictEqual(p.left, true);
  assert.ok(p.order.indexOf('penta') < p.order.indexOf('mini-f'), 'soloing goal pulls the pentatonic forward in its stage');
  assert.strictEqual(p.milestones.length, 6);
  const q = L.buildPlan({ level: 'songs', goal: 'write' });
  assert.ok(q.done.includes('cgd') && !q.done.includes('du'), 'a strummer starts at down-up strumming');
  assert.ok(q.accuracy > p.accuracy);
  assert.strictEqual(new Set(p.order).size, L.LESSONS.length, 'every lesson once');
  for (const l of L.LESSONS) { for (const c of l.chords || []) assert.ok(G.shapeOf(c), l.id + ' ' + c); if (l.song) assert.ok(L.SONGS.find((s) => s.id === l.song), l.song); }
}
console.log('guitar logic: ok');

// ---------- the real page, hidden ----------
let electron = null;
try { electron = require('electron'); } catch {}
if (electron && typeof electron === 'object' && electron.app) {
  const { app, BrowserWindow } = electron;
  app.disableHardwareAcceleration();
  app.whenReady().then(async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-guitar-'));
    app.setPath('userData', tmp);
    const win = new BrowserWindow({ show: false, width: 1280, height: 860, webPreferences: { offscreen: true, backgroundThrottling: false } });
    const js = (s) => win.webContents.executeJavaScript(s, true);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const errors = [];
    win.webContents.on('console-message', (e) => { if (e.level === 'error') errors.push(e.message); });
    const shot = async (n) => { win.webContents.invalidate(); await wait(250); const img = await win.webContents.capturePage(); fs.writeFileSync(path.join(os.tmpdir(), `guitar-${n}.png`), img.toPNG()); };
    try {
      await win.loadFile(path.join(__dirname, 'demo.html'));
      await wait(300);
      assert.ok(await js(`!!document.querySelector('#view-guitar .gt-quiz')`), 'first run opens the questions');
      await shot('0-quiz');
      // answer every question
      await js(`(async () => { const W = (ms) => new Promise(r => setTimeout(r, ms));
        const q = () => document.querySelector('#view-guitar .gt-quiz');
        document.querySelector('#view-guitar [data-q=next]').click(); await W(50);
        document.querySelector('#view-guitar .gt-quiz input[type=text]').value = 'Sam';
        document.querySelector('#view-guitar [data-q=next]').click(); await W(50);
        for (let i = 0; i < 8; i++) { const o = q().querySelector('[data-opt]'); if (o) o.click(); await W(30); const nx = q().querySelector('[data-q=next]'); if (nx && !nx.disabled) nx.click(); await W(60); }
        return true; })()`);
      await wait(200);
      const home = await js(`!!document.querySelector('#view-guitar .gt-app') && !document.querySelector('#view-guitar .gt-quiz')`);
      assert.ok(home, 'questions lead into the main screen');
      const saved = JSON.parse(await js(`localStorage.getItem('hs-guitar-v1')`));
      assert.strictEqual(saved.answers.name, 'Sam'); assert.ok(saved.plan && saved.plan.order.length);
      await shot('1-today');
      for (const tab of ['songs', 'find', 'practice', 'tuner', 'backing', 'goals']) {
        await js(`document.querySelector('#view-guitar [data-tab=${tab}]').click()`); await wait(150);
        assert.ok(await js(`!!document.querySelector('#view-guitar .gt-pane[data-pane=${tab}]:not([hidden])')`), tab + ' shows');
        await shot('2-' + tab);
      }
      // songs: open one, move the slider, chords change
      await js(`document.querySelector('#view-guitar [data-tab=songs]').click()`); await wait(100);
      await js(`document.querySelector('#view-guitar [data-song="rising-sun"]').click()`); await wait(200);
      const before = await js(`[...document.querySelectorAll('#view-guitar .gt-sheet .gt-ch')].map(e => e.textContent).join(' ')`);
      await js(`const r = document.querySelector('#view-guitar .gt-acc'); r.value = 100; r.dispatchEvent(new Event('input', { bubbles: true }))`); await wait(150);
      const after = await js(`[...document.querySelectorAll('#view-guitar .gt-sheet .gt-ch')].map(e => e.textContent).join(' ')`);
      assert.ok(after.includes('F') && before.length > 0, 'as recorded shows the F chord: ' + after);
      await shot('3-song');
      // tuner: feed a slightly sharp A string
      await js(`document.querySelector('#view-guitar [data-tab=tuner]').click()`); await wait(100);
      const read = await js(`(() => { const SR = 48000, N = 4096, f = 110 * Math.pow(2, 6/1200), b = new Float32Array(N); for (let i = 0; i < N; i++) b[i] = 0.1 * (Math.sin(2*Math.PI*f*i/SR) + 0.7*Math.sin(4*Math.PI*f*i/SR)); for (let k = 0; k < 12; k++) window.hsGuitarTest.feed(b, SR); return window.hsGuitarTest.reading(); })()`);
      assert.strictEqual(read.note, 'A2'); assert.ok(read.cents > 3 && read.cents < 9, 'tuner cents ' + read.cents);
      await wait(400);
      await shot('4-tuner');
      // leaving the tuner stops its drawing loop
      await js(`document.querySelector('#view-guitar [data-tab=today]').click()`); await wait(100);
      assert.strictEqual(await js(`window.hsGuitarTest.running()`), false, 'tuner loop stops when hidden');
      // backing: filters build a search link
      await js(`document.querySelector('#view-guitar [data-tab=backing]').click()`); await wait(100);
      const href = await js(`document.querySelector('#view-guitar .gt-bt-go').href`);
      assert.ok(/^https:\/\/www\.youtube\.com\/results\?search_query=/.test(href));
      // reload keeps everything
      await win.loadFile(path.join(__dirname, 'demo.html')); await wait(300);
      assert.ok(await js(`!!document.querySelector('#view-guitar .gt-app')`), 'answers survive a restart');
      assert.deepStrictEqual(errors, [], 'no page errors');
      console.log('guitar page: ok (pictures in ' + os.tmpdir() + ')');
    } catch (e) { console.error(e); process.exitCode = 1; }
    app.exit(process.exitCode || 0);
  });
}
