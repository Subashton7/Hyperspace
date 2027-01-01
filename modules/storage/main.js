// STORAGE module, background side. Reading the drives and moving things both happen in HyperCore, started as its own
// short-lived process WITHOUT admin rights (core/DiskScan.cs reads, core/DiskMove.cs moves; the safety order of a move is
// written down there). This file decides what is allowed, keeps the maps and the list of moves. Nothing goes online.
//
// A move is two calls: storagePlan looks at everything and answers with a summary and a one-time ticket; storageGo takes
// only that ticket. The page can never name a path to move without the rules in logic.js having seen it.
// Not on the phone, not on the watch, no Claude tool: moving is only started by a click in the HYPERSPACE window.
// Dev (unpackaged only): HS_STORAGE_TEST=<json { drives, home, system }> points it at throwaway drives.
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const L = require('./logic');

const TICKET_MS = 10 * 60e3, KEEP_MOVES = 100;

exports.register = (ctx) => {
  const dir = path.join(ctx.dataDir, 'storage'), movesFile = path.join(dir, 'moves.json');
  const test = !ctx.app.isPackaged && process.env.HS_STORAGE_TEST ? JSON.parse(process.env.HS_STORAGE_TEST) : {};
  const env = () => {
    const c = ctx.config || {}, notes = c.notes || {}, points = [];
    (function walk(x, d) { if (typeof x === 'string') { if (/^[a-z]:\\[^\\]+/i.test(x) && x.length < 400) points.push(x); } else if (x && typeof x === 'object' && d < 6) Object.values(x).forEach((v) => walk(v, d + 1)); })(c, 0);
    return { home: test.home || os.homedir(), system: test.system || (process.env.SystemDrive || 'C:').toUpperCase(), keep: [ctx.dataDir, notes.dir, ...(notes.mirrors || [])].filter((x) => typeof x === 'string'), points };
  };
  const maps = new Map(), scans = new Map(), tickets = new Map(); // drive -> map, drive -> running scan, ticket -> plan
  let moves = null, move = null, picking = false;
  const tell = (what) => ctx.broadcast('storage', what);
  const writeSafe = async (file, data) => {
    await fsp.mkdir(dir, { recursive: true });
    const h = await fsp.open(file + '.tmp', 'w'); try { await h.writeFile(data); await h.sync(); } finally { await h.close(); }
    await fsp.rename(file + '.tmp', file);
  };
  let saving = Promise.resolve();
  const saveMoves = () => { const p = saving.then(() => writeSafe(movesFile, JSON.stringify(moves.slice(0, KEEP_MOVES)))); saving = p.catch(() => {}); return p; };
  const loadMoves = async () => { if (!moves) { let m = []; try { m = JSON.parse(await fsp.readFile(movesFile, 'utf8')); } catch {} moves = moves || (Array.isArray(m) ? m : []); } return moves; };

  // runs HyperCore once; every JSON line it prints goes to onLine
  const helper = (args, onLine, input) => {
    const p = spawn(ctx.coreExe, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    let rest = '';
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', (d) => { rest += d; let i; while ((i = rest.indexOf('\n')) >= 0) { const l = rest.slice(0, i).trim(); rest = rest.slice(i + 1); if (l) { let j; try { j = JSON.parse(l); } catch { continue; } onLine(j); } } });
    p.stdin.on('error', () => {});
    if (input) p.stdin.write(JSON.stringify(input) + '\n', 'utf8');
    return { p, ended: new Promise((r) => { p.on('error', (e) => r({ code: -1, error: e.code === 'ENOENT' ? 'HYPERSPACE\'s helper is missing (an antivirus may have removed it)' : e.message })); p.on('close', (code) => r({ code })); }) };
  };

  // ---------- drives and maps ----------
  const letterOk = (d) => /^[C-Z]:$/.test(d);
  const mapFile = (d) => path.join(dir, `map-${d[0]}.json`);
  async function room(d) { const s = await fsp.statfs(d + '\\'); return { size: s.blocks * s.bsize, free: s.bavail * s.bsize }; }
  async function drives() {
    const all = test.drives || 'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((x) => x + ':');
    const got = await Promise.all(all.map(async (d) => { try { const r = await Promise.race([room(d), new Promise((_, no) => setTimeout(no, 3000))]); return r.size > L.GB ? { id: d, ...r } : null; } catch { return null; } }));
    return got.filter(Boolean);
  }
  async function mapOf(d) {
    if (!letterOk(d)) throw new Error('no such drive');
    if (!maps.has(d)) { try { const j = JSON.parse(await fsp.readFile(mapFile(d), 'utf8')); if (j && j.tree && !maps.has(d)) maps.set(d, j); } catch {} }
    return maps.get(d) || null;
  }
  function scan(d) {
    if (!letterOk(d)) throw new Error('no such drive');
    if (move) throw new Error('A move is running. Scan again when it is done.');
    if (scans.has(d)) return;
    const s = { files: 0, bytes: 0, top: [] }; scans.set(d, s);
    fs.mkdirSync(dir, { recursive: true });
    const out = mapFile(d) + '.new';
    const h = helper(['--diskscan', d + '\\', '--out', out], (j) => { if (j.error) s.error = j.error; else { Object.assign(s, j); if (!j.done) tell({ scan: d, files: s.files, bytes: s.bytes, top: s.top }); } });
    s.p = h.p;
    h.ended.then(async (r) => {
      let error = s.error || r.error || (r.code ? 'The scan stopped halfway.' : '');
      try { if (!error) { maps.set(d, JSON.parse(await fsp.readFile(out, 'utf8'))); await fsp.rename(out, mapFile(d)); } } catch (e) { error = 'The map could not be saved: ' + e.message; }
      scans.delete(d); tell({ scanned: d, error: s.stopped ? '' : error });
    });
  }
  async function saveMap(d) { const m = maps.get(d); if (m) try { await writeSafe(mapFile(d), JSON.stringify(m)); } catch {} }

  // ---------- plan ----------
  const refusal = (p, e) => L.whyNot(p, e);
  // is there a signpost somewhere (a junction, seen by the last scans) that leads into this folder?
  async function pointedAt(p, except) {
    for (const m of maps.values()) for (const [at, to] of m.links || []) {
      if (!L.within(to, p) || L.within(at, p) || except.includes(at)) continue;
      try { if ((await fsp.lstat(at)).isSymbolicLink()) return `Something on ${L.drive(at)} still leads here (${L.parts(at).slice(-2).join(' \u203a ')}). It would stop working, so this stays.`; } catch {}
    }
    return '';
  }
  const reserve = (d, e) => (d === e.system ? 15 : 1) * L.GB; // Windows needs air on its own drive
  async function plan(pairs, extra = {}) {
    if (move) throw new Error('Another move is running.');
    await loadMoves();
    const e = env(), refused = [], ok = [], links = [];
    for (const { from, to } of pairs) {
      const why = refusal(from, e) || (refusal(to, e) && 'It can\'t go there: ' + refusal(to, e)) || (L.drive(from) === L.drive(to) && 'It is already on that drive.');
      if (why) refused.push({ from, why }); else ok.push({ from, to });
    }
    if (extra.undo) for (const i of ok) { // our own signpost at the old place makes way for the real thing
      try { if ((await fsp.lstat(i.to)).isSymbolicLink() && L.within(await fsp.readlink(i.to), i.from) && L.within(i.from, await fsp.readlink(i.to))) links.push(i.to); } catch {}
    }
    for (let n = ok.length; n--;) { const why = await pointedAt(ok[n].from, links); if (why) refused.push({ from: ok.splice(n, 1)[0].from, why }); }
    let items = [], frees = 0, bytes = 0, files = 0;
    if (ok.length) {
      let ans = null;
      const h = helper(['--diskmove'], (j) => { ans = j; }, { do: 'look', items: ok.map((i) => (links.includes(i.to) ? { from: i.from } : i)) });
      const r = await h.ended;
      if (!ans || !ans.items) throw new Error(r.error || (ans && ans.error) || 'Looking inside did not work.');
      ans.items.forEach((a, i) => {
        const here = moves.some((m) => m.items.some((x) => x.ok && !x.undone && L.within(ok[i].from, x.to) && L.within(x.to, ok[i].from))); // a move of ours put it here: it may leave again, programs or not
        const why = a.error ? cap(a.error) : L.whyNotInside(ok[i].from, here ? { ...a, programs: 0 } : a, e);
        if (why) refused.push({ from: ok[i].from, why }); else items.push({ ...ok[i], bytes: a.bytes, files: a.files, dir: a.dir });
      });
      bytes = items.reduce((t, i) => t + i.bytes, 0); files = items.reduce((t, i) => t + i.files, 0);
      if (items.length === ans.items.length) frees = Math.max(0, bytes - ans.stays - ans.twice);
      else if (items.length) return plan(items.map(({ from, to }) => ({ from, to })), { ...extra, refused: [...(extra.refused || []), ...refused] }); // the shared bytes of what is left only
    }
    const all = [...(extra.refused || []), ...refused];
    if (!items.length) return { refused: all, items };
    const same = items.find((i, n) => items.some((j, m) => m !== n && L.within(i.to, j.to)));
    if (same) return { refused: [...all, ...items.map((i) => ({ from: i.from, why: 'Two of these have the same name. Move them one at a time.' }))], items: [] };
    const fromD = L.drive(items[0].from), toD = L.drive(items[0].to);
    const [a, b] = await Promise.all([room(fromD), room(toD)]);
    const sum = { items, refused: all, bytes, files, frees, from: fromD, to: toD, fromFree: a.free, toFree: b.free, canLink: !extra.undo && items.some((i) => i.dir), undo: extra.undo || null };
    if (b.free - bytes < reserve(toD, e)) return { ...sum, full: Math.max(0, bytes + reserve(toD, e) - b.free) };
    for (const [k, t] of tickets) if (Date.now() - t.at > TICKET_MS) tickets.delete(k);
    const ticket = crypto.randomBytes(16).toString('hex');
    tickets.set(ticket, { at: Date.now(), items, links, undo: extra.undo || null, reserve: reserve(toD, e) });
    return { ...sum, ticket };
  }
  const cap = (s) => s[0].toUpperCase() + s.slice(1) + (/[.!?]$/.test(s) ? '' : '.');

  // ---------- go ----------
  async function go(ticket, opts = {}) {
    const t = tickets.get(ticket); tickets.delete(ticket);
    if (!t || Date.now() - t.at > TICKET_MS) throw new Error('That was too long ago. Pick the move again.');
    if (move) throw new Error('Another move is running.');
    if (scans.size) throw new Error('A scan is still running. Wait for it or stop it first.');
    move = { moved: 0, total: t.items.reduce((x, i) => x + i.bytes, 0), now: '', items: t.items.length, from: L.drive(t.items[0].from), to: L.drive(t.items[0].to) };
    const entry = { id: crypto.randomBytes(6).toString('hex'), at: Date.now(), state: 'going', undo: t.undo, items: t.items.map((i) => ({ ...i, ok: false, link: false })) };
    try { await loadMoves(); moves.unshift(entry); await saveMoves(); } // written down before anything is touched
    catch (e) { moves && moves.shift(); move = null; throw new Error('The list of moves can\'t be written, so nothing was moved: ' + e.message); }
    tell({ move });
    entry.signs = t.links; await saveMoves().catch(() => {});
    for (const l of t.links) try { if ((await fsp.lstat(l)).isSymbolicLink()) await fsp.unlink(l); } catch {}
    let end = null; const jobs = [];
    const h = helper(['--diskmove'], (j) => {
      if (j.done) { end = j; return; }
      if (j.item !== undefined) { if (!j.error) jobs.push(finished(entry.items[j.item], j, opts.link === true)); return; }
      if (j.total !== undefined) { Object.assign(move, { moved: j.moved, total: j.total, now: j.now }); tell({ move }); }
    }, { do: 'move', items: t.items.map(({ from, to }) => ({ from, to })), reserve: t.reserve });
    move.p = h.p; Object.defineProperty(move, 'p', { enumerable: false });
    h.ended.then(async (r) => {
      await Promise.all(jobs);
      for (const i of entry.items) if (!i.ok) { i.left = await leftovers(i); await sign(entry, i); }
      const done = entry.items.filter((i) => i.ok).length;
      entry.state = end ? 'done' : 'going'; // no last word from the helper = cut off: storageTidy sorts it out
      if (t.undo) { const o = moves.find((m) => m.id === t.undo); if (o) for (const i of entry.items) if (i.ok) { const x = o.items.find((y) => y.to === i.from); if (x) x.undone = true; } }
      await saveMoves().catch(() => {});
      const d = [move.from, move.to]; move = null;
      await Promise.all(d.map(saveMap));
      tell({ moved: { done, of: entry.items.length, bytes: entry.items.filter((i) => i.ok).reduce((x, i) => x + i.bytes, 0), error: end ? (end.error ? cap(end.error) : '') : r.error || 'The move was cut off. Press TIDY UP.', stopped: !!(end && end.stopped), left: entry.items.some((i) => i.left), undo: !!t.undo } });
    });
    return true;
  }
  async function finished(i, j, link) {
    i.ok = true; i.left = j.left !== 0;
    if (link && i.dir && j.left !== -1) try { await fsp.symlink(i.to, i.from, 'junction'); i.link = true; const m = maps.get(L.drive(i.from)); if (m) (m.links = m.links || []).push([i.from, i.to]); } catch {}
    const a = maps.get(L.drive(i.from)), b = maps.get(L.drive(i.to));
    const node = a && L.takeOut(a.tree, a.root, i.from);
    if (a) { a.free += i.bytes; if (!node || node.h) a.stale = true; }
    if (b) { b.free -= i.bytes; if (node) { L.putIn(b.tree, b.root, i.to, { ...node, h: undefined }); if (node.h) b.stale = true; } else b.stale = true; }
    await saveMoves().catch(() => {});
  }
  const there = async (p) => { try { await fsp.lstat(p); return true; } catch { return false; } };
  // is something with one of the helper's own endings still lying around (or a drive gone, so nobody can tell)?
  const leftovers = async (i) => !(await there(L.drive(i.to) + '\\')) || !(await there(L.drive(i.from) + '\\')) || (await there(i.from + '.hs-old')) || (await there(i.from + '.hs-delete')) || (await there(i.to + '.hs-moving'));
  // a move back that did not happen: the signpost at the old place returns
  const sign = async (m, i) => { if ((m.signs || []).includes(i.to) && !(await there(i.to)) && (await there(i.from))) try { await fsp.symlink(i.from, i.to, 'junction'); } catch {} };
  const cutOff = () => (move ? [] : (moves || []).filter((m) => m.state === 'going' || m.items.some((i) => i.left)));

  ctx.app.on && ctx.app.on('will-quit', () => { for (const s of scans.values()) if (s.p) s.p.kill(); if (move && move.p) move.p.stdin.end('cancel\n'); }); // a move stops safely by itself

  return {
    ...(Object.keys(test).length ? { _killForTest: () => move.p.kill() } : {}), // test.js: a power cut. The loader drops it (wrong name) and packaged copies never have it
    storageState: async () => {
      await loadMoves();
      const e = env(), ds = await drives();
      await Promise.all(ds.map((d) => mapOf(d.id)));
      return {
        env: { home: e.home, system: e.system, keep: e.keep, points: e.points }, move, cutOff: cutOff().length,
        drives: ds.map((d) => { const m = maps.get(d.id), s = scans.get(d.id); return { ...d, system: d.id === e.system, label: m ? m.label : '', at: m ? m.at : 0, stale: !!(m && m.stale), scan: s ? { files: s.files, bytes: s.bytes, top: s.top } : null }; }),
        moves: moves.slice(0, 30).map((m) => ({ id: m.id, at: m.at, undo: m.undo, state: m.state, items: m.items.map((i) => ({ from: i.from, to: i.to, bytes: i.bytes, ok: i.ok, link: i.link, undone: !!i.undone })) })),
      };
    },
    storageMap: async (d) => mapOf(d),
    storageScan: async (d) => { scan(d); return true; },
    storageScanStop: async (d) => { const s = scans.get(d); if (s && s.p) { s.stopped = true; s.p.kill(); } return true; },
    storagePlan: async (paths, to, folder) => {
      if (!Array.isArray(paths) || !paths.length || paths.length > 500 || !paths.every((p) => typeof p === 'string')) throw new Error('Pick something first.');
      if (!letterOk(to)) throw new Error('no such drive');
      const e = env(), list = L.outer(paths.map((p) => path.win32.normalize(p)));
      return plan(list.map((from) => ({ from, to: typeof folder === 'string' && L.drive(folder) === to ? L.join(path.win32.normalize(folder), L.parts(from).pop()) : L.destFor(from, to, e) })));
    },
    storageUndo: async (id) => {
      const m = (await loadMoves()).find((x) => x.id === id && !x.undo);
      const items = m ? m.items.filter((i) => i.ok && !i.undone) : [];
      if (!items.length) throw new Error('There is nothing left to move back.');
      return plan(items.map((i) => ({ from: i.to, to: i.from })), { undo: id });
    },
    storageGo: async (ticket, opts) => go(String(ticket), opts || {}),
    storageCancel: async () => { if (move && move.p) move.p.stdin.write('cancel\n'); return true; },
    storagePick: async (d) => { // the normal Windows folder picker, only for the other drive
      if (!letterOk(d) || picking || ctx.snapshot) return null;
      picking = true;
      try { const r = await ctx.dialog.showOpenDialog(ctx.win(), { title: 'Where should it go?', defaultPath: d + '\\', properties: ['openDirectory', 'createDirectory'] }); return r.canceled || !r.filePaths[0] ? null : L.drive(r.filePaths[0]) === d ? r.filePaths[0] : { error: `Pick a folder on ${d}` }; } finally { picking = false; }
    },
    storageTidy: async () => { // after a power cut or a crash: finish what was finished, put back what was not
      await loadMoves();
      if (move) throw new Error('A move is running.');
      const said = [];
      for (const m of cutOff()) {
        const items = m.items.filter((i) => !i.ok || i.left);
        let answers = 0;
        const h = helper(['--diskmove'], (j) => { if (!j.tidy) return; const i = items.find((x) => x.from === j.from); if (!i) return; answers++; i.ok = j.tidy === 'moved'; i.left = j.tidy === 'stuck' || j.tidy === 'away'; said.push({ from: j.from, to: j.to, how: j.tidy }); }, { do: 'tidy', items: items.map(({ from, to }) => ({ from, to })) });
        await h.ended;
        if (answers === items.length) m.state = 'done'; // otherwise it stays on the list
        for (const i of items) if (!i.ok && !i.left) await sign(m, i);
      }
      await saveMoves();
      return said;
    },
  };
};
