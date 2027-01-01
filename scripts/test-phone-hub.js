// The phone's CLAUDE tab (CHAT | TIMELINE | THREADS | VAULT | EXPERTS) on the real phone server, in a hidden 375x812 window,
// laptop on and off. Made-up data, or the real Day History for pictures:  QUIET=1 npx electron scripts/test-phone-hub.js [shots folder] [history folder]
const { app, BrowserWindow } = require('electron');
const fs = require('fs'), os = require('os'), path = require('path');
const { Remote } = require('../src/remote');
const L = require('../personal/timeline/levels');
const PERF = { cpu: 12, mem: { used: 8e9, total: 16e9, pct: 50 } }; // enough for the page to count the laptop as there
const [shots, hist] = process.argv.slice(2).filter((a) => !a.startsWith('-') && !/test-phone-hub/.test(a));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-hub-'));
app.setPath('userData', path.join(tmp, 'profile'));
const PORT = 7792, KEY = 'k'.repeat(32), wait = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0; const ok = (n, c, x = '') => { if (!c) bad++; console.log(c ? 'ok   ' : 'FAIL ', n, c ? '' : x); };
const iso = (back) => { const t = new Date(); t.setHours(12); t.setDate(t.getDate() - back); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; };
let days = [40, 3, 2, 1].map((b, i) => ({ d: iso(b), line: `Day ${i} <img src=x onerror="window.pwned=1">`, n: { commits: 3 }, h: Array.from({ length: 24 }, (_, k) => (k % 3 ? 0 : k)), ship: [['10:00', '1.0', 'i', 'shipped it']], tiles: [['HYPERSPACE', [2, 8, 12, 30][i], 'phone work'], ...(i > 1 ? [['Website', 2, 'pages']] : [])], learn: ['lesson'], wait: [['Watch', 'plug it in']] }));
if (hist) {
  days = fs.readdirSync(path.join(hist, 'days')).filter((f) => f.endsWith('.json')).sort().map((f) => JSON.parse(fs.readFileSync(path.join(hist, 'days', f), 'utf8')));
  const V = require(path.join(path.resolve(hist), 'history-lib.js'));
  ok('same busy levels and names as the vault', days.every((d) => V.level(d) === L.level(d) && (d.tiles || []).every((t) => V.proj(t[0]) === L.proj(t[0]))));
}
const th = (title, status, message = '') => ({ id: 'secret-id', title, status, message, doing: 'SECRET-COMMAND', prompt: 'SECRET-PROMPT', steps: { done: 2, all: 5, current: 'Build the page' }, lastWrite: Date.now() - 6e4 });
const full = { timelineDays: async () => L.forPhone(days), threadsList: async () => ({ threads: [th('Example thread A', 'working'), th('Example thread B', 'waiting', 'Needs your OK'), th('Example thread C', 'done')] }),
  vaultIndex: async () => ({ notes: [{ rel: 'a.md', title: 'A vault note', mtime: 1 }] }), vaultNote: async () => ({ body: 'hello' }), expertsList: async () => ({ ok: true, experts: [{ dir: 'x', name: 'Mara', project: 'HYPERSPACE', body: 'b' }] }), gigradarAll: async () => ({ contacts: [{ id: 'c', name: 'A club' }] }) };
