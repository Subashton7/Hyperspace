// node scripts/test-claude-bridge.js : the bridge end to end (real MCP process + real pipe + real notes privacy rules,
// sample data only).
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');
const { isPrivate, isDateTitle } = require('../src/notes');
const phoneNotes = require('../src/phone-notes');
const claudeBridge = require('../src/claude-bridge');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-bridge-'));
let mode = 'off', locked = false, fails = 0, count = 0;
const ok = (name, cond) => { count++; if (!cond) { fails++; console.log('FAIL', name); } };

const page = (id, title, extra) => ({ id, title, notebook: 'Notes', section: '', updated: '2026-12-0' + id, body: `body of ${title} zebra`, ...extra });
const pages = [page('1', 'Set ideas'), page('2', 'Diary page', { notebook: 'My diary' }), page('3', 'Logins', { section: 'Passwords' }), page('4', '2026-12-01'), page('5', 'Secret', { journal: true }), page('6', 'Gone', { deleted: true }), page('7', 'Rough week', { notebook: 'Journal' }),
  ...Array.from({ length: 450 }, (_, i) => ({ ...page('1', 'Filler ' + i), id: 'f' + i, body: 'filler', updated: '2026-12-09' }))];
const notes = {
  get isOpen() { return !locked; }, openNotes: async () => !locked,
  get: (id) => pages.find((p) => p.id === id), list: () => pages.map((p) => ({ ...p, dated: isDateTitle(p.title), preview: p.body })),
};
const bridge = claudeBridge({
  dir, getMode: () => mode,
  getTodo: () => ({ cats: [{ id: 'x1', name: 'Gig prep' }], tasks: [{ id: 'a', text: 'Pack cables', cat: 'x1' }, { id: 'b', text: 'Old', done: true }], daily: [{ id: 'c', text: 'Stretch', days: [] }] }),
  notesApi: phoneNotes({ notes, isPrivate, isDateTitle, notesState: () => ({ exists: true }), broadcast: () => {} }),
  searchIds: (q) => pages.filter((p) => p.body.includes(q)).map((p) => p.id),
});

const mcp = spawn(process.execPath, [path.join(__dirname, '..', 'src', 'claude-bridge-mcp.js')], { env: { ...process.env, HS_BRIDGE_FILE: bridge.file }, stdio: ['pipe', 'pipe', 'inherit'] });
const waiting = new Map();
let seq = 0;
require('readline').createInterface({ input: mcp.stdout }).on('line', (l) => { const m = JSON.parse(l); waiting.get(m.id)?.(m); });
const rpc = (method, params) => new Promise((res) => { const id = ++seq; waiting.set(id, res); mcp.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
const tool = async (name, args) => { const r = (await rpc('tools/call', { name, arguments: args || {} })).result; return { err: !!r.isError, text: r.content[0].text }; };
const raw = (pipe, text) => new Promise((res) => { let b = ''; const s = net.connect(pipe); s.on('connect', () => s.write(text)); s.on('data', (d) => { b += d; }); s.on('error', () => {}); s.on('close', () => res(b)); });

(async () => {
  ok('initialize', (await rpc('initialize', { protocolVersion: '2025-06-18' })).result.serverInfo.name === 'hyperspace');
  ok('three tools, all reading', (await rpc('tools/list')).result.tools.map((t) => t.name).join() === 'todo_list,notes_search,notes_read');

  await bridge.start();
  ok('off: no file', !fs.existsSync(bridge.file));
  let r = await tool('todo_list');
  ok('off: says not open', r.err && /not open/.test(r.text));

  mode = 'todo'; await bridge.start();
  r = await tool('todo_list');
  ok('todo: open tasks only', !r.err && r.text.includes('Pack cables') && !r.text.includes('Old') && r.text.includes('Stretch'));
  ok('category by name', r.text.includes('Gig prep') && !r.text.includes('x1'));
  r = await tool('notes_search');
  ok('todo mode: notes refused', r.err && /not shared/.test(r.text));
  r = await tool('notes_read', { id: '1' });
  ok('todo mode: read refused', r.err && !r.text.includes('zebra'));

  mode = 'notes';
  r = await tool('notes_search', { query: 'zebra' });
  ok('search: only the everyday page', !r.err && JSON.parse(r.text).total === 1 && r.text.includes('Set ideas'));
  r = await tool('notes_read', { id: '1' });
  ok('read everyday page', !r.err && r.text.includes('body of Set ideas'));
  for (const id of ['2', '3', '4', '5', '6', '7', '99']) { r = await tool('notes_read', { id }); ok('private/missing refused ' + id, r.err && !r.text.includes('zebra')); }
  locked = true;
  r = await tool('notes_search');
  ok('locked says so', r.err && /locked/.test(r.text));
  locked = false;

  const info = JSON.parse(fs.readFileSync(bridge.file, 'utf8'));
  ok('wrong token refused', /not allowed/.test(await raw(info.pipe, JSON.stringify({ token: 'x'.repeat(64), op: 'todo_list' }) + '\n')));
  ok('no token refused', /not allowed/.test(await raw(info.pipe, '{"op":"todo_list"}\n')));
  ok('no writing op', /unknown request/.test(await raw(info.pipe, JSON.stringify({ token: info.token, op: 'todo_add' }) + '\n')));
  ok('inherited name refused', /unknown request/.test(await raw(info.pipe, JSON.stringify({ token: info.token, op: 'toString' }) + '\n')));
  ok('huge request dropped', (await raw(info.pipe, 'x'.repeat(20000))) === '');
  ok('last read noted', bridge.status().lastRead.what === 'NOTES');

  const a = bridge.start(); mode = 'off'; const b = bridge.start(); await Promise.all([a, b]);
  ok('quick on then off leaves nothing open', !bridge.status().running && !fs.existsSync(bridge.file));
  mode = 'notes'; await bridge.start();
  ok('new token each start', JSON.parse(fs.readFileSync(bridge.file, 'utf8')).token !== info.token);
  fs.writeFileSync(bridge.file, JSON.stringify({ pipe: 'example.com', token: 'x' }));
  r = await tool('todo_list');
  ok('tampered file ignored', process.platform !== 'win32' || (r.err && /not open/.test(r.text)));

  await bridge.start();
  const other = claudeBridge({ dir, getMode: () => 'todo', getTodo: () => null });
  other.stop();
  ok('a second copy quitting keeps our file', fs.existsSync(bridge.file));

  mode = 'off'; await bridge.start();
  ok('switched off: file gone', !fs.existsSync(bridge.file) && !bridge.status().running);

  bridge.stop(); mcp.kill(); fs.rmSync(dir, { recursive: true, force: true });
  console.log(`${count - fails}/${count} passed`);
  process.exit(fails ? 1 : 0);
})();
