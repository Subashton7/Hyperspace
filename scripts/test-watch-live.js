// Dev check: HYPERSPACE Watch and the open TO-DO page show each other's ticks at once, in the real app: real main.js, real page, real
// todo.json (in a throwaway profile), a pretend watch over the sealed connection. Hidden, muted, never the real profile.
//   QUIET=1 HS_WATCHLIVE=<out folder> HS_SNAPSHOT=<out>/x.png HS_SNAPSHOT_DELAY=170000 HS_USERDATA=<throwaway> HS_NOTES_DIR=<throwaway>
//   HS_ADDONS_ONLY=none HS_INTRO=off HS_WATCH_TEST="http=18765,hello=47901,beacon=47900,watch=18080,trust=1" electron .
const fs = require('fs'), path = require('path');
module.exports = ({ app, BrowserWindow, api }) => {
  const dir = process.env.HS_WATCHLIVE, out = { ok: [], bad: [], ms: {} }, wait = (ms) => new Promise((r) => setTimeout(r, ms));
  app.on('browser-window-created', (_e, w) => w.webContents.setAudioMuted(true));
  const ok = (c, name) => (c ? out.ok : out.bad).push(name);
  const until = async (fn, what, ms = 20000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('timed out: ' + what); await wait(4); } };
  const mid = (l) => [...l].sort((a, b) => a - b)[l.length >> 1];
  setTimeout(async () => {
    const { createSim } = require('../modules/watch/sim-watch.js'), { createWatch } = require('../modules/watch/sim-hsw.js'), ID = 'c7773f'; let sim;
    try {
      const A = api(), w = await until(() => BrowserWindow.getAllWindows().find((x) => /index\.html/.test(x.webContents.getURL())), 'the window', 60000), js = (x) => w.webContents.executeJavaScript(`(async () => { ${x} })()`, true);
      await until(() => js('return !!window.hsModules && !document.body.classList.contains("booting")').catch(() => false), 'the page', 60000); ok(!w.isFocused() && w.getBounds().x < -5000, 'the window is far off-screen, without focus');
      A.todoSaveNotify({ tasks: [{ id: 'task-0001', text: 'Buy guitar strings', done: false, at: 1, cat: 'general' }, ...[0, 1, 2, 3].map((k) => ({ id: `task-100${k}`, text: `Thing ${k}`, done: false, at: 2 + k, cat: 'general' }))], daily: [], cats: [{ id: 'general', name: 'GENERAL', color: '#0f8' }] });
      sim = await createSim({ id: ID, httpPort: 18080, beaconPort: 47900, helloPort: 47901, autoAccept: 100, helloEvery: 300 });
      await until(async () => (await A.watchState()).watches.some((x) => x.found), 'the watch is found'); ok((await A.watchPair(ID)).ok, 'linked'); const st = await A.watchState(), key = sim.key; sim.close(); sim = null;
      const digits = { v: '' }, sw = createWatch({ port: st.port, id: ID, K: key, code: (c) => { digits.v = c; return true; } }); await sw.connect(); await sw.next('hi');
      const made = A.watchSecure(ID); await until(async () => digits.v && ((await A.watchState()).securing || {}).code === digits.v, 'digits'); await A.watchSecureAnswer(true, digits.v); ok((await made).ok, 'secure'); await sw.closed; await sw.connect(); ok((await sw.next('hi')).sec === 1, 'its own key');
      ok((await A.watchSwitch('pages', true)).ok, 'the pages'); await sw.next('hi', 5000, (h) => h.pages.length > 0);
      await js(`document.querySelectorAll('.wz, #welcome, .whatsnew, .wn').forEach((e) => e.remove()); document.querySelector('.nav[data-view="todo"]').click()`); await wait(1500);
      // the page's own box for that item; every change of it is timed inside the page
      const FIND = `const find = (t) => document.querySelector('#view-todo input[data-t="' + t + '"]');`;
      ok(await js(`${FIND} const b = find('task-0001'); return !!b && !b.checked`), 'the item is on the open TO-DO page, not ticked');
      sw.send({ t: 'sub', p: 'todo' }); let p = await sw.next('page', 5000, (x) => x.id === 'todo'); ok(p.items.some((i) => i.id === 'task-0001' && !i.on), 'and on the watch');
      const to = [], back = [];
      for (let k = 0; k < 6; k++) {
        const on = k % 2 === 0, seen = js(`${FIND} const end = Date.now() + 5000; while (Date.now() < end) { const b = find('task-0001'); if (${on} ? (!b || b.checked) : (b && !b.checked)) return Date.now(); await new Promise((r) => setTimeout(r, 4)); } return 0;`);
        await wait(60); const t0 = Date.now(); sw.send({ t: 'act', rid: k + 1, p: 'todo', a: 'tick', id: 'task-0001', v: on ? 1 : 0 }); const at = await seen; ok(at > 0, `tick ${k}: seen on the laptop`); to.push(at - t0); const r = await sw.next('res', 3000, (x) => x.rid === k + 1); ok(r && r.ok === 1, `tick ${k}: ${r && r.m}`); await wait(300);
      }
      ok(A.todoGet().tasks.find((t) => t.id === 'task-0001').done === false, 'and kept in the list itself'); sw.msgs.length = 0;
      for (let k = 0; k < 4; k++) { // the other way: a real click on the page's own box
        const id = `task-100${k}`; await wait(700); sw.msgs.length = 0; const t0 = await js(`${FIND} const b = find('${id}'); if (!b) return 0; const t = Date.now(); b.click(); return t;`); if (!t0) { out.bad.push(`no box to click (${k})`); break; }
        const g = await sw.next('page', 5000, (x) => { const i = x.items.find((y) => y.id === id); return !i || !!i.on; }); ok(!!g, `click ${k}: seen on the watch`); back.push(Date.now() - t0);
      }
      out.ms = { watchToLaptop: to, watchToLaptopMiddle: mid(to), laptopToWatch: back, laptopToWatchMiddle: mid(back) };
      ok(Math.max(...to) < 1000 && Math.max(...back) < 1000, 'every one within a second'); ok(mid(to) <= 300 && mid(back) <= 300, 'normally within 0.3 s');
      ok(!fs.existsSync(path.join(process.env.HS_USERDATA, 'watch.json')) || !fs.readFileSync(path.join(process.env.HS_USERDATA, 'watch.json'), 'utf8').includes(key), 'no key in plain text on disk');
      // the fans: a setting saved from the watch (the same call src/watch-fans.js makes) shows on the fan page at once; no helper runs here, so no real fan
      const c = [[40, 45], [95, 45]]; await A.setConfig({ fans: { mode: 'curve', cpu: c, gpu: c } }); await wait(100); ok(await js(`return document.querySelector('#fan-mode button.on').dataset.v`) === 'curve', 'the fan page follows'); await A.setConfig({ fans: { mode: 'max', cpu: c, gpu: c } }); await wait(100); ok(await js(`return document.querySelector('#fan-mode button.on').dataset.v`) === 'max', 'again');
      // TEST MODE in SETTINGS is the same switch
      await js(`document.querySelector('.nav[data-view="settings"]').click()`); await wait(1200); ok(await js(`const b = document.querySelector('.wt-set-test'); return !!b && b.checked && !b.disabled`), 'TEST MODE in SETTINGS, on'); await js(`document.querySelector('.wt-set-test').click()`); await wait(300); ok((await A.watchState()).switches.test === false, 'and it switches');
      fs.writeFileSync(path.join(dir, 'todo.png'), (await w.webContents.capturePage()).toPNG()); await sw.close();
    } catch (e) { out.bad.push(String(e.stack || e).slice(0, 500)); }
    try { if (sim) sim.close(); } catch {}
    fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify(out, null, 1)); app.exit(out.bad.length ? 1 : 0);
  }, 3000);
};
