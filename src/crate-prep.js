// SET PREP (2026-12-01, phone "laptop power" round 2): HYPERSPACE's own STARS, TAGS and a NOTE per track, set from the
// phone while listening (the laptop's CRATE shows them; editing them there can come later), kept in CRATE's own data on the laptop: crate-prep.json in the
// settings folder. Separate from rekordbox: its rating is never changed, and nothing is ever written into the music
// files themselves. CRATE shows them next to the rekordbox ones (★ in the list, tags and the note on the track).
//   one track: { s: 0-5 stars, t: ['warmup', …], n: 'note', at: { s, t, n } (when each was last set), k: 'name|size' }
// k lets a folder track find its prep again after a rename moved it to a new id (same file name and size).
// Kept apart from main.js so it can be tested without Electron (scripts/test-crate-prep.js).
const fs = require('fs');
const path = require('path');

const TAGS_MAX = 12, TAG_LEN = 24, NOTE_LEN = 2000, TRACKS_MAX = 50000;
const okId = (id) => typeof id === 'string' && id.length > 0 && id.length <= 120 && !/[\x00-\x1f]/.test(id) && !['__proto__', 'constructor', 'prototype'].includes(id);
const cleanTag = (t) => String(t ?? '').normalize('NFC').replace(/[\x00-\x1f<>]/g, '').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, TAG_LEN);

module.exports = function cratePrep({ file, now = () => Date.now() } = {}) {
  let D = { tracks: {} };
  const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
  try { D = readJson(file); } catch { try { D = readJson(`${file}.bak`); } catch {} }
  if (!D || typeof D.tracks !== 'object' || Array.isArray(D.tracks)) D = { tracks: {} };
  // (a damaged or hand-edited file: only well-formed entries count. A map with no prototype, so an id like
  // "__proto__" is just a name and can never reach the app's shared objects)
  const T = Object.create(null);
  for (const [id, e] of Object.entries(D.tracks)) if (e && typeof e === 'object' && !Array.isArray(e) && okId(id)) T[id] = e;
  D = { tracks: T };
  const has = (id) => Object.hasOwn(D.tracks, id);

  let saveT = null;
  function saveNow() {
    clearTimeout(saveT); saveT = null;
    if (!file) return;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      try { readJson(file); fs.copyFileSync(file, `${file}.bak`); } catch {}
      const tmp = `${file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(D, null, 1));
      fs.renameSync(tmp, file);
    } catch {}
  }
  const saveSoon = () => { if (!saveT) saveT = setTimeout(saveNow, 800); };

  const pub = (e) => (e ? { stars: e.s || 0, tags: Array.isArray(e.t) ? e.t.slice() : [], note: e.n || '' } : { stars: 0, tags: [], note: '' });
  const empty = (e) => !e.s && !(e.t && e.t.length) && !e.n;

  // set some of stars / tags / note for one track. at: when the change was made (a change typed on the phone while
  // the laptop was off arrives later: an older change never wins over a newer one). key: "file name|size".
  function set(id, patch, at, key) {
    id = String(id ?? '');
    if (!okId(id)) throw new Error('no such track');
    const p = patch && typeof patch === 'object' ? patch : {};
    const t = Number.isFinite(+at) && +at > 0 ? Math.min(+at, now()) : now(); // (a phone clock ahead of the laptop counts as now)
    let e = has(id) ? D.tracks[id] : null;
    if (!e) {
      if (Object.keys(D.tracks).length >= TRACKS_MAX) throw new Error('too many tracks with prep');
      e = { s: 0, t: [], n: '', at: {} };
    }
    e.at = e.at && typeof e.at === 'object' ? e.at : {};
    const newer = (f) => !(e.at[f] > t);
    if ('stars' in p) {
      const s = Math.round(+p.stars);
      if (!Number.isFinite(s) || s < 0 || s > 5) throw new Error('stars must be 0 to 5');
      if (newer('s')) { e.s = s; e.at.s = t; }
    }
    if ('tags' in p) {
      if (!Array.isArray(p.tags)) throw new Error('bad tags');
      const tags = [...new Set(p.tags.map(cleanTag).filter(Boolean))];
      if (tags.length > TAGS_MAX) throw new Error(`at most ${TAGS_MAX} tags on a track`);
      if (newer('t')) { e.t = tags; e.at.t = t; }
    }
    if ('note' in p) {
      if (typeof p.note !== 'string') throw new Error('bad note');
      if (newer('n')) { e.n = p.note.replace(/\r\n?/g, '\n').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').slice(0, NOTE_LEN).trim(); e.at.n = t; }
    }
    if (typeof key === 'string' && key.length < 400) e.k = key.toLowerCase();
    if (empty(e)) delete D.tracks[id]; else D.tracks[id] = e;
    saveSoon();
    return pub(D.tracks[id]);
  }

  // the library as loaded: each track gets stars / tags / note (prep of a renamed folder track moves to its new id)
  function merge(tracks, keyOf) {
    const ids = new Set(tracks.map((t) => String(t.id)));
    const lost = new Map();
    for (const [id, e] of Object.entries(D.tracks)) if (!ids.has(id) && e.k) lost.set(e.k, id);
    let moved = false;
    for (const t of tracks) {
      let e = D.tracks[t.id];
      if (!e && lost.size && keyOf) {
        const k = keyOf(t), old = k && lost.get(k.toLowerCase());
        if (old && D.tracks[old]) { e = D.tracks[t.id] = D.tracks[old]; delete D.tracks[old]; lost.delete(k.toLowerCase()); moved = true; }
      }
      if (e) { t.stars = e.s || 0; t.tags = (e.t || []).slice(); t.note = e.n || ''; if (!e.k && keyOf) { const k = keyOf(t); if (k) { e.k = k.toLowerCase(); moved = true; } } }
      else { delete t.stars; delete t.tags; delete t.note; }
    }
    if (moved) saveSoon();
    return tracks;
  }
  // every tag in use, most used first
  function tags() {
    const n = new Map();
    for (const e of Object.values(D.tracks)) for (const t of e.t || []) n.set(t, (n.get(t) || 0) + 1);
    return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([tag, count]) => ({ tag, count }));
  }
  return { set, get: (id) => pub(D.tracks[String(id)]), merge, tags, saveNow, _data: () => D };
};
module.exports.cleanTag = cleanTag;
