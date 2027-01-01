// The real BUDGET page (demo.html: made-up sample data) in a HIDDEN window: it is never shown on screen.
// Run through test.js with Electron. Screenshots go to HS_BUDGET_SHOTS (default: the temp folder).
const assert = require('assert'), path = require('path'), fs = require('fs'), os = require('os');
const { app, BrowserWindow } = require('electron');

const shots = process.env.HS_BUDGET_SHOTS || path.join(os.tmpdir(), 'hs-budget-shots');
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'hs-budget-ud-')));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
setTimeout(() => { console.error('ui test took too long'); app.exit(1); }, 90000);

app.whenReady().then(async () => {
  fs.mkdirSync(shots, { recursive: true });
  const win = new BrowserWindow({ show: false, width: 1360, height: 900, useContentSize: true, webPreferences: { backgroundThrottling: false } });
  win.webContents.setAudioMuted(true);
  const errors = [];
  win.webContents.on('console-message', (...a) => { const m = a[0]?.message ?? a[2]; const level = a[0]?.level ?? a[1]; if (level === 'error' || level === 3) errors.push(m); });
  const js = (code) => win.webContents.executeJavaScript(`(async () => { ${code} })()`, true);
  const shot = async (name) => { await wait(350); const img = await win.webContents.capturePage(); fs.writeFileSync(path.join(shots, `${name}.png`), (img.getSize().width > 1000 ? img.resize({ width: 1000 }) : img).toPNG()); };
  try {
    await win.loadFile(path.join(__dirname, 'demo.html'));
    await js(`await window.hsMoney.ready`);
    const helpers = `const $ = (s) => document.querySelector('#view-budget ' + s); const w = (ms) => new Promise((r) => setTimeout(r, ms));
      const click = async (s) => { const e = $(s); if (!e) throw new Error('no ' + s); e.click(); await w(60); };
      const type = async (s, v) => { const e = $(s); if (!e) throw new Error('no ' + s); if (e.type === 'checkbox') e.checked = v; else e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); await w(80); };
      const d = () => window.hsMoney.data(); const B = window.hsBudgetCore; const Y = Number(B.dayOf().slice(0, 4));`;
    const run = (code) => js(`${helpers} ${code}`);

    await shot('1-this-month');
    // three parts across the top; MONTHLY BUDGET has its own pages
    const parts = await run(`return [[...document.querySelectorAll('#view-budget .bz-part')].map((t) => t.firstChild.textContent.trim()), [...document.querySelectorAll('#view-budget .bz-subbar .bz-tab')].map((t) => t.dataset.id)];`);
    assert.deepStrictEqual(parts, [['MONTHLY BUDGET', 'SPENT', 'WISH LIST', 'THE YEAR'], ['month', 'plan', 'bills', 'views']], 'four parts, and the plan pages inside MONTHLY BUDGET');
    // the monthly amount and the wish list total are kept apart, each in its own part's header
    const heads = await run(`const m = !!$('[data-k=permonth-head]'); await click('.bz-part:nth-child(3)'); await w(80);
      return [m, $('.bz-subbar .bz-tab.on')?.dataset.id, !!$('.bz-head [data-act=total]'), !$('.bz-head [data-k=permonth-head]')];`);
    assert.deepStrictEqual(heads, [true, 'wishcats', true, true], 'MONTHLY BUDGET heads with the monthly amount; WISH LIST opens on its categories with its own total');
    await run(`await click('[data-act=tab][data-id=spent]');`);
    const spent = await run(`const before = d().spend.length; $('[name=amount]').value = '7.25'; $('[data-form=spend]').requestSubmit(); await w(150); return [d().spend.length - before, d().spend.at(-1).amount];`);
    assert.deepStrictEqual(spent, [1, 7.25], 'quick spend is logged');

    await run(`await click('.bz-part:nth-child(3)'); await click('[data-act=tab][data-id=wishcats]');`);
    const added = await run(`$('[name=name]').value = 'Test <b>thing</b>'; $('[name=price]').value = '$1,000'; $('[name=cat]').value = 'studio'; $('[data-form=item]').requestSubmit(); await w(150);
      const i = d().items.at(-1); return [i.price, i.cat, !!$('.bz-item input[value="Test <b>thing</b>"]'), !!$('.bz-item b b')];`);
    assert.deepStrictEqual(added, [1000, 'studio', true, false], 'add form works and text stays text');
    const cap = await run(`await type('[data-act=cap][data-id=studio]', '500'); await w(100); return [B.capFor(B.catById(d(), 'studio'), Y), !!$('.bz-cat.over[data-id=studio]')];`);
    assert.deepStrictEqual(cap, [500, true], 'cap can be changed and the overage shows');
    const arch = await run(`const total = () => B.yearSummary(d(), Y).planned; const before = total();
      await click('.bz-item [data-act=archive][data-id=rent]'); await w(100); const without = total(); const el = $('.bz-item[data-id=rent]'); const struck = el && getComputedStyle(el.querySelector('.bz-name')).textDecorationLine;
      await type('[data-act=showarch]', false); await w(100); const hidden = !$('.bz-item[data-id=rent]'); await type('[data-act=showarch]', true); await w(100);
      return [before - without > 11000, struck, hidden];`);
    assert.deepStrictEqual(arch, [true, 'line-through', true], 'archive stops counting, stays struck through, and the switch hides it');
    await shot('2-plan-archived');
    const undone = await run(`await type('[data-act=showarch]', false); await click('[data-act=undo]'); await w(100); return d().items.find((i) => i.id === 'rent').archived;`);
    assert.strictEqual(undone, false, 'undo works');
    const fold = await run(`await click('[data-act=fold][data-id=home]'); await w(80); return [B.catById(d(), 'home').collapsed, !$('.bz-item[data-id=rent]')];`);
    assert.deepStrictEqual(fold, [true, true], 'categories fold away');
    const order = await run(`const dt = new DataTransfer(); const grip = $('.bz-cat[data-id=trip] > .bz-row .bz-grip'); const row = $('.bz-cat[data-id=home] > .bz-row'); const y = row.getBoundingClientRect().top + 2;
      grip.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
      for (const t of ['dragover', 'drop']) row.dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: dt, clientY: y }));
      await w(150); return B.kidsOf(d(), null).map((c) => c.id).slice(0, 2);`);
    assert.deepStrictEqual(order, ['trip', 'home'], 'drag to reorder is saved');
    await run(`await click('[data-act=fold][data-id=home]'); await click('.bz-item [data-act=open][data-id=dog]'); await w(80);`);
    await shot('3-plan');

    // ---- NOTE on every item row: real clicks and keys, a multi-line note, links safe, nothing typed is lost ----
    const realClick = async (sel) => {
      const [x, y] = await run(`const e = $('${sel}'); if (!e) throw new Error('no ${sel}'); e.scrollIntoView({ block: 'center' }); await w(40); const b = e.getBoundingClientRect(); return [Math.round(b.x + b.width / 2), Math.round(b.y + b.height / 2)];`);
      win.webContents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
      win.webContents.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
      await wait(120);
    };
    const key = async (k) => { win.webContents.sendInputEvent({ type: 'keyDown', keyCode: k }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: k }); await wait(80); };
    const noteFor = (id) => run(`return d().items.find((i) => i.id === '${id}').note;`);
    const first = await run(`await click('.bz-part:nth-child(1)'); await click('[data-act=tab][data-id=plan]'); await w(80); return $('.bz-item[data-id] .bz-name').closest('.bz-item').dataset.id;`);
    await run(`await click('.bz-part:nth-child(1)'); await click('[data-act=tab][data-id=plan]'); for (let c = B.catById(d(), d().items.find((i) => i.id === '${first}').cat); c; c = B.catById(d(), c.parent)) if (c.collapsed) await window.hsMoney.change({ op: 'cat.set', id: c.id, collapsed: false }); await w(80);`);
    const rows = await run(`const rs = [...document.querySelectorAll('#view-budget .bz-item[data-id]')].filter((r) => r.querySelector('.bz-name')); return [rs.length, rs.filter((r) => r.querySelector('.bz-row [data-act=note]')).length];`);
    assert.ok(rows[0] > 0 && rows[0] === rows[1], 'every item row has a NOTE button (' + rows + ')');
    await realClick(`.bz-item[data-id="${first}"] .bz-row [data-act=note]`);
    assert.strictEqual(await run(`return document.activeElement?.dataset?.k === 'nota-${first}';`), true, 'the note box opens in place with the cursor in it');
    win.webContents.focus();
    win.webContents.insertText('first line https://example.com/a?b=1&c=2.');
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return' }); win.webContents.sendInputEvent({ type: 'char', keyCode: String.fromCharCode(13) }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Return' }); await wait(80);
    win.webContents.insertText('second <b>line</b>');
    await wait(120);
    // a redraw while typing (another change) must not lose or move anything
    await run(`await window.hsMoney.change({ op: 'permonth.set', amount: '1234' }); await w(60);`);
    const mid = await run(`const t = document.activeElement; return [t && t.matches('textarea') ? t.value : null, t?.selectionStart === t?.value.length];`);
    assert.deepStrictEqual(mid, ['first line https://example.com/a?b=1&c=2.\nsecond <b>line</b>', true], 'typed text and the cursor survive a redraw');
    await wait(900);
    assert.strictEqual(await noteFor(first), 'first line https://example.com/a?b=1&c=2.\nsecond <b>line</b>', 'saved as typed, with the line break');
    await shot('4-note-open');
    await key('Escape');
    const closed = await run(`const t = $('.bz-item[data-id="${first}"] .bz-notetext'); return [!!t, !!$('textarea[data-act=notearea]'), t && t.textContent, [...(t?.querySelectorAll('a') || [])].map((a) => [a.getAttribute('href'), a.rel, a.target]), !!t?.querySelector('b'), getComputedStyle(t).whiteSpace];`);
    assert.deepStrictEqual(closed, [true, false, 'first line https://example.com/a?b=1&c=2.\nsecond <b>line</b>', [['https://example.com/a?b=1&c=2', 'noopener noreferrer', '_blank']], false, 'pre-wrap'], 'Esc closes; the note shows with the line break, a safe link, and the tag text stays text');
    await shot('4-note-shown');
    // nasty text: never becomes markup or a script link; only http(s) is a link
    await run(`await window.hsMoney.change({ op: 'item.set', id: '${first}', patch: { note: '<img src=x onerror=alert(1)> javascript:alert(1) [a](javascript:alert(2)) ftp://x.com http://ok.org/p), "q"' } }); await w(80);`);
    const nasty = await run(`const t = $('.bz-item[data-id="${first}"] .bz-notetext'); return [!!t.querySelector('img'), [...t.querySelectorAll('a')].map((a) => a.getAttribute('href'))];`);
    assert.deepStrictEqual(nasty, [false, ['http://ok.org/p']], 'markup stays text, javascript: and ftp: are not links');
    // clicking the note text (not a link) opens the box; an emptied note is saved empty
    await run(`await window.hsMoney.change({ op: 'item.set', id: '${first}', patch: { note: 'plain words here' } }); await w(60);`);
    await realClick(`.bz-item[data-id="${first}"] .bz-notetext`);
    assert.strictEqual(await run(`return !!$('textarea[data-act=notearea]');`), true, 'click on the note text edits it');
    await run(`const t = $('textarea[data-act=notearea]'); t.value = ''; t.dispatchEvent(new Event('input', { bubbles: true }));`);
    await key('Escape'); await wait(300);
    assert.strictEqual(await noteFor(first), '', 'emptied note is saved empty');
    assert.strictEqual(await run(`return $('.bz-item[data-id="${first}"] [data-act=note]').textContent.trim();`), '+ NOTE', 'an empty note shows + NOTE');
    // one undo step per writing session, not one per pause
    const undoN = await run(`await click('.bz-item[data-id="${first}"] [data-act=note]'); for (const v of ['a', 'ab', 'abc']) { const t = $('textarea[data-act=notearea]'); t.value = v; t.dispatchEvent(new Event('input', { bubbles: true })); await w(750); } await click('.bz-item[data-id="${first}"] [data-act=note]'); await w(300); return [d().items.find((i) => i.id === '${first}').note];`);
    assert.deepStrictEqual(undoN, ['abc'], 'three pauses saved the latest text');
    await run(`await click('[data-act=undo]'); await w(120);`);
    assert.strictEqual(await noteFor(first), '', 'one UNDO takes the whole writing session back');
    // the other places: bills, this month's coming-up list, wish list rows
    const where = await run(`const out = {}; const n = (a, b) => [document.querySelectorAll('#view-budget ' + a).length, document.querySelectorAll('#view-budget ' + b).length];
      await click('[data-act=tab][data-id=bills]'); await w(80); out.bills = n('.bz-bill', '.bz-bill [data-act=note]');
      await click('[data-act=tab][data-id=month]'); await w(80); out.month = n('.bz-line[data-id]', '.bz-line[data-id] [data-act=note]');
      await click('.bz-part:nth-child(3)'); await click('[data-act=tab][data-id=wish]'); await w(80); out.areas = n('.bz-wish', '.bz-wish [data-act=note]');
      await click('[data-act=tab][data-id=wishcats]'); await w(80); out.cats = n('.bz-item', '.bz-item [data-act=note]');
      return out;`);
    for (const [k, v] of Object.entries(where)) assert.ok(v[0] > 0 && v[0] === v[1], 'NOTE button on every row in ' + k + ' ' + v);
    await run(`await click('.bz-part:nth-child(1)'); await click('[data-act=tab][data-id=plan]');`);

    await run(`await click('.bz-part:nth-child(3)'); await click('[data-act=tab][data-id=wishyear]');`);
    await shot('4-wishlist');
    const put = await run(`await click('[data-act=put][data-id=rug]'); await w(100); return d().items.find((i) => i.id === 'rug').month === B.dayOf().slice(0, 7);`);
    assert.ok(put, 'a wish goes into the month');

    // WISH LIST: areas over all time. Add an area, add a wish into it, edit it, tick it bought
    await run(`await click('[data-act=tab][data-id=wish]');`);
    const area = await run(`const f = $('[data-form=area]'); f.elements.name.value = 'Garden'; f.elements.plan.value = '500'; f.requestSubmit(); await w(200);
      const a = d().areas.at(-1); const g = $('[data-form=wish]'); g.elements.name.value = 'Planter boxes'; g.elements.price.value = '120'; g.elements.area.value = a.id; g.requestSubmit(); await w(200);
      const i = d().items.at(-1);
      await type('[data-act=iprice][data-id="' + i.id + '"]', '150'); await w(120);
      await type('[data-act=buy][data-id="' + i.id + '"]', true); await w(150);
      await type('[data-act=aplan][data-id="' + a.id + '"]', '600'); await w(120);
      const r = B.areaSummary(d(), a.id);
      return [a.name, i.area === a.id, i.side, i.year, r.planned, r.spent, !!$('.bz-area[data-area="' + a.id + '"] .bz-wish.done')];`);
    assert.deepStrictEqual(area, ['Garden', true, 'want', null, 600, 150, true], 'WISH LIST: an area and a wish are added, edited and ticked bought; planned vs spent follows');
    const plainOld = await run(`return !!$('.bz-area.loose .bz-wish[data-id=rug]') || !!$('.bz-wish[data-id=rug]');`);
    assert.ok(plainOld, 'wishes made before areas existed show in WISH LIST');
    await shot('4a-wish-areas');
    // SPENT: a spend toward the area, then every field edited from the list
    const sp = await run(`const a = d().areas.find((x) => x.name === 'Garden'); await click('.bz-part:nth-child(2)'); await w(100);
      const f = $('[data-form=spend]'); f.elements.amount.value = '30'; f.elements.note.value = 'Soil'; f.elements.area.value = a.id; f.requestSubmit(); await w(200);
      const s = d().spend.at(-1); await click('.bz-spent[data-id="' + s.id + '"] [data-act=open]'); await w(100);
      await type('[data-act=snote][data-id="' + s.id + '"]', 'Soil and seeds'); await type('[data-act=scat][data-id="' + s.id + '"]', 'home'); await type('[data-act=skind][data-id="' + s.id + '"]', 'Groceries'); await w(150);
      const t = d().spend.find((x) => x.id === s.id);
      return [s.area === a.id, t.note, t.cat, t.kind, B.areaSummary(d(), a.id).spent, !!$('.bz-edit [data-act=sarea]')];`);
    assert.deepStrictEqual(sp, [true, 'Soil and seeds', 'home', 'Groceries', 180, true], 'SPENT: a spend counts toward an area and every field can be changed');
    await shot('5a-spent-edit');
    const next = await run(`const f = $('[data-form=spend]'); f.elements.amount.value = '5'; f.requestSubmit(); await w(200); return [f.isConnected ? 'stale' : $('[data-form=spend]').elements.area.value, d().spend.at(-1).area];`);
    assert.deepStrictEqual(next, ['', null], 'the area picker clears after ADD, so the next spend is not tagged by mistake');
    // STYLE: compact + another colour, remembered, never in the budget
    const sty = await run(`await click('[data-act=style]'); await click('[data-act=sty][data-v=compact]'); await click('[data-act=sty][data-v=cyan]'); await w(80);
      const el = $('.bz'); return [el.classList.contains('compact'), el.dataset.accent, JSON.parse(localStorage.getItem('hs-budget-ui')).style.accent, 'style' in d()];`);
    assert.deepStrictEqual(sty, [true, 'cyan', 'cyan', false], 'STYLE: compact layout and colour change and are remembered');
    await shot('5b-style');
    // biggest text: dragging still lands where it should
    const xl = await run(`await click('[data-act=sty][data-v="1.2"]'); await click('.bz-part:nth-child(3)'); await click('[data-act=tab][data-id=wishcats]'); await w(100);
      const tops = () => B.kidsOf(d(), null).filter((c) => B.sideOf(d(), c.id) === 'wish');
      const first = tops()[0].id, second = tops()[1].id;
      const dt = new DataTransfer(); const grip = $('.bz-cat[data-id="' + second + '"] > .bz-row .bz-grip'); const row = $('.bz-cat[data-id="' + first + '"] > .bz-row'); const r = row.getBoundingClientRect();
      const y = r.top + 2 * (parseFloat(getComputedStyle($('.bz')).zoom) || 1);
      grip.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
      for (const t of ['dragover', 'drop']) row.dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: dt, clientY: y }));
      await w(150); return [getComputedStyle($('.bz')).zoom, tops()[0].id === second];`);
    assert.deepStrictEqual(xl, ['1.2', true], 'text size XL: drag to reorder still works');
    await shot('5c-xl');
    await run(`await click('[data-act=sty-reset]'); await click('[data-act=style]');`);

    // MONTHLY BUDGET > BILLS
    await run(`await click('.bz-part:nth-child(1)');`);
    await run(`await click('.bz-part:nth-child(1)'); await click('[data-act=tab][data-id=bills]');`);
    const seen = await run(`return [!!$('.bz-bill[data-id=rent]'), !!$('.bz-bill[data-id=dog]'), !!$('.bz-bill[data-id=rug]')];`);
    assert.deepStrictEqual(seen, [true, true, false], 'monthly bills are listed, one-time things are not');
    const newCat = await run(`const n = d().cats.length; await click('.bz-tools [data-act=add-cat]'); await w(150); const c = d().cats.at(-1);
      await type('[data-act=cname][data-id="' + c.id + '"]', 'Pets'); await w(100);
      return [d().cats.length - n, d().cats.at(-1).name, !!$('[data-bills="' + c.id + '"]')];`);
    assert.deepStrictEqual(newCat, [1, 'Pets', true], 'a new category is made here and stays on the page while empty');
    const bill = await run(`const c = d().cats.at(-1), m = B.dayOf().slice(0, 7), f = $('[data-form=bill]');
      f.elements.name.value = 'Vet plan'; f.elements.price.value = '45'; f.elements.cat.value = c.id; f.elements.due.value = '15'; f.requestSubmit(); await w(200);
      const i = d().items.at(-1);
      await type('[data-act=pay][data-id="' + i.id + '"]', true); await w(150);
      const j = d().items.find((x) => x.id === i.id), s = B.monthSummary(d(), m);
      return [i.kind, i.price, i.cat === c.id, i.due, i.start === m, j.over[m]?.paid?.price, s.paid.some((r) => r.item.id === i.id), !!$('.bz-bill.done[data-id="' + i.id + '"]')];`);
    assert.deepStrictEqual(bill, ['monthly', 45, true, 15, true, 45, true, true], 'a bill is added with its category and due day, ticks as paid and shows in THIS MONTH');
    const quick = await run(`const c = d().cats.at(-1), n = d().items.length; await click('[data-bills="' + c.id + '"] [data-act=add-bill]'); await w(150);
      const i = d().items.at(-1); await type('[data-act=iprice][data-id="' + i.id + '"]', '12.5'); await w(100);
      return [d().items.length - n, d().items.at(-1).kind, d().items.at(-1).cat === c.id, d().items.at(-1).price];`);
    assert.deepStrictEqual(quick, [1, 'monthly', true, 12.5], '+ ITEM inside a category adds a monthly bill there');
    const skip = await run(`const m = B.dayOf().slice(0, 7); await click('.bz-bill[data-id=dog] [data-act=skip]'); await w(120); const off = !!$('.bz-bill.off[data-id=dog]');
      await click('.bz-bill[data-id=dog] [data-act=unskip]'); await w(120); return [off, !d().items.find((i) => i.id === 'dog').over[m]?.skip];`);
    assert.deepStrictEqual(skip, [true, true], 'a bill can sit out one month and come back');
    await shot('4b-monthly');

    const mcat = await run(`await click('[data-act=tab][data-id=plan]'); const n = d().cats.length; await click('.bz-tools [data-act=add-cat]'); await w(150);
      const c = d().cats.at(-1); return [d().cats.length - n, c.per, B.sideOf(d(), c.id), !!$('.bz-cat[data-id="' + c.id + '"]')];`);
    assert.deepStrictEqual(mcat, [1, 'month', 'month', true], 'a category made under MONTHLY BUDGET is a monthly one and shows there');
    const yr = await run(`await type('[data-k=permonth-head]', '1500'); await w(150); await click('.bz-part:nth-child(4)'); await w(150);
      const w0 = B.wishSummary(d(), Y); return [d().perMonth, $('.bz-yrows').children.length, $('.bz-yr.t .bz-areafig b').textContent === B.money(18000 + (w0.total ?? w0.assigned))];`);
    assert.deepStrictEqual(yr, [1500, 12, true], 'THE YEAR: monthly x 12 plus the wish list, 12 months');
    await shot('4c-year');
    await run(`await click('.bz-part:nth-child(1)'); await click('[data-act=tab][data-id=spent]');`);
    await shot('5-spent');
    await run(`await click('.bz-part:nth-child(1)'); await click('[data-act=tab][data-id=views]');`);
    const lenses = await run(`return (window.hsBudgetViews?.list || []).map((l) => l.id);`);
    assert.ok(lenses.length >= 8, 'the views are there');
    for (const id of lenses) {
      const ok = await run(`await click('[data-act=lens][data-id="${id}"]'); await w(150); return [$('.bz-lens').childElementCount > 0, $('.bz-lens').textContent.includes('could not be drawn'), document.documentElement.scrollWidth <= innerWidth + 1];`);
      assert.deepStrictEqual(ok, [true, false, true], `view ${id} draws`);
      await shot(`6-view-${id}`);
    }
    // CALENDAR: days coloured by how much is on them, and + on an empty day adds something there
    const cal = await run(`await click('[data-act=lens][data-id=calendar]'); await w(150);
      const days = [...document.querySelectorAll('#view-budget .bv-day:not(.blank)')];
      const lv = (el) => ['g', 'y', 'r'].find((l) => el.classList.contains('lvl-' + l));
      const total = (n) => { const m = B.dayOf().slice(0, 7), day = m + '-' + String(n).padStart(2, '0'); return days[n - 1].querySelector('.bv-daynum').title; };
      const ok = days.every((el) => { const t = Number((el.querySelector('.bv-daynum').title.match(/[0-9,.]+/) || ['0'])[0].replace(/,/g, '')); return lv(el) === (t > 200 ? 'r' : t > 100 ? 'y' : 'g'); });
      const empty = days.find((el) => el.querySelector('.bv-plus')), n = days.indexOf(empty) + 1;
      empty.querySelector('.bv-plus').click(); await w(80);
      const f = empty.querySelector('.bv-dayform'); f.querySelector('input').value = 'Gig tickets'; f.querySelectorAll('input')[1].value = '150'; f.requestSubmit(); await w(250);
      const it = d().items.find((i) => i.name === 'Gig tickets'), day = B.dayOf().slice(0, 7) + '-' + String(n).padStart(2, '0');
      const cell = [...document.querySelectorAll('#view-budget .bv-day:not(.blank)')][n - 1];
      return [ok, days.length > 27, it && it.tags.want === day && it.price === 150, cell.classList.contains('lvl-y'), getComputedStyle(cell.querySelector('.bv-daynum')).backgroundColor];`);
    assert.deepStrictEqual(cal, [true, true, true, true, 'rgb(255, 210, 60)'], 'CALENDAR: days are green / yellow / red by money, and + adds something to an empty day');
    await shot('6b-calendar-colours');

    await run(`await click('[data-act=tab][data-id=setup]');`);
    await shot('7-setup');
    const imp = await run(`const block = 'total 900\\n- Imported room | 300\\n  - [ ] Shelf | 40\\n  - [x] Paint | 25';
      $('.bz-paste').value = block; await click('[data-act=import-paste]'); await w(150); await click('[data-act=rv-add]'); await w(200);
      const n = d().items.length; await click('[data-act=tab][data-id=setup]'); $('.bz-paste').value = block; await click('[data-act=import-paste]'); await w(150);
      const off = $('[data-act=rv-add]').disabled; await click('[data-act=rv-close]');
      return [d().items.length - n, off, d().items.some((i) => i.name === 'Shelf' && i.price === 40), d().items.find((i) => i.name === 'Paint').bought.price];`);
    assert.deepStrictEqual(imp, [0, true, true, 25], 'a block comes in once; the second time there is nothing to add');
    // a note written by hand: every line is reviewed, an unsure price is fixed and ticked, UNDO takes it all out
    await run(`$('.bz-paste').value = ${JSON.stringify(require('./note-sample.js'))}; await click('[data-act=import-paste]'); await w(150);`);
    await shot('7b-review'); await shot('7b-review');
    const rv = await run(`const n = d().items.length, row = [...document.querySelectorAll('#view-budget .bz-rv')].find((x) => /Booth 900/.test(x.textContent));
      const key = row.querySelector('[data-act=rv-pick]').dataset.id; await type('[data-k="rv-' + CSS.escape(key) + '"]', '850');
      const ticked = $('[data-k="rp-' + CSS.escape(key) + '"]').checked, count = document.querySelectorAll('#view-budget [data-act=rv-pick]:checked').length;
      await click('[data-act=rv-add]'); await w(250); const added = d().items.length - n, booth = d().items.find((i) => i.name === 'Booth 900')?.price;
      return [ticked, count - added, booth, (await click('[data-act=undo]'), await w(200), d().items.length - n)];`);
    assert.deepStrictEqual(rv, [true, 1, 850, 0], 'review: fix a price, add the ticked lines (one tick is a category with only an amount), undo');

    win.setContentSize(760, 900);
    await wait(500);
    await run(`await click('.bz-part:nth-child(1)'); await click('[data-act=tab][data-id=month]');`);
    await shot('8-narrow');
    assert.strictEqual(await run(`return $('.bz-subbar .bz-tab.on')?.dataset.id;`), 'month', 'THIS MONTH opens from the MONTHLY BUDGET part');
    assert.ok(await js(`return document.documentElement.scrollWidth <= innerWidth + 1`), 'no sideways scroll at 760px');
    await run(`await click('.bz-part:nth-child(1)'); await click('[data-act=tab][data-id=bills]');`);
    await shot('9-monthly-narrow');
    assert.ok(await js(`return document.documentElement.scrollWidth <= innerWidth + 1`), 'MONTHLY: no sideways scroll at 760px');
    for (const p of [2, 3, 4]) {
      await run(`await click('.bz-part:nth-child(${p})'); await w(100);`);
      await shot(`9-part${p}-narrow`);
      assert.ok(await js(`return document.documentElement.scrollWidth <= innerWidth + 1`), `part ${p}: no sideways scroll at 760px`);
    }
    await run(`await click('[data-act=style]'); await click('[data-act=sty][data-v="1.2"]'); await click('.bz-part:nth-child(2)'); await w(100);`);
    await shot('9-xl-narrow');
    assert.ok(await js(`return document.documentElement.scrollWidth <= innerWidth + 1`), 'SPENT at XL text: no sideways scroll at 760px');
    assert.deepStrictEqual(errors, [], 'no console errors');
    console.log(`page checks passed; screenshots in ${shots}`);
    app.exit(0);
  } catch (e) {
    console.error(e.message, errors);
    try { await shot('fail'); } catch {}
    app.exit(1);
  }
});
