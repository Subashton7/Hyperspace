// GROCERIES on the real phone page, hidden 375x812 window, laptop on and off, made-up data.
// QUIET=1 npx electron scripts/test-phone-grocery.js [shots folder]
const { app, BrowserWindow } = require('electron');
const fs = require('fs'), os = require('os'), path = require('path');
const { Remote } = require('../src/remote');
const shots = process.argv.slice(2).find((a) => !a.startsWith('-') && !/test-phone-grocery/.test(a));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-gro-')), copy = path.join(tmp, 'copy.json');
app.setPath('userData', path.join(tmp, 'profile'));
const PORT = 7796, KEY = 'k'.repeat(32), wait = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0, n = 0; const ok = (t, c, x = '') => { n++; if (!c) bad++; console.log(c ? 'ok   ' : 'FAIL ', t, c ? '' : `-> ${JSON.stringify(x)}`); };
app.whenReady().then(async () => {
  const api = { ...require('../src/phone-grocery')(copy), perf: async () => ({ cpu: 9, mem: { used: 8e9, total: 16e9, pct: 50 } }), getState: async () => ({}) };
  const r = new Remote({ root: path.join(__dirname, '..'), trustFile: path.join(tmp, 't.json'), api }), socks = new Set();
  await r.start(PORT, KEY, '127.0.0.1'); r.server.on('connection', (s) => socks.add(s));
  const w = new BrowserWindow({ show: false, width: 375, height: 812, useContentSize: true, webPreferences: { offscreen: true, backgroundThrottling: false } });
  w.webContents.setAudioMuted(true);
  const errs = []; w.webContents.on('console-message', (e) => { if (e.level === 'error' && /Uncaught|SyntaxError|TypeError|ReferenceError/.test(e.message)) errs.push(e.message); });
  const js = (s) => w.webContents.executeJavaScript(s), P = '[data-page="grocery"]';
  const click = (s) => js(`(()=>{const b=document.querySelector(${JSON.stringify(s)});if(b)b.click();return !!b})()`);
  const shot = async (f) => { if (!shots) return; fs.mkdirSync(shots, { recursive: true }); w.webContents.invalidate(); await wait(2600); fs.writeFileSync(path.join(shots, `${f}.png`), (await w.webContents.capturePage()).toPNG()); };
  const load = async () => { await w.loadURL('about:blank'); await w.loadURL(`http://127.0.0.1:${PORT}/renderer/phone.html?mode=phone#k=${KEY}`); await wait(3500); };
  const recs = () => js(`[...document.querySelectorAll('#gr-recs b')].map(b=>b.textContent)`), rows = () => js(`[...document.querySelectorAll('.gr-n')].map(b=>b.textContent)`);
  const type = (v) => js(`(()=>{const i=document.querySelector('#gr-in');i.value=${JSON.stringify(v)};i.dispatchEvent(new Event('input'))})()`);
  const enter = async (v) => { await type(v); await js(`document.querySelector('#gr-form').requestSubmit()`); };
  const later = (h) => js(`(()=>{const k='hs-m-grocery',s=JSON.parse(localStorage.getItem(k)),m=${h}*36e5;s.sess.last-=m;localStorage.setItem(k,JSON.stringify(s))})()`);
  try {
    await load(); await js(`localStorage.setItem('hs-m-todo-keep','"x"')`);
    ok('SHOP is on the bar, buttons thumb size', await click('#tabs [data-tab="grocery"]') && await js(`[...document.querySelectorAll('#tabs > *')].every(b=>b.offsetWidth>=44&&b.scrollWidth<=b.clientWidth+1)`)); await wait(400);
    const first = await recs(); ok('day one: suggestions are there', first.length === 12, first); await shot('1-first-open');
    ok('add box and suggestions are in reach, nothing covers them', await js(`(()=>{const ok=(s)=>{const e=document.querySelector(s),r=e.getBoundingClientRect();const t=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return r.top>400&&e.contains(t)};return ok('#gr-in')&&ok('.gr-r .gr-a')&&ok('.gr-r .gr-x')})()`));
    await click('.gr-r .gr-x'); ok('✕ takes a suggestion away', !(await recs()).includes(first[0]));
    await click('.gr-r .gr-a'); ok('tap adds it', (await rows())[0] === first[1], await rows());
    await enter('2 pasta, seitan <img src=x onerror="window.pwned=1">, Coffee'); ok('typing adds several', (await rows()).length === 4 && !(await js('window.pwned')), await rows());
    await type('rice, ban'); ok('typing finds foods, even a hidden one', (await recs())[0] === 'Bananas', await recs()); await click('.gr-r .gr-a'); ok('rice kept when Bananas is tapped', (await rows()).includes('Rice') && (await rows()).includes('Bananas'));
    await click('[data-focus="pasta"]'); ok('tapping pasta brings what goes with it', /goes with pasta/.test(await js(`document.querySelector('#gr-recs i').textContent`)));
    await click('[data-q="1"]'); ok('amount goes up', (await rows()).some((x) => x === 'Pasta×3'), await rows());
    await js(`[...document.querySelectorAll('.gr-n')].find(b=>/img/.test(b.textContent)).click()`); await click('[data-drop]'); ok('✕ on a row takes it off', !(await rows()).some((x) => /img/.test(x))); await click('[data-focus="pasta"]');
    ok('ticks are big', await js(`(()=>{const b=document.querySelector('.gr-t');return b.offsetWidth>=60&&b.offsetHeight>=56})()`));
    await click('[data-tick="pasta"]'); await click('[data-tick="rice"]'); ok('ticked go to the bottom', (await rows()).slice(-2).join() === 'Pasta×3,Rice', await rows()); await shot('2-in-the-shop');
    await js(`dispatchEvent(new CustomEvent('hs-looking',{detail:{title:'Friday chili',text:'kidney beans, lentils, chili powder'}}))`); await js(`PhoneUI.show('lists')`); await click('#tabs [data-tab="grocery"]'); await wait(300);
    ok('a recipe note you had open steers it', /Friday chili/.test(await js(`document.querySelector('#gr-recs i').textContent`)), await recs()); await shot('3-from-a-note');
    await click('#gr-more'); ok('no Claude key: no Claude button', !(await js(`!!document.querySelector('#gr-ask')`))); await shot('4-settings');
    await click('[data-style="veggie"]'); ok('food style is kept', await js(`PhoneGrocery.state().style==='veggie'`)); await click('#gr-more');
    // a pretend Claude: only on a tap, only food names
    await js(`localStorage.setItem('hs-m-claude-key','"test-key"');window.__f=window.fetch;window.__b=[];window.fetch=(u,o)=>String(u).includes('api.anthropic.com')?(window.__b.push(o.body),Promise.resolve(new Response(JSON.stringify({content:[{type:'text',text:'["Kimchi","Miso"]'}]})))):window.__f(u,o);0`);
    await click('#gr-more'); ok('nothing asked until tapped', !(await js('__b.length'))); await click('#gr-ask'); await wait(300);
    ok('Claude ideas come first; no note titles sent', (await recs()).slice(0, 2).join() === 'Kimchi,Miso' && !/Friday/.test(await js('__b[0]')), await recs());
    await wait(3500); ok('spare copy on the laptop', fs.existsSync(copy) && /Pasta/.test(fs.readFileSync(copy, 'utf8')) && !/Friday/.test(fs.readFileSync(copy, 'utf8')));
    // laptop off (the page keeps itself for offline on its https address; here the same helper is started by hand)
    await js(`navigator.serviceWorker.register('sw.js').then(()=>navigator.serviceWorker.ready).then(()=>0)`); await load(); await js(`PhoneUI.show('grocery')`);
    for (let i = 0; i < 40 && !(await js(`caches.match('/renderer/phone-grocery.js').then(r=>!!r)`)); i++) await wait(500);
    r.stop(); socks.forEach((s) => s.destroy());
    for (let i = 0; i < 60 && await js('PhoneUI.up()'); i++) await wait(1000);
    await load(); await js(`PhoneUI.show('grocery')`); await wait(400);
    ok('laptop off, app reopened: list is there', !(await js('PhoneUI.up()')) && (await rows()).length === 5, await rows());
    ok('✕ still holds in the same session', !(await recs()).includes('Bananas') && await js(`!!PhoneGrocery.state().sess.hide.banana`));
    await enter('Salt'); ok('laptop off: adding works', (await rows()).includes('Salt')); await shot('5-laptop-off');
    await click('#gr-done'); ok('DONE SHOPPING clears the ticked, keeps the rest', !(await rows()).includes('Rice') && (await rows()).includes('Salt') && await js(`PhoneGrocery.state().known.rice.buys.length===1`), await rows());
    await click('[data-focus="banana"]'); await click('[data-drop]'); ok('next session: the ✕ one is back', (await js(`GroceryBrain.guess(PhoneGrocery.state(),{max:99}).map(x=>x.n)`)).includes('Bananas'));
    await click('.gr-r .gr-x'); const hid = await js(`Object.keys(PhoneGrocery.state().sess.hide)[0]`); await later(5); await load(); await js(`PhoneUI.show('grocery')`);
    ok('5 quiet hours later it is back too', !!hid && !(await js(`Object.keys(PhoneGrocery.state().sess.hide).length`)));
    // laptop back, phone wiped
    await r.start(PORT, KEY, '127.0.0.1'); await load(); await wait(3500); await js('PhoneBox.wipe()'); await wait(400); ok('FORGET clears it from the phone', !(await js(`PhoneGrocery.state().items.length`)));
    await js(`localStorage.setItem('hs-key','${KEY}')`); await load(); await wait(3500); await js(`PhoneUI.show('grocery')`); ok('paired again: list and learning come back', (await rows()).includes('Salt') && await js(`PhoneGrocery.state().known.rice?.buys.length===1`), await rows());
    ok('every new file is kept for offline', ['phone-grocery.css', 'phone-grocery-brain.js', 'phone-grocery.js'].every((f) => fs.readFileSync(path.join(__dirname, '../renderer/sw.js'), 'utf8').includes(`'${f}'`)));
    ok('nothing wider than the phone', await js(`document.querySelector('main').scrollWidth<=document.querySelector('main').clientWidth`));
    ok('no page errors', !errs.length, errs);
  } catch (e) { bad++; console.log('FAIL ', e.stack); }
  console.log(bad ? `${bad} of ${n} FAILED` : `ALL ${n} PASS`); app.exit(bad ? 1 : 0);
});
