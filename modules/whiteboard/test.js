// WHITEBOARD module checks. Two parts:
//   node modules/whiteboard/test.js              organizer only (plain Node, a second)
//   npx electron modules/whiteboard/test.js      also the real board page in a HIDDEN window (show:false, never on screen):
//                                                tools, undo/redo, box-select region change, PNG + JSON export/import, and
//                                                ASK CLAUDE through HYPERSPACE's real src/claude-api.js with a fake client
//                                                (no network, no credit). Writes wb-test.png next to the log in os.tmpdir().
const assert = require('assert'), path = require('path'), fs = require('fs'), os = require('os');
const O = require('./organize.js');

// ---------- organizer ----------
{
  const t = O.parse('Launch plan\n- Book venue by Dec 3 @Alex\n- Design flyer Dec 5 (Mia)\n- Print flyers Dec 8 @Mia\n- Show night Dec 20');
  assert.strictEqual(t.layout, 'timeline'); assert.strictEqual(t.title, 'Launch plan');
  assert.deepStrictEqual(t.nodes.map((n) => n.text), ['Book venue', 'Design flyer', 'Print flyers', 'Show night']);
  assert.deepStrictEqual(t.nodes.map((n) => n.owner || ''), ['Alex', 'Mia', 'Mia', '']);
  const items = O.layout(t, { x: 0, y: 0 });
  assert.strictEqual(items.filter((i) => i.type === 'frame').length, 3, 'one lane per owner + ANYONE');
  const notes = items.filter((i) => i.type === 'note');
  assert.ok(notes[0].x < notes[1].x && notes[1].x < notes[2].x, 'dates left to right');
  for (const a of notes) for (const b of notes) if (a !== b) assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, 'timeline cards never overlap');

  const f = O.parse('Write the song then mix it then master it; upload to Bandcamp');
  assert.strictEqual(f.layout, 'flow'); assert.strictEqual(f.nodes.length, 4); assert.strictEqual(f.edges.length, 3);

  const br = O.layout(O.parse('Write -> Mix -> Master -> Upload\nMaster -> Send to label?', 'flow'), { x: 0, y: 0 });
  const up = br.find((i) => i.text === 'Upload'), lab = br.find((i) => i.text === 'Send to label?');
  assert.strictEqual(lab.type, 'diamond', 'questions become decision diamonds');
  assert.strictEqual(up.x, lab.x); assert.notStrictEqual(up.y, lab.y, 'branches stack in one column');

  const g = O.parse('## Music\nnew track\nremix\n## Shows\nbook Denver\n## Merch\nshirts');
  assert.strictEqual(g.layout, 'groups'); assert.deepStrictEqual([...new Set(g.nodes.map((n) => n.group))], ['Music', 'Shows', 'Merch']);

  const m = O.layout(O.parse('music\nshows\nmerch', 'mindmap'), { x: 0, y: 0 });
  assert.strictEqual(m.filter((i) => i.type === 'arrow').length, 2);

  assert.strictEqual(O.fromReply('no json here'), null);
  const r = O.fromReply('Sure!\n```json\n{"layout":"flow","nodes":[{"id":"a","text":"x"},{"id":"b","text":"y","color":"javascript:1"}],"edges":[["a","b"],["a","zzz"]]}\n```');
  assert.strictEqual(r.nodes[1].color, '', 'bad colours are dropped'); assert.strictEqual(r.edges.length, 1, 'edges to unknown cards are dropped');
  assert.ok(O.prompt({ text: 'x', mode: 'timeline', region: [{ id: 'a', text: 'b' }] }).includes('Change ONLY this part'));
  assert.strictEqual(O.parse('', '').nodes.length, 0);

  // edits: "put my logo in the box" is a change, never a diagram of its steps
  assert.ok(O.looksLikeEdit('put my logo in the box (subashton)'));
  assert.ok(O.looksLikeEdit('make these pink'));
  assert.ok(!O.looksLikeEdit('Book venue Dec 3\nDesign flyer Dec 5\nPrint flyers Dec 8'), 'a plan is not an edit');
  assert.ok(!O.looksLikeEdit('book venue then move gear into the van; soundcheck'), 'a one-line plan is not an edit');
  assert.ok(!O.looksLikeEdit('Pack -> Load into van -> Drive'), 'an arrow chain is not an edit');
  const logo = { id: 'L', type: 'image', x: 900, y: 900, w: 300, h: 150, color: '#00FF88' }, box = { id: 'B', type: 'rect', x: 0, y: 0, w: 400, h: 400, color: '#3FF2FF' };
  const e1 = O.offlineEdit('put my logo in the green box', [logo, box]);
  const lc = e1.change.find((c) => c.id === 'L');
  assert.ok(lc.front && lc.x >= 20 && lc.y >= 20 && lc.x + lc.w <= 380 && lc.y + lc.h <= 380, 'logo fits inside with a margin');
  assert.ok(Math.abs(lc.w / lc.h - 2) < 0.05, 'logo keeps its shape');
  assert.ok(Math.abs(lc.x + lc.w / 2 - 200) <= 1 && Math.abs(lc.y + lc.h / 2 - 200) <= 1, 'centred');
  assert.deepStrictEqual(e1.change.find((c) => c.id === 'B'), { id: 'B', color: '#00FF88' }, 'the box turns green');
  const e2 = O.offlineEdit('put my logo in a simple green box', [logo]);
  assert.strictEqual(e2.add.length, 1); assert.strictEqual(e2.add[0].kind, 'rect'); assert.strictEqual(e2.add[0].color, '#00FF88');
  assert.ok(e2.add[0].x < logo.x && e2.add[0].x + e2.add[0].w > logo.x + logo.w, 'new box goes around the logo');
  assert.strictEqual(O.offlineEdit('put it in', [logo]), null, 'no box and no box asked for: no guess');
  assert.deepStrictEqual(O.offlineEdit('make these pink', [box]).change, [{ id: 'B', color: '#FF2E9A' }]);
  const rr = O.readReply('{"edit":{"change":[{"id":"L","x":10.6,"y":"20","color":"red","front":1,"evil":"x"}],"add":[{"kind":"script"},{"kind":"rect","x":1,"y":2,"w":3,"h":4,"color":"#00ff88"}],"remove":["Z"]}}');
  assert.deepStrictEqual(rr.edit.change, [{ id: 'L', x: 10.6, y: 20, front: true }], 'only known fields, bad colours dropped, fractions kept');
  assert.strictEqual(rr.edit.add.length, 1); assert.strictEqual(rr.edit.add[0].color, '#00FF88');
  assert.ok(O.readReply('{"layout":"flow","nodes":[{"id":"a","text":"x"}]}').plan, 'a layout still reads as a plan');
  assert.strictEqual(O.readReply('{"edit":{}}'), null);
  const pe = O.prompt({ text: 'put my logo in the box', mode: 'auto', region: [{ id: 'L', kind: 'image', name: 'logo.png', x: 0, y: 0, w: 1, h: 1 }] });
  assert.ok(pe.includes('"edit"') && pe.includes('never a diagram of the steps') && pe.includes('logo.png'));
  assert.ok(O.prompt({ text: 'x', mode: 'edit' }).includes('Answer with an EDIT.'));
  console.log('organizer: ok');
}

