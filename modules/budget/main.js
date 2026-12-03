// BUDGET background side: keeps the data in one file in HYPERSPACE's own data folder, with backups; answers the page and
// the phone; and, only if switched on, shows a daily / weekly money notification and writes a short summary file the
// evening check-in can read. Nothing here goes online.
'use strict';
const fs = require('fs');
const path = require('path');
const B = require('./core.js');

const PREFS = { notify: 'off', hour: 20, summaryFile: false };

// the app's version, shown on the phone's BUDGET page so a new install is easy to recognise
const appVersion = (() => { try { return require('electron').app.getVersion(); } catch { return null; } })();
function register(ctx) {
  const { dataDir, config, saveConfig, broadcast, snapshot } = ctx;
  const file = path.join(dataDir, 'budget.json');
  const backups = path.join(dataDir, 'budget-backups');
  let data = null;

  const write = (to, content) => { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(`${to}.tmp`, content); fs.renameSync(`${to}.tmp`, to); };
  const readJson = (f) => { const o = JSON.parse(fs.readFileSync(f, 'utf8')); if (!o || !Array.isArray(o.cats) || !Array.isArray(o.items)) throw new Error('not a budget'); return B.clean(o); };
  const kept = (prefix) => { try { return fs.readdirSync(backups).filter((f) => f.startsWith(prefix)).sort(); } catch { return []; } };
  const prune = (prefix, keep) => { for (const f of kept(prefix).slice(0, -keep)) { try { fs.unlinkSync(path.join(backups, f)); } catch {} } };
  const stamp = () => new Date().toISOString().replace(/[:.]/g, '-');

  // a file that cannot be read is set aside, never written over; the newest good backup takes its place
  function load() {
    if (data) return data;
    if (!fs.existsSync(file)) return (data = B.empty());
    try { return (data = readJson(file)); } catch {
      fs.copyFileSync(file, path.join(dataDir, `budget.unreadable-${stamp()}.json`));
      for (const f of kept('').filter((x) => x.endsWith('.json')).sort((a, b) => fs.statSync(path.join(backups, b)).mtimeMs - fs.statSync(path.join(backups, a)).mtimeMs)) {
        try { return (data = readJson(path.join(backups, f))); } catch {}
      }
      return (data = B.empty());
    }
  }
  // the state as it was before today's first change (30 days kept); `why` = an extra copy before a big change
  function backup(why) {
    if (!fs.existsSync(file)) return;
    const day = path.join(backups, `day-${B.dayOf()}.json`);
    fs.mkdirSync(backups, { recursive: true });
    if (!fs.existsSync(day)) { fs.copyFileSync(file, day); prune('day-', 30); }
    if (why) { fs.copyFileSync(file, path.join(backups, `${why}-${stamp()}.json`)); prune(`${why}-`, 20); }
  }
  function commit(next, from) {
    write(file, JSON.stringify(next, null, 1));
    data = next;
    writeSummary();
    broadcast('budget-changed', { rev: next.rev, from: from || 'app' });
    return next;
  }

  // ---------- prefs, reminders, the summary file ----------
  const prefs = () => ({ ...PREFS, ...(config.budget || {}) });
  // the summary folder: config.life.dir, else the private build's lifeDir (personal/owner.json, not in the public copy), else none
  const ownerLife = (() => { try { const o = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'personal', 'owner.json'), 'utf8')); return o && o.lifeDir ? (path.isAbsolute(o.lifeDir) ? o.lifeDir : path.join(ctx.app.getPath('documents'), o.lifeDir)) : ''; } catch { return ''; } })();
  const lifeDir = () => (config.life && config.life.dir) || ownerLife || '';
  const summaryPath = () => path.join(lifeDir(), 'budget-summary.md');
  function writeSummary() {
    if (!prefs().summaryFile || snapshot) return;
    try { if (lifeDir() && fs.existsSync(lifeDir())) write(summaryPath(), B.summaryMarkdown(load(), B.dayOf())); } catch (e) { console.error('budget summary:', e.message); }
  }
  function remind(now = new Date()) {
    const p = prefs(), today = B.dayOf(now);
    if (p.notify === 'off' || now.getHours() < p.hour || (config.budget || {}).lastNotice === today) return false;
    if (p.notify === 'weekly' && now.getDay() !== 0) return false; // Sundays
    const d = load();
    if (!d.items.length && !d.spend.length) return false;
    const s = B.summaryText(d, today);
    const body = p.notify === 'weekly' ? `This week ${B.money(s.week)} misc${s.kinds ? `: ${s.kinds}` : ''}` : s.line;
    config.budget = { ...p, lastNotice: today };
    saveConfig();
    ctx.notify?.({ title: p.notify === 'weekly' ? 'BUDGET · your week' : 'BUDGET · today', body, view: 'budget' });
    return true;
  }
  if (!snapshot) {
    const t = setInterval(() => { try { remind(); } catch (e) { console.error('budget reminder:', e.message); } }, 5 * 60e3);
    t.unref?.();
    setTimeout(writeSummary, 30e3).unref?.(); // the date moves on even when nothing changed
    const day = setInterval(writeSummary, 3600e3);
    day.unref?.();
  }

  return {
    budgetGet: () => load(),
    budgetOp: (op) => {
      const next = B.apply(load(), op);
      // a failed backup (disk full, folder locked) must not cancel an ordinary change: warn and carry on
      try { backup(op.op === 'cat.del' || op.op === 'item.del' ? 'delete' : ''); } catch (e) { console.warn('budget: backup failed, change saved anyway:', e.message); }
      return commit(next);
    },
    // UNDO and RESTORE: the whole data at once
    budgetPut: (whole) => {
      if (!whole || !Array.isArray(whole.cats) || !Array.isArray(whole.items)) throw new Error('that is not a budget');
      const next = B.clean(whole);
      next.rev = (load().rev || 0) + 1;
      backup('replaced');
      return commit(next);
    },
    // IMPORT FROM NOTE: the note itself is never touched. A copy of the budget before and of the text read are kept
    budgetImport: (body, year) => {
      if (typeof body !== 'string' || body.length > 500000) throw new Error('that is not a note');
      const blocks = B.blocksIn(body);
      if (!blocks.length) throw new Error('no budget block in there');
      let next = load();
      const report = { cats: 0, items: 0, skipped: 0, bought: 0, unread: 0, ignored: 0 };
      for (const lines of blocks) {
        const r = B.importBlock(next, lines, year);
        next = r.data;
        for (const k of Object.keys(report)) report[k] += r.report[k];
        if (r.report.total != null) report.total = r.report.total;
        if (r.report.keptTotal != null) report.keptTotal = r.report.keptTotal;
      }
      backup('before-import');
      // only the budget blocks are copied, never the rest of the page (the copy is a plain file; the page may be private)
      write(path.join(backups, `note-text-${stamp()}.md`), blocks.map((l) => ['```budget', ...l, '```'].join('\n')).join('\n\n'));
      prune('note-text-', 10);
      commit(next, 'import');
      return { data: next, report };
    },
    budgetBackups: () => kept('').filter((f) => f.endsWith('.json')).sort((a, b) => fs.statSync(path.join(backups, b)).mtimeMs - fs.statSync(path.join(backups, a)).mtimeMs)
      .slice(0, 40).map((name) => ({ name, at: fs.statSync(path.join(backups, name)).mtimeMs })),
    budgetRestore: (name) => {
      if (!kept('').includes(name) || !name.endsWith('.json')) throw new Error('that backup is gone');
      const next = readJson(path.join(backups, name));
      next.rev = (load().rev || 0) + 1;
      backup('before-restore');
      return commit(next);
    },
    budgetPrefs: (patch) => {
      if (patch && typeof patch === 'object') {
        const p = prefs();
        if (['off', 'daily', 'weekly'].includes(patch.notify)) p.notify = patch.notify;
        if (Number.isInteger(patch.hour) && patch.hour >= 0 && patch.hour <= 23) p.hour = patch.hour;
        if (typeof patch.summaryFile === 'boolean') p.summaryFile = patch.summaryFile;
        config.budget = p;
        saveConfig();
        writeSummary();
      }
      const p = prefs();
      return { notify: p.notify, hour: p.hour, summaryFile: p.summaryFile, hasLifeFolder: fs.existsSync(lifeDir()) };
    },
    // the phone: a worked-out snapshot, and the short list of changes it may make
    budgetPhone: () => ({ ...B.phoneSnapshot(load(), B.dayOf()), app: appVersion }),
    budgetPhoneOp: (op) => {
      const clean = B.phoneOp(op, B.dayOf(), load().kinds);
      const next = B.apply(load(), clean);
      // a save that fails (file in use, disk full) says "busy": the phone keeps the change and sends it again
      try { backup(''); commit(next, 'phone'); } catch (e) { console.error('budget save:', e.message); throw new Error('busy: could not save just now'); }
      return { ...B.phoneSnapshot(next, B.dayOf()), app: appVersion };
    },
  };
}

module.exports = { register };
