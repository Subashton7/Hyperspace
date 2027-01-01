// ADDONS: optional extras that live in a `personal/<name>/` folder next to the app. Each one has an addon.json
// (what to show in the side menu and which page files to load) and, optionally, a main.js for the background side.
// The public copy of HYPERSPACE has no `personal/` folder, so nothing here runs there and nothing else depends on it.
// An addon can only add things (its own page, its own api calls named `<name>…`); it can't replace core ones.
const fs = require('fs');
const path = require('path');

// a menu group an addon describes itself (renderer/addons.js GROUPS): plain text, view names and class names only
const CLS = /^[a-z][a-z0-9-]{0,40}$/;
function groupDef(g) {
  if (!g || typeof g !== 'object') return null;
  const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
  return { label: str(g.label, 40), title: str(g.title, 200), icon: str(g.icon, 4000),
    order: Array.isArray(g.order) ? g.order.filter((v) => typeof v === 'string' && /^[a-z0-9-]{1,40}$/.test(v)).slice(0, 20) : [],
    cls: CLS.test(g.cls || '') ? g.cls : '', pageCls: CLS.test(g.pageCls || '') ? g.pageCls : '' };
}

// "embed": "none" = no menu button and no page: only its css / js load (an add-on that plugs into another page, e.g.
// personal/grab adds GET A TRACK to MUSIC's + ADD menu)
function loadAddons(root, ctx, opts = {}) {
  const dir = path.join(root, 'personal');
  const out = { list: [], api: {} };
  let names = [];
  try { names = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); } catch { return out; }
  const skip = new Set(opts.skip || []); // dev test runs leave some private add-ons out (src/main.js: LIFE never runs in tests)
  if (Array.isArray(opts.only)) names = names.filter((n) => opts.only.includes(n)); // dev checks: HS_ADDONS_ONLY=markets,...
  for (const name of names) {
    if (skip.has(name)) continue;
    try {
      const m = JSON.parse(fs.readFileSync(path.join(dir, name, 'addon.json'), 'utf8'));
      const base = `../personal/${name}/`;
      const item = { id: name, view: m.view || name, label: m.label || name.toUpperCase(), title: m.title || '', embed: ['claude', 'todo', 'claudetab', 'crate-vj', 'none'].includes(m.embed) ? m.embed : '', group: /^[a-z0-9-]{1,30}$/.test(m.group || '') ? m.group : '', tab: typeof m.tab === 'string' ? m.tab.slice(0, 40) : '', into: /^[a-z0-9-]{1,30}$/.test(m.into || '') ? m.into : '', groupDef: groupDef(m.groupDef), icon: m.icon || '', css: (m.css || []).map((f) => base + f), js: (m.js || []).map((f) => base + f) };
      if (m.main) {
        const calls = require(path.join(dir, name, m.main)).register(ctx) || {};
        for (const [k, fn] of Object.entries(calls)) {
          if (typeof fn !== 'function') console.warn(`addon ${name}: call "${k}" dropped (not a function)`);
          else if (!k.startsWith(name)) console.warn(`addon ${name}: call "${k}" dropped (its name must start with "${name}")`);
          else out.api[k] = fn;
        }
      }
      out.list.push(item);
    } catch (e) { console.error(`addon ${name} skipped:`, e.message); }
  }
  return out;
}

