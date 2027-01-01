// GUITAR module: the music side, no page code. Loads in the page (window.hsGuitar) and in Node (require) for tests.
// - notes and chords: parse a chord name, transpose it, find a playable shape and how hard that shape is
// - songs: read a tab / chord sheet (Ultimate Guitar style [ch]..[/ch] markup, ChordPro [Am]inline chords, or plain
//   chords-over-words text) into lines, and SIMPLIFY it for a player's level with one accuracy number (0..100):
//   100 = exactly what was written, lower = fewer extensions, plain triads, a capo that turns barre chords into open
//   shapes, easy stand-ins (F -> Fmaj7), and riffs thinned to their top line
// - tuner: YIN pitch detection on a block of samples, note + cents, nearest string of a tuning
// - scales and keys: notes of a scale, where they sit on the neck, tips for playing over a backing track
// - links: YouTube search links (never fixed video ids, which go dead) for lessons and backing tracks
(function (root) {
  'use strict';
  const SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
  const NICE = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']; // how guitar books usually spell them
  const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const mod12 = (n) => ((n % 12) + 12) % 12;

  function pcOf(name) {
    const m = /^([A-Ga-g])([#b]?)/.exec(String(name || '').trim());
    if (!m) return -1;
    return mod12(PC[m[1].toUpperCase()] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0));
  }
  const nameOf = (pc, flats) => (flats === true ? FLAT : flats === false ? SHARP : NICE)[mod12(pc)];

  // ---------- chords ----------
  // quality families used for shapes and simplifying
  const QUAL = [
    // [regex on the suffix, family, extensions kept at level 2]
    [/^$|^maj$|^M$/, 'maj'], [/^(m|min|-)$/, 'min'], [/^7$|^dom7$/, '7'], [/^(m7|min7|-7)$/, 'm7'],
    [/^(maj7|M7|Δ|Δ7|ma7)$/, 'maj7'], [/^sus2$/, 'sus2'], [/^(sus4|sus)$/, 'sus4'], [/^5$/, '5'],
    [/^(add9|add2|2)$/, 'add9'], [/^(dim|°|o)$/, 'dim'], [/^(dim7|°7|o7)$/, 'dim7'], [/^(aug|\+|\+5)$/, 'aug'],
    [/^(m7b5|ø|ø7|min7b5)$/, 'm7b5'], [/^6$|^maj6$/, '6'], [/^(m6|min6)$/, 'm6'], [/^(9|7\(9\)|9th)$/, '9'],
    [/^(11|13|7#9|7b9|7#11|9sus4|13sus4|7\+|7#5|7b5)$/, 'ext7'], [/^(m9|m11|m13|min9|m7add11|m7\(11\))$/, 'mext'],
    [/^(maj9|maj13|M9|maj7#11|maj11)$/, 'maj9'], [/^(7sus4|7sus|7sus2)$/, '7sus4'], [/^(madd9|m\(add9\)|madd2|m2)$/, 'madd9'],
    [/^(mmaj7|m\(maj7\)|mM7)$/, 'mmaj7'], [/^(add11|add4)$/, 'add11'], [/^(6\/9|69)$/, '69']
  ];
  const SUFFIX = { maj: '', min: 'm', '7': '7', m7: 'm7', maj7: 'maj7', sus2: 'sus2', sus4: 'sus4', '5': '5', add9: 'add9',
    dim: 'dim', dim7: 'dim7', aug: 'aug', m7b5: 'm7b5', '6': '6', m6: 'm6', '9': '9', '7sus4': '7sus4', madd9: 'madd9', mmaj7: 'mmaj7', add11: 'add11', '69': '6/9' };

  const CHORD_RE = /^([A-G])([#b]?)([^\s/]*)(?:\/([A-G][#b]?))?$/;
  function parseChord(name) {
    const s = String(name || '').trim().replace(/♯/g, '#').replace(/♭/g, 'b');
    const m = CHORD_RE.exec(s);
    if (!m) return null;
    const suffix = m[3] || '';
    let family = null;
    for (const [re, fam] of QUAL) if (re.test(suffix)) { family = fam; break; }
    if (!family) {
      if (/^(m|min)/.test(suffix) && !/^maj/.test(suffix)) family = 'mext';
      else if (/^maj/.test(suffix)) family = 'maj9';
      else if (/^(7|9|11|13)/.test(suffix)) family = 'ext7';
      else if (/^sus/.test(suffix)) family = 'sus4';
      else if (/^add/.test(suffix)) family = 'add9';
      else return null; // not a chord we understand (so a word like "Am I" never gets mangled)
    }
    return { root: pcOf(m[1] + m[2]), flat: m[2] === 'b', suffix, family, bass: m[4] ? pcOf(m[4]) : -1, text: s };
  }
  const isChord = (tok) => !!parseChord(tok);
  function chordName(c, flats) {
    const f = flats === undefined ? (c.flat ? true : undefined) : flats;
    const suf = c.suffix !== undefined && c.keepSuffix ? c.suffix : (SUFFIX[c.family] !== undefined ? SUFFIX[c.family] : c.suffix);
    return nameOf(c.root, f) + suf + (c.bass >= 0 ? '/' + nameOf(c.bass, f) : '');
  }
  function transposeName(name, semis, flats) {
    const c = parseChord(name);
    if (!c) return name;
    if (!semis && flats === undefined) return name;
    return chordName({ root: mod12(c.root + semis), family: c.family, suffix: c.suffix, keepSuffix: true, bass: c.bass >= 0 ? mod12(c.bass + semis) : -1, flat: c.flat }, flats);
  }

  // Shapes: frets low E -> high e ('x' = do not play). d = how hard for a new player (1 easy .. 5 barre). Open shapes first.
  const OPEN = {
    maj: { 0: [['x32010', 2]], 2: [['xx0232', 2]], 4: [['022100', 1]], 5: [['xx3211', 3], ['133211', 5]], 7: [['320003', 2], ['320033', 2]], 9: [['x02220', 2]], 11: [['x24442', 5]] },
    min: { 2: [['xx0231', 2]], 4: [['022000', 1]], 9: [['x02210', 1]], 11: [['xx4432', 3], ['x24432', 5]], 6: [['xx4222', 3], ['244222', 5]] },
    '7': { 0: [['x32310', 3]], 2: [['xx0212', 2]], 4: [['020100', 1]], 7: [['320001', 2]], 9: [['x02020', 1]], 11: [['x21202', 3]] },
    m7: { 2: [['xx0211', 2]], 4: [['022030', 1], ['020000', 1]], 9: [['x02010', 1]], 11: [['x20202', 3]], 6: [['242222', 4]] },
    maj7: { 0: [['x32000', 1]], 2: [['xx0222', 2]], 4: [['021100', 2]], 5: [['xx3210', 2]], 7: [['320002', 2]], 9: [['x02120', 2]] },
    sus2: { 2: [['xx0230', 1]], 9: [['x02200', 1]], 4: [['024400', 3]] },
    sus4: { 2: [['xx0233', 2]], 4: [['022200', 1]], 9: [['x02230', 1]], 7: [['330013', 3]] },
    add9: { 0: [['x32033', 2]], 7: [['320203', 3]] },
    '5': { 4: [['022xxx', 1]], 9: [['x022xx', 1]], 2: [['xx023x', 1]] },
    '7sus4': { 9: [['x02030', 1]], 2: [['xx0213', 2]], 4: [['020200', 1]] },
    dim: {}, aug: {}, m7b5: {}, '6': { 0: [['x32210', 3]], 2: [['xx0202', 2]], 9: [['x02222', 2]] }, m6: { 9: [['x02212', 2]], 2: [['xx0201', 2]] },
    madd9: { 4: [['024000', 2]] }
  };
  // movable shapes: offsets from the root fret; root on low E (s6) or on A (s5)
  const MOVE = {
    maj: [['s6', [0, 2, 2, 1, 0, 0], 5], ['s5', [null, 0, 2, 2, 2, 0], 5]],
    min: [['s6', [0, 2, 2, 0, 0, 0], 5], ['s5', [null, 0, 2, 2, 1, 0], 5]],
    '7': [['s6', [0, 2, 0, 1, 0, 0], 5], ['s5', [null, 0, 2, 0, 2, 0], 5]],
    m7: [['s6', [0, 2, 0, 0, 0, 0], 5], ['s5', [null, 0, 2, 0, 1, 0], 5]],
    maj7: [['s5', [null, 0, 2, 1, 2, 0], 4], ['s6', [0, null, 1, 1, 0, null], 4]],
    sus2: [['s5', [null, 0, 2, 2, 0, 0], 4]], sus4: [['s6', [0, 2, 2, 2, 0, 0], 5], ['s5', [null, 0, 2, 2, 3, 0], 5]],
    '5': [['s6', [0, 2, 2, null, null, null], 2], ['s5', [null, 0, 2, 2, null, null], 2]],
    add9: [['s5', [null, 0, 2, 4, 2, null], 4]], '7sus4': [['s5', [null, 0, 2, 0, 3, 0], 5]],
    dim: [['s5', [null, 0, 1, 2, 1, null], 4]], dim7: [['s5', [null, 0, 1, 2, 1, 2], 4]], aug: [['s5', [null, 0, 3, 2, 2, null], 4]],
    m7b5: [['s5', [null, 0, 1, 0, 1, null], 4]], '6': [['s5', [null, 0, 2, 2, 2, 2], 4]], m6: [['s5', [null, 0, 2, -1, 1, 0], 4]],
    madd9: [['s5', [null, 0, 2, 4, 1, null], 4]], '9': [['s5', [null, 0, -1, 0, 0, null], 4]],
    '69': [['s5', [null, 0, -1, -1, 0, 0], 4]]
  };
  const BASE_FAMILY = { ext7: '7', mext: 'm7', maj9: 'maj7', mmaj7: 'min', add11: 'maj', '69': '6', madd9: 'min' };
  function shapesFor(root, family) {
    const out = [];
    const fam = OPEN[family] ? family : (BASE_FAMILY[family] || family);
    const open = (OPEN[fam] || {})[root] || [];
    for (const [f, d] of open) out.push({ frets: f.split('').map((x) => (x === 'x' ? -1 : +x)), d, open: true });
    for (const [str, offs, d] of MOVE[fam] || MOVE.maj) {
      const base = str === 's6' ? mod12(root - 4) : mod12(root - 9); // fret of the root on that string
      const r = base === 0 ? 12 : base;
      if (offs.some((o) => o !== null && r + o < 0)) continue;
      const frets = offs.map((o) => (o === null ? -1 : r + o));
      out.push({ frets, d: d + (r > 9 ? 1 : 0), barre: r, open: false });
    }
    out.sort((a, b) => a.d - b.d);
    return out;
  }
  function difficulty(name) {
    const c = typeof name === 'string' ? parseChord(name) : name;
    if (!c) return 3;
    const s = shapesFor(c.root, c.family);
    return (s[0] ? s[0].d : 5) + (c.bass >= 0 ? 0.5 : 0);
  }
  const shapeOf = (name) => { const c = parseChord(name); return c ? shapesFor(c.root, c.family)[0] || null : null; };

  // ---------- reading tabs ----------
  const TAB_LINE = /^\s*[A-Ga-g][#b]?\s*[|:][-0-9a-zA-Z|\/\\~().*^<>\s]{4,}$/;
  const isTabLine = (s) => TAB_LINE.test(s) && (s.match(/-/g) || []).length >= 4;
  const SECTION = /^\s*\[([^\]]{1,40})\]\s*$/;
  function chordsOnly(line) {
    const toks = line.trim().split(/\s+/).filter(Boolean);
    if (!toks.length) return false;
    let n = 0;
    for (const t of toks) { const clean = t.replace(/^[(|]+|[)|*.,]+$/g, ''); if (!clean || /^[x×]\d+$|^\|+$|^-+$|^\/+$|^%$|^N\.?C\.?$/i.test(clean)) continue; if (!isChord(clean)) return false; n++; }
    return n > 0;
  }
  function chordCols(line) {
    const out = [];
    const re = /\S+/g;
    let m;
    while ((m = re.exec(line))) { const clean = m[0].replace(/^[(|]+|[)|*.,]+$/g, ''); if (isChord(clean)) out.push({ name: clean, col: m.index + m[0].indexOf(clean) }); }
    return out;
  }
  // parse(text) -> { lines: [...], meta } ; line kinds: section, chords (chords + lyric under them or null), tab, text, blank
  function parse(text, meta) {
    let src = String(text || '').replace(/\r\n?/g, '\n').slice(0, 400000);
    const ug = /\[ch\]/.test(src) || /\[tab\]/.test(src);
    if (ug) src = src.replace(/\[\/?tab\]/g, '');
    const raw = src.split('\n');
    const lines = [];
    const inlineCP = !ug && /\[[A-G][#b]?[^\]\s]{0,8}\]/.test(src) && !raw.some(isTabLine);
    for (let i = 0; i < raw.length; i++) {
      let s = raw[i];
      if (ug && /\[ch\]/.test(s)) {
        // [ch]Am[/ch] markers keep their column once the markup is gone
        const chords = [];
        let plain = '';
        const re = /\[ch\]([^\[]*?)\[\/ch\]/g;
        let last = 0, m;
        while ((m = re.exec(s))) { plain += s.slice(last, m.index); chords.push({ name: m[1].trim(), col: plain.length }); plain += m[1]; last = re.lastIndex; }
        plain += s.slice(last);
        const rest = plain.replace(/\S+/g, (w) => (isChord(w.replace(/^[(|]+|[)|*.,]+$/g, '')) ? '' : w)).trim();
        const next = raw[i + 1];
        if (!rest && next !== undefined && next.trim() && !/\[ch\]/.test(next) && !SECTION.test(next) && !isTabLine(next)) { lines.push({ kind: 'chords', chords, lyric: next.replace(/\[\/?tab\]/g, '') }); i++; }
        else if (!rest) lines.push({ kind: 'chords', chords, lyric: null });
        else { // chords with other words on the same line ("x2", a bar line): keep those words in their place
          const extra = [];
          const wr = /\S+/g;
          let w;
          while ((w = wr.exec(plain))) if (!chords.some((c) => w.index >= c.col && w.index < c.col + c.name.length)) extra.push({ text: w[0], col: w.index });
          lines.push({ kind: 'chords', chords, lyric: null, extra });
        }
        continue;
      }
      if (!s.trim()) { lines.push({ kind: 'blank' }); continue; }
      const sec = SECTION.exec(s);
      if (sec && !isChord(sec[1])) { lines.push({ kind: 'section', text: sec[1].trim() }); continue; }
      if (isTabLine(s)) { lines.push({ kind: 'tab', text: s }); continue; }
      if (inlineCP && /\[[^\]]+\]/.test(s)) {
        const chords = [];
        let lyric = '';
        const re = /\[([^\]]+)\]/g;
        let last = 0, m;
        while ((m = re.exec(s))) { lyric += s.slice(last, m.index); if (isChord(m[1].trim())) chords.push({ name: m[1].trim(), col: lyric.length }); last = re.lastIndex; }
        lyric += s.slice(last);
        // two chords at the same spot would print on top of each other: push the later one right
        for (let k = 1; k < chords.length; k++) chords[k].col = Math.max(chords[k].col, chords[k - 1].col + chords[k - 1].name.length + 1);
        lines.push({ kind: 'chords', chords, lyric: lyric.trim() ? lyric : null });
        continue;
      }
      if (!ug && chordsOnly(s)) {
        const chords = chordCols(s);
        const next = raw[i + 1];
        if (next !== undefined && next.trim() && !chordsOnly(next) && !SECTION.test(next) && !isTabLine(next)) { lines.push({ kind: 'chords', chords, lyric: next }); i++; }
        else lines.push({ kind: 'chords', chords, lyric: null });
        continue;
      }
      lines.push({ kind: 'text', text: s });
    }
    while (lines.length && lines[lines.length - 1].kind === 'blank') lines.pop();
    return { lines, meta: Object.assign({ capo: 0, key: '', tuning: 'E A D G B E' }, meta || {}) };
  }
  const allChords = (song) => song.lines.filter((l) => l.kind === 'chords').flatMap((l) => l.chords.map((c) => c.name));

  // ---------- simplifying ----------
  const LEVELS = [
    { min: 90, id: 3, name: 'As recorded', note: 'Every chord as written, the original capo, full riffs.' },
    { min: 65, id: 2, name: 'Close', note: 'Big jazz extensions become 7ths; bass notes after a slash are dropped.' },
    { min: 35, id: 1, name: 'Core chords', note: 'Plain major and minor chords, and a capo where it turns barre chords into open ones.' },
    { min: 0, id: 0, name: 'First steps', note: 'The easiest shapes that still sound like the song, a capo, and riffs cut to their top line.' }
  ];
  const levelFor = (acc) => LEVELS.find((l) => (+acc || 0) >= l.min) || LEVELS[3];
  const L2 = { '9': '7', ext7: '7', mext: 'm7', maj9: 'maj7', '6': 'maj', m6: 'min', dim7: 'dim', '69': 'maj', add11: 'maj', mmaj7: 'min', madd9: 'min' };
  const L1 = { '7': 'maj', m7: 'min', maj7: 'maj', sus2: 'maj', sus4: 'maj', add9: 'maj', '7sus4': 'maj', aug: 'maj', dim: 'min', m7b5: 'min', '9': 'maj', ext7: 'maj', mext: 'min', maj9: 'maj', '6': 'maj', m6: 'min', dim7: 'min', '69': 'maj', add11: 'maj', mmaj7: 'min', madd9: 'min' };
  // first-steps stand-ins: same job in the song, an open shape instead of a barre (keyed by family + root pc)
  const EASY = { 'maj:5': 'maj7', 'min:11': 'm7', 'maj:11': '7', 'min:6': 'm7' };
  function simpleChord(name, lvl) {
    const c = parseChord(name);
    if (!c) return { name, c: null };
    if (lvl >= 3) return { name, c };
    const out = { root: c.root, family: c.family, bass: lvl >= 3 ? c.bass : -1, flat: c.flat };
    if (lvl <= 2 && L2[out.family]) out.family = L2[out.family];
    if (lvl <= 1 && L1[out.family]) out.family = L1[out.family];
    return { name: chordName(out), c: out };
  }
  // the capo (0..7) that makes the song easiest; `fixed` frets (riff notes) limit it to what the riffs allow
  function bestCapo(names, opts) {
    const o = opts || {};
    const maxCapo = Math.min(7, o.maxCapo === undefined ? 7 : o.maxCapo);
    const counts = new Map();
    for (const n of names) counts.set(n, (counts.get(n) || 0) + 1);
    let best = { capo: 0, cost: Infinity };
    for (let k = 0; k <= maxCapo; k++) {
      let cost = k * 0.25;
      for (const [n, w] of counts) {
        let d = difficulty(transposeName(n, -k));
        if (o.easy) { const c = parseChord(transposeName(n, -k)); if (c && EASY[c.family + ':' + c.root]) d = Math.min(d, difficulty(Object.assign({}, c, { family: EASY[c.family + ':' + c.root] }))); }
        cost += d * (1 + Math.log2(w));
      }
      if (cost < best.cost - 1e-9) best = { capo: k, cost };
    }
    return best.capo;
  }
  // shift every fret number in one tab line by `by`, keeping columns lined up
  function shiftTabLine(line, by) {
    const m = /^(\s*[A-Ga-g][#b]?\s*[|:])(.*)$/.exec(line);
    if (!m) return line;
    const body = m[2].replace(/\d+/g, (d) => { const v = String(+d + by); return v.length < d.length ? v + '-'.repeat(d.length - v.length) : v; });
    return m[1] + body;
  }
  const tabFrets = (line) => { const m = /^\s*[A-Ga-g][#b]?\s*[|:](.*)$/.exec(line); return m ? (m[1].match(/\d+/g) || []).map(Number) : []; };
  // riffs cut to the top line: in each block of staff lines, where several strings sound in the same column keep the
  // highest one (the melody) and turn the rest into dashes
  function thinTab(block) {
    const rows = block.map((l) => l.split(''));
    const width = Math.max(...rows.map((r) => r.length));
    for (let col = 0; col < width; col++) {
      let top = -1;
      for (let r = 0; r < rows.length; r++) {
        const ch = rows[r][col];
        if (ch && /\d/.test(ch) && !/\d/.test(rows[r][col - 1] || '') && /[|:]/.test(rows[r].slice(0, col).join(''))) {
          if (top < 0) top = r;
          else { let k = col; while (rows[r][k] && /\d/.test(rows[r][k])) rows[r][k++] = '-'; }
        }
      }
    }
    return rows.map((r) => r.join(''));
  }
  // simplify(song, accuracy) -> { lines, capo, level, shapes:[names], playCapo, changed }
  function simplify(song, accuracy) {
    const lvl = levelFor(accuracy);
    const origCapo = +song.meta.capo || 0;
    if (lvl.id >= 3) {
      return { lines: song.lines, capo: origCapo, level: lvl, chordsUsed: uniq(allChords(song)), changed: 0, sounding: song.meta.key || '' };
    }
    // work in sounding pitch: written shape + original capo
    const sound = (n) => transposeName(n, origCapo);
    let names = allChords(song).map((n) => simpleChord(sound(n), lvl.id).name);
    const tabLines = song.lines.filter((l) => l.kind === 'tab');
    // riffs were written for the original capo; the new capo has to leave every fret >= 0
    const minFret = tabLines.length ? Math.min(...tabLines.flatMap((l) => tabFrets(l.text)).concat([99])) + origCapo : 99;
    let capo = origCapo; // "Close" keeps the written capo and shapes; the two easiest levels look for a better one
    if (lvl.id <= 1) capo = bestCapo(names, { easy: lvl.id === 0, maxCapo: tabLines.length ? Math.min(7, minFret) : 7 });
    const finalName = (n) => {
      let s = transposeName(simpleChord(sound(n), lvl.id).name, -capo);
      if (lvl.id === 0) { const c = parseChord(s); const e = c && EASY[c.family + ':' + c.root]; if (e && difficulty(Object.assign({}, c, { family: e })) < difficulty(c)) s = chordName(Object.assign({}, c, { family: e })); }
      return s;
    };
    let changed = 0;
    const out = [];
    let block = [];
    const flush = () => { if (!block.length) return; const b = lvl.id === 0 ? thinTab(block) : block; b.forEach((t) => out.push({ kind: 'tab', text: t })); block = []; };
    for (const l of song.lines) {
      if (l.kind === 'tab') { const t = capo !== origCapo ? shiftTabLine(l.text, origCapo - capo) : l.text; block.push(t); continue; }
      flush();
      if (l.kind !== 'chords') { out.push(l); continue; }
      const chords = l.chords.map((c) => { const n = isChord(c.name) ? finalName(c.name) : c.name; if (n !== c.name) changed++; return { name: n, col: c.col, was: c.name }; });
      // a shorter or longer name must not run into the next chord
      for (let k = 1; k < chords.length; k++) chords[k].col = Math.max(chords[k].col, chords[k - 1].col + chords[k - 1].name.length + 1);
      out.push(Object.assign({}, l, { chords }));
    }
    flush();
    names = uniq(out.filter((l) => l.kind === 'chords').flatMap((l) => l.chords.map((c) => c.name)));
    return { lines: out, capo, level: lvl, chordsUsed: names, changed, sounding: song.meta.key || '' };
  }
  function uniq(a) { return [...new Set(a)]; }
  // a chord row's chords and any other words on it ("x2", "N.C."), left to right
  const rowItems = (l) => l.chords.map((c) => ({ text: c.name, col: c.col, chord: c })).concat((l.extra || []).map((e) => ({ text: e.text, col: e.col }))).sort((a, b) => a.col - b.col);
  // plain text of a (simplified) song: chords over words, columns kept
  function toText(lines) {
    return lines.map((l) => {
      if (l.kind === 'blank') return '';
      if (l.kind === 'section') return '[' + l.text + ']';
      if (l.kind === 'tab' || l.kind === 'text') return l.text;
      let row = '';
      for (const c of rowItems(l)) { if (row.length < c.col) row += ' '.repeat(c.col - row.length); else if (row.length) row += ' '; row += c.text; }
      return l.lyric !== null && l.lyric !== undefined ? row + '\n' + l.lyric : row;
    }).join('\n');
  }

  // ---------- tuner ----------
  // YIN (de Cheveigné & Kawahara 2002) with parabolic refinement. buf: Float32Array, about 4096 samples at 44.1-48 kHz
  // catches low E (82 Hz) with room to spare. Returns { freq, clarity (0..1), rms } or null when there is no clear note.
  function detectPitch(buf, sampleRate, opts) {
    const o = opts || {};
    const n = buf.length;
    let rms = 0;
    for (let i = 0; i < n; i++) rms += buf[i] * buf[i];
    rms = Math.sqrt(rms / n);
    if (rms < (o.gate || 0.008)) return null;
    const minF = o.minFreq || 60, maxF = o.maxFreq || 1200;
    const tauMax = Math.min(Math.floor(sampleRate / minF), Math.floor(n / 2));
    const tauMin = Math.max(2, Math.floor(sampleRate / maxF));
    const W = n - tauMax;
    const d = new Float32Array(tauMax + 1);
    for (let tau = 1; tau <= tauMax; tau++) {
      let s = 0;
      for (let i = 0; i < W; i++) { const x = buf[i] - buf[i + tau]; s += x * x; }
      d[tau] = s;
    }
    // cumulative mean normalised difference
    const c = new Float32Array(tauMax + 1);
    c[0] = 1;
    let run = 0;
    for (let tau = 1; tau <= tauMax; tau++) { run += d[tau]; c[tau] = run > 0 ? d[tau] * tau / run : 1; }
    const th = o.threshold || 0.12;
    let tau = -1;
    for (let t = tauMin; t < tauMax; t++) {
      if (c[t] < th) { while (t + 1 < tauMax && c[t + 1] < c[t]) t++; tau = t; break; }
    }
    if (tau < 0) { // no dip under the threshold: take the deepest one if it is still fairly clear
      let best = tauMin;
      for (let t = tauMin; t < tauMax; t++) if (c[t] < c[best]) best = t;
      if (c[best] > 0.35) return null;
      tau = best;
    }
    let better = tau;
    if (tau > 1 && tau < tauMax) {
      const a = c[tau - 1], b = c[tau], g = c[tau + 1];
      const den = a + g - 2 * b;
      if (den) better = tau + (a - g) / (2 * den);
    }
    return { freq: sampleRate / better, clarity: Math.max(0, Math.min(1, 1 - c[tau])), rms };
  }
  const midiOf = (f, a4) => 69 + 12 * Math.log2(f / (a4 || 440));
  const freqOfMidi = (m, a4) => (a4 || 440) * Math.pow(2, (m - 69) / 12);
  function noteOf(freq, a4) {
    const m = midiOf(freq, a4);
    const r = Math.round(m);
    return { midi: r, name: SHARP[mod12(r)], octave: Math.floor(r / 12) - 1, cents: (m - r) * 100 };
  }
  const NOTE_RE = /^([A-G][#b]?)(-?\d)$/;
  const midiOfNote = (s) => { const m = NOTE_RE.exec(s); return m ? pcOf(m[1]) + 12 * (+m[2] + 1) : NaN; };
  const TUNINGS = [
    { id: 'standard', name: 'Standard', notes: ['E2', 'A2', 'D3', 'G3', 'B3', 'E4'] },
    { id: 'dropd', name: 'Drop D', notes: ['D2', 'A2', 'D3', 'G3', 'B3', 'E4'] },
    { id: 'halfdown', name: 'Half step down', notes: ['Eb2', 'Ab2', 'Db3', 'Gb3', 'Bb3', 'Eb4'] },
    { id: 'fulldown', name: 'Whole step down', notes: ['D2', 'G2', 'C3', 'F3', 'A3', 'D4'] },
    { id: 'dadgad', name: 'DADGAD', notes: ['D2', 'A2', 'D3', 'G3', 'A3', 'D4'] },
    { id: 'openg', name: 'Open G', notes: ['D2', 'G2', 'D3', 'G3', 'B3', 'D4'] },
    { id: 'opend', name: 'Open D', notes: ['D2', 'A2', 'D3', 'F#3', 'A3', 'D4'] },
    { id: 'dropc', name: 'Drop C', notes: ['C2', 'G2', 'C3', 'F3', 'A3', 'D4'] }
  ];
  // nearest string: by pitch distance in cents; `locked` = the string the player picked (or -1 for auto)
  function nearestString(freq, tuning, a4, locked) {
    const t = tuning || TUNINGS[0];
    const m = midiOf(freq, a4);
    let best = -1, bestD = Infinity;
    t.notes.forEach((n, i) => { const d = Math.abs(m - midiOfNote(n)); if (d < bestD) { bestD = d; best = i; } });
    const idx = locked >= 0 ? locked : best;
    const target = midiOfNote(t.notes[idx]);
    return { index: idx, note: t.notes[idx], target: freqOfMidi(target, a4), cents: (m - target) * 100 };
  }

  // ---------- scales and keys ----------
  const SCALES = {
    pentMinor: { name: 'Minor pentatonic', steps: [0, 3, 5, 7, 10], minor: true },
    pentMajor: { name: 'Major pentatonic', steps: [0, 2, 4, 7, 9] },
    blues: { name: 'Blues scale', steps: [0, 3, 5, 6, 7, 10], minor: true },
    major: { name: 'Major scale', steps: [0, 2, 4, 5, 7, 9, 11] },
    minor: { name: 'Natural minor', steps: [0, 2, 3, 5, 7, 8, 10], minor: true },
    dorian: { name: 'Dorian', steps: [0, 2, 3, 5, 7, 9, 10], minor: true },
    mixolydian: { name: 'Mixolydian', steps: [0, 2, 4, 5, 7, 9, 10] }
  };
  const OPEN_MIDI = [40, 45, 50, 55, 59, 64]; // E2 A2 D3 G3 B3 E4
  function neckNotes(rootPc, scaleId, frets) {
    const sc = SCALES[scaleId] || SCALES.pentMinor;
    const set = new Set(sc.steps.map((s) => mod12(rootPc + s)));
    const out = [];
    for (let s = 0; s < 6; s++) for (let f = 0; f <= (frets || 15); f++) {
      const pc = mod12(OPEN_MIDI[s] + f);
      if (set.has(pc)) out.push({ string: s, fret: f, pc, name: NICE[pc], root: pc === mod12(rootPc), degree: sc.steps.indexOf(mod12(pc - rootPc)) });
    }
    return out;
  }
  const rootFretLowE = (pc) => { const f = mod12(pc - 4); return f === 0 ? 0 : f; };
  // where to start on the neck and what to aim for, in plain words
  function keyTips(key, opts) {
    const o = opts || {};
    const minor = /m$|min|minor/i.test(key) && !/maj/i.test(key);
    const pc = pcOf(key);
    if (pc < 0) return [];
    const root = NICE[pc];
    const fret = rootFretLowE(pc);
    const fretTxt = fret === 0 ? 'the open low E string (and fret 12)' : `fret ${fret} on the low E string`;
    const g = String(o.genre || '').toLowerCase();
    const tips = [];
    if (minor) {
      const rel = NICE[mod12(pc + 3)];
      tips.push(`Play ${root} minor pentatonic. Its first box starts with your first finger at ${fretTxt}.`);
      tips.push(`Land on ${root}, ${NICE[mod12(pc + 3)]} or ${NICE[mod12(pc + 7)]} when the chords change. Those three always fit.`);
      if (/blues|rock|metal/.test(g)) tips.push(`Add the "blue note" ${FLAT[mod12(pc + 6)]} as a passing note. Slide through it, don't sit on it.`);
      if (/funk|jazz|latin|lo-?fi|soul/.test(g)) tips.push(`Try ${root} Dorian. It's the minor scale with a brighter 6th (${NICE[mod12(pc + 9)]}) that suits groove music.`);
      tips.push(`The same shapes work as ${rel} major pentatonic, the relative major, so you already know two keys.`);
    } else {
      tips.push(`Play ${root} major pentatonic. Its main shape starts at ${fret === 0 ? 'the open strings' : `fret ${mod12(fret - 3) || 12}`} on the low E, the same box as ${NICE[mod12(pc - 3)]} minor pentatonic.`);
      tips.push(`Aim for ${root}, ${NICE[mod12(pc + 4)]} and ${NICE[mod12(pc + 7)]} when a bar starts. That's the home chord.`);
      if (/blues|rock|country/.test(g)) tips.push(`Mix in ${root} minor pentatonic for grit, and bend its minor 3rd up a little.`);
      if (/pop|ballad|indie|country/.test(g)) tips.push(`Leave space. Short phrases with rests between them sound more musical than nonstop notes.`);
    }
    const bpm = +o.bpm || 0;
    if (bpm && bpm <= 75) tips.push('At this slow tempo, hold notes longer and add vibrato. Each note gets heard.');
    else if (bpm >= 130) tips.push('At this fast tempo, play 2-4 note phrases and mostly quarter notes. Speed comes later.');
    else if (bpm) tips.push('Count "1-and-2-and" out loud for a minute, then start phrases on the "and" for a looser feel.');
    return tips;
  }
  function chordsInKey(key) {
    const minor = /m$|min|minor/i.test(key) && !/maj/i.test(key);
    const pc = pcOf(key);
    const steps = minor ? [[0, 'm'], [3, ''], [5, 'm'], [7, 'm'], [8, ''], [10, '']] : [[0, ''], [5, ''], [7, ''], [9, 'm'], [2, 'm'], [4, 'm']];
    return steps.map(([s, q]) => NICE[mod12(pc + s)] + q);
  }

  // ---------- links (searches, so they never go dead) ----------
  const yt = (q) => 'https://www.youtube.com/results?search_query=' + encodeURIComponent(q);
  const backingLink = (genre, key, bpm) => yt(`${key} ${genre} backing track ${bpm ? bpm + ' bpm' : ''} guitar`.replace(/\s+/g, ' ').trim());
  const webTabSearch = (q) => 'https://duckduckgo.com/?q=' + encodeURIComponent(`${q} guitar tab chords`);

  // ---------- practice log ----------
  const day = (d) => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
  function streak(log, today) {
    const days = new Set((log || []).filter((e) => e && e.minutes > 0).map((e) => e.date));
    let n = 0;
    const d = new Date(today || Date.now());
    if (!days.has(day(d))) d.setDate(d.getDate() - 1); // today not played yet: the streak is still alive from yesterday
    while (days.has(day(d))) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }
  function minutesOn(log, date) { return (log || []).filter((e) => e.date === date).reduce((a, e) => a + (+e.minutes || 0), 0); }

  const api = { SHARP, FLAT, NICE, pcOf, nameOf, parseChord, isChord, chordName, transposeName, shapesFor, shapeOf, difficulty,
    parse, allChords, rowItems, LEVELS, levelFor, simpleChord, bestCapo, simplify, toText, shiftTabLine, thinTab, isTabLine,
    detectPitch, noteOf, midiOf, freqOfMidi, midiOfNote, TUNINGS, nearestString,
    SCALES, neckNotes, rootFretLowE, keyTips, chordsInKey, OPEN_MIDI,
    yt, backingLink, webTabSearch, day, streak, minutesOn };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.hsGuitar = api;
})(typeof window !== 'undefined' ? window : this);
