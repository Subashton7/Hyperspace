// CRATE covers: the glue between the library, HYPERSPACE's own artwork and the music files.
//  · PUT COVERS INTO FILES: every track with a cover in HYPERSPACE (SoundCloud match or a SUBASHTON cover)
//    but none inside the file gets it embedded (artembed.js bulkScan → bulkRun), with UNDO LAST RUN.
//    Nothing here runs on its own: only the CHECK / START buttons in CRATE settings call it.
//  · MY BOOTLEGS / EDITS: tracks you mark as your own get a SUBASHTON cover (medallion + track name), drawn in
//    the renderer (crate.js) and saved here as a 1000×1000 JPEG. It replaces the original's art in HYPERSPACE,
//    and in the file too while "put the artwork into the music file" is on (own backup folder, so un-marking
//    puts the file's old cover back).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function create({ artEmbed, lib, sc, dataDir, root, embedOn, broadcast }) {
  const dir = path.join(dataDir, 'bootleg');
  const marksFile = path.join(dir, 'marks.json');
  let marks = {};
  try { marks = JSON.parse(fs.readFileSync(marksFile, 'utf8')) || {}; } catch {}
  const save = () => { try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(marksFile, JSON.stringify(marks, null, 1)); } catch {} };
  const fileOf = (id) => path.join(dir, `${crypto.createHash('sha1').update(String(id)).digest('hex').slice(0, 16)}.jpg`);
  const art = (id) => { const m = marks[id]; if (!m || !m.at) return null; const f = fileOf(id); return fs.existsSync(f) ? f : null; };

  artEmbed.on('bulk', (s) => broadcast('covers-bulk', s));

  // what the library run may embed: a SUBASHTON cover first, else the SoundCloud one
  function libraryItems() {
    const out = [];
    for (const t of lib.tracks || []) {
      const file = lib.paths.get(t.id);
      if (!file) continue;
      const mine = art(t.id);
      if (mine) { out.push({ file, art: mine, key: `bootleg:${marks[t.id].at}`, jpeg: true, replace: true }); continue; }
      const m = sc.get(t.id), a = sc.artPath(t.id);
      if (m && m.s !== 'none' && a) out.push({ file, art: a, key: String(m.id || '') });
    }
    return out;
  }

  async function embedMine(id) {
    const file = lib.paths.get(id), a = art(id);
    if (!file || !a) return;
    try {
      const r = await artEmbed.embedNow([{ file, art: a, key: `bootleg:${marks[id].at}`, jpeg: true }], 'subashton cover');
      if (marks[id]) {
        // the first backup holds the file's own cover: keep that one, so un-marking can put it back
        if (r.ok && !marks[id].backup) marks[id].backup = r.backup;
        else if (r.ok) try { fs.rmSync(r.backup, { recursive: true, force: true }); } catch {}
        save();
      }
      broadcast('sc-embed', r.ok ? { ok: r.ok, mine: true } : { error: 'the file could not be changed (in use, or read-only?)' });
    } catch (e) { broadcast('sc-embed', { error: e.message }); }
  }

  const api = {
    // ---- PUT COVERS INTO FILES ----
    coversStatus: () => artEmbed.bulkStatus(),
    coversCheck: () => { artEmbed.bulkScan(libraryItems()).catch((e) => artEmbed.setBulk({ phase: 'done', error: e.message })); return artEmbed.bulkStatus(); },
    coversStart: () => { if (artEmbed.bulk.phase !== 'ready') throw new Error('press CHECK MY LIBRARY first'); artEmbed.bulkRun().catch(() => {}); return artEmbed.bulkStatus(); },
    coversCancel: () => artEmbed.bulkCancel(),
    coversUndo: () => artEmbed.bulkUndo(),
    // ---- MY BOOTLEGS / EDITS ----
    bootlegList: () => marks,
    bootlegLogo: () => {
      const f = path.join(root, 'renderer', 'icons', 'subashton-logo.jpg');
      return fs.existsSync(f) ? `data:image/jpeg;base64,${fs.readFileSync(f).toString('base64')}` : null;
    },
    // mark only (no cover yet), or mark + the finished cover as a JPEG data URL from the preview
    bootlegSave: async (id, jpeg, meta = {}) => {
      id = String(id);
      if (!lib.paths.get(id)) throw new Error('track not found');
      const m = marks[id] || {};
      m.title = String(meta.title || m.title || '').slice(0, 120);
      m.line = String(meta.line || m.line || '').slice(0, 60);
      if (jpeg) {
        const b64 = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(jpeg));
        if (!b64) throw new Error('not a JPEG picture');
        const buf = Buffer.from(b64[1], 'base64');
        if (buf.length < 1000 || buf.length > 8 << 20 || buf[0] !== 0xff || buf[1] !== 0xd8) throw new Error('not a JPEG picture');
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(fileOf(id), buf);
        m.at = Date.now();
      }
      marks[id] = m;
      save();
      if (art(id)) lib.art.set(id, art(id));
      const embedding = !!(jpeg && embedOn());
      if (embedding) embedMine(id);
      return { mark: m, art: !!art(id), embedding };
    },
    bootlegClear: async (id) => {
      id = String(id);
      const m = marks[id];
      if (!m) return { restored: false };
      let restored = false;
      if (m.backup && fs.existsSync(m.backup)) {
        try { restored = (await artEmbed.undoBackup(m.backup)).ok > 0; } catch {}
      }
      try { fs.rmSync(fileOf(id), { force: true }); } catch {}
      delete marks[id];
      save();
      const back = sc.artPath(id);
      if (back) lib.art.set(id, back); else lib.art.delete(id);
      return { restored };
    },
  };

  return { api, art, mark: (id) => marks[id] || null };
}

module.exports = { create };