// MODULES: the parts of HYPERSPACE you can add or leave out (like DLC), one `modules/<id>/` folder each with a
// module.json. Same idea as the addons above, plus slots for Settings cards, side-dock cards, phone pages and Claude
// tools (the full format is in modules/README.md). A folder is SKIPPED, quietly, when:
//   - its name starts with `_` or `.` (plan notes such as modules/_core), or it has no module.json
//   - module.json says "enabled": false
//   - module.json lists no code at all (no main / base / js / css / settings / dock / claudeTools / phone files): the draft
//     plans with "status": "planned" and empty lists are skipped this way, so they never add an empty button
//   - HYPERSPACE was started in LITE and the module doesn't say "lite": true
//   - the module needs a newer Core ("needsCore": ">=x.y.z")
//   - module.json lists the systems it works on ("os": ["win32"]) and this is another one
// A module's api calls must start with its "apiPrefix" (default: its id; a list of prefixes is allowed, e.g. VIDEO's
// ["videobench", "pipe"], so calls keep their old names) and can never replace a core call.
const SAFE_FILE = /^\w[\w .\-/]*\.(js|css)$/i; // plain relative file names only (no "..", no drive letters)
const safe = (f) => typeof f === 'string' && SAFE_FILE.test(f) && !f.includes('..');
const files = (a) => (Array.isArray(a) ? a.filter(safe) : []);
const ID_RE = /^[a-z0-9-]{1,30}$/;
const verNum = (v) => String(v || '0').replace(/^[^\d]*/, '').split('.').slice(0, 3).map((x) => parseInt(x, 10) || 0);
const verOk = (need, have) => { // only ">=x.y.z" (or a bare version, same meaning) for now
  if (!need) return true;
  const a = verNum(have), b = verNum(need);
  for (let i = 0; i < 3; i++) { if (a[i] > b[i]) return true; if (a[i] < b[i]) return false; }
  return true;
};
function loadModules(root, ctx, opts = {}) {
  const dir = opts.dir || path.join(root, 'modules');
  // pages load module files relative to renderer/index.html, e.g. ../modules/gaming/gamehub.js
  const rel = path.relative(path.join(root, 'renderer'), dir).split(path.sep).join('/');
  const out = { list: [], api: {}, dock: [] };
  let names = [];
  try { names = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && !/^[_.]/.test(d.name)).map((d) => d.name); } catch { return out; }
  // "needs": ["music-lib", ...] = other modules this one builds on. It is skipped when one of them isn't installed (or
  // was skipped itself), and loads after them, so their api calls, base scripts and pages come first.
  const mods = {};
  for (const id of names.sort()) {
    try { mods[id] = JSON.parse(fs.readFileSync(path.join(dir, id, 'module.json'), 'utf8')); } catch (e) { if (e.code !== 'ENOENT') console.error(`module ${id} skipped: module.json:`, e.message); }
  }
  const needsOf = (m) => (Array.isArray(m.needs) ? m.needs.filter((x) => typeof x === 'string' && ID_RE.test(x)) : []);
  const osOk = (m) => !Array.isArray(m.os) || m.os.includes(opts.platform || process.platform);
  const usable = (m) => m.enabled !== false && osOk(m) && !(opts.lite && !m.lite) && verOk(m.needsCore, opts.coreVersion);
  for (let again = true; again;) { // drop modules whose needs are missing, until nothing more drops
    again = false;
    for (const [id, m] of Object.entries(mods)) {
      const miss = usable(m) ? needsOf(m).find((n) => !mods[n] || !usable(mods[n])) : null;
      if (miss) { console.error(`module ${id} skipped: needs the ${miss} module`); delete mods[id]; again = true; }
    }
  }
  const order = [], seen = new Set();
  const visit = (id, trail = []) => { if (seen.has(id) || !mods[id] || trail.includes(id)) return; trail.push(id); needsOf(mods[id]).forEach((n) => visit(n, trail)); trail.pop(); seen.add(id); order.push(id); };
  Object.keys(mods).sort().forEach((id) => visit(id));
  for (const id of order) {
    const m = mods[id];
    try {
      if (!ID_RE.test(id) || (m.id && m.id !== id)) throw new Error('folder name and "id" must match (a-z, 0-9, -)');
      const base = `${rel}/${id}/`, url = (f) => base + f;
      const dock = (Array.isArray(m.dock) ? m.dock : []).filter((d) => d && ID_RE.test(d.id || '') && d.id.startsWith(id) && safe(d.js))
        .map((d) => ({ id: d.id, title: String(d.title || d.id).slice(0, 60), js: url(d.js) }));
      const phone = (Array.isArray(m.phone) ? m.phone : []).filter((p) => p && ID_RE.test(p.id || '') && safe(p.js))
        .map((p) => ({ id: p.id, label: String(p.label || p.id).slice(0, 30), js: url(p.js) }));
      const code = { base: files(m.base), css: files(m.css), js: files(m.js), settings: files(m.settings), claudeTools: files(m.claudeTools) };
      const hasCode = !!m.main || dock.length || phone.length || Object.values(code).some((a) => a.length);
      if (m.enabled === false || !hasCode) continue; // a plan, not a module (yet)
      if (!osOk(m)) continue; // e.g. STORAGE on Linux
      if (opts.lite && !m.lite) continue; // LITE: modules stay off unless they say they're light
      if (!verOk(m.needsCore, opts.coreVersion)) { console.error(`module ${id} skipped: needs HYPERSPACE ${m.needsCore}, this is ${opts.coreVersion}`); continue; }
      const prefixes = (Array.isArray(m.apiPrefix) ? m.apiPrefix : [m.apiPrefix]).filter((p) => /^[a-z][a-zA-Z0-9]{1,29}$/.test(p || ''));
      if (!prefixes.length) prefixes.push(id.replace(/-/g, ''));
      if (m.main) {
        if (!safe(m.main)) throw new Error('"main" must be a .js file inside the module folder');
        const calls = require(path.join(dir, id, m.main)).register({ ...ctx, module: { id, dir: path.join(dir, id), version: String(m.version || '0.0.0') } }) || {};
        for (const [k, fn] of Object.entries(calls)) {
          if (typeof fn !== 'function') console.warn(`module ${id}: call "${k}" dropped (not a function)`);
          else if (!prefixes.some((p) => k.startsWith(p))) console.warn(`module ${id}: call "${k}" dropped (its name must start with ${prefixes.map((p) => `"${p}"`).join(' or ')})`);
          else out.api[k] = fn;
        }
      }
      const tabs = (Array.isArray(m.tabs) ? m.tabs : []).filter((t) => t && ID_RE.test(t.view || ''))
        .map((t) => ({ view: t.view, label: String(t.label || t.view.toUpperCase()).slice(0, 30), title: String(t.title || '').slice(0, 200),
          icon: typeof t.icon === 'string' ? t.icon : '', after: ID_RE.test(t.after || '') ? t.after : '', hidden: !!t.hidden }));
      out.list.push({ id, module: true, label: String(m.label || id.toUpperCase()).slice(0, 40), version: String(m.version || '0.0.0'), needs: needsOf(m), tabs, dock, phone,
        base: code.base.map(url), css: code.css.map(url), js: code.js.map(url), settings: code.settings.map(url), claudeTools: code.claudeTools.map(url) });
      out.dock.push(...dock);
    } catch (e) { console.error(`module ${id} skipped:`, e.message); }
  }
  return out;
}
module.exports = { loadAddons, loadModules };
