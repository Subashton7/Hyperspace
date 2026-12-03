// The phone BUDGET page on its own, in a HIDDEN 375x812 window: never on screen, no network, no laptop app.
// A pretend laptop answers phoneBudget / phoneBudgetOp with this folder's core.js, so it checks the real phone page
// against the real money math.   QUIET=1 npx electron modules/budget/phone-test.js
const assert = require('assert'), path = require('path'), fs = require('fs'), os = require('os');
const { app, BrowserWindow, ipcMain } = require('electron');
const B = require('./core.js');

const shots = process.env.HS_BUDGET_SHOTS || path.join(os.tmpdir(), 'hs-budget-shots');
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'hs-budget-phone-')));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
setTimeout(() => { console.error('phone test took too long'); app.exit(1); }, 60000);

const today = B.dayOf(), plus = (n) => B.addDays(today, n);
let data = [
  { op: 'permonth.set', amount: 2000 }, { op: 'cat.add', id: 'gear', name: 'Gear' },
  { op: 'area.add', id: 'studio', name: 'Studio build', plan: 2500 }, { op: 'area.add', id: 'car', name: 'Car', plan: 800 },
  { op: 'item.add', item: { id: 'mon', cat: 'gear', name: 'Monitors', price: 400, kind: 'once', year: null, side: 'want', area: 'studio' } },
  { op: 'spend.add', spend: { id: 'oil', date: today, amount: 900, kind: 'Parts', area: 'car' } },
  { op: 'item.add', item: { id: 'gig', name: 'Gig tickets', price: 150, kind: 'once', month: plus(2).slice(0, 7), side: 'want', tags: { want: plus(2) } } },
  { op: 'item.add', item: { id: 'tyre', name: 'Tyres', price: 250, kind: 'once', month: plus(3).slice(0, 7), side: 'budget', tags: { by: plus(3) } } },
].reduce(B.apply, B.empty());
if (process.env.HS_BUDGET_FILE) data = B.clean(JSON.parse(fs.readFileSync(process.env.HS_BUDGET_FILE, 'utf8')));
const realLook = !!process.env.HS_BUDGET_FILE;
ipcMain.handle('call', (e, name, arg) => {
  if (name === 'phoneBudget') return { ...B.phoneSnapshot(data, today), app: '9.9.9' };
  if (name === 'phoneBudgetOp') { data = B.apply(data, B.phoneOp(arg, today, data.kinds)); return { ...B.phoneSnapshot(data, today), app: '9.9.9' }; }
  throw new Error('no such call');
});

const page = `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="phone.css"><link rel="stylesheet" href="phone-budget.css"></head>
<body><main></main><div id="toast"></div><script>
  window.PhoneUI = { addTab() { window.tabAdded = true; }, toast(m) { document.getElementById('toast').textContent = m; }, up: () => true };
  window.hs = { call: (n, a) => window.bridge.call(n, a), on() {}, plain: false };
</script><script src="phone-budget.js"></script></body></html>`;

