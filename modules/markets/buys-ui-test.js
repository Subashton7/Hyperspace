// MARKETS > MY BUYS in the real page, in a HIDDEN window (show:false, offscreen, muted: never on screen, no sound).
//   QUIET=1 npx electron modules/markets/buys-ui-test.js
// The real main.js runs with a temporary data folder and a MADE-UP price source (no network, no real user data); the real
// markets.js / buys-ui.js / css run in the window. Screenshots go to HS_MARKETS_SHOTS (default: the temp folder).
const assert = require('assert'), path = require('path'), fs = require('fs'), os = require('os');
const { app, BrowserWindow, ipcMain, nativeImage } = require('electron');

const root = path.resolve(__dirname, '..', '..');
const shots = process.env.HS_MARKETS_SHOTS || path.join(os.tmpdir(), 'hs-markets-shots');
const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-markets-ud-'));
app.setPath('userData', ud);
if (process.env.QUIET) app.commandLine.appendSwitch('disable-logging');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
setTimeout(() => { console.error('ui test took too long'); app.exit(1); }, 120000);

// ---------- made-up prices ----------
const DAY = 86400000, ymd = (d) => d.toISOString().slice(0, 10);
const today = new Date(); const t0 = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
const dayStr = (back) => ymd(new Date(t0 - back * DAY));
const wk = (s) => { const w = new Date(s + 'T00:00:00Z').getUTCDay(); return w > 0 && w < 6; };
const base = (s) => { const n = Math.floor(Date.parse(s + 'T00:00:00Z') / DAY); return 100 + (n % 17) + 0.5 * (n % 5); };
const SPLIT_DAY = dayStr(100); // FAKE splits 2-for-1 on this day (closes before it are shown halved, like Yahoo)
const fakeRaw = (sym) => {
  const d = [], c = [];
  for (let b = 400; b >= 0; b--) { const s = dayStr(b); if (!wk(s)) continue; d.push(s); const p = base(s) * (sym === 'FAKB' ? 2 : 1); c.push(sym === 'FAKE' && s < SPLIT_DAY ? p / 2 : p); }
  return { meta: { cur: sym === 'FAKB' ? 'EUR' : 'USD', tz: 'America/New_York', regEnd: Math.floor(Date.now() / 1000) - 3600, name: sym }, d, t: null, c, splits: sym === 'FAKE' ? [{ date: SPLIT_DAY, ratio: 2 }] : [] };
};
const RAWS = { FAKE: fakeRaw('FAKE'), FAKB: fakeRaw('FAKB') };
const closeOn = (sym, s) => { const r = RAWS[sym]; const i = r.d.findIndex((x) => x >= s); return r.c[i]; };
const lastClose = (sym) => RAWS[sym].c[RAWS[sym].c.length - 1];
const fake = {
  id: 'fake', label: 'Made-up prices (test)', needsKey: false, history: true, ranges: ['1d'], signup: '',
  chart: async (sym) => { if (!RAWS[sym]) throw new Error('No prices found for ' + sym + '.'); return { meta: { s: sym, name: sym, cur: RAWS[sym].meta.cur, price: lastClose(sym), base: lastClose(sym), chg: 0, time: Math.floor(Date.now() / 1000) - 7200 }, t: [], c: [] }; },
  daily: async (sym) => { if (!RAWS[sym]) throw new Error('No prices found for ' + sym + '.'); return RAWS[sym]; },
  search: async (q) => Object.keys(RAWS).filter((s) => s.toLowerCase().includes(String(q).toLowerCase())).map((s) => ({ s, name: s + ' Made-up Inc', type: 'EQUITY', exch: 'TEST' })),
};