// ---------- safety copies (main.js) ----------
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-bk-'));
  const api = require('./main.js').register({ dataDir: dir });
  const board = (n) => JSON.stringify({ id: 'b1', name: 'B' + n, items: [{ type: 'note', text: 'x' + n }] });
  for (let i = 0; i < 25; i++) api.whiteboardBackupSave('b1', board(i));
  assert.strictEqual(api.whiteboardBackupList('b1').length, 20, 'the last 20 are kept');
  api.whiteboardBackupSave('b1', board(24)); assert.strictEqual(api.whiteboardBackupList('b1').length, 20, 'an unchanged board adds no file');
  for (const bad of ['../x', 'a/b', '..', '', 'a b', 'x'.repeat(41), null, 5]) assert.throws(() => api.whiteboardBackupSave(bad, board(1)), /bad board id/);
  assert.throws(() => api.whiteboardBackupSave('b1', '{"items":5}'), /not a board/);
  assert.throws(() => api.whiteboardBackupLoad('b1', '../../x.json'), /gone/);
  api.whiteboardBackupSave('b1', board(99), 'deleted');
  assert.strictEqual(api.whiteboardBackupList('b1').filter((x) => !x.deleted).length, 20, 'a deleted-board copy is kept apart');
  const dl = api.whiteboardBackupDeleted(); assert.strictEqual(dl[0].name, 'B99');
  assert.strictEqual(JSON.parse(api.whiteboardBackupLoad('b1', dl[0].file)).name, 'B99');
  api.whiteboardBackupRestored('b1', dl[0].file); assert.strictEqual(api.whiteboardBackupDeleted().length, 0);
  assert.ok(!fs.readdirSync(path.join(dir, 'whiteboard-backups', 'b1')).some((f) => f.endsWith('.tmp')), 'no half-written files');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('backups: ok');
}

