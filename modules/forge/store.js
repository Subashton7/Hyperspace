// FORGE storage (plain Node): one folder per tab inside <dir>:  tab.json (name, pin, versions), v<n>.html (each version
// of the page), data.json (what the tab itself saved). Deleted tabs move to <dir>/.trash and can come back.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const L = require('./logic.js');

const DAY = 86400000;
function createStore(dir, o = {}) {
  const now = o.now || Date.now;
  const trashDir = path.join(dir, '.trash');
  fs.mkdirSync(dir, { recursive: true });
  const limiters = new Map();
  const newId = () => 't' + crypto.randomBytes(7).toString('hex');
  const okId = (id) => typeof id === 'string' && L.ID_RE.test(id);
  const tdir = (id) => { if (!okId(id)) throw new Error('bad tab id'); return path.join(dir, id); };
  const writeAtomic = (p, text) => { const t = p + '.tmp'; fs.writeFileSync(t, text); fs.renameSync(t, p); };
  const readMeta = (base) => { try { const m = JSON.parse(fs.readFileSync(path.join(base, 'tab.json'), 'utf8')); return m && typeof m === 'object' && Array.isArray(m.versions) ? m : null; } catch { return null; } };
  const saveMeta = (m) => writeAtomic(path.join(tdir(m.id), 'tab.json'), JSON.stringify(m));
  const view = (m) => ({ id: m.id, name: m.name, origin: m.origin, starter: m.starter || '', pinned: !!m.pinned, opened: !!m.opened, note: m.note || '', created: m.created, updated: m.updated,
    current: m.current, versions: m.versions.map((v) => ({ n: v.n, ts: v.ts, note: v.note, source: v.source, bytes: v.bytes })) });
  const must = (id) => { const m = okId(id) && readMeta(tdir(id)); if (!m) throw new Error('no such tab'); return m; };

  function list() {
    let names = []; try { names = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && okId(d.name)).map((d) => d.name); } catch {}
    return names.map((n) => readMeta(path.join(dir, n))).filter(Boolean).map(view).sort((a, b) => (b.pinned - a.pinned) || (b.updated - a.updated));
  }
  function create({ name, html, origin = 'ai', starter = '', note = '', opened = true, source }) {
    const chk = L.checkHtml(html); if (chk) throw new Error(chk);
    if (list().length >= L.MAX_TABS) throw new Error('That is the limit of ' + L.MAX_TABS + ' tabs. Delete one first.');
    const id = newId(), t = now();
    fs.mkdirSync(tdir(id), { recursive: true });
    const m = { id, name: L.cleanName(name), origin: ['ai', 'starter', 'import', 'edit'].includes(origin) ? origin : 'ai', starter: String(starter).slice(0, 30), pinned: false, opened: !!opened, note: L.clean(note, L.MAX_NOTE), created: t, updated: t, current: 1,
      versions: [{ n: 1, ts: t, note: L.clean(note, L.MAX_NOTE), source: source || (origin === 'import' ? 'import' : origin === 'starter' ? 'starter' : 'ai'), bytes: html.length }] };
    writeAtomic(path.join(tdir(id), 'v1.html'), html);
    saveMeta(m);
    return view(m);
  }
  function html(id, n) {
    const m = must(id), v = n == null ? m.current : n;
    if (!m.versions.some((x) => x.n === v)) throw new Error('no such version');
    return fs.readFileSync(path.join(tdir(id), `v${v}.html`), 'utf8');
  }
  // a new version after the current one; versions after the current (a redo tail) are dropped
  function addVersion(id, text, note, source = 'ai') {
    const chk = L.checkHtml(text); if (chk) throw new Error(chk);
    const m = must(id);
    for (const v of m.versions.filter((x) => x.n > m.current)) { try { fs.unlinkSync(path.join(tdir(id), `v${v.n}.html`)); } catch {} }
    m.versions = m.versions.filter((x) => x.n <= m.current);
    const n = Math.max(0, ...m.versions.map((x) => x.n)) + 1;
    writeAtomic(path.join(tdir(id), `v${n}.html`), text);
    m.versions.push({ n, ts: now(), note: L.clean(note, L.MAX_NOTE), source, bytes: text.length });
    while (m.versions.length > L.MAX_VERSIONS) { const old = m.versions.shift(); try { fs.unlinkSync(path.join(tdir(id), `v${old.n}.html`)); } catch {} }
    m.current = n; m.updated = now(); saveMeta(m);
    return view(m);
  }
  function setCurrent(id, n) { const m = must(id); if (!m.versions.some((x) => x.n === n)) throw new Error('no such version'); m.current = n; m.updated = now(); saveMeta(m); return view(m); }
  function undo(id) { const m = must(id), i = m.versions.findIndex((x) => x.n === m.current); if (i <= 0) throw new Error('Nothing earlier to go back to.'); return setCurrent(id, m.versions[i - 1].n); }
  function redo(id) { const m = must(id), i = m.versions.findIndex((x) => x.n === m.current); if (i < 0 || i >= m.versions.length - 1) throw new Error('Nothing later to go forward to.'); return setCurrent(id, m.versions[i + 1].n); }
  function patch(id, f) { const m = must(id); f(m); saveMeta(m); return view(m); }
  const rename = (id, name) => patch(id, (m) => { m.name = L.cleanName(name); });
  const pin = (id, on) => patch(id, (m) => { m.pinned = !!on; });
  const markOpened = (id) => patch(id, (m) => { m.opened = true; });

  // ---- the tab's own saved data (size capped, rate limited) ----
  function dataLoad(id) { must(id); try { return fs.readFileSync(path.join(tdir(id), 'data.json'), 'utf8'); } catch { return null; } }
  function dataSave(id, text) {
    must(id);
    const c = L.checkData(text); if (!c.ok) return { ok: false, error: c.error };
    let lim = limiters.get(id); if (!lim) limiters.set(id, lim = L.makeLimiter(8, 3, now));
    if (!lim.take()) return { ok: false, error: 'rate' };
    writeAtomic(path.join(tdir(id), 'data.json'), text);
    return { ok: true };
  }
  const dataClear = (id) => { must(id); try { fs.unlinkSync(path.join(tdir(id), 'data.json')); } catch {} return true; };

  // ---- delete / undo delete ----
  function remove(id) {
    must(id); fs.mkdirSync(trashDir, { recursive: true });
    const to = path.join(trashDir, `${id}-${now()}`);
    fs.renameSync(tdir(id), to); limiters.delete(id);
    return true;
  }
  function trashed() {
    let names = []; try { names = fs.readdirSync(trashDir); } catch {}
    return names.map((n) => { const m = /^(t[a-z0-9]{6,23})-(\d+)$/.exec(n); const meta = m && readMeta(path.join(trashDir, n)); return meta ? { id: m[1], name: meta.name, deleted: Number(m[2]) } : null; }).filter(Boolean).sort((a, b) => b.deleted - a.deleted);
  }
  function restore(id) {
    const t = trashed().find((x) => x.id === id); if (!t) throw new Error('That tab is no longer in the bin.');
    if (fs.existsSync(tdir(id))) throw new Error('A tab with that id already exists.');
    fs.renameSync(path.join(trashDir, `${id}-${t.deleted}`), tdir(id));
    return view(must(id));
  }
  function purge(days = 30) {
    for (const t of trashed()) if (now() - t.deleted > days * DAY) { try { fs.rmSync(path.join(trashDir, `${t.id}-${t.deleted}`), { recursive: true, force: true }); } catch {} }
  }

  // ---- share files ----
  function exportShare(id) { const m = must(id); return L.makeShare({ name: m.name, note: m.origin === 'starter' ? m.note : '' }, html(id)); }
  function importShare(text) {
    const r = L.validateShare(text); if (!r.ok) throw new Error(r.error);
    const chk = L.checkHtml(r.tab.html); if (chk) throw new Error(chk);
    return create({ name: r.tab.name, html: r.tab.html, origin: 'import', note: r.tab.note, opened: false });
  }
  return { dir, list, create, html, addVersion, setCurrent, undo, redo, rename, pin, markOpened, dataLoad, dataSave, dataClear, remove, trashed, restore, purge, exportShare, importShare, get: (id) => view(must(id)) };
}
module.exports = { createStore };
