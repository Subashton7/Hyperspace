// Dev check for the OPERATIONS widget board (renderer/opsboard.js), off-screen. Never writes to a real screen: src/display.js
// refuses while HS_SNAPSHOT is set. Needs throwaway HS_USERDATA + HS_NOTES_DIR. HS_BOARDTEST = output folder; run it twice
// with the same HS_USERDATA: the second run (HS_BOARDRUN=2) checks that the board came back. HS_BOARDRUN=drag moves, resizes and
// adds widgets with a real mouse; old, old2, old3 (same HS_USERDATA, in that order) = a
// profile from before the board, then one with a board saved as version 1; sizes = every
// widget in every size; lite = LITE mode. The runs do not depend on each other (except 2 after 1, and the old ones), so start them together.
const fs = require('fs'), path = require('path');
module.exports = ({ app, BrowserWindow }) => setTimeout(async () => {
  const dir = process.env.HS_BOARDTEST, run = process.env.HS_BOARDRUN || '1', out = { run, ok: [], bad: [], errors: [] };
  const stuck = setTimeout(() => { out.bad.push(`STUCK after: ${out.ok.at(-1)}`); fs.writeFileSync(path.join(dir, `result-${run}.json`), JSON.stringify(out, null, 1)); app.exit(1); }, 130000);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const check = (name, v, info) => (v ? out.ok.push(name) : out.bad.push(`${name} ${info === undefined ? '' : JSON.stringify(info)}`));
  try {
    let w; for (let k = 0; k < 120 && !w; k++) { w = BrowserWindow.getAllWindows().find((x) => /index\.html/.test(x.webContents.getURL())); if (!w) await wait(500); }
    w.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) out.errors.push(`${String(e.message).slice(0, 300)} @${String(e.sourceId || '').split('/').pop()}:${e.lineNumber || ''}`); });
    const js = (x) => w.webContents.executeJavaScript(`(async () => { ${x} })()`, true);
    const shot = async (n) => { const i = (await w.webContents.capturePage()).resize({ width: 1000 }); fs.writeFileSync(path.join(dir, `${run}-${n}.png`), i.toPNG()); };
    const st = () => js('return hsBoard.state()');
    const click = (sel) => js(`const b = document.querySelector(${JSON.stringify(sel)}); if (!b) throw new Error('no ' + ${JSON.stringify(sel)}); b.click(); await new Promise((r) => setTimeout(r, 250));`);
    for (let k = 0; k < 60 && !(await js('return !!window.hsBoard && !document.body.classList.contains("booting")').catch(() => false)); k++) await wait(1000);
    await js(`document.querySelectorAll('.wz, #welcome, .whatsnew, .wn').forEach((e) => e.remove()); document.querySelector('.nav[data-view="nexus"]').click()`); await wait(2500);

    // the hardware helper is off in a test copy: sample temperatures, so those widgets have something to draw
    await js(`if (!HS.telemetry?.cpu) { HS.telemetry = { cpu: { temp: 71, power: 38, clock: 3600, fanRpm: 3150 }, gpuTemp: 58, gpuFanRpm: 2900, gpu: { power: 22, clock: 1200, util: 14, memUsed: 1.9e9 }, fans: { mode: 'auto', cpuPct: -1 } }; HS.data.vol = HS.data.vol || { level: 0.4, muted: false }; }`);

    if (run === 'lite') {
      const s = await st(); out.usable = s.usable;
      check('LITE: board opens', s.items.length > 5 && s.usable.length > 10, s.usable.length);
      await js(`hsBoard.reset(); hsBoard.add('display', 0, 0, 'L'); hsBoard.add('cpu', 2, 0, 'S')`); await wait(3000); await shot('lite');
    } else if (run === 'old') { // a profile from before the board: MAPS was an open tab, OPERATIONS was rearranged and resized
      await js(`const t = { tabs: [{ view: 'nexus' }, { view: 'chipmap' }], active: 1 }; hs.uiStateSet('tabs', t); localStorage.setItem('tabs', JSON.stringify(t)); localStorage.setItem('hs-layout', JSON.stringify({ 'view-nexus': { 'nexus-grid': ['panel vitals', 'panel shield'], '@sizes': { 'nexus-grid » vitals': { w: 300, h: 300 } } } })); localStorage.setItem('hs-sec-router', '1')`);
      fs.writeFileSync(path.join(dir, 'layout.txt'), await js(`return localStorage.getItem('hs-layout')`)); await wait(2500); check('old profile written', true); // the next start (old2) reads it
    } else if (run === 'old2') {
      const was = fs.readFileSync(path.join(dir, 'layout.txt'), 'utf8');
      const s = await st(); out.tabs = await js(`return { view: HS.view, tabs: hs.uiState.tabs }`);
      check('old profile: opens on the classic layout', s.order[0].id === 'status' && s.order[1].id === 'tiles' && !s.peek && await js(`return ['#on-tiles', '#mandala', '#orb-mic', '.panel.vitals', '#panel-ops-apps'].every((q) => document.querySelector(q).offsetParent)`), s.order);
      check('old profile: the MAPS tab reopens as OPERATIONS', out.tabs.view === 'nexus', out.tabs);
      check('old profile: saved ARRANGE data untouched', was === await js(`return localStorage.getItem('hs-layout')`));
      // a board saved by the first version (with x and y, and a hole in it) keeps every widget, in the same reading order
      await js(`const v = { v: 1, items: [{ id: 'cpu', s: 'S', x: 3, y: 0 }, { id: 'apps', s: 'L', x: 0, y: 2 }, { id: 'ram', s: 'S', x: 0, y: 0 }, { id: 'vitals', s: 'L', x: 2, y: 5 }, { id: 'gone-addon', s: 'M', x: 0, y: 9 }, { id: 'tiles', s: 'XL', x: 0, y: 12 }] }; hs.uiStateSet('opsBoard', v); localStorage.setItem('opsBoard', JSON.stringify(v))`);
      await wait(2500); // the next start (old3) reads it
    } else if (run === 'old3') {
      const v1 = await st(); check('board from the first version: nothing lost, same order', v1.order.map((i) => i.id).join() === 'ram,cpu,apps,vitals,gone-addon,tiles' && v1.order.find((i) => i.id === 'apps').s === 'L', v1.order);
      check('board from the first version: no hole left', !v1.holes.some((h) => h.inside), v1.holes);
      await js(`await hs.call('popOut', 'nexus', { deep: true })`); // (opens off-screen in a test)
      let d; for (let k = 0; k < 40 && !d; k++) { await wait(500); d = BrowserWindow.getAllWindows().find((x) => /deep=1/.test(x.webContents.getURL())); }
      d.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) out.errors.push(`second screen: ${String(e.message).slice(0, 200)}`); });
      await wait(12000);
      check('DEEP SCAN second screen keeps its own layout', await d.webContents.executeJavaScript(`!window.hsBoard && !document.getElementById('view-chipmap') && document.getElementById('deep').parentElement.id === 'view-nexus' && document.getElementById('deep').getBoundingClientRect().height > 300`));
    } else if (run === '2') {
      const s = await st();
      check('board came back after a restart', JSON.stringify(s.order) === fs.readFileSync(path.join(dir, 'saved.json'), 'utf8'), s.items);
      check('real panel is back in its widget', await js(`return !!document.querySelector('.ob-w[data-id="apps"] #panel-ops-apps')?.offsetParent`));
      await wait(4000); await shot('restart');
    } else if (run === 'sizes') {
      // every widget in every size
      out.sizes = {};
      for (const z of ['S', 'T', 'M', 'L', 'W', 'XL']) {
        await js(`hsBoard.reset(); for (const m of hsBoardParts.list) if (hsBoard.state().usable.includes(m.id) && m.sizes.includes('${z}')) hsBoard.add(m.id, null, null, '${z}')`); await wait(z === 'S' || z === 'M' ? 9000 : 3500);
        out.sizes[z] = await js(`return [...document.querySelectorAll('.ob-w')].map((e) => { const b = e.querySelector('.ob-body'); return { id: e.dataset.id, empty: !b.innerText.trim() && !b.querySelector('canvas, svg'), tall: b.scrollHeight - b.clientHeight, wide: (b.querySelector('.ob-real') || b).scrollWidth - b.clientWidth, txt: /no reading|undefined|NaN/.test(b.innerText) }; }).filter((x) => x.empty || x.tall > 2 || x.wide > 2 || x.txt)`);
        await js(`document.querySelector('.ob-grid').style.zoom = 1`); await shot(`08-size-${z}`);
        const h = await js(`let e = document.querySelector('.ob-grid'); while (e && e.scrollHeight <= e.clientHeight + 4) e = e.parentElement; window.__sc = [...document.querySelectorAll('#view-nexus, main, .views')].find((x) => x.scrollHeight > x.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(x).overflowY)); return window.__sc ? [window.__sc.scrollHeight, window.__sc.clientHeight] : null`);
        if (h) for (let y = h[1] - 60, n = 2; y < h[0] - 60 && n < (z === 'XL' ? 14 : 7); y += h[1] - 60, n++) { await js(`window.__sc.scrollTop = ${y}`); await wait(900); await shot(`08-size-${z}-${n}`); }
      }
    } else if (run === 'drag') { // a real mouse, judged by where things end up on screen
      await js(`document.querySelector('.ob-grid').parentElement; window.__slow = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__slow.push(Math.round(e.duration)); }).observe({ type: 'longtask' })`);
      const ev = (type, x, y) => w.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1, modifiers: type === 'mouseMove' ? ['leftButtonDown'] : [] });
      const rect = (sel) => js(`const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }`);
      const dragTo = async (from, to, mid) => { ev('mouseMove', from.x, from.y); ev('mouseDown', from.x, from.y); await wait(50); for (let k = 1; k <= 8; k++) { ev('mouseMove', from.x + ((to.x - from.x) * k) / 8, from.y + ((to.y - from.y) * k) / 8); await wait(35); } if (mid) await mid(); ev('mouseUp', to.x, to.y); await wait(350); };
      const tidy = () => js(`for (let k = 0; k < 40 && [...document.querySelectorAll('.ob-w')].some((e) => e.getAnimations().length); k++) await new Promise((r) => setTimeout(r, 50));
        const g = document.querySelector('.ob-grid').getBoundingClientRect(), b = [...document.querySelectorAll('.ob-w, .ob-grid > .ob-empty')].map((e) => ({ id: e.dataset.id || '+', r: e.getBoundingClientRect() })), out = [];
        b.forEach((p, i) => b.forEach((q, j) => { if (i < j && p.r.left < q.r.right - 1 && q.r.left < p.r.right - 1 && p.r.top < q.r.bottom - 1 && q.r.top < p.r.bottom - 1) out.push(p.id + ' over ' + q.id); }));
        const area = b.reduce((n, p) => n + (p.r.width + 10) * (p.r.height + 10), 0), all = (g.width + 10) * (g.height + 10); if (Math.abs(area - all) / all > 0.01) out.push('uncovered ' + Math.round(100 - (area / all) * 100) + '%');
        if (hsBoard.state().holes.some((h) => h.inside)) out.push('hole between widgets'); return out`);
      const good = async (name) => { const t = await tidy(); check(name + ': no gap, nothing overlaps', !t.length, t); };
      await good('classic'); await shot('drag-0');
      const thin = await js(`return [...document.querySelectorAll('.ob-w.bare')].map((e) => { const kids = [...e.querySelectorAll('.on-head, .ont, .dock > .wcard')].map((k) => k.getBoundingClientRect().height); return [e.dataset.id, Math.round(Math.min(...kids)), Math.round(e.getBoundingClientRect().height)]; })`);
      check('full-width strips fill their place', thin.length === 3 && thin.every(([, k, h]) => k >= h * 0.95), thin);
      // the strips across the top have no title: EDIT BOARD, drag STATUS below the tiles, DONE
      await click('.ob-edit'); await wait(500);
      let p = await rect('.ob-w[data-id="status"]'), u = await rect('.ob-w[data-id="tiles"]');
      await dragTo({ x: p.x + p.w / 2, y: p.y + p.h / 2 }, { x: u.x + u.w / 2, y: u.y + u.h * 0.8 }); await wait(200);
      p = await rect('.ob-w[data-id="status"]'); u = await rect('.ob-w[data-id="tiles"]'); check('top strip dragged below the tiles', p.y > u.y + u.h - 1, [p, u]); await good('strip drag');
      await click('.ob-edit'); await wait(400);
      const mid = await rect('#orb-mic'), hit = await js(`const e = document.elementFromPoint(${mid.x + mid.w / 2}, ${mid.y + mid.h / 2}); return !!e?.closest('#orb-mic')`); check('after DONE the widgets take clicks again', hit && !(await st()).edit, mid);
      await js(`hsBoard.reset(); for (const [i, z] of [['cpu','S'],['ram','S'],['gpu','S'],['disk','S'],['apps','L'],['vitals','L'],['net','S'],['temps','S'],['power','M']]) hsBoard.add(i, null, null, z)`); await wait(900);
      await good('nine widgets');
      // by the title, without opening the editor: CPU onto the place of GPU
      let a = await rect('.ob-w[data-id="cpu"] .ob-bar-t'), b = await rect('.ob-w[data-id="gpu"]');
      await dragTo({ x: a.x + 30, y: a.y + 12 }, { x: b.x + b.w / 2, y: b.y + b.h / 2 }, () => shot('drag-1-title'));
      let s = await st(), c = await rect('.ob-w[data-id="cpu"]');
      check('title drag: it lands where it was dropped', Math.abs(c.x - b.x) < 3 && Math.abs(c.y - b.y) < 3, [b, c]); await good('title drag');
      check('UNDO shows after a title drag', await js(`return !!document.querySelector('.ob-undo').offsetParent`)); await click('.ob-undo'); await wait(300); check('UNDO puts it back', (await st()).order[0].id === 'cpu', (await st()).order);
      // a big one across the board, from its middle, with the editor open
      await click('.ob-edit'); await wait(500); s = await st(); check('EDIT BOARD opens the shelf', s.edit && await js(`return !!document.querySelector('.ob-shelf').offsetParent`));
      a = await rect('.ob-w[data-id="apps"]'); b = await rect('.ob-w[data-id="vitals"]');
      await dragTo({ x: a.x + a.w / 2, y: a.y + a.h / 2 }, { x: b.x + b.w / 2, y: b.y + b.h / 2 }, () => shot('drag-2-edit'));
      c = await rect('.ob-w[data-id="apps"]'); check('big widget dragged by its middle swaps sides', Math.abs(c.x - b.x) < 3, [a, b, c]); await good('big drag');
      // sizes and removing never leave a hole
      for (const [i, z] of [['ram', 'M'], ['vitals', 'T'], ['apps', 'S'], ['gpu', 'M'], ['vitals', 'XL'], ['vitals', 'M'], ['apps', 'W']]) { await click(`.ob-w[data-id="${i}"] [data-size="${z}"]`); await wait(200); await good(`${i} to ${z}`); }
      await click('.ob-w[data-id="disk"] [data-x]'); await wait(250); await good('remove');
      check('removed widget goes back to the shelf as not used', await js(`return !document.querySelector('.ob-shelf [data-id="disk"]').classList.contains('used') && document.querySelector('.ob-shelf [data-id="cpu"]').classList.contains('used')`));
      const before = JSON.stringify((await st()).order); await click('.ob-undo'); check('UNDO brings it back', (await st()).order.some((i) => i.id === 'disk')); await click('.ob-shelf [data-id="disk"] [data-off]'); check('✕ in the shelf takes it off', JSON.stringify((await st()).order) === before);
      // the shelf: counts, filters, click to add, drag to add
      const counts = await js(`return [...document.querySelectorAll('.ob-sfilter b')].map((b) => +b.textContent)`); s = await st();
      check('shelf counts add up', counts[0] === s.usable.length && counts[2] === s.order.length && counts[1] + counts[2] === counts[0], counts);
      await click('[data-filter="off"]'); check('NOT USED shows only unused ones', await js(`const l = [...document.querySelectorAll('.ob-card-w')]; return l.length === ${counts[1]} && !l.some((e) => e.classList.contains('used'))`)); await shot('drag-3-notused');
      await click('.ob-shelf [data-id="c-clock"]'); await wait(400); check('click in the shelf adds it, the shelf stays open', (await st()).order.some((i) => i.id === 'c-clock') && (await st()).edit); await good('click to add');
      await js(`document.querySelector('.ob-slist').scrollTop = 0; document.querySelector('#view-nexus').scrollTop = 0`); await wait(200);
      const card = await js(`const e = [...document.querySelectorAll('.ob-card-w')][0], r = e.getBoundingClientRect(); return { id: e.dataset.id, x: r.left + 40, y: r.top + 12 }`), g = await rect('.ob-grid');
      await dragTo(card, { x: g.x + 60, y: g.y + 40 }, () => shot('drag-4-shelf')); s = await st();
      check('card dragged from the shelf lands under the mouse', s.items.find((i) => i.id === card.id)?.x === 0 && s.items.find((i) => i.id === card.id)?.y === 0, [card.id, s.items.find((i) => i.id === card.id)]); await good('drag from the shelf');
      const n = (await st()).order.length, card2 = await js(`const e = [...document.querySelectorAll('.ob-card-w')][0], r = e.getBoundingClientRect(); return { x: r.left + 40, y: r.top + 12 }`);
      await dragTo(card2, { x: card2.x + 20, y: card2.y + 60 }); check('card let go inside the shelf adds nothing', (await st()).order.length === n);
      // Escape puts it back; so does losing the mouse
      const o = JSON.stringify((await st()).order); a = await rect('.ob-grid .ob-w'); ev('mouseDown', a.x + 40, a.y + 60); await wait(40); ev('mouseMove', a.x + 300, a.y + 300); await wait(80); w.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); await wait(200); ev('mouseUp', a.x + 300, a.y + 300); await wait(200);
      check('Escape cancels a drag', JSON.stringify((await st()).order) === o && await js(`return !document.querySelector('.ob-ghost, .ob-w.moving, .ob-chip')`)); await good('cancel');
      // thirty random drags
      let bad = 0; for (let k = 0; k < 30; k++) { await js(`const it = hsBoard.state().items, i = it[Math.floor(Math.random() * it.length)]; hsBoard.move(i.id, Math.floor(Math.random() * 4), Math.floor(Math.random() * 20))`); await wait(20); if ((await st()).holes.some((h) => h.inside)) bad++; }
      await wait(300); check('thirty random moves: never a hole between widgets', bad === 0, bad); await good('random moves');
      // an empty place: click it, the next pick goes there
      await js(`hsBoard.reset(); hsBoard.add('apps', null, null, 'L'); hsBoard.add('cpu', null, null, 'S')`); await wait(300); const hole = (await st()).holes[0]; await click('.ob-grid > .ob-empty'); await js(`document.querySelector('[data-filter="all"]').click()`); await click('.ob-shelf [data-id="ram"]'); await wait(300);
      const r2 = (await st()).items.find((i) => i.id === 'ram'); check('clicking an empty place aims the next widget there', r2.x === hole.x && r2.y === hole.y, [hole, r2]);
      // speed: what one step of a drag costs the page, with a full board
      await js(`hsBoard.reset(); const u = hsBoard.state().usable; for (const m of hsBoardParts.list) if (u.includes(m.id) && m.sizes.includes('S')) hsBoard.add(m.id, null, null, 'S')`); await wait(2500);
      out.speed = await js(`const el = document.querySelector('.ob-w'), g = document.querySelector('.ob-grid').getBoundingClientRect(), r = el.getBoundingClientRect(), t = [], P = (type, x, y) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, button: 0, clientX: x, clientY: y }));
        P('pointerdown', r.left + 40, r.top + 60); for (let k = 0; k < 60; k++) { const a = performance.now(); P('pointermove', g.left + 40 + (k * 97) % (g.width - 80), g.top + 40 + (k * 41) % 500); void el.offsetWidth; t.push(performance.now() - a); await new Promise((q) => requestAnimationFrame(q)); }
        const a = performance.now(); P('pointerup', r.left + 40, r.top + 60); void el.offsetWidth; const d = performance.now() - a; t.sort((x, y) => x - y); return { widgets: document.querySelectorAll('.ob-w').length, step: +t[30].toFixed(1), worst: +t.at(-1).toFixed(1), drop: +d.toFixed(1) }`);
      check('a drag step fits in one frame (16 ms)', out.speed.step < 16, out.speed);
    } else {
      let s = await st(); out.all = s.all.length; out.missing = s.all.filter((i) => !s.usable.includes(i));
      check('first run is the classic layout', s.order.map((i) => i.id).join().startsWith('status,tiles,shield,mandala,vitals,apps'), s.order); await shot('00-classic');
      await js('hsBoard.reset()'); await wait(300);
      check('an empty board offers the classic layout or a widget', await js(`return document.querySelectorAll('.ob-w').length === 0 && !!document.querySelector('.ob-start .ob-classic') && !!document.querySelector('.ob-start .ob-empty')`));
      check('no old panel shows on a blank board', await js(`return ![...document.querySelectorAll('#view-nexus .panel, #deep, .sec-fold')].some((e) => e.offsetParent)`));
      check('blank board asks for no per-app graphics', !(await js('return hsBoard.needsGpu()')));
      check('every old panel belongs to a widget', (out.orphans = await js(`const o = []; for (const p of document.querySelectorAll('#ops-store .panel')) { let e = p; while (e && !hsBoardParts.list.some((m) => m.sel && e.matches(m.sel))) e = e.parentElement; if (!e) o.push(p.className + '#' + p.id); } return o`)).length === 0, out.orphans);
      check('MAPS has no menu button', await js(`return !document.querySelector('.nav[data-view="chipmap"]')`));
      await shot('01-blank');
      await click('.ob-empty'); await shot('02-picker');
      check('picker lists every usable widget', await js(`return document.querySelectorAll('.ob-shelf .ob-card-w').length === hsBoard.state().usable.length`));
      await click('.ob-shelf [data-id="apps"]'); await click('.ob-edit'); s = await st();
      check('pick: its own size, first place', JSON.stringify(s.order) === '[{"id":"apps","s":"L"}]' && s.items[0].x === 0 && s.items[0].y === 0, s.items);
      check('real panel moved in', await js(`return !!document.querySelector('.ob-w[data-id="apps"] #panel-ops-apps')?.offsetParent`));
      await js(`hsBoard.add('display', 2, 0, 'L'); hsBoard.add('cpu', 0, 2, 'S'); hsBoard.add('ram', 1, 2, 'S'); hsBoard.add('gpu', 0, 3, 'S'); hsBoard.add('temps', 1, 3, 'S'); hsBoard.add('cooling', 2, 2, 'M'); hsBoard.add('m-net', 2, 3, 'S'); hsBoard.add('shield', 3, 3, 'S')`);
      for (let k = 0; k < 70 && !(await js('return hsDisplay.state.full || hsDisplay.state.err')); k++) await wait(1000);
      out.display = await js('return hsDisplay.state'); await wait(1500); await shot('03-filled');
      out.refused = await js(`return hs.call('displaySet', (hsDisplay.state.screens[0] || {}).key || 'x', 'brightness', 50).catch((e) => ({ ok: false, error: e.message }))`);
      check('screen writes are refused in a test', out.refused && !out.refused.ok, out.refused);
      await click('.ob-w[data-id="apps"] [data-size="S"]'); s = await st();
      check('resize to S', s.items.find((i) => i.id === 'apps').s === 'S' && await js(`return !!document.querySelector('.ob-w[data-id="apps"] .ob-tab') && !document.querySelector('#panel-ops-apps').offsetParent`));
      // real mouse drag: apps goes past the big one beside it
      const r = await js(`const b = document.querySelector('.ob-w[data-id="apps"] .ob-bar-t').getBoundingClientRect(), g = document.querySelector('.ob-grid').getBoundingClientRect(); return { x: Math.round(b.left + 40), y: Math.round(b.top + 12), dx: Math.round(g.width / 2) }`);
      const ev = (type, x, y) => w.webContents.sendInputEvent({ type, x, y, button: 'left', clickCount: 1, modifiers: type === 'mouseMove' ? ['leftButtonDown'] : [] });
      ev('mouseDown', r.x, r.y); await wait(60); ev('mouseMove', r.x + 60, r.y + 4); await wait(60); ev('mouseMove', r.x + r.dx, r.y + 4); await wait(60); ev('mouseUp', r.x + r.dx, r.y + 4); await wait(400);
      s = await st(); check('drag moves it past its neighbour', s.items.find((i) => i.id === 'apps').x === 2 && s.items.find((i) => i.id === 'apps').y === 0, s.items.find((i) => i.id === 'apps'));
      check('nothing overlaps', await js(`const b = [...document.querySelectorAll('.ob-w')].map((e) => e.getBoundingClientRect()); return !b.some((p, i) => b.some((q, j) => i < j && p.left < q.right - 1 && q.left < p.right - 1 && p.top < q.bottom - 1 && q.top < p.bottom - 1))`));
      // links
      await js(`showView('chipmap')`); await wait(2500); s = await st();
      check('old MAPS link opens MAPS inside OPERATIONS', s.peek === 'maps' && await js(`return HS.view === 'nexus' && !!document.querySelector('#view-chipmap .mp-tab')?.offsetParent`), s.peek); await shot('04-maps');
      for (const t of ['audio', 'net', 'startup', 'senses', 'chips']) { await js(`hsBoard.map('${t}')`); await wait(700); check(`map ${t}`, await js(`return hsMaps.current === '${t}' && !!document.querySelector('#mp-${t}').offsetParent`)); }
      await click('.ob-back'); check('back to the board', (await st()).peek === null && await js(`return document.body.contains(document.querySelector('#view-chipmap')) && !document.querySelector('#view-chipmap').offsetParent`));
      for (const [v, id] of [['router', 'router'], ['senses', 'senses'], ['hardware', 'power']]) { await js(`showView('${v}')`); await wait(500); check(`link ${v}`, (await st()).peek === id && await js(`return hsSecOpen('${v}')`)); }
      await js(`showView('nexus')`); await wait(200); check('OPERATIONS button returns to the board', (await st()).peek === null && !(await js(`return hsSecOpen('router') || hsSecOpen('hardware')`)));
      for (const d of ['readouts', 'thermal', 'tuning', 'heat', 'vram', 'core', 'details']) { await js(`hsBoard.drawer('${d}', true)`); await wait(150); check(`drawer ${d}`, await js(`return hsBoard.drawer('${d}')`)); }
      await js(`hsOpsReveal('#deep')`); await wait(5000); check('link to DEEP SCAN', (await st()).peek === 'deep' && await js(`return !!document.querySelector('#deep').offsetParent`)); await shot('05-deep');
      out.parts = await js(`return [...document.querySelectorAll('.ob-parts button')].map((b) => b.textContent)`);
      await click('.ob-parts [data-part]:not([data-part=""])'); check('DEEP SCAN: one part', await js(`return [...document.querySelectorAll('#deep .dp-grid > .panel')].filter((p) => p.offsetParent).length === 1`)); await shot('06-part');
      await js(`showView('nexus'); hsBoard.reveal('display')`); await wait(800); await shot('07-controls'); await js(`showView('nexus')`);
      out.find = await js(`return hsModules.findEntries().filter((e) => /brightness/.test(e[2])).length`); check('FIND knows brightness', out.find > 0);
      // reset + undo + save
      await js(`hsBoard.reset(); hsBoard.add('apps', 0, 0, 'L'); hsBoard.add('cpu', 2, 0, 'S'); hsBoard.add('display', 2, 1, 'M')`);
      await click('.ob-reset'); check('RESET empties the board', (await st()).items.length === 0 && await js(`return !!document.querySelector('.ob-start')`));
      await click('.ob-undo'); s = await st(); check('UNDO brings it back', s.items.length === 3);
      w.setContentSize(900, 800); await wait(1500); out.narrow = await js(`return getComputedStyle(document.querySelector('.ob-grid')).getPropertyValue('--cols')`); await shot('09-narrow');
      check('narrow window: 2 across, saved board unchanged', out.narrow.trim() === '2' && JSON.stringify((await st()).order) === JSON.stringify(s.order), out.narrow);
      fs.writeFileSync(path.join(dir, 'saved.json'), JSON.stringify(s.order));
      await js(`const p = document.querySelector('.panel.procs'); if (!document.body.contains(document.querySelector('#deep'))) throw new Error('deep lost')`);
    }
  } catch (e) { out.bad.push(`CRASH ${e.stack || e}`); }
  fs.writeFileSync(path.join(dir, `result-${run}.json`), JSON.stringify(out, null, 1));
  app.exit(0);
}, 8000);
