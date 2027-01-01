// The MOBILE VERSION's laptop side: what the phone app keeps its own copy of, and the changes it sends back.
//   TO-DO   the whole of LISTS (categories, due dates, stars, notes, DAILY habits); changes come one step at a time
//           (renderer/todo-ops.js, the same rules the phone uses), each safe to do twice.
//   LIFE    the evening check-in into journal.csv in the LIFE folder (main.js lifeDir; none set = off): only the fields filled in on the phone
//           are written, into that day's row; nothing is ever made up, blank stays "not recorded".
//   READ    GIG RADAR, VAULT and EXPERTS as a read-only copy for the phone (sent again only when they changed).
// Kept apart from main.js so it can be tested without starting Electron.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const T = require('../renderer/todo-ops');

const FIELDS = ['date', 'sleep_hours', 'energy', 'mood', 'focus', 'habits', 'spend', 'creative_min', 'notes'];
const HABITS_FALLBACK = ['gym', 'walk', 'sun', 'caffeine', 'alcohol', 'social', 'show', 'shipped', 'late-night', 'junk-food', 'meditate'];
const hash = (v) => crypto.createHash('sha1').update(JSON.stringify(v)).digest('hex').slice(0, 16);

// ---------- a small, careful CSV reader / writer (quotes, commas and line breaks inside quotes) ----------
function csvParse(text) {
  const rows = []; let row = [], cell = '', q = false;
  text = String(text || '').replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.length > 1 || r[0] !== '');
}
const csvCell = (v) => { const s = String(v ?? ''); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

module.exports = function phoneMobile({ api, broadcast, phoneDay, lifeDir }) {
  // ================= TO-DO =================
  // what the phone keeps: everything open, plus what was ticked off in the last 30 days (for un-ticking)
  function phoneTodo() {
    const s = T.shape(api.todoGet() || {}), cut = Date.now() - 30 * 864e5;
    const tasks = s.tasks.filter((t) => t && t.id && (!t.done || (t.doneAt || t.at || 0) >= cut)).slice(-1500)
      .map(({ id, text, done, at, doneAt, cat, star, due, note, reminded }) => ({ id, text, done: !!done, at: at || 0, doneAt: doneAt || 0, cat: cat || 'general', star: !!star, due: due || null, note: note || '', reminded: !!reminded }));
    const daily = s.daily.filter((d) => d && d.id).map((d) => ({ id: d.id, text: d.text, days: (Array.isArray(d.days) ? d.days : []).slice(-120) }));
    return { day: phoneDay(), cats: s.cats.map(({ id, name, color }) => ({ id, name, color })), tasks, daily, at: Date.now() };
  }
  // one change from the phone (at: when it was made there, kept as the item's time)
  function phoneTodoOp(op, at) {
    const o = T.clean(op);
    const s = T.shape(api.todoGet() || {});
    const when = Number.isFinite(at) && at <= Date.now() + 60e3 && Date.now() - at < 60 * 864e5 ? at : Date.now();
    if (T.apply(s, o, { today: phoneDay(), at: when })) { api.todoSave(s); broadcast('todo-changed', { from: 'phone' }); }
    return phoneTodo();
  }

  // ================= LIFE =================
  const lifeFile = () => path.join(lifeDir(), 'journal.csv');
  function habitTags() {
    try {
      const t = fs.readFileSync(path.join(lifeDir(), 'parameters.md'), 'utf8');
      const sec = /^#+\s*Habit tags[^\n]*\n([\s\S]*?)(?=^#|(?![\s\S]))/im.exec(t);
      const tags = sec ? [...sec[1].matchAll(/`([a-z0-9][a-z0-9-]{0,30})`/g)].map((m) => m[1]) : [];
      if (tags.length) return [...new Set(tags)];
    } catch {}
    return HABITS_FALLBACK;
  }
  function readJournal() {
    let rows = [];
    try { rows = csvParse(fs.readFileSync(lifeFile(), 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    const head = rows.length && rows[0].includes('date') ? rows[0] : FIELDS.slice();
    const body = rows.length && rows[0].includes('date') ? rows.slice(1) : rows;
    // (cells past the header, written by something else, are kept as they are)
    return { head, rows: body.map((r) => Object.assign(Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])), r.length > head.length ? { _extra: r.slice(head.length) } : {})) };
  }
  function phoneLife() {
    const exists = fs.existsSync(lifeDir());
    if (!exists) return { exists: false, fields: FIELDS, habits: habitTags(), rows: [] };
    const { rows } = readJournal();
    return { exists: true, fields: FIELDS, habits: habitTags(), today: phoneDay(), rows: rows.filter((r) => /^\d{4}-\d\d-\d\d$/.test(r.date)).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 30) };
  }
  // a check-in: { field: value } for the fields that were filled in; null empties a field again. Values are checked
  // against the scales in parameters.md; anything outside them is refused rather than guessed.
  function lifeValue(k, v, habits) {
    if (typeof v === 'string') v = v.trim(); // (only spaces = not recorded, never 0)
    if (v === null || v === '') return '';
    const num = (lo, hi, int) => { const n = Number(v); if (!Number.isFinite(n) || n < lo || n > hi || (int && !Number.isInteger(n))) throw new Error(`${k.replace('_', ' ')} must be ${int ? 'a whole number' : 'a number'} from ${lo} to ${hi}`); return String(Math.round(n * 100) / 100); };
    if (k === 'sleep_hours') return num(0, 24);
    if (k === 'energy' || k === 'mood' || k === 'focus') return num(1, 5, true);
    if (k === 'spend') return num(0, 1e6);
    if (k === 'creative_min') return num(0, 1440, true);
    if (k === 'habits') {
      const list = (Array.isArray(v) ? v : String(v).split(';')).map((x) => String(x).trim().toLowerCase()).filter(Boolean);
      const bad = list.filter((x) => !habits.includes(x));
      if (bad.length) throw new Error(`unknown habit tag: ${bad.join(', ')} (add it to parameters.md first)`);
      return [...new Set(list)].join(';');
    }
    if (k === 'notes') {
      const t = String(v).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 500);
      return /^[=+\-@]/.test(t) ? `'${t}` : t; // (a spreadsheet opening journal.csv must not run it as a formula)
    }
    throw new Error('not a LIFE field');
  }
  function phoneLifeSave(date, patch) {
    date = String(date || '');
    if (!/^\d{4}-\d\d-\d\d$/.test(date) || isNaN(Date.parse(date))) throw new Error('bad date');
    const today = phoneDay();
    if (date > today || Date.parse(today) - Date.parse(date) > 60 * 864e5) throw new Error('only the last 60 days can be filled in');
    if (!fs.existsSync(lifeDir())) throw new Error('the LIFE folder is not on this laptop');
    const p = patch && typeof patch === 'object' ? patch : {};
    const habits = habitTags();
    const clean = {};
    for (const k of Object.keys(p)) { if (k === 'date' || !FIELDS.includes(k)) continue; clean[k] = lifeValue(k, p[k], habits); }
    if (!Object.keys(clean).length) throw new Error('nothing filled in');
    const { head, rows } = readJournal();
    let row = rows.find((r) => r.date === date);
    if (!row) { row = Object.fromEntries(head.map((h) => [h, ''])); row.date = date; rows.push(row); }
    for (const [k, v] of Object.entries(clean)) if (head.includes(k)) row[k] = v;
    rows.sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const text = [head, ...rows.map((r) => [...head.map((h) => r[h]), ...(r._extra || [])])].map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
    const f = lifeFile();
    fs.writeFileSync(f + '.tmp', text); fs.renameSync(f + '.tmp', f);
    broadcast('life-changed', { date });
    const { _extra, ...out } = row;
    return { ok: true, row: out };
  }

  // ================= READ: GIG RADAR, VAULT, EXPERTS =================
  // have = { gig, vault, experts }: the version the phone already keeps of each; only newer ones come back
  const vaultCache = { key: '', data: null, v: '' };
  // private pages stay on the laptop: a note marked "private: true" (or type diary / journal / private), or one in a
  // Private / Diary / Journal folder
  const PRIVATE_DIR = /(^|\/)(private|diary|journal)(\/|$)/i;
  const isPrivateNote = (n) => PRIVATE_DIR.test(n.rel) || !!(n.fm && (n.fm.private === true || /^(true|yes)$/i.test(String(n.fm.private || '')) || /^(diary|journal|private)$/i.test(String(n.fm.type || ''))));
  async function readGig() {
    if (typeof api.gigradarAll !== 'function') return null;
    const a = await api.gigradarAll();
    return { contacts: a.contacts, shows: a.shows, top: a.top, templates: a.templates, ideas: a.ideas, crews: a.crews, communities: a.communities, guide: a.guide, stories: a.stories, projects: a.projects, progress: a.state && a.state.projects, lastScan: a.state && a.state.lastScan };
  }
  async function readVault() {
    if (typeof api.vaultIndex !== 'function') return null;
    const idx = await api.vaultIndex();
    if (!idx || idx.exists === false) return { notes: [], missing: true };
    const notes = (idx.notes || []).filter((n) => /\.md$/i.test(n.rel) && !/(^|\/)\.trash\//.test(n.rel) && !isPrivateNote(n)).slice(0, 3000);
    const key = hash(notes.map((n) => [n.rel, n.mtime]));
    if (vaultCache.key === key) return vaultCache.data;
    let total = 0;
    const out = [];
    for (const n of notes.sort((a, b) => b.mtime - a.mtime)) {
      let body = '';
      try { body = String((await api.vaultNote(n.rel)).body || ''); } catch { continue; }
      if (out.length % 25 === 24) await new Promise((r) => setImmediate(r)); // (let the laptop's window breathe)
      body = body.slice(0, 200000); total += body.length;
      if (total > 8e6) break; // (a vault this big comes over newest-first, up to ~8 MB of text)
      out.push({ rel: n.rel, title: n.title, folder: n.folder, type: (n.fm && n.fm.type) || '', mtime: n.mtime, out: n.out || [], body });
    }
    vaultCache.key = key; vaultCache.data = { notes: out, areas: idx.areas || {}, inbox: idx.inboxItems || [] }; vaultCache.v = hash(vaultCache.data);
    return vaultCache.data;
  }
  async function readExperts() {
    if (typeof api.expertsList !== 'function') return null;
    const l = await api.expertsList();
    return { ok: l.ok, error: l.error || '', experts: (l.experts || []).map(({ dir, name, title, project, area, summon, updated, lens, moves, asks, trap, intro, body }) => ({ dir, name, title, project, area, summon, updated, lens, moves, asks, trap, intro, body })) };
  }
  async function phoneReads(have) {
    have = have && typeof have === 'object' ? have : {};
    const out = {};
    for (const [k, fn] of [['gig', readGig], ['vault', readVault], ['experts', readExperts]]) {
      let d;
      try { d = await fn(); } catch (e) { out[k] = { error: e.message }; continue; }
      if (d == null) { out[k] = { missing: true }; continue; }
      const v = k === 'vault' && d === vaultCache.data ? vaultCache.v : hash(d); // (the vault's version is worked out once)
      out[k] = have[k] === v ? { v, same: true } : { v, data: d };
    }
    out.at = Date.now();
    return out;
  }

  // ================= the CLAUDE tab's other pages: which ones this laptop has, and the TIMELINE days =================
  // have = the version of the days the phone already keeps; the days only come along when they changed
  async function phoneHub(have) {
    const can = (n) => typeof api[n] === 'function';
    const out = { has: { timeline: can('timelineDays'), threads: can('threadsList'), vault: can('vaultIndex'), experts: can('expertsList') } };
    if (!out.has.timeline) return out;
    try { const d = await api.timelineDays(); out.v = hash(d); if (have !== out.v) out.days = d; } catch (e) { out.error = e.message; }
    return out;
  }
  // THREADS, read-only: title, state and step. No prompts, commands, folders or ids leave the laptop.
  async function phoneThreads() {
    if (typeof api.threadsList !== 'function') return [];
    const cut = (s) => String(s || '').slice(0, 160);
    return ((await api.threadsList()).threads || []).slice(0, 60).map((t) => ({ title: cut(t.title), status: t.status, at: t.lastWrite, done: t.steps.done, all: t.steps.all,
      text: t.status === 'waiting' ? cut(t.message) || 'Waiting for your OK' : t.status === 'working' ? cut(t.steps.current) : '' }));
  }

  return { phoneTodo, phoneTodoOp, phoneLife, phoneLifeSave, phoneReads, phoneHub, phoneThreads };
};
module.exports.csvParse = csvParse;