const api = { ...full };
app.whenReady().then(async () => {
  const mobile = require('../src/phone-mobile')({ api, broadcast() {}, phoneDay: () => iso(0), lifeDir: () => '' });
  const mk = () => new Remote({ root: path.join(__dirname, '..'), trustFile: path.join(tmp, 't.json'), api: { ...mobile, perf: async () => PERF, getState: async () => ({}) } });
  const socks = new Set(); let r = mk(); await r.start(PORT, KEY, '127.0.0.1'); r.server.on('connection', (s) => socks.add(s));
  const w = new BrowserWindow({ show: false, width: 375, height: 812, useContentSize: true, webPreferences: { offscreen: true, backgroundThrottling: false } });
  w.webContents.setAudioMuted(true);
  const errs = []; w.webContents.on('console-message', (e) => { const m = e.message || ''; if (e.level === 'error' && /Uncaught|SyntaxError|TypeError|ReferenceError/.test(m)) errs.push(m); });
  const js = (s) => w.webContents.executeJavaScript(s);
  const click = (s) => js(`(()=>{const b=document.querySelector(${JSON.stringify(s)});if(b)b.click();return !!b})()`);
  const vis = (s) => js(`!!document.querySelector(${JSON.stringify(s)})?.getClientRects().length`);
  const txt = (s) => js(`document.querySelector(${JSON.stringify(s)})?.innerText||''`);
  const shot = async (n) => { if (!shots) return; fs.mkdirSync(shots, { recursive: true }); w.webContents.invalidate(); await wait(500); fs.writeFileSync(path.join(shots, `${n}.png`), (await w.webContents.capturePage()).toPNG()); };
  const load = async (q = '') => { await w.loadURL(`http://127.0.0.1:${PORT}/renderer/phone.html?mode=laptop${q}#k=${KEY}`); await wait(3500); };
  try {
    await load();
    ok('laptop is seen', await js('PhoneUI.up()'));
    ok('CLAUDE is on the bar', await click('#tabs [data-tab="claude"]')); await wait(1200);
    ok('bar buttons are thumb size', await js(`[...document.querySelectorAll('#tabs > *')].every(b=>b.offsetWidth>=44)`));
    ok('five pages in the laptop order', (await js(`[...document.querySelectorAll('[data-hub]')].map(b=>b.textContent).join()`)) === 'CHAT,TIMELINE,THREADS,VAULT,EXPERTS');
    ok('no text cut off in the switch', await js(`[...document.querySelectorAll('[data-hub]')].every(b=>b.scrollWidth<=b.clientWidth+1)`));
    ok('no API key: opens on TIMELINE', await vis('#tl-months [data-day]')); ok('key card not in the way', !(await vis('#cl-setup')));
    ok('every busy day is a block', (await js(`document.querySelectorAll('#tl-months [data-day]').length`)) === L.forPhone(days).filter((d) => d.lv).length);
    ok('nothing wider than the phone', await js(`document.querySelector('main').scrollWidth<=document.querySelector('main').clientWidth`));
    await shot('timeline'); await js(`document.querySelector('#tl-months').scrollIntoView()`); await shot('months');
    await js(`document.querySelector('main').scrollTop=0`);
    await click('#tl-chips [data-p="HYPERSPACE"]'); ok('project pick lists its days', /HYPERSPACE/.test(await txt('#tl-hits .td-gh'))); await shot('project');
    await click('#tl-chips [data-p="HYPERSPACE"]');
    await js(`(()=>{const q=document.querySelector('#tl-q');q.value='phone';q.dispatchEvent(new Event('input'))})()`); ok('search finds days', (await js(`document.querySelectorAll('#tl-hits [data-day]').length`)) > 0);
    await js(`(()=>{const q=document.querySelector('#tl-q');q.value='';q.dispatchEvent(new Event('input'))})()`);
    await click('#tl-hits [data-day]'); await wait(300); ok('a day opens', await vis('#rd-sheet') && /WHERE THE HOURS WENT/.test(await txt('#rd-b'))); await shot('day');
    const t1 = await txt('#rd-t'); await click('[data-go="-1"]'); ok('day before', t1 !== await txt('#rd-t'));
    await js('history.back()'); await wait(400); ok('phone Back closes the day, stays on CLAUDE', !(await vis('#rd-sheet')) && await vis('#hub-timeline'));
    ok('day text never runs as code', !(await js('window.pwned')));
    await click('[data-hub="threads"]'); await wait(800); const tt = await js(`[...document.querySelectorAll('#hub-threads .th-p i')].map(i=>i.textContent).join()`);
    ok('THREADS: needs-you first', tt === 'NEEDS YOU,WORKING,DONE', tt); await shot('threads');
    ok('no commands, prompts or ids sent', !/secret/i.test(JSON.stringify(await mobile.phoneThreads())));
    await click('[data-hub="vault"]'); await wait(800); ok('VAULT', /A vault note/.test(await txt('#hub-reads')));
    await click('[data-hub="experts"]'); await wait(500); ok('EXPERTS', /Mara/.test(await txt('#hub-reads')));
    await js(`PhoneUI.show('more')`); await wait(500); ok('GIG RADAR keeps its own page', /A club/.test(await txt('[data-page="more"]')));
    await js(`PhoneUI.show('claude')`); await wait(500); ok('back in CLAUDE: still EXPERTS', /Mara/.test(await txt('#hub-reads')));
    await click('[data-hub="chat"]'); await wait(200); ok('CHAT still asks for a key', await vis('#cl-key'));
    await click('[data-hub="timeline"]');
    // laptop off
    r.stop(); socks.forEach((s) => s.destroy()); // (stop alone leaves open connections answering)
    for (let i = 0; i < 60 && await js('PhoneUI.up()'); i++) await wait(1000);
    ok('phone sees the laptop is off', !(await js('PhoneUI.up()')));
    try { await load(); } catch (e) { console.log('note  offline reload:', e.message); }
    await js(`PhoneUI.show('claude')`); await wait(800);
    ok('laptop off, app reopened: timeline still there', await vis('#tl-months [data-day]') && /laptop away/.test(await txt('#tl-st')), await txt('#tl-st'));
    await click('#tl-months [data-day]'); await wait(300); ok('laptop off: a day opens', await vis('#rd-sheet')); await click('#rd-close');
    await click('[data-hub="threads"]'); await wait(300); ok('laptop off: THREADS says so', /when the phone reaches it/.test(await txt('#hub-threads')));
    // a friend's laptop without the private add-ons
    for (const k of Object.keys(api)) delete api[k];
    r = mk(); await r.start(PORT, KEY, '127.0.0.1'); await load('&x=1'); await js(`PhoneUI.show('claude')`); await wait(1200);
    ok('no add-ons: just the chat, no switch', !(await vis('#hub-seg')) && await vis('#cl-key'));
    Object.assign(api, full); await load('&x=2'); await js(`PhoneUI.show('claude')`); await wait(800);
    api.timelineDays = undefined; await js('PhoneBox.wipe()'); await wait(800);
    ok('FORGET clears the timeline from the phone', !(await vis('#tl-months [data-day]')) && !(await js('PhoneMobile.kvGet("timeline")')));
    ok('no page errors', !errs.length, errs.join('\n'));
  } catch (e) { bad++; console.log('FAIL ', e.stack); }
  console.log(bad ? `${bad} FAILED` : 'ALL PASS'); app.exit(bad ? 1 : 0);
});
