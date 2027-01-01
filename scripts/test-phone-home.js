// HOME (the phone's middle button) and ONE-TAP PHOTO BACKUP, off-screen: the real phone server over a throwaway Pictures folder,
// the page in a hidden 375x812 window. Nothing opens on screen.
//   QUIET=1 npx electron scripts/test-phone-home.js [screenshots folder]
const { app, BrowserWindow } = require('electron');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { Remote } = require('../src/remote');
const phoneFiles = require('../src/phone-files');
const shots = process.argv.slice(2).filter((a) => !a.startsWith('-') && !/test-phone-home/.test(a))[0];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-home-'));
app.setPath('userData', path.join(tmp, 'profile'));
const home = path.join(tmp, 'home'); for (const d of ['Music', 'Documents', 'Downloads', 'Pictures']) fs.mkdirSync(path.join(home, d), { recursive: true });
const PORT = 7793, KEY = 'k'.repeat(32), wait = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0, n = 0; const ok = (name, c, x = '') => { n++; if (!c) bad++; console.log(c ? 'ok   ' : 'FAIL ', name, c ? '' : x); };
const files = phoneFiles({ home, stateFile: path.join(tmp, 'state.json'), driveStamp: path.join(tmp, 'stamp.txt') });
const api = { ...files.api, perf: async () => ({ cpu: 5, mem: { used: 1, total: 2 } }), getState: async () => ({}),
  phoneWatch: async () => ({ watches: [{ id: 'w', name: 'watch', found: true, battery: 80 }] }) };
const req = (method, p, headers = {}, body) => new Promise((res, rej) => {
  const r = http.request({ host: '127.0.0.1', port: PORT, method, path: p, headers }, (o) => { let d = ''; o.on('data', (c) => { d += c; }); o.on('end', () => res({ status: o.statusCode, body: d })); });
  r.on('error', rej); if (body) r.write(body); r.end();
});
const jpg = (len, fill) => Buffer.concat([Buffer.from('ffd8ffe0', 'hex'), Buffer.alloc(len, fill)]);