app.whenReady().then(async () => {
  fs.mkdirSync(shots, { recursive: true });
  const tmp = path.join(path.dirname(require.resolve('../../renderer/phone-budget.js')), `budget-phone-test-${process.pid}.html`);
  const preload = path.join(app.getPath('userData'), 'preload.js');
  fs.writeFileSync(preload, "const { contextBridge, ipcRenderer } = require('electron'); contextBridge.exposeInMainWorld('bridge', { call: (n, a) => ipcRenderer.invoke('call', n, a) });");
  fs.writeFileSync(tmp, page);
  const win = new BrowserWindow({ show: false, width: 375, height: 812, useContentSize: true, webPreferences: { preload, sandbox: false, backgroundThrottling: false } });
  win.webContents.setAudioMuted(true);
  const errors = [];
  win.webContents.on('console-message', (...a) => { const m = a[0]?.message ?? a[2]; const level = a[0]?.level ?? a[1]; if (level === 'error' || level === 3) errors.push(m); });
  const js = (code) => win.webContents.executeJavaScript(`(async () => { ${code} })()`, true);
  const tap = async (sel) => {
    const r = await js(`const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; e.scrollIntoView({ block: 'center' }); const b = e.getBoundingClientRect(); return [Math.round(b.left + b.width / 2), Math.round(b.top + b.height / 2)];`);
    if (!r) throw new Error(`nothing to tap: ${sel}`);
    await wait(150);
    for (const type of ['mouseDown', 'mouseUp']) win.webContents.sendInputEvent({ type, x: r[0], y: r[1], button: 'left', clickCount: 1 });
    await wait(350);
  };
  const shot = async (name) => { win.webContents.invalidate(); await wait(1500); fs.writeFileSync(path.join(shots, `${name}.png`), (await win.webContents.capturePage()).toPNG()); };
  try {
    await win.loadFile(tmp);
    await wait(800);
    await js(`document.querySelector('[data-page=budget]').classList.add('on'); dispatchEvent(new CustomEvent('hs-tab', { detail: 'budget' }));`);
    await wait(800);
    if (realLook) {
      await shot('real-1-top');
      await tap('#bg-hero .bg-mid'); await shot('real-2-tap-middle');
      await tap('.bg-mini[data-k=plan] [data-act=close]');
      await js(`document.querySelector('#bg-p-wish').scrollIntoView();`);
      await shot('real-3-wish');
      await js(`document.querySelector('#bg-wcats .bg-cat:nth-child(3)').scrollIntoView();`); await shot('real-4-wish-more');
      await js(`document.querySelector('#bg-wcats .bg-addcat').scrollIntoView({ block: 'end' });`); await shot('real-5-wish-end');
      await js(`document.querySelector('#bg-p-year').scrollIntoView();`); await shot('real-6-year');
      assert.deepStrictEqual(errors, [], 'no console errors');
      console.log(`real-budget pictures in ${shots}`);
      fs.rmSync(tmp, { force: true });
      return app.exit(0);
    }
    const shown = await js(`return [!document.querySelector('#bg-areas-sec').classList.contains('hidden'), document.querySelectorAll('#bg-areas .bg-area').length, !!document.querySelector('#bg-areas .bg-area.over'),
      [...document.querySelectorAll('#bg-area option')].map((o) => o.value).join(','), !document.querySelector('#bg-area').classList.contains('hidden')];`);
    const parts = await js(`return [[...document.querySelectorAll('.bg-part .bg-ph')].map((h) => h.textContent.replace(/[^A-Z ]/g, '').trim().split(' ').slice(0, 2).join(' ')), document.querySelector('#bg-ver').textContent, getComputedStyle(document.querySelector('.p-spent')).borderTopStyle, !!document.querySelector('#bg-p-spent #bg-form'), !!document.querySelector('#bg-p-wish #bg-areas'), !!document.querySelector('#bg-p-month #bg-strip')];`);
    assert.deepStrictEqual(parts, [['MONTHLY BUDGET', 'SPENTI', 'WISH LIST', 'THE YEAR'], 'v9.9.9', 'solid', true, true, true], 'four boxed parts with headers, and the version shows');
    await shot('phone-0-top');
    assert.deepStrictEqual(shown, [true, 2, true, ',studio,car', true], 'the phone shows the areas (one over its plan) and offers them for a spend');
    await js(`document.querySelector('#bg-areas-sec').scrollIntoView();`);
    await shot('phone-1-areas');
    await js(`document.querySelector('#bg-amount').value = '38'; document.querySelector('#bg-memo').value = 'XLR cables'; document.querySelector('#bg-area').value = 'studio';
      document.querySelector('#bg-form').requestSubmit();`);
    await wait(1200);
    const after = await js(`return [document.querySelector('#bg-areas .bg-area span').textContent, document.querySelector('#bg-area').value, document.querySelector('#bg-recent').textContent.includes('→ Studio build'), document.documentElement.scrollWidth <= innerWidth + 1];`);
    const sent = data.spend.find((s) => s.note === 'XLR cables');
    assert.ok(sent && sent.area === 'studio' && sent.amount === 38, 'the spend reaches the laptop tagged with the area');
    assert.ok(after[0].startsWith('$38 of $2,500'), `the area bar follows (${after[0]})`);
    assert.deepStrictEqual(after.slice(1), ['', true, true], 'the picker clears, the recent list names the area, no sideways scroll');
    await js(`document.querySelector('#bg-form').scrollIntoView();`);
    await shot('phone-2-form');
    // NEXT 14 DAYS: coloured by what is due. Nothing or up to $100 green, over $100 yellow, over $200 red
    const lv = await js(`return [0, 2, 3].map((n) => document.querySelectorAll('#bg-strip .bg-day')[n].className.split(' ').find((c) => c.startsWith('lvl-'))?.slice(4));`);
    assert.deepStrictEqual(lv, ['g', 'y', 'r'], 'days are green / yellow / red by how much is due');
    const fg = await js(`const d = document.querySelectorAll('#bg-strip .bg-day'); return [getComputedStyle(d[0]).backgroundColor, getComputedStyle(d[2].querySelector('b')).color];`);
    assert.deepStrictEqual(fg, ['rgb(0, 230, 118)', 'rgb(42, 32, 0)'], 'solid green box; dark text on yellow');
    await js(`document.querySelector('#bg-strip').scrollIntoView({ block: 'center' });`);
    await shot('phone-3-days');
    // + next to "nothing due": add something to that day
    const free = plus(5);
    await js(`document.querySelector('#bg-strip [data-id="${free}"]').click();`); await wait(200);
    assert.ok((await js(`return document.querySelector('#bg-dayinfo').textContent;`)).includes('nothing due'), 'a free day says nothing due');
    await js(`document.querySelector('#bg-dayinfo [data-act=addday]').click();`); await wait(200);
    await js(`document.querySelector('#bg-dname').value = 'Record store'; document.querySelector('#bg-dprice').value = '120';`);
    await js(`document.querySelector('#bg-strip').scrollIntoView({ block: 'center' });`);
    await shot('phone-4-plus');
    await js(`document.querySelector('#bg-dayform').requestSubmit();`); await wait(1200);
    const added = data.items.find((i) => i.name === 'Record store');
    assert.ok(added && added.price === 120 && added.tags.want === free && added.month === free.slice(0, 7), 'the + adds a planned thing on that day, on the laptop');
    assert.ok(/lvl-y/.test(await js(`return document.querySelector('#bg-strip [data-id="${free}"]').className;`)), 'that day turns yellow ($120)');
    assert.ok((await js(`return document.querySelector('#bg-dayinfo').textContent;`)).includes('Record store'), 'the day now lists it');
    await shot('phone-5-after');
    // tap the big number in the middle (a real tap): change how much can be spent a month
    await js(`window.scrollTo(0, 0);`);
    await tap('#bg-hero .bg-mid');
    const form = await js(`const f = document.querySelector('.bg-mini[data-k=plan][data-id=month]'); return f ? [f.querySelector('label').textContent, f.elements.amount.value, document.activeElement === f.elements.amount] : null;`);
    assert.deepStrictEqual(form, ['HOW MUCH I CAN SPEND A MONTH', '2000', true], 'tapping the middle opens the amount, filled in, with the cursor in it');
    // the laptop answering while the box is open must not wipe it or take the cursor away
    await js(`document.querySelector('.bg-mini[data-k=plan] input').value = '2,6';`);
    await js(`dispatchEvent(new CustomEvent('hs-tab', { detail: 'budget' }));`); await wait(900);
    assert.deepStrictEqual(await js(`const i = document.querySelector('.bg-mini[data-k=plan] input'); return [!!i, i && i.value, document.activeElement === i];`), [true, '2,6', true], 'typing survives the laptop answering');
    await shot('phone-6-plan');
    await js(`const f = document.querySelector('.bg-mini[data-k=plan]'); f.elements.amount.value = '2,600'; f.requestSubmit();`); await wait(1200);
    assert.strictEqual(data.perMonth, 2600, 'the new monthly amount reaches the laptop');
    assert.ok(!(await js(`return !!document.querySelector('.bg-mini[data-k=plan]');`)), 'the form closes after SAVE');
    assert.ok((await js(`return document.querySelector('#bg-hero small').textContent;`)).startsWith('of $2,600'), 'the middle shows the new amount');
    await shot('phone-7-plan-saved');

    // MONTHLY CATEGORIES: add one with a cap, then a bill in it
    await tap('[data-act=edit][data-k=addcat][data-id=month]');
    await js(`const f = document.querySelector('.bg-mini[data-k=addcat][data-id=month]'); f.elements.name.value = 'Food'; f.elements.cap.value = '400'; f.requestSubmit();`); await wait(1200);
    const food = data.cats.find((c) => c.name === 'Food');
    assert.ok(food && food.per === 'month' && B.capFor(food, Number(today.slice(0, 4))) === 400, 'a monthly category with its cap reaches the laptop');
    await tap(`[data-act=edit][data-k=addbill][data-id="${food.id}"]`);
    await js(`const f = document.querySelector('.bg-mini[data-k=addbill]'); f.elements.name.value = 'Groceries run'; f.elements.price.value = '120'; f.requestSubmit();`); await wait(1200);
    assert.ok(data.items.some((i) => i.name === 'Groceries run' && i.kind === 'monthly' && i.cat === food.id), 'a monthly bill in that category');
    assert.ok((await js(`return document.querySelector('#bg-mcats').textContent;`)).includes('Groceries run'), 'the phone lists it under the category');
    await js(`document.querySelector('#bg-mcats').scrollIntoView();`); await shot('phone-8-monthly-cats');

    // WISH LIST: the total (tap to change), the categories like the notes block, + ITEM, tick bought, + SUB, + CATEGORY
    await tap('.bg-wtotal');
    await js(`const f = document.querySelector('.bg-mini[data-k=plan][data-id=year]'); f.elements.amount.value = '5000'; f.requestSubmit();`); await wait(1200);
    assert.strictEqual(B.totalFor(data, Number(today.slice(0, 4))), 5000, 'the wish list total reaches the laptop');
    assert.ok((await js(`return document.querySelector('#bg-wcats').textContent;`)).includes('Gear'), 'the wish list shows the categories');
    await tap('[data-act=edit][data-k=additem][data-id=gear]');
    await js(`const f = document.querySelector('.bg-mini[data-k=additem]'); f.elements.name.value = 'Desk lamp'; f.elements.price.value = '45'; f.requestSubmit();`); await wait(1200);
    const lamp = data.items.find((i) => i.name === 'Desk lamp');
    assert.ok(lamp && lamp.cat === 'gear' && lamp.side === 'want', 'an item added in a wish list category');
    await tap(`[data-act=wbuy][data-id="${lamp.id}"]`); await wait(900);
    assert.ok(data.items.find((i) => i.id === lamp.id).bought, 'ticking it marks it bought on the laptop');
    await tap('[data-act=edit][data-k=addsub][data-id=gear]');
    await js(`const f = document.querySelector('.bg-mini[data-k=addsub]'); f.elements.name.value = 'Lights'; f.elements.cap.value = '200'; f.requestSubmit();`); await wait(1200);
    assert.ok(data.cats.some((c) => c.name === 'Lights' && c.parent === 'gear' && c.per === 'year'), 'a sub-category inside it');
    await tap('[data-act=edit][data-k=addcat][data-id=wish]');
    await js(`const f = document.querySelector('.bg-mini[data-k=addcat][data-id=wish]'); f.elements.name.value = 'Trip'; f.elements.cap.value = '1500'; f.requestSubmit();`); await wait(1200);
    assert.ok(data.cats.some((c) => c.name === 'Trip' && !c.parent && c.per === 'year'), 'a new wish list category');
    await tap('[data-act=edit][data-k=cap][data-id=gear]');
    await js(`const f = document.querySelector('.bg-mini[data-k=cap][data-id=gear]'); f.elements.cap.value = '900'; f.requestSubmit();`); await wait(1200);
    assert.strictEqual(B.capFor(B.catById(data, 'gear'), Number(today.slice(0, 4))), 900, 'a category cap can be changed');
    const wl = await js(`return [...document.querySelectorAll('#bg-wcats .bg-cat .bg-ch b')].map((b) => b.textContent);`);
    assert.deepStrictEqual(wl, ['Gear', 'Lights', 'Trip'], 'tree order: sub-category under its parent');
    await js(`document.querySelector('#bg-p-wish').scrollIntoView();`); await shot('phone-9-wish');
    // THE YEAR: both together
    const yr = await js(`return [...document.querySelectorAll('#bg-year .bg-yb b')].map((b) => b.textContent).concat(document.querySelectorAll('#bg-year .bg-mrow').length);`);
    assert.deepStrictEqual(yr, ['$31,200', '$5,000', '$36,200', 12], 'monthly x 12, wish list total, together, 12 months');
    await js(`document.querySelector('#bg-p-year').scrollIntoView();`); await shot('phone-10-year');
    assert.ok(await js(`return document.documentElement.scrollWidth <= innerWidth + 1;`), 'no sideways scroll');
    // a budget with no areas: nothing extra shows
    data = B.apply(data, { op: 'area.del', id: 'studio' }); data = B.apply(data, { op: 'area.del', id: 'car' });
    await js(`dispatchEvent(new CustomEvent('hs-tab', { detail: 'budget' }));`); await wait(800);
    assert.deepStrictEqual(await js(`return [document.querySelector('#bg-areas-sec').classList.contains('hidden'), document.querySelector('#bg-area').classList.contains('hidden')];`), [true, true], 'no areas: no area section and no picker');
    assert.deepStrictEqual(errors, [], 'no console errors');
    console.log(`phone checks passed; screenshots in ${shots}`);
    fs.rmSync(tmp, { force: true });
    app.exit(0);
  } catch (e) {
    console.error(e.message, errors);
    try { await shot('phone-fail'); } catch {}
    fs.rmSync(tmp, { force: true });
    app.exit(1);
  }
});
