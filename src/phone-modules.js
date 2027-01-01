// MODULE PAGES ON THE PHONE: a module whose page also runs inside the phone app has its files handed out here, next to the
// phone app's own (src/remote.js calls this for every address under /modules/). Like those files they are public code and
// pictures, so the same rules hold at the door: no pairing key, and nothing in them may be private.
//   GET /modules/<id>/<file>   one file of a module on the list below
//   GET /modules/<id>/files    what there is, as JSON: { v, css, js, files: [[name, bytes, fingerprint]] }. v changes when any
//                              file does; css and js are the page's own files in loading order (the phone saves them all)
//   ?v=<v>                     only that version: once anything changed the answer is 404, so a page never gets files of two
//                              versions. The right ?v= may be kept by the browser for good, its contents can never change
// What may go out: a top-level file only when module.json names it under css or js (so never main.js, tests or demo pages),
// and everything under data/, both only as js, css, webp, svg or png. No links, no "..", no encoded characters.
// HD MAP PICTURES (data/hd/<style>/...): tens of megabytes, so they are NOT on the list and the phone never saves them by
// itself. They are handed out one by one while the laptop is on (the map asks with ?h=<fingerprint of the set>, which the
// browser may keep). data/hd/index.js, the small list of them, is on the list like any other file.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const PHONE_MODULES = new Set(['geography']);
const TYPES = { '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.png': 'image/png' };
const FILE = /^(?:data\/(?:[\w-]+\/)*)?[\w-]+\.(?:js|css|webp|svg|png)$/; // plain names only
const NEVER = /^(?:main|preload|test[\w-]*|ui-test|demo[\w-]*|sync[\w-]*)\.js$/i;
const HD = /^data\/hd\/[\w-]+\//; // a picture of an HD map style

function pageFiles(dir) { // the page's own files, in order, from module.json
  let m = {}; try { m = JSON.parse(fs.readFileSync(path.join(dir, 'module.json'), 'utf8')); } catch {}
  const ok = (l) => (Array.isArray(l) ? l : []).filter((f) => typeof f === 'string' && !f.includes('/') && FILE.test(f) && !NEVER.test(f));
  return { css: ok(m.css), js: ok(m.js) };
}
function plainFile(dir, name) { // a real file there, with no link on the way to it
  let at = dir; const parts = name.split('/');
  try { for (let i = 0; i < parts.length; i++) { at = path.join(at, parts[i]); const s = fs.lstatSync(at); if (s.isSymbolicLink() || (i < parts.length - 1 ? !s.isDirectory() : !s.isFile())) return null; if (i === parts.length - 1) return { file: at, size: s.size, time: +s.mtimeMs || 0 }; } } catch {}
  return null;
}

const prints = new Map(); // file -> { size, time, sha }: read once, read again only when it changed
async function print(f) {
  const was = prints.get(f.file); if (was && was.size === f.size && was.time === f.time) return was.sha;
  const sha = crypto.createHash('sha1').update(await fs.promises.readFile(f.file)).digest('hex').slice(0, 12);
  prints.set(f.file, { size: f.size, time: f.time, sha }); return sha;
}
async function list(dir) {
  const { css, js } = pageFiles(dir), names = [...css, ...js];
  const walk = (rel) => { let l = []; try { l = fs.readdirSync(path.join(dir, rel), { withFileTypes: true }); } catch {} for (const e of l) { if (e.isSymbolicLink()) continue; if (e.isDirectory()) { if (rel !== 'data/hd') walk(`${rel}/${e.name}`); } else if (FILE.test(`${rel}/${e.name}`)) names.push(`${rel}/${e.name}`); } };
  walk('data');
  const files = [];
  for (const n of names) { const f = plainFile(dir, n); if (f) files.push([n, f.size, await print(f)]); }
  return { v: crypto.createHash('sha1').update(JSON.stringify(files)).digest('hex').slice(0, 12), css, js, files };
}

const lists = new Map(); // folder -> { at, l }: asked again at most every few seconds while a phone fetches hundreds of files
async function listNow(dir, age = 0) {
  const was = lists.get(dir); if (was && Date.now() - was.at < age) return was.l;
  const now = { at: Date.now(), l: list(dir) }; lists.set(dir, now); now.l.catch(() => lists.delete(dir)); return now.l;
}
async function isVersion(dir, name, f, v) { // is this file, as it is now, part of version v?
  for (const age of [4000, 500]) { const l = await listNow(dir, age); if (l.v !== v) continue; const e = l.files.find((x) => x[0] === name); return !!e && e[2] === await print(f); }
  return false;
}

async function serve(root, req, pathname, res) {
  const no = () => { res.writeHead(404, { 'Cache-Control': 'no-store' }); res.end('not found'); };
  const m = /^\/modules\/([a-z0-9-]+)\/([^%\\]+)$/.exec(pathname);
  if (!m || !PHONE_MODULES.has(m[1]) || (req.method !== 'GET' && req.method !== 'HEAD')) return no();
  const dir = path.join(root, 'modules', m[1]), name = m[2];
  if (name === 'files') {
    if (!fs.existsSync(path.join(dir, 'module.json'))) return no(); // (this HYPERSPACE was built without the module)
    const l = await listNow(dir); res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); return res.end(JSON.stringify(l));
  }
  if (!FILE.test(name)) return no();
  if (!name.includes('/')) { const p = pageFiles(dir); if (!p.css.includes(name) && !p.js.includes(name)) return no(); }
  const f = plainFile(dir, name); if (!f) return no();
  const hd = HD.test(name), v = hd ? /[?&]h=[^&#]/.test(req.url || '') : /[?&]v=([^&#]*)/.exec(req.url || ''); if (v && !hd && !await isVersion(dir, name, f, v[1])) return no();
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(name)], 'Content-Length': f.size, 'Cache-Control': v ? 'public, max-age=31536000, immutable' : 'no-cache', 'X-Content-Type-Options': 'nosniff' });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(f.file).on('error', () => res.destroy()).pipe(res);
}
module.exports = { serve, list, PHONE_MODULES };