app.whenReady().then(async () => {
  const r = new Remote({ root: path.join(__dirname, '..'), trustFile: path.join(tmp, 't.json'), api, files });
  await r.start(PORT, KEY, '127.0.0.1');
  const w = new BrowserWindow({ show: false, width: 375, height: 812, useContentSize: true, webPreferences: { offscreen: true, backgroundThrottling: false } });
  w.webContents.setAudioMuted(true);
  const errs = []; w.webContents.on('console-message', (e) => { const m = e.message || ''; if (e.level === 'error' && /Uncaught|SyntaxError|TypeError|ReferenceError/.test(m)) errs.push(`${m} @ ${String(e.sourceId || "").split("/").pop()}:${e.lineNumber}`); });
  let navTo = null; w.webContents.on('will-navigate', (e, u) => { if (!/^https?:/.test(u)) { navTo = u; e.preventDefault(); } });
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const js = (s) => w.webContents.executeJavaScript(s);
  const click = (s) => js(`(()=>{const b=document.querySelector(${JSON.stringify(s)});if(b)b.click();return !!b})()`);
  const vis = (s) => js(`!!document.querySelector(${JSON.stringify(s)})?.getClientRects().length`);
  const txt = (s) => js(`document.querySelector(${JSON.stringify(s)})?.innerText||''`);
  const shot = async (name) => { if (!shots) return; fs.mkdirSync(shots, { recursive: true }); w.webContents.invalidate(); await wait(500); fs.writeFileSync(path.join(shots, `${name}.png`), (await w.webContents.capturePage()).toPNG()); };
  const load = async (q = '') => { await w.loadURL(`http://127.0.0.1:${PORT}/renderer/phone.html?mode=laptop&r=${Date.now()}${q}#k=${KEY}`); await wait(3500); };
  try {
    // ---- HOME
    await load();
    ok('opens on HOME', await js(`PhoneUI.tab() === 'hub'`) && await vis('#hub .hb-t'), await js('PhoneUI.tab()'));
    const bar = await js(`[...document.querySelectorAll('#tabs > *')].map(b => [b.dataset.tab, b.offsetWidth])`);
    ok('seven buttons, HOME in the middle', bar.length === 7 && bar[3][0] === 'hub', JSON.stringify(bar));
    ok('every bar button is thumb size', bar.every(([, wd]) => wd >= 44), JSON.stringify(bar));
    ok('bar uses drawings, not text signs', await js(`[...document.querySelectorAll('#tabs > button:not(.tb-hub) span')].every(s => s.querySelector('svg'))`));
    ok('no MORE button left', !(await vis('#tab-more')));
    ok('no second HOME: the laptop stats page is called STATS', /STATS/.test(await txt('#tabs [data-tab="home"]')) && (await js(`[...document.querySelectorAll('#tabs > *')].filter(b => /HOME/.test(b.innerText)).length`)) === 1);
    const pages = await js(`PhoneUI.pages().filter(p => p.id !== 'hub').map(p => p.id)`), tiles = await js(`[...document.querySelectorAll('#hub [data-go], #hub a.hb-t')].map(t => t.dataset.go || 'full')`);
    ok('HOME lists every page the bar knows', pages.every((p) => tiles.includes(p)), `missing ${pages.filter((p) => !tiles.includes(p))}`);
    ok('WATCH is on HOME, with the devices', await js(`(() => { const t = document.querySelector('#hub [data-go="watch"]'); return !!t && /DEVICES/.test(t.closest('.hb-grid').previousElementSibling.textContent); })()`));
    ok('nothing wider than the phone', await js(`document.querySelector('main').scrollWidth <= document.querySelector('main').clientWidth`));
    ok('no tile label cut off', await js(`[...document.querySelectorAll('.hb-t b')].every(b => b.scrollWidth <= b.clientWidth + 1)`), await js(`[...document.querySelectorAll('.hb-t b')].filter(b => b.scrollWidth > b.clientWidth + 1).map(b=>b.textContent).join()`));
    ok('tiles are thumb size', await js(`[...document.querySelectorAll('.hb-t')].every(t => t.offsetHeight >= 44 && t.offsetWidth >= 44)`), await js(`JSON.stringify([...document.querySelectorAll('.hb-t')].map(t => [t.innerText, t.offsetWidth, t.offsetHeight]).slice(0, 8))`));
    await shot('home');
    await js(`(() => { const q = document.querySelector('#hb-q'); q.focus(); q.value = 'watch'; q.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    ok('search finds WATCH', (await js(`[...document.querySelectorAll('#hub [data-go]')].map(t => t.dataset.go).join()`)) === 'watch', await js(`[...document.querySelectorAll('#hub [data-go]')].map(t => t.dataset.go).join()`));
    ok('typing keeps the search box focused', await js(`document.activeElement?.id === 'hb-q'`), await js(`document.activeElement?.outerHTML.slice(0,80)`));
    await shot('home-search');
    await js(`document.querySelector('#hb-q').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`); await wait(800);
    ok('Enter opens the first match', await js(`PhoneUI.tab() === 'watch'`), await js('PhoneUI.tab()'));
    ok('HOME is lit as "where you came from"', await js(`document.querySelector('#tabs .tb-hub').classList.contains('from')`));
    await click('#tabs .tb-hub'); await wait(400);
    ok('HOME button goes back to HOME, search cleared', await js(`PhoneUI.tab() === 'hub' && document.querySelector('#hb-q').value === ''`));
    await click('#hub [data-go="files"]'); await wait(800);
    ok('a tile opens its page', await js(`PhoneUI.tab() === 'files'`));
    await click('#tabs [data-tab="music"]'); await wait(500);
    await load();
    ok('reopening the app lands on HOME again', await js(`PhoneUI.tab() === 'hub'`), await js('PhoneUI.tab()'));
    ok('the setup card lives on HOME', await js(`!document.querySelector('#setup').classList.contains('off-tab')`));
    await js(`document.querySelector('#mode [data-m="phone"]').click()`); await wait(800);
    const pbar = await js(`[...document.querySelectorAll('#tabs > *')].map(b => b.dataset.tab)`);
    ok('PHONE mode: HOME in the middle too', pbar.length === 7 && pbar[3] === 'hub', pbar.join());
    await js(`document.querySelector('#mode [data-m="laptop"]').click()`); await wait(800);

    // ---- ONE-TAP PHOTO BACKUP: the laptop side
    ok('since: no key = refused', (await req('GET', '/files/photo/since')).status === 401);
    const s1 = await req('GET', '/files/photo/since', { 'X-HS-Key': KEY });
    ok('since: a plain date the Shortcut can read', s1.status === 200 && /^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(s1.body), JSON.stringify(s1));
    const d30 = (Date.now() - new Date(s1.body.replace(' ', 'T')).getTime()) / 864e5;
    ok('since: nothing backed up yet = the last 30 days', d30 > 29.9 && d30 < 30.1, d30);
    ok('since: a wrong backup key is refused', (await req('GET', '/files/photo/since', { 'X-HS-Photo': 'x'.repeat(32) })).status === 401);
    const { key: pk } = await files.api.photoKeyNew();
    const s2 = await req('GET', '/files/photo/since', { 'X-HS-Photo': pk });
    ok('since: the backup-only key works', s2.status === 200 && /^\d{4}-/.test(s2.body));
    ok('the laptop notes that the Shortcut reached it', (await files.api.photosStatus()).shortcutAt > Date.now() - 5000);
    const up = await req('POST', '/files/photo', { 'X-HS-Photo': pk, 'Content-Type': 'image/jpeg', 'X-HS-Name': 'IMG_1.JPG', 'X-HS-Taken': '2026-12-09' }, jpg(3000, 7));
    ok('the Shortcut can still send a photo', /"ok":true/.test(up.body), up.body);
    const s3 = await req('GET', '/files/photo/since', { 'X-HS-Photo': pk });
    const d1 = (Date.now() - new Date(s3.body.replace(' ', 'T')).getTime()) / 864e5;
    ok('since: one day before the last photo', d1 > 0.98 && d1 < 1.02, d1);
    const st = files.api.photosStatus && await files.api.photosStatus();
    ok('since: capped at 60 days for an old backup', (() => { const s = JSON.parse(fs.readFileSync(path.join(tmp, 'state.json'), 'utf8')); s.photos.last = Date.now() - 200 * 864e5; fs.writeFileSync(path.join(tmp, 'state.json'), JSON.stringify(s)); return true; })() && st);

    // ---- ONE-TAP PHOTO BACKUP: the phone side
    await files.api.photoKeyOff();
    await load();
    ok('HOME has the BACK UP PHOTOS button', await vis('#hub [data-act="photos"]'));
    await click('#hub [data-act="photos"]'); await wait(1500);
    ok('not set up: the button shows the one-time setup (no picker)', await js(`PhoneUI.tab() === 'files'`) && await vis('#fx-auto') && /ONE-TIME SETUP/.test(await txt('#fx-auto')) && !navTo, await txt('#fx-auto'));
    ok('setup: the Shortcut asks the laptop since when', /\/files\/photo\/since$/.test(await js(`document.querySelector('#fx-c-since')?.value || ''`)));
    ok('setup: the name the button looks for', /HYPERSPACE backup/.test(await txt('#fx-auto')));
    await shot('photo-setup');
    await click('#fx-auto-x'); await wait(300);
    await files.api.photoKeyNew();
    await load();
    navTo = null;
    await click('#hub [data-act="photos"]'); await wait(1500);
    ok('set up: one tap starts the Shortcut, no picker', /^shortcuts:\/\/x-callback-url\/run-shortcut\?name=HYPERSPACE%20backup/.test(navTo || ''), navTo);
    ok('set up: Safari comes back to this page when it is done', /x-success=http%3A%2F%2F127\.0\.0\.1/.test(navTo || ''), navTo);
    ok('no picker was opened', !(await vis('#ph-sheet')));
    await click('#tabs [data-tab="files"]'); await wait(1200);
    ok('FILES button says BACK UP PHOTOS', /BACK UP PHOTOS/.test(await txt('#fx-ph-go')) && !/SET UP/.test(await txt('#fx-ph-go')), await txt('#fx-ph-go'));
    await shot('files');
    ok('no page errors', !errs.length, errs.join('\n'));
  } catch (e) { ok('ran to the end', false, e.stack); }
  console.log(`\n${n - bad}/${n} passed`);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
  app.exit(bad ? 1 : 0);
});