// ---------- the page, in a hidden Electron window ----------
let electron = null; try { electron = require('electron'); } catch {}
if (!electron || typeof electron === 'string' || !electron.app) { console.log('page: skipped (run with electron for the page checks)'); process.exit(0); }
const { app, BrowserWindow, ipcMain } = electron;
const out = path.join(os.tmpdir(), 'wb-test'); fs.mkdirSync(out, { recursive: true });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-ud-'));
app.setPath('userData', profile);
process.on('exit', () => { try { fs.rmSync(profile, { recursive: true, force: true }); } catch {} });
app.whenReady().then(async () => {
  // HYPERSPACE's real Claude API engine with a fake client that answers whiteboard prompts with a layout
  const Fake = require('../../scripts/fake-claude-api');
  const PLAN = { layout: 'timeline', title: 'Tour prep', nodes: [{ id: 'a', text: 'Book van', owner: 'Kai', date: 'Jan 4' }, { id: 'b', text: 'Merch order', owner: 'Alex', date: 'Jan 9' }, { id: 'c', text: 'First show', date: 'Jan 20' }], edges: [] };
  const REGION = { layout: 'flow', title: '', nodes: [{ id: 'KEEP', text: 'Kept card' }, { id: 'n2', text: 'New step' }], edges: [['KEEP', 'n2']] };
  let sent = [];
  class WbFake extends Fake {
    constructor(o) {
      super(o);
      const s = (p) => {
        const last = p.messages[p.messages.length - 1], txt = (last.content || []).filter((b) => b.type === 'text').map((b) => b.text).join(' ');
        sent.push(txt);
        const EDIT = { edit: { change: [{ id: 'LOGO', x: 3020, y: 20, w: 160, h: 80, front: true }, { id: 'GBOX', color: '#00FF88' }], add: [], remove: [] } };
        const ans = JSON.stringify(/put my logo/.test(txt) ? EDIT : /Change ONLY this part/.test(txt) ? REGION : PLAN), h = {};
        return { on(ev, fn) { (h[ev] ||= []).push(fn); return this; }, abort() {}, async finalMessage() {
          for (const part of ans.match(/.{1,40}/g)) for (const fn of h.streamEvent || []) fn({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: part } });
          return { content: [{ type: 'text', text: ans }], usage: { input_tokens: 10, output_tokens: 10 } };
        } };
      };
      this.messages = { stream: s }; this.beta = { messages: { stream: s } };
    }
  }
  const local = {}; let win;
  const safeStorage = { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from('E' + s), decryptString: (b) => String(b).slice(1) };
  require('../../src/claude-api').attach({ local, dataDir: app.getPath('userData'), broadcast: (ch, e) => win && win.webContents.send('ev', ch, e), safeStorage, dialog: null, getWin: () => win, getProjects: () => [], makeClient: (k) => new WbFake({ apiKey: k }) });
  local.claudeApiSetKey(null, 'sk-ant-api03-' + 'a'.repeat(40));
  // the module's own background side (safety copies), answering the page like the real app does
  const bkApi = require('./main.js').register({ dataDir: app.getPath('userData') });
  for (const [k, fn] of Object.entries(bkApi)) local[k] = (_e, ...a) => fn(...a);
  ipcMain.handle('api', (_e, name, args) => (local[name] ? local[name](null, ...args) : Promise.reject(new Error('no ' + name))));
  const pre = path.join(out, 'preload.js');
  fs.writeFileSync(pre, `const { contextBridge, ipcRenderer } = require('electron'); const L = {};
ipcRenderer.on('ev', (_e, ch, x) => (L[ch] || []).forEach((f) => f(x)));
contextBridge.exposeInMainWorld('hs', { call: (n, ...a) => ipcRenderer.invoke('api', n, a), on: (ch, f) => { (L[ch] = L[ch] || []).push(f); } });`);
  win = new BrowserWindow({ show: false, width: 1400, height: 860, webPreferences: { preload: pre, contextIsolation: true, sandbox: false } });
  const errors = []; win.webContents.on('console-message', (e) => { const lv = e.level; if (lv === 'error' || lv === 3) errors.push(e.message); });
  await win.loadFile(path.join(__dirname, 'demo.html'));
  const js = (s) => win.webContents.executeJavaScript(s, true);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    await wait(300);
    assert.match(await js(`document.querySelector('.wb-ai').textContent`), /CLAUDE API READY/);
    // tools with real pointer events: a note, then undo/redo
    const r = await js(`JSON.stringify(document.querySelector('.wb-stage').getBoundingClientRect())`).then(JSON.parse);
    const click = async (x, y, opts = {}) => { for (const type of ['mouseDown', 'mouseUp']) win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1, ...opts }); await wait(60); };
    const dragm = async (x1, y1, x2, y2) => { win.webContents.sendInputEvent({ type: 'mouseDown', x: x1, y: y1, button: 'left', clickCount: 1 }); for (let i = 1; i <= 8; i++) { win.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(x1 + (x2 - x1) * i / 8), y: Math.round(y1 + (y2 - y1) * i / 8), button: 'left', modifiers: ['leftButtonDown'] }); await wait(15); } win.webContents.sendInputEvent({ type: 'mouseUp', x: x2, y: y2, button: 'left', clickCount: 1 }); await wait(80); };
    await js(`hsWhiteboard.setTool('note')`); await click(r.x + 200, r.y + 200);
    await js(`document.querySelector('.wb-edit').value = 'hello board'; document.querySelector('.wb-edit').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true }))`);
    assert.strictEqual(await js(`hsWhiteboard.board.items.length`), 1);
    assert.strictEqual(await js(`hsWhiteboard.board.items[0].text`), 'hello board');
    await js(`hsWhiteboard.setTool('rect')`); await click(r.x + 600, r.y + 200);
    await js(`document.querySelector('.wb-edit').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true }))`);
    await js(`hsWhiteboard.setTool('arrow')`); await dragm(r.x + 200, r.y + 200, r.x + 600, r.y + 200);
    const arrow = await js(`hsWhiteboard.board.items.find(i => i.type === 'arrow')`);
    assert.ok(arrow && arrow.from && arrow.to, 'arrow connects the note to the box');
    await js(`hsWhiteboard.setTool('pen')`); await dragm(r.x + 150, r.y + 400, r.x + 500, r.y + 480);
    assert.ok(await js(`hsWhiteboard.board.items.some(i => i.type === 'ink' && i.pts.length > 4)`), 'pencil stroke ' + await js(`JSON.stringify(hsWhiteboard.board.items.map(i => [i.type, i.pts && i.pts.length]))`));
    await js(`hsWhiteboard.setTool('select')`); await dragm(r.x + 150, r.y + 200, r.x + 250, r.y + 260); // move the note
    const moved = await js(`hsWhiteboard.board.items[0].x`);
    await js(`hsWhiteboard.undo()`); assert.notStrictEqual(await js(`hsWhiteboard.board.items[0].x`), moved, 'undo puts it back');
    await js(`hsWhiteboard.redo()`); assert.strictEqual(await js(`hsWhiteboard.board.items[0].x`), moved, 'redo');
    // ASK CLAUDE, whole board, through the real API engine
    await js(`hsWhiteboard.select([]); hsWhiteboard.ask('tour plan', 'timeline')`);
    for (let i = 0; i < 50 && !/Claude laid out/.test(await js(`document.querySelector('.wb-out').textContent`)); i++) await wait(100);
    assert.match(await js(`document.querySelector('.wb-out').textContent`), /Claude laid out 3 cards as TIMELINE/);
    assert.ok(sent[0].includes('Answer with a LAYOUT, layout "timeline"') && sent[0].includes('tour plan'));
    const before = await js(`hsWhiteboard.board.items.length`);
    // region change: select just the note 'hello board' (+ the rect), Claude replaces only those; the id KEEP keeps arrows
    await js(`(() => { const b = hsWhiteboard.board; const n = b.items[0]; n.id = 'KEEP'; const a = b.items.find(i => i.type === 'arrow'); a.from = 'KEEP'; hsWhiteboard.select(['KEEP']); })()`);
    await js(`hsWhiteboard.ask('split this into two steps', 'flow')`);
    for (let i = 0; i < 50 && !/Claude laid out 2/.test(await js(`document.querySelector('.wb-out').textContent`)); i++) await wait(100);
    assert.ok(sent[1].includes('Change ONLY this part') && sent[1].includes('"KEEP"'), 'region prompt carries the selected cards');
    const after = await js(`hsWhiteboard.board.items.map(i => i.type + ':' + (i.text || '') + ':' + (i.from || '')).join('|')`);
    assert.ok(after.includes('note:Kept card') && after.includes('note:New step'), after);
    assert.ok(await js(`hsWhiteboard.board.items.some(i => i.type === 'arrow' && i.from === 'KEEP' && hsWhiteboard.board.items.some(x => x.id === i.to && x.type === 'rect'))`), 'the outside arrow survived');
    assert.ok(after.includes('Tour prep'.toUpperCase()), 'the rest of the board is untouched');
    assert.strictEqual(await js(`hsWhiteboard.board.items.length`), before + 2 /* +New step, +its arrow */);
    // pictures: a PNG "logo" goes on the board, Claude's EDIT puts it in the box (no flowchart), cost shows
    const mkPic = (name, w, h) => `new Promise((res) => { const c = document.createElement('canvas'); c.width = ${w}; c.height = ${h}; const x = c.getContext('2d'); x.fillStyle = '#ff2e9a'; x.fillRect(10, 10, ${w} - 20, ${h} - 20); c.toBlob((b) => res(new File([b], '${name}', { type: 'image/png' })), 'image/png'); })`;
    // the case Alex hit: no picture on the board yet -> a plain "add your logo first", no Claude call, nothing drawn
    const sent0 = sent.length, n00 = await js(`hsWhiteboard.board.items.length`);
    await js(`hsWhiteboard.select([]); hsWhiteboard.ask('put my logo in the box (subashton)', 'auto')`);
    assert.match(await js(`document.querySelector('.wb-out').textContent`), /no picture on the board yet.*Nothing was changed/);
    assert.strictEqual(sent.length, sent0, 'no Claude call spent on it'); assert.strictEqual(await js(`hsWhiteboard.board.items.length`), n00, 'nothing drawn');
    await js(`hsWhiteboard.zoomAt(700, 400, 1 / hsWhiteboard.board.view.z)`); // 100%
    const nBefore = await js(`hsWhiteboard.board.items.length`);
    const picId = await js(`${mkPic('subashton.png', 600, 300)}.then((f) => hsWhiteboard.addImage(f, [3500, 500]))`);
    assert.ok(picId, 'picture added: ' + await js(`document.querySelector('.wb-out').textContent`));
    const pic = await js(`hsWhiteboard.board.items.find(i => i.type === 'image')`);
    assert.ok(/^data:image\/png;base64,/.test(pic.src) && pic.w === 320 && pic.h === 160 && pic.name === 'subashton.png', 'shrunk to 320 wide, shape kept');
    await js(`hsWhiteboard.fit()`);
    assert.strictEqual(await js(`document.querySelectorAll('#view-whiteboard .wb-world image').length`), 1, 'drawn on the board');
    await js(`hsWhiteboard.zoomAt(700, 400, 1 / hsWhiteboard.board.view.z)`);
    await js(`(() => { const b = hsWhiteboard.board; b.items.find(i => i.type === 'image').id = 'LOGO'; })(); hsWhiteboard.add([{ id: 'GBOX', type: 'rect', color: '#3FF2FF', x: 3000, y: 0, w: 200, h: 120, text: '' }]); hsWhiteboard.select(['LOGO', 'GBOX'])`);
    const sentN = sent.length;
    await js(`hsWhiteboard.ask('put my logo in the box (subashton)', 'auto')`);
    for (let i = 0; i < 50 && !/Claude changed/.test(await js(`document.querySelector('.wb-out').textContent`)); i++) await wait(100);
    const said = await js(`document.querySelector('.wb-out').textContent`);
    assert.match(said, /Claude changed 2 on the board\. Ctrl\+Z undoes it · cost \$/, said);
    assert.ok(sent[sentN].includes('"kind":"image"') && sent[sentN].includes('subashton.png') && !sent[sentN].includes('base64'), 'Claude gets the picture by name, never its pixels');
    const lg = await js(`hsWhiteboard.board.items.find(i => i.id === 'LOGO')`), gb = await js(`hsWhiteboard.board.items.find(i => i.id === 'GBOX')`);
    assert.deepStrictEqual([lg.x, lg.y, lg.w, lg.h], [3020, 20, 160, 80]); assert.strictEqual(gb.color, '#00FF88');
    assert.strictEqual(await js(`hsWhiteboard.board.items.length`), nBefore + 2, 'no cards were added: it changed the two things in place');
    assert.strictEqual(await js(`hsWhiteboard.board.items[hsWhiteboard.board.items.length - 1].id`), 'LOGO', 'the logo sits on top');
    // a LAYOUT over a selection keeps pictures (they were never sent as cards)
    await js(`hsWhiteboard.select(['LOGO', 'GBOX']); hsWhiteboard.ask('split this into two steps', 'flow')`);
    for (let i = 0; i < 50 && !/Claude laid out 2/.test(await js(`document.querySelector('.wb-out').textContent`)); i++) await wait(100);
    assert.ok(await js(`hsWhiteboard.board.items.some(i => i.id === 'LOGO')`), 'a layout never deletes a picture');
    await js(`hsWhiteboard.undo()`);
    // offline: "put my logo in a simple green box" with only the logo selected draws a green box around it, underneath
    await js(`hsWhiteboard.select(['LOGO']); hsWhiteboard.offline('put my logo in a simple green box', 'auto')`);
    assert.match(await js(`document.querySelector('.wb-out').textContent`), /Done on this PC: changed 1, added 1/);
    const around = await js(`(() => { const b = hsWhiteboard.board.items, l = b.find(i => i.id === 'LOGO'), r = b.find(i => i.type === 'rect' && i.id !== 'GBOX' && i.x < l.x && i.y < l.y && i.x + i.w > l.x + l.w && i.y + i.h > l.y + l.h); return r && { color: r.color, below: b.indexOf(r) < b.indexOf(l) }; })()`);
    assert.deepStrictEqual(around, { color: '#00FF88', below: true });
    await js(`hsWhiteboard.select(['LOGO']); hsWhiteboard.offline('swap the vibe', 'edit')`);
    assert.match(await js(`document.querySelector('.wb-out').textContent`), /Nothing was changed/, 'an edit it cannot read changes nothing');
    // a realistic big logo (1600 px, see-through, detailed): stored at most 1200 px, the board still saves, undo stays light
    const bigId = await js(`new Promise((res) => { const c = document.createElement('canvas'); c.width = 1600; c.height = 1600; const x = c.getContext('2d');
      for (let i = 0; i < 400; i++) { x.globalAlpha = Math.random(); x.fillStyle = 'hsl(' + (i * 37 % 360) + ',100%,60%)'; x.beginPath(); x.arc(Math.random() * 1600, Math.random() * 1600, 20 + Math.random() * 120, 0, 7); x.fill(); }
      x.globalAlpha = 1; x.font = 'bold 200px monospace'; x.fillStyle = '#00ff88'; x.fillText('SUBASHTON', 40, 820);
      c.toBlob((b) => res(hsWhiteboard.addImage(new File([b], 'big-logo.png', { type: 'image/png' }))), 'image/png'); })`);
    assert.ok(bigId, 'big picture added: ' + await js(`document.querySelector('.wb-out').textContent`));
    const bigLen = await js(`hsWhiteboard.board.items.find(i => i.id === '${bigId}').src.length`);
    assert.ok(bigLen < 6e6, 'big picture kept small enough: ' + bigLen);
    await wait(400); // save() is debounced
    const saved = await js(`localStorage.getItem('hs-wb-b-' + hsWhiteboard.board.id) || ''`);
    assert.ok(saved.includes('big-logo.png') && saved.includes('"src":"idb:p') && !saved.includes('base64'), 'the board saves, with its pictures kept outside localStorage');
    await js(`hsWhiteboard.select(['${bigId}']); hsWhiteboard.edit({ change: [{ id: '${bigId}', x: 5000 }] }); hsWhiteboard.undo()`);
    assert.notStrictEqual(await js(`hsWhiteboard.board.items.find(i => i.id === '${bigId}').x`), 5000, 'undo after a picture edit');
    assert.strictEqual(await js(`hsWhiteboard.board.items.find(i => i.id === '${bigId}').src.length`), bigLen, 'undo brings the picture back whole');
    // pictures survive export / import, and bad picture data is refused
    const withPic = await js(`JSON.stringify(hsWhiteboard.exportJson())`);
    await js(`hsWhiteboard.importBoard(${withPic})`);
    assert.ok(await js(`hsWhiteboard.board.items.some(i => i.type === 'image' && i.name === 'subashton.png')`), 'picture round trip');
    const badPics = await js(`hsWhiteboard.importBoard({ kind: 'hyperspace-whiteboard', items: [{ type: 'image', src: 'https://example.com/x.png', x: 0, y: 0 }, { type: 'image', src: 'data:image/svg+xml;base64,PHN2Zz4=', x: 0, y: 0 }, { type: 'image', src: 'data:image/png;base64,iVBORw0KGgo=', x: 0, y: 0 }] }) && hsWhiteboard.board.items.length`);
    assert.strictEqual(badPics, 1, 'only inline PNG/JPG/WebP/GIF data is kept');
    await js(`hsWhiteboard.importBoard(${withPic})`);
    const png2 = await js(`new Promise((res) => { const i = new Image(); i.onload = () => { const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; c.getContext('2d').drawImage(i, 0, 0); res(c.toDataURL('image/png')); }; i.onerror = () => res(''); i.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(hsWhiteboard.pngSvg()); })`);
    assert.ok(png2.length > 5000, 'PNG export with a picture draws');
    fs.writeFileSync(path.join(out, 'wb-picture.png'), Buffer.from(png2.split(',')[1], 'base64'));
    // no key: falls back to the offline organizer
    local.claudeApiRemoveKey(); await js(`document.querySelector('.wb-ai').textContent = ''`);
    // Claude tools (claude-tools.js) with a stand-in for renderer/claude-tools.js's hsClaudeTools
    await js(`window.__wbT = null; window.hsClaudeTools = { KIT: { obj: (p, r) => ({ type: 'object', properties: p, required: r || Object.keys(p), additionalProperties: false }), J: (o) => JSON.stringify(o), scrub: (t) => String(t) }, add: (m) => { window.__wbT = m; } };
      new Promise((res) => { const s = document.createElement('script'); s.src = 'claude-tools.js'; s.onload = res; document.body.appendChild(s); })`);
    const tdefs = await js(`__wbT.defs.map(d => d.name + ':' + d.ok).join(',')`);
    assert.strictEqual(tdefs, 'app_whiteboard_read:false,app_whiteboard_draw:true', 'drawing asks first, reading does not');
    const askBefore = await js(`document.querySelector('.wb-ask').value + '|' + document.querySelector('.wb-mode.on').dataset.mode`);
    const boardsBefore = await js(`hsWhiteboard.boards().length`);
    const drawIn = { board: 'new', name: 'Claude tour', layout: 'timeline', title: 'Tour', nodes: [{ id: 'a', text: 'Book van', owner: 'Kai', date: 'Jan 4', group: '', kind: '', color: '' }, { id: 'b', text: 'Merch', owner: 'Alex', date: 'Jan 9', group: '', kind: '', color: '' }, { id: 'c', text: 'Show', owner: '', date: 'Jan 20', group: '', kind: '', color: '' }], edges: [], replace: [] };
    assert.match(await js(`__wbT.describe('app_whiteboard_draw', ${JSON.stringify(drawIn)})`), /Draw 3 cards as TIMELINE on a new board "Claude tour"/);
    const dr = await js(`__wbT.run('app_whiteboard_draw', ${JSON.stringify(drawIn)})`);
    assert.match(dr.text, /Drew 3 cards as TIMELINE on the board "Claude tour"/);
    assert.strictEqual(await js(`hsWhiteboard.boards().length`), boardsBefore + 1, 'a new board');
    assert.strictEqual(await js(`document.querySelector('.wb-ask').value + '|' + document.querySelector('.wb-mode.on').dataset.mode`), askBefore, 'ASK box and layout mode untouched');
    assert.strictEqual(await js(`document.querySelector('.wb-selinfo').textContent.startsWith('nothing selected')`), true, 'nothing left selected');
    const rd = JSON.parse(await js(`__wbT.run('app_whiteboard_read', { board: 'current' })`));
    assert.strictEqual(rd.open, 'Claude tour'); assert.ok(rd.cards.some((c) => c.text === 'Merch'));
    const merch = rd.cards.find((c) => c.text === 'Merch').id;
    await js(`__wbT.run('app_whiteboard_draw', { board: 'current', name: '', layout: 'flow', title: '', nodes: [{ id: ${JSON.stringify(merch)}, text: 'Merch order', owner: '', date: '', group: '', kind: '', color: '' }, { id: 'x', text: 'Pick up shirts', owner: '', date: '', group: '', kind: '', color: '' }], edges: [{ from: ${JSON.stringify(merch)}, to: 'x', label: '' }], replace: [${JSON.stringify(merch)}] })`);
    const after2 = JSON.parse(await js(`__wbT.run('app_whiteboard_read', { board: 'current' })`));
    assert.ok(after2.cards.some((c) => c.id === merch && c.text === 'Merch order') && after2.cards.some((c) => c.text === 'Book van') && !after2.cards.some((c) => c.text === 'Merch'), 'region change through the tool');
    await assert.rejects(js(`__wbT.run('app_whiteboard_draw', { board: 'Nope', name: '', layout: 'flow', title: '', nodes: [{ id: 'a', text: 'x', owner: '', date: '', group: '', kind: '', color: '' }], edges: [], replace: [] })`), /no board called/i);
    // export / import round trip, PNG through the same SVG path the PNG button uses
    const exp = await js(`JSON.stringify(hsWhiteboard.exportJson())`);
    const n0 = JSON.parse(exp).items.length;
    await js(`hsWhiteboard.importBoard(${exp})`);
    assert.strictEqual(await js(`hsWhiteboard.board.items.length`), n0, 'import brings every item back');
    assert.strictEqual(await js(`hsWhiteboard.importBoard({kind:'nope', items:[]})`), false, 'non-board files are refused');
    const evil = await js(`hsWhiteboard.importBoard({kind:'hyperspace-whiteboard', items:[{type:'note', text:'<img src=x onerror=alert(1)>', x:0, y:0, color:'red;fill:url(javascript:1)'}, {type:'script'}]}) && hsWhiteboard.board.items`);
    assert.strictEqual(evil.length, 1); assert.strictEqual(evil[0].color, '#00FF88');
    assert.strictEqual(await js(`document.querySelectorAll('#view-whiteboard img').length`), 0, 'text is text, never HTML');
    await js(`hsWhiteboard.importBoard(${exp}); hsWhiteboard.fit()`);
    const png = await js(`new Promise((res) => { const i = new Image(); i.onload = () => { const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; c.getContext('2d').drawImage(i, 0, 0); res(c.toDataURL('image/png')); }; i.onerror = () => res(''); i.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(hsWhiteboard.pngSvg()); })`);
    assert.ok(png.length > 5000, 'PNG export draws');
    fs.writeFileSync(path.join(out, 'wb-export.png'), Buffer.from(png.split(',')[1], 'base64'));
    // offline organizer with no app at all is covered by the web demo; here: no key -> offline
    await js(`hsWhiteboard.select([])`);
    await js(`(async () => { document.querySelector('.wb-ai').textContent=''; })()`);
    await wait(100);
    const img = await win.webContents.capturePage(); fs.writeFileSync(path.join(out, 'wb-test.png'), img.toPNG());

    // ---------- photos by the real routes: a file dropped from disk, the I button's file box, a paste ----------
    const text = (sel) => js(`document.querySelector('${sel}').textContent`);
    const until = async (code, what) => { for (let i = 0; i < 150; i++) { if (await js(code)) return; await wait(100); } assert.fail('waited for ' + what + ': ' + await text('.wb-out')); };
    const imgs = () => js(`hsWhiteboard.board.items.filter((i) => i.type === 'image').length`);
    const pics = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-pics-'));
    const makeFile = async (name, w, h, type) => { // a photo-like picture written to disk
      const url = await js(`(() => { const c = document.createElement('canvas'); c.width = ${w}; c.height = ${h}; const x = c.getContext('2d');
        const g = x.createLinearGradient(0, 0, ${w}, ${h}); g.addColorStop(0, '#102a6b'); g.addColorStop(0.5, '#ff2e9a'); g.addColorStop(1, '#ffdc3c'); x.fillStyle = g; x.fillRect(0, 0, ${w}, ${h});
        for (let i = 0; i < 2500; i++) { x.fillStyle = 'hsla(' + (i * 47 % 360) + ',90%,60%,.35)'; x.fillRect(Math.random() * ${w}, Math.random() * ${h}, 6 + Math.random() * ${w} / 40, 6 + Math.random() * ${h} / 40); }
        x.fillStyle = '#fff'; x.font = 'bold ' + Math.round(${w} / 12) + 'px monospace'; x.fillText('${name}', ${w} / 20, ${h} / 2);
        return c.toDataURL('${type}', 0.95); })()`);
      const p = path.join(pics, name); fs.writeFileSync(p, Buffer.from(url.split(',')[1], 'base64')); return p;
    };
    const jpg = await makeFile('photo.jpg', 800, 600, 'image/jpeg'), shot = await makeFile('shot.png', 640, 480, 'image/png'), big = await makeFile('phone12mp.jpg', 4032, 3024, 'image/jpeg');
    const heic = path.join(pics, 'iphone.heic'); fs.writeFileSync(heic, Buffer.from('\0\0\0\x18ftypheic\0\0\0\0heicmif1', 'latin1'));
    // a phone photo taken upright: stored sideways with an EXIF note saying "turn me" (orientation 6)
    const exif = Buffer.from([0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0]);
    const side = path.join(pics, 'sideways.jpg'), raw = fs.readFileSync(jpg); fs.writeFileSync(side, Buffer.concat([raw.subarray(0, 2), exif, raw.subarray(2)]));
    const dbg = win.webContents.debugger; dbg.attach('1.3');
    await js(`document.querySelector('.wb [data-act="new"]').click()`);
    const box = await js(`JSON.stringify(document.querySelector('.wb-stage').getBoundingClientRect())`).then(JSON.parse);
    const drop = async (files, x = box.x + 300, y = box.y + 300) => { const data = { items: [], files, dragOperationsMask: 1 }; for (const type of ['dragEnter', 'dragOver', 'drop']) await dbg.sendCommand('Input.dispatchDragEvent', { type, x: Math.round(x), y: Math.round(y), data }); };
    for (const [i, f] of [jpg, shot, big].entries()) { await drop([f], box.x + 200 + i * 150); await until(`hsWhiteboard.board.items.filter((x) => x.type === 'image').length === ${i + 1}`, 'drop of ' + path.basename(f)); }
    const dims = await js(`hsWhiteboard.board.items.map((i) => [i.name, Math.round(i.w), Math.round(i.h)])`);
    assert.deepStrictEqual(dims, [['photo.jpg', 320, 240], ['shot.png', 320, 240], ['phone12mp.jpg', 320, 240]]);
    assert.strictEqual(await js(`new Promise((r) => { const i = new Image(); i.onload = () => r(i.width + 'x' + i.height); i.src = hsWhiteboard.board.items[2].src; })`), '2400x1800', 'a 12 MP photo is kept at 2400 px');
    await drop([heic]); await until(`/HEIC/.test(document.querySelector('.wb-out').textContent)`, 'the HEIC message');
    assert.match(await text('.wb-out'), /iPhone HEIC photo.*JPG/); assert.strictEqual(await imgs(), 3);
    await drop([side]); await until(`hsWhiteboard.board.items.length === 4`, 'the sideways photo');
    assert.deepStrictEqual(await js(`[Math.round(hsWhiteboard.board.items[3].w), Math.round(hsWhiteboard.board.items[3].h)]`), [240, 320], 'phone photos stand the right way up');
    // the file box behind the I button (filled the way a picked file fills it; no dialog is ever opened)
    const choose = async (files) => { const { root: doc } = await dbg.sendCommand('DOM.getDocument', {}); const { nodeId } = await dbg.sendCommand('DOM.querySelector', { nodeId: doc.nodeId, selector: '.wb-imgfile' }); await dbg.sendCommand('DOM.setFileInputFiles', { nodeId, files }); };
    await choose([jpg, shot]); await until(`hsWhiteboard.board.items.length === 6`, 'two picked files');
    assert.match(await text('.wb-out'), /Added 2 of 2 pictures/);
    assert.ok((await js(`document.querySelector('.wb-imgfile').accept`)).includes('.heic'), 'HEIC files can be picked, so they get the message');
    // paste, also with the cursor in the ASK box (a synthetic event: the real clipboard is never touched)
    await js(`(async () => { const b = await (await new Promise((res) => { const c = document.createElement('canvas'); c.width = c.height = 50; c.getContext('2d').fillRect(5, 5, 40, 40); c.toBlob((x) => res({ blob: () => x })); })).blob();
      const dt = new DataTransfer(); dt.items.add(new File([b], 'pasted.png', { type: 'image/png' })); document.querySelector('.wb-ask').focus();
      document.querySelector('.wb-ask').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); document.querySelector('.wb-ask').blur(); })()`);
    await until(`hsWhiteboard.board.items.some((i) => i.name === 'pasted.png')`, 'a pasted picture');
    // ten big photos stay after a restart of the page
    for (let i = 0; i < 10; i++) { const f = await makeFile('trip' + i + '.jpg', 3000 + i, 2200, 'image/jpeg'); await choose([f]); await until(`hsWhiteboard.board.items.some((x) => x.name === 'trip${i}.jpg')`, 'trip ' + i); }
    const total = await imgs(); await js(`hsWhiteboard.sync()`);
    assert.ok(await js(`localStorage.getItem('hs-wb-b-' + hsWhiteboard.board.id).length`) < 20000, 'the board itself stays tiny');
    const reload = async () => { await new Promise((res) => { win.webContents.once('did-finish-load', res); win.webContents.reload(); }); await js(`hsWhiteboard.ready.then(() => 1)`); await wait(200); };
    await reload();
    assert.strictEqual(await js(`hsWhiteboard.board.items.filter((i) => i.type === 'image' && /^data:image/.test(i.src)).length`), total, 'every photo is back after a restart');
    assert.ok(await js(`JSON.stringify(hsWhiteboard.exportJson()).length`) > 1e6, 'an export carries the pictures');
    // the real EXPORT and PNG buttons (the download is given a temp path, so no Save dialog opens)
    const saveTo = async (act) => { const done = new Promise((res) => win.webContents.session.once('will-download', (_e, item) => { const p = path.join(pics, 'out-' + item.getFilename()); item.setSavePath(p); item.once('done', (_e2, state) => res({ p, state })); }));
      await js(`document.querySelector('.wb [data-act="${act}"]').click()`); const r = await Promise.race([done, wait(30000).then(() => ({ state: 'timeout' }))]); assert.strictEqual(r.state, 'completed', act + ' button saves a file'); return r.p; };
    const file = await saveTo('json'), saved1 = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.ok(fs.statSync(file).size > 3e6 && saved1.items.filter((i) => /^data:image/.test(i.src)).length === total, 'EXPORT button: ' + fs.statSync(file).size);
    assert.ok(fs.statSync(await saveTo('png')).size > 1e5, 'PNG button');
    { const { root: doc } = await dbg.sendCommand('DOM.getDocument', {}); const { nodeId } = await dbg.sendCommand('DOM.querySelector', { nodeId: doc.nodeId, selector: '.wb-file' }); await dbg.sendCommand('DOM.setFileInputFiles', { nodeId, files: [file] }); }
    await until(`/Imported/.test(document.querySelector('.wb-out').textContent)`, 'IMPORT of the exported file');
    assert.strictEqual(await js(`hsWhiteboard.board.items.filter((i) => i.type === 'image' && /^data:/.test(i.src)).length`), total, 'and it comes back whole');
    // redrawing with the photos in view (what a drag does each frame) stays quick, and pictures are not rebuilt
    const drag = await js(`(() => { hsWhiteboard.fit(); const el0 = document.querySelector('.wb-world image'); const t = performance.now(); for (let i = 0; i < 100; i++) hsWhiteboard.add([]); return { ms: (performance.now() - t) / 100, same: el0.isConnected }; })()`);
    console.log('redraw with ' + total + ' photos: ' + drag.ms.toFixed(2) + ' ms');
    assert.ok(drag.same && drag.ms < 25, 'dragging with photos: ' + JSON.stringify(drag));
    // importing a photo board far bigger than localStorage still keeps every picture
    const heavy = await js(`(() => { const e = hsWhiteboard.exportJson(); const pics = e.items.filter((i) => i.type === 'image');
      for (let k = 0; k < 60; k++) { const p = pics[pics.length - 1 - (k % 10)]; e.items.push({ ...p, id: 'h' + k, src: p.src.slice(0, -8) + btoa(String(100000 + k)).slice(0, 8) }); }
      const size = JSON.stringify(e).length; e.name = 'HEAVY'; hsWhiteboard.importBoard(e); return { size, n: e.items.filter((i) => i.type === 'image').length }; })()`);
    assert.ok(heavy.size > 11e6, 'bigger than localStorage can hold: ' + heavy.size);
    await wait(2500); await js(`hsWhiteboard.sync()`); await reload();
    assert.strictEqual(await js(`hsWhiteboard.board.name + ':' + hsWhiteboard.board.items.filter((i) => i.type === 'image' && /^data:/.test(i.src)).length`), 'HEAVY:' + heavy.n, 'every imported picture is there after a restart');
    // a 1.2 board (pictures inside localStorage) is moved over without losing anything
    await js(`(() => { const c = document.createElement('canvas'); c.width = c.height = 40; c.getContext('2d').fillRect(0, 0, 20, 20); const src = c.toDataURL('image/png');
      const list = JSON.parse(localStorage.getItem('hs-wb-boards')); list.push({ id: 'oldone', name: 'OLD', t: 1 }); localStorage.setItem('hs-wb-boards', JSON.stringify(list));
      localStorage.setItem('hs-wb-b-oldone', JSON.stringify({ id: 'oldone', name: 'OLD', items: [{ id: 'o1', type: 'image', color: '#00FF88', src, name: 'old.png', x: 0, y: 0, w: 100, h: 100 }], view: { x: 0, y: 0, z: 1 } })); })()`);
    await reload();
    const old = await js(`localStorage.getItem('hs-wb-b-oldone')`);
    assert.ok(old.includes('idb:p') && !old.includes('base64'), 'old board moved out of localStorage');
    await js(`hsWhiteboard.open({ board: 'OLD' }); hsWhiteboard.ready.then(() => 1)`);
    assert.ok(await js(`/^data:image/.test(hsWhiteboard.board.items[0].src)`), 'and still shows its picture');

    // ---------- endless zoom ----------
    await js(`document.querySelector('.wb [data-act="new"]').click()`);
    const cx = Math.round(box.x + box.width / 2), cy = Math.round(box.y + box.height / 2);
    const at = () => js(`hsWhiteboard.toWorld(${cx + 137}, ${cy - 91})`), z = () => js(`hsWhiteboard.board.view.z`);
    await js(`hsWhiteboard.zoomAt(${cx}, ${cy}, 1 / hsWhiteboard.board.view.z); hsWhiteboard.add([{ id: 'AREA', type: 'rect', x: -2000, y: -1500, w: 4000, h: 3000, text: 'BIG AREA' }])`);
    const w0 = await at(); await js(`hsWhiteboard.zoomAt(${cx + 137}, ${cy - 91}, 1000)`);
    const w1 = await at(); assert.ok(Math.hypot(w1[0] - w0[0], w1[1] - w0[1]) * await z() < 0.01, 'the point under the cursor stays put');
    for (let i = 0; i < 10; i++) await js(`document.querySelector('.wb-stage').dispatchEvent(new WheelEvent('wheel', { clientX: ${cx}, clientY: ${cy}, deltaY: -300, bubbles: true, cancelable: true }))`);
    await wait(150);
    assert.ok(await z() > 1e5, 'wheel goes far past the old 400% limit: ' + await z());
    for (let i = 0; i < 3; i++) await js(`hsWhiteboard.zoomAt(${cx}, ${cy}, 10)`);
    const deep = await z(); assert.ok(deep > 1e8, 'a hundred million times: ' + deep);
    assert.match(await text('.wb-zoom'), /[MB]%/);
    // double-click inside the big area (it fills the screen) writes a new tiny note right there
    await click(cx, cy); await click(cx, cy, { clickCount: 2 });
    await until(`!document.querySelector('.wb-edit').hidden`, 'the writing box');
    await js(`document.querySelector('.wb-edit').value = 'tiny detail'; document.querySelector('.wb-edit').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true }))`);
    const tiny = await js(`hsWhiteboard.board.items.find((i) => i.text === 'tiny detail')`);
    assert.ok(tiny && Math.abs(tiny.s * deep - 1) < 1e-6 && tiny.w < 1e-5, 'it is tiny on the board: ' + JSON.stringify(tiny));
    const shown = () => js(`(() => { const g = document.querySelector('.wb-world [data-id="${tiny.id}"]'); if (!g) return null; const r = g.querySelector('rect').getBoundingClientRect(); return { w: r.width, h: r.height, x: r.x + r.width / 2, y: r.y + r.height / 2, text: g.textContent }; })()`);
    let s1 = await shown();
    assert.ok(s1 && Math.abs(s1.w - 200) < 3 && Math.abs(s1.h - 120) < 3 && Math.abs(s1.x - cx) < 3 && Math.abs(s1.y - cy) < 3 && /tiny detail/.test(s1.text), 'and normal size, sharp, on screen: ' + JSON.stringify(s1));
    await js(`document.querySelector('.wb [data-act="zoomin"]').click()`);
    assert.ok(Math.abs((await shown()).w - 400) < 6, 'twice the zoom, twice the size');
    await js(`document.querySelector('.wb [data-act="zoomout"]').click(); hsWhiteboard.sync()`);
    fs.writeFileSync(path.join(out, 'wb-deep.png'), (await win.webContents.capturePage()).toPNG());
    // drag empty space pans; Shift+drag box-selects; inside the area counts as empty
    const x0 = await js(`hsWhiteboard.board.view.x`);
    await dragm(cx + 200, cy + 150, cx + 260, cy + 150);
    assert.ok(Math.abs(await js(`hsWhiteboard.board.view.x`) - x0 - 60) < 1, 'dragging empty space moves the view');
    assert.strictEqual(await js(`hsWhiteboard.board.items.find((i) => i.id === 'AREA').x`), -2000, 'the big area did not move');
    await reload();
    assert.ok(Math.abs(await z() / deep - 1) < 1e-9 && await js(`hsWhiteboard.board.items.some((i) => i.text === 'tiny detail' && i.s < 1e-7)`), 'the zoom and the detail survive a restart');
    // ASK CLAUDE deep inside: Claude sees ordinary numbers, the answer lands at the same scale
    await js(`hsWhiteboard.select(['${tiny.id}']); hsWhiteboard.offline('make it pink', 'edit')`);
    assert.strictEqual(await js(`hsWhiteboard.board.items.find((i) => i.id === '${tiny.id}').color`), '#FF2E9A');
    await js(`hsWhiteboard.select(['${tiny.id}']); hsWhiteboard.applyReply(JSON.stringify({ edit: { change: [{ id: '${tiny.id}', w: 300 }], add: [{ key: 'a', kind: 'rect', x: 400, y: 0, w: 100, h: 80 }] } }))`);
    const ed = await js(`(() => { const t = hsWhiteboard.board.items.find((i) => i.id === '${tiny.id}'), n = hsWhiteboard.board.items[hsWhiteboard.board.items.length - 1].type === 'rect' ? hsWhiteboard.board.items[hsWhiteboard.board.items.length - 1] : hsWhiteboard.board.items.find((i) => i.type === 'rect' && i.id !== 'AREA'); return { tw: t.w / t.s, nw: n.w * ${deep}, ns: n.s * ${deep} }; })()`);
    assert.ok(Math.abs(ed.tw - 300) < 0.1 && Math.abs(ed.nw - 100) < 0.1 && Math.abs(ed.ns - 1) < 1e-6, 'an edit deep inside is read in view units: ' + JSON.stringify(ed));
    const dr2 = await js(`hsWhiteboard.open({ board: 'current', plan: { layout: 'flow', nodes: [{ id: 'q', text: 'deep step one' }, { id: 'r', text: 'deep step two' }], edges: [['q', 'r']] }, replace: ['${tiny.id}'] })`);
    assert.strictEqual(dr2.cards, 2);
    const laid = await js(`hsWhiteboard.board.items.filter((i) => /deep step/.test(i.text)).map((i) => [i.s * ${deep}, i.w * ${deep}])`);
    assert.ok(laid.every(([s, w]) => Math.abs(s - 1) < 1e-6 && Math.abs(w - 200) < 1), 'a layout over tiny cards stays tiny: ' + JSON.stringify(laid));
    // ZOOM TO FIT, far out, and a board with thousands of things stays quick
    await js(`document.querySelector('.wb-zoombar [data-act="fit"]').click()`);
    assert.ok(await z() < 1.5 && await z() > 0.05, 'ZOOM TO FIT shows the big area: ' + await z());
    for (let i = 0; i < 30; i++) await js(`hsWhiteboard.zoomAt(${cx}, ${cy}, 0.1)`);
    assert.strictEqual(await z(), 1e-9, 'and out to a billion times smaller');
    await js(`hsWhiteboard.zoomAt(${cx}, ${cy}, 1e9); hsWhiteboard.add(Array.from({ length: 3000 }, (_, i) => ({ type: 'note', text: 'n' + i, x: (i % 60) * 260, y: Math.floor(i / 60) * 180, w: 200, h: 120 }))); Object.assign(hsWhiteboard.board.view, { x: 0, y: 0, z: 1 }); hsWhiteboard.view()`);
    const drawn = await js(`document.querySelector('.wb-world').childElementCount`);
    assert.ok(drawn < 60, 'only what is on screen is drawn: ' + drawn);
    const ms = await js(`(() => { const t = performance.now(); for (let i = 0; i < 100; i++) { hsWhiteboard.board.view.x -= 40; hsWhiteboard.view(); } return (performance.now() - t) / 100; })()`);
    assert.ok(ms < 20, 'panning a 3,000 card board: ' + ms.toFixed(1) + ' ms a frame');
    console.log('pan frame on 3,000 cards: ' + ms.toFixed(2) + ' ms');
    // PNG export includes what is off screen
    assert.strictEqual(await js(`(hsWhiteboard.pngSvg().match(/class="wb-it /g) || []).length >= 3000`), true, 'PNG export draws the whole board');
    // two-finger pinch
    await js(`Object.assign(hsWhiteboard.board.view, { x: 0, y: 0, z: 1 }); hsWhiteboard.view(); (() => { const st = document.querySelector('.wb-stage'), ev = (type, id, x, y) => st.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', button: 0, clientX: x, clientY: y, bubbles: true }));
      ev('pointerdown', 11, ${cx} - 50, ${cy}); ev('pointerdown', 12, ${cx} + 50, ${cy}); ev('pointermove', 11, ${cx} - 100, ${cy}); ev('pointermove', 12, ${cx} + 100, ${cy}); ev('pointerup', 11, ${cx} - 100, ${cy}); ev('pointerup', 12, ${cx} + 100, ${cy}); })()`);
    assert.ok(Math.abs(await z() - 2) < 0.01, 'pinching apart zooms in: ' + await z());
    // safety copies: a copy file appears after an edit; a refused local save shows NOT SAVED until a save works; a deleted board comes back
    await js(`hsWhiteboard.select([]); Object.assign(hsWhiteboard.board.view, { x: 0, y: 0, z: 1 }); hsWhiteboard.view();`);
    const bid = await js(`hsWhiteboard.board.id`);
    await js(`hsWhiteboard.add([{ type: 'note', text: 'copy me', x: 10, y: 10, w: 200, h: 100 }])`); await wait(900);
    const copies = await js(`hs.call('whiteboardBackupList', ${JSON.stringify(bid)})`);
    assert.ok(copies.length >= 1, 'a safety copy was written after the edit');
    assert.ok(fs.existsSync(path.join(app.getPath('userData'), 'whiteboard-backups', bid, copies[0].file)), 'the copy is a file in the data folder');
    assert.strictEqual(await js(`document.querySelector('.wb-unsaved').hidden`), true, 'no NOT SAVED badge while saves work');
    await js(`window.__setItem = Storage.prototype.setItem; Storage.prototype.setItem = function () { throw new Error('QuotaExceededError'); }; hsWhiteboard.add([{ type: 'note', text: 'cannot save', x: 300, y: 10, w: 200, h: 100 }])`); await wait(900);
    assert.strictEqual(await js(`document.querySelector('.wb-unsaved').hidden`), false, 'NOT SAVED shows when the page storage refuses');
    await js(`Storage.prototype.setItem = window.__setItem; hsWhiteboard.add([{ type: 'note', text: 'saves again', x: 600, y: 10, w: 200, h: 100 }])`); await wait(900);
    assert.strictEqual(await js(`document.querySelector('.wb-unsaved').hidden`), true, 'NOT SAVED goes away once a save works');
    const nItems = await js(`hsWhiteboard.board.items.length`);
    await js(`window.confirm = () => true; document.querySelector('[data-act="delboard"]').click()`);
    for (let i = 0; i < 30 && await js(`hsWhiteboard.board.id`) === bid; i++) await wait(100);
    assert.notStrictEqual(await js(`hsWhiteboard.board.id`), bid, 'the board is deleted');
    assert.ok((await js(`hs.call('whiteboardBackupDeleted')`)).some((d) => d.id === bid), 'a copy of the deleted board was kept');
    await wait(300); assert.strictEqual(await js(`document.querySelector('[data-act="restoredel"]').hidden`), false, 'RESTORE is offered');
    await js(`document.querySelector('[data-act="restoredel"]').click()`);
    for (let i = 0; i < 30 && await js(`hsWhiteboard.board.id`) !== bid; i++) await wait(100);
    assert.strictEqual(await js(`hsWhiteboard.board.id`), bid, 'RESTORE brings the board back');
    assert.strictEqual(await js(`hsWhiteboard.board.items.length`), nItems, 'with everything on it');
    console.log('safety copies on the page: ok');
    // the same page with no app at all (the website demo), and with an app that lacks the safety-copy calls: edits and deletes work, no warning, no errors
    for (const [label, preload] of [['no app', null], ['app without the calls', (() => { const f = path.join(out, 'pre-nocalls.js'); fs.writeFileSync(f, "const { contextBridge } = require('electron'); contextBridge.exposeInMainWorld('hs', { call: (n) => Promise.reject(new Error('no such call ' + n)), on() {} });"); return f; })()]]) {
      const errs2 = [], w2 = new BrowserWindow({ show: false, width: 1200, height: 800, webPreferences: { preload: preload || undefined, contextIsolation: true, sandbox: false } });
      w2.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) errs2.push(e.message); });
      await w2.loadFile(path.join(__dirname, 'demo.html'));
      const j2 = (x) => w2.webContents.executeJavaScript(x, true);
      await wait(400);
      await j2("hsWhiteboard.add([{ type: 'note', text: 'x', x: 10, y: 10, w: 200, h: 100 }])"); await wait(1300);
      assert.strictEqual(await j2("document.querySelector('.wb-unsaved').hidden"), true, label + ': no NOT SAVED badge');
      assert.strictEqual(await j2("document.querySelector('[data-act=\"restoredel\"]').hidden"), true, label + ': no RESTORE button');
      const was = await j2("hsWhiteboard.board.id");
      await j2("window.confirm = () => true; document.querySelector('[data-act=\"delboard\"]').click()"); await wait(600);
      assert.notStrictEqual(await j2("hsWhiteboard.board.id"), was, label + ': delete still works');
      assert.deepStrictEqual(errs2, [], label + ': no console errors');
      w2.destroy();
    }
    console.log('page without the safety-copy backend: ok');
    assert.deepStrictEqual(errors, [], 'no console errors');
    fs.rmSync(pics, { recursive: true, force: true }); // the photo files made for this run
    console.log('page: ok  (pictures in ' + out + ')');
    app.exit(0);
  } catch (e) { console.error('page: FAILED', e && e.stack || e, errors); const img = await win.webContents.capturePage(); fs.writeFileSync(path.join(out, 'wb-fail.png'), img.toPNG()); app.exit(1); }
});