app.whenReady().then(async () => {
  fs.mkdirSync(shots, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-markets-ui-'));
  // the page's own `hs` bridge: the same calls the app makes, answered by the real main.js
  fs.writeFileSync(path.join(tmp, 'pre.js'), `const { contextBridge, ipcRenderer } = require('electron'); const L = {};
    ipcRenderer.on('ev', (_e, ev, d) => (L[ev] || []).forEach((f) => f(d)));
    contextBridge.exposeInMainWorld('hs', { remote: false, call: (n, ...a) => ipcRenderer.invoke('api', n, a), on: (ev, f) => { (L[ev] = L[ev] || []).push(f); } });`);
  const r = (f) => 'file:///' + path.join(root, f).replace(/\\/g, '/');
  fs.writeFileSync(path.join(tmp, 'page.html'), `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="${r('renderer/styles.css')}"><link rel="stylesheet" href="${r('modules/markets/markets.css')}"><link rel="stylesheet" href="${r('modules/markets/buys.css')}">
    <style>html,body{margin:0;background:#000;height:100%;width:100%;display:block!important;overflow:hidden}#view-markets{padding:14px;box-sizing:border-box;height:100vh;width:100%!important;max-width:none!important;overflow:auto;position:static!important}</style></head><body>
    <section class="view scroll active" id="view-markets"></section>
    <script>localStorage.setItem('hs-mkm-tab', 'buys'); window.HS = { onView() {} };</script>
    <script src="${r('modules/markets/buys.js')}"></script><script src="${r('modules/markets/buys-ui.js')}"></script><script src="${r('modules/markets/markets.js')}"></script></body></html>`);

  const win = new BrowserWindow({ show: false, width: 1100, height: 900, useContentSize: true, webPreferences: { offscreen: true, backgroundThrottling: false, preload: path.join(tmp, 'pre.js') } });
  win.webContents.setAudioMuted(true);
  const api = require('./main.js').register({ dataDir: ud, app: { isPackaged: false, getAppPath: () => root }, snapshot: true, shell: { openExternal() {} }, getWin: () => win,
    broadcast: (ev, d) => { if (!win.isDestroyed()) win.webContents.send('ev', ev, d); }, testSources: { fake } });
  ipcMain.handle('api', (e, name, args) => { if (!api[name]) throw new Error('no api ' + name); return api[name](...args); });
  await api.mkSourceSet('fake');

  const errors = [];
  win.webContents.on('console-message', (...a) => { const m = a[0]?.message ?? a[2]; const level = a[0]?.level ?? a[1]; if (level === 'error' || level === 3) errors.push(m); });
  const js = (code) => win.webContents.executeJavaScript(`(async () => { ${code} })()`, true);
  const shot = async (name) => {
    await wait(400); const img = await win.webContents.capturePage(); fs.writeFileSync(path.join(shots, `${name}.png`), img.toPNG());
    const sz = img.getSize(); fs.writeFileSync(path.join(shots, `${name}-1000.png`), (sz.width > 1000 ? img.resize({ width: 1000 }) : img).toPNG());
  };
  const helpers = `const $ = (s) => document.querySelector('#view-markets .mkm-pane[data-p=buys] ' + s); const $$ = (s) => [...document.querySelectorAll('#view-markets .mkm-pane[data-p=buys] ' + s)];
    const w = (ms) => new Promise((r) => setTimeout(r, ms)); const click = async (s) => { const e = typeof s === 'string' ? $(s) : s; if (!e) throw new Error('no ' + s); e.click(); await w(250); };
    const set = (f, n, v) => { const e = f.elements[n]; if (!e) throw new Error('no field ' + n); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); };
    const settle = async () => { for (let i = 0; i < 60; i++) { await w(100); if (!document.querySelector('.mkm-msg').textContent) return; } };
    const big = () => ($('[data-k=big]') || {}).textContent;`;
  const run = (code) => js(`${helpers} ${code}`);
  const money = (v) => (v < 0 ? '-' : '+') + '$' + Math.abs(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const bigText = (v, pct) => money(v) + (pct < 0 ? '-' : '+') + Math.abs(pct).toFixed(2) + '%';

  try {
    await win.loadFile(path.join(tmp, 'page.html'));
    await wait(800);

    // ---- empty state ----
    const empty = await run(`return [!$('.mkb-empty').hidden, $('.mkb-empty').textContent.includes('Nothing here yet'), $('.mkb-views').hidden];`);
    assert.deepStrictEqual(empty, [true, true, true], 'friendly empty state, no view switch yet');
    assert.ok(await run(`return !!document.querySelector('.mkm-strip button[data-k=buys]') && document.querySelector('.mkm-strip button[data-k=buys]').textContent === 'MY BUYS'`), 'MY BUYS sub-tab is in the strip');
    await shot('1-empty');

    // ---- add the first purchase through the form: $1000 on a day 60 days back (suggestions used for the ticker) ----
    const d1 = (() => { let b = 60; while (!wk(dayStr(b))) b++; return dayStr(b); })(), d1sat = (() => { let b = 60; while (new Date(dayStr(b) + 'T00:00:00Z').getUTCDay() !== 6) b++; return dayStr(b); })();
    await run(`await click('.mkb-first'); const f = $('.mkb-form'); set(f, 'sym', 'fak'); await w(700); const s = $('.mkm-sug button'); if (!s) throw new Error('no suggestion'); s.click(); await w(100);
      set(f, 'date', '${d1}'); set(f, 'amount', '1000'); f.requestSubmit(); await w(500); await settle();`);
    let exp = (1000 / closeOn('FAKE', d1)) * lastClose('FAKE') - 1000, pct = exp / 10;
    let st = await run(`return { big: big(), rows: $$('.mkb-row').length, view: $('.mkb-label').textContent, form: !$('.mkb-formbox').hidden };`);
    assert.strictEqual(st.rows, 1); assert.strictEqual(st.form, false); assert.strictEqual(st.big, bigText(exp, pct), 'first purchase: the big number is exactly the hand-worked gain');
    await shot('2-first-purchase-all');

    // ---- more purchases: 5 shares with a typed price + fee (same company), a weekend one, and a EUR company ----
    await run(`await click('.mkb-add'); let f = $('.mkb-form'); set(f, 'sym', 'FAKE'); set(f, 'date', '${dayStr(30)}'); await click('.mkb-seg button[data-m=shares]'); f = $('.mkb-form');
      set(f, 'sym', 'FAKE'); set(f, 'amount', '5'); f.querySelector('details').open = true; set(f, 'price', '120'); set(f, 'fee', '1.5'); set(f, 'note', 'test <i>note</i>'); f.requestSubmit(); await w(500); await settle();`);
    // the date was typed before the switch: the switch must have kept it
    const lots = (await api.mkBuys()).lots; assert.strictEqual(lots.length, 2); assert.strictEqual(lots[1].date, dayStr(30), 'date kept when flipping $/shares'); assert.strictEqual(lots[1].note, 'test <i>note</i>');
    await run(`await click('.mkb-add'); let f = $('.mkb-form'); set(f, 'sym', 'FAKB'); set(f, 'date', '${dayStr(45)}'); set(f, 'amount', '2000'); f.requestSubmit(); await w(500); await settle();`);
    await run(`await click('.mkb-add'); let f = $('.mkb-form'); set(f, 'sym', 'FAKE'); set(f, 'date', '${d1sat}'); set(f, 'amount', '300'); f.requestSubmit(); await w(500); await settle();`);
    assert.strictEqual((await api.mkBuys()).lots.length, 4);
    assert.ok(await run(`return !!document.querySelector('.mkm-pane[data-p=buys] .mkb-row b.mkb-s') && !$('.mkb-row i')`), 'user text is shown as text, not markup');
    await shot('3-all-time-mixed-currency');
    const mixed = await run(`return { groups: $$('.mkb-group').length, cur: $$('.mkb-cur').map((e) => e.textContent), text: $('.mkb-hero').textContent };`);
    assert.strictEqual(mixed.groups, 2); assert.deepStrictEqual(mixed.cur.sort(), ['EUR', 'USD']); assert.ok(/never added together/.test(mixed.text) && /Dividends are not included/.test(mixed.text));

    // ---- THIS PURCHASE ----
    const l1 = lots[0];
    await run(`await click('.mkb-views [data-v=lot]'); await settle(); const s = $('[data-f=lotId]'); s.value = '${l1.id}'; s.dispatchEvent(new Event('change', { bubbles: true })); await w(400); await settle();`);
    st = await run(`return { big: big(), label: $('.mkb-label').textContent, work: $('.mkb-work').textContent, rows: $$('.mkb-row').length };`);
    assert.strictEqual(st.big, bigText(exp, pct)); assert.strictEqual(st.rows, 1); assert.ok(/You paid\$1,000\.00/.test(st.work) && /Price then → price now/.test(st.work), st.work);
    const shares1 = 1000 / closeOn('FAKE', d1); assert.ok(st.work.includes(shares1.toLocaleString(undefined, { maximumFractionDigits: 6 })), 'shares held shown: ' + st.work);
    await shot('4-this-purchase');

    // ---- COMPANY ----
    await run(`await click('.mkb-views [data-v=company]'); await settle(); const s = $('[data-f=sym]'); s.value = 'FAKE'; s.dispatchEvent(new Event('change', { bubbles: true })); await w(400); await settle();`);
    st = await run(`return { rows: $$('.mkb-row').length, big: big(), work: $('.mkb-work').textContent };`);
    assert.strictEqual(st.rows, 3, 'company view lists all three FAKE purchases'); assert.ok(/Price then/.test(st.work));
    await shot('5-company');

    // ---- DAY: both meanings ----
    await run(`await click('.mkb-views [data-v=day]'); const i = $('[data-f=day]'); i.value = '${d1}'; i.dispatchEvent(new Event('change', { bubbles: true })); await w(400); await settle();`);
    st = await run(`return { big: big(), label: $('.mkb-label').textContent, modes: $$('.mkb-modes label').map((l) => l.textContent.trim()), rows: $$('.mkb-row').length };`);
    assert.deepStrictEqual(st.modes, ['What I bought that day has made since', 'What everything I held made on that day']);
    assert.ok(/has made since/.test(st.label)); assert.strictEqual(st.big, bigText(exp, pct), 'DAY since = the purchase made that day'); assert.strictEqual(st.rows, 1);
    await shot('6-day-since');
    // everything I held on day 20 back (a trading day): FAKE lots 1 and 2... compare with hand-worked move
    let dm = (() => { let b = 20; while (!wk(dayStr(b)) || !wk(dayStr(b + 1))) b++; return dayStr(b); })();
    const prev = (() => { const r = RAWS.FAKE, i = r.d.indexOf(dm); return r.c[i - 1]; })(), cl = closeOn('FAKE', dm), prevB = (() => { const r = RAWS.FAKB, i = r.d.indexOf(dm); return r.c[i - 1]; })(), clB = closeOn('FAKB', dm);
    await run(`const i = $('[data-f=day]'); i.value = '${dm}'; i.dispatchEvent(new Event('change', { bubbles: true })); await w(300); await click('[data-f=mode][value=moved]'); await w(300); await settle();`);
    const sh = (l) => (l.dollars != null && l.price == null ? l.dollars / closeOn(l.sym, l.date) : (l.shares * (l.date < SPLIT_DAY && l.sym === 'FAKE' ? 2 : 1)));
    const all = (await api.mkBuys()).lots;
    const expF = all.filter((l) => l.sym === 'FAKE' && l.date < dm).reduce((a, l) => a + sh(l), 0) * (cl - prev), expB = all.filter((l) => l.sym === 'FAKB' && l.date < dm).reduce((a, l) => a + sh(l), 0) * (clB - prevB);
    st = await run(`return { texts: $$('.mkb-big').map((e) => e.textContent), label: $('.mkb-label').textContent, cur: $$('.mkb-cur').map((e) => e.textContent) };`);
    assert.ok(/made on/.test(st.label), st.label);
    assert.strictEqual(st.texts.length, 2, 'one big number per currency');
    assert.ok(st.texts.some((t) => t.startsWith(money(expF))), 'DAY moved: USD number matches ' + money(expF) + ', got ' + st.texts.join(' | '));
    const eurWant = (expB < 0 ? '-' : '+') + Math.abs(expB).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' EUR';
    assert.ok(st.texts.some((t) => t.startsWith(eurWant)), 'DAY moved: EUR number matches ' + eurWant + ', got ' + st.texts.join(' | '));
    await shot('7-day-moved');
    // a closed day (a Saturday) says so
    const satDay = (() => { let b = 10; while (new Date(dayStr(b) + 'T00:00:00Z').getUTCDay() !== 6) b++; return dayStr(b); })();
    await run(`const i = $('[data-f=day]'); i.value = '${satDay}'; i.dispatchEvent(new Event('change', { bubbles: true })); await w(400); await settle();`);
    assert.ok(/market was closed/.test(await run(`return $('.mkb-hero').textContent`)), 'closed day is explained');

    // ---- DATE RANGE ----
    await run(`await click('.mkb-views [data-v=range]'); await w(200); for (const [n, v] of [['from', '${dayStr(50)}'], ['to', '${dayStr(20)}']]) { const i = $('[data-f=' + n + ']'); i.value = v; i.dispatchEvent(new Event('change', { bubbles: true })); await w(300); } await settle();`);
    st = await run(`return { rows: $$('.mkb-row').length, texts: $$('.mkb-big').map((e) => e.textContent) };`);
    assert.strictEqual(st.rows, 2, 'range 50..20 days back holds the day-45 EUR and the day-30 FAKE purchases'); assert.strictEqual(st.texts.length, 2);
    await shot('8-date-range');

    // ---- edit ----
    await run(`await click('.mkb-views [data-v=lot]'); const s = $('[data-f=lotId]'); s.value = '${l1.id}'; s.dispatchEvent(new Event('change', { bubbles: true })); await w(400); await settle();
      await click('[data-act=edit]'); const f = $('.mkb-form'); if (f.elements.amount.value !== '1000') throw new Error('edit form not filled: ' + f.elements.amount.value); set(f, 'amount', '2000'); f.requestSubmit(); await w(500); await settle();`);
    exp = (2000 / closeOn('FAKE', d1)) * lastClose('FAKE') - 2000; pct = exp / 20;
    assert.strictEqual(await run(`return big()`), bigText(exp, pct), 'edit changes the number'); assert.strictEqual((await api.mkBuys()).lots.length, 4, 'edit did not add a row');

    // ---- sell (too many refused, then a fair one) ----
    const sold = Math.floor((2000 / closeOn('FAKE', d1)) / 2), sellDay = dayStr(10);
    const wrong = await run(`await click('[data-act=sell]'); const f = $('.mkb-sellform'); set(f, 'date', '${sellDay}'); set(f, 'shares', '999999'); f.requestSubmit(); await w(500); return f.querySelector('.mkb-err').textContent;`);
    assert.ok(/cannot sell more/.test(wrong), 'selling more than held is refused on screen: ' + wrong);
    const wrong2 = await run(`const f = $('.mkb-sellform'); set(f, 'date', '${dayStr(70)}'); set(f, 'shares', '1'); f.requestSubmit(); await w(500); return f.querySelector('.mkb-err').textContent;`);
    assert.ok(wrong2, 'a sale before the purchase is refused: ' + wrong2);
    await run(`const f = $('.mkb-sellform'); set(f, 'date', '${sellDay}'); set(f, 'shares', '${sold}'); set(f, 'price', '150'); f.requestSubmit(); await w(500); await settle();`);
    const shares0 = 2000 / closeOn('FAKE', d1), proceeds = sold * 150; exp = (shares0 - sold) * lastClose('FAKE') + proceeds - 2000; pct = exp / 20;
    st = await run(`return { big: big(), sells: $$('.mkb-sell').length, work: $('.mkb-work').textContent };`);
    assert.strictEqual(st.big, bigText(exp, pct), 'sale changes the number exactly'); assert.strictEqual(st.sells, 1); assert.ok(/Money from sales/.test(st.work));
    await shot('9-after-sale');

    // ---- delete (two presses) ----
    const before = (await api.mkBuys()).lots.length;
    await run(`await click('.mkb-views [data-v=all]'); await settle(); await click('[data-act=del]'); `);
    assert.strictEqual((await api.mkBuys()).lots.length, before, 'one press does not delete');
    assert.ok(/PRESS AGAIN/.test(await run(`return document.body.textContent`)));
    await run(`await click('[data-act=del]'); await settle();`);
    assert.strictEqual((await api.mkBuys()).lots.length, before - 1, 'second press deletes');

    // ---- narrow window ----
    win.setContentSize(400, 900); await wait(500);
    await run(`await click('.mkb-views [data-v=all]'); await settle(); await click('.mkb-add'); `);
    await shot('10-narrow-form');
    const wide = await run(`const b = document.querySelector('#view-markets'); return [b.scrollWidth, b.clientWidth];`);
    assert.ok(wide[0] <= wide[1] + 2, 'no sideways scrolling at 400 px: ' + wide.join('/'));
    await run(`await click('[data-act=formCancel]'); document.querySelector('#view-markets').scrollTop = 0;`);
    await shot('11-narrow-all');

    // ---- file is on disk and holds what the page shows ----
    const onDisk = JSON.parse(fs.readFileSync(path.join(ud, 'markets-buys.json'), 'utf8')); assert.strictEqual(onDisk.lots.length, before - 1);
    assert.deepStrictEqual(errors, [], 'no console errors: ' + errors.join(' | '));
    console.log('markets MY BUYS ui test: ok');
    console.log('screenshots:', shots);
    app.exit(0);
  } catch (e) {
    console.error('FAILED:', e && e.stack || e); if (errors.length) console.error('console errors:', errors);
    try { await shot('failed'); } catch {}
    app.exit(1);
  }
});
