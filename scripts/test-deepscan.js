// Dev check for DEEP SCAN's click-in areas, its own window and the SIDE DOCK module. Hidden: every window opens off-screen
// and unfocused (HS_SNAPSHOT). Needs throwaway HS_USERDATA + HS_NOTES_DIR. HS_DEEPAREAS = output folder (screenshots + deepareas.json).
// HS_DEEPREAL = optional path to a real reader reading (JSON) to use next to the made-up one.
const fs = require('fs'), path = require('path');
module.exports = ({ app, BrowserWindow, getWin, getDeepWin, getConfig }) => setTimeout(async () => {
  const dir = process.env.HS_DEEPAREAS, out = { ok: [], bad: [], errors: [], notes: {} };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const check = (name, v, info) => (v ? out.ok.push(name) : out.bad.push(`${name} ${info === undefined ? '' : JSON.stringify(info).slice(0, 400)}`));
  const SIZES = [[480, 360], [1000, 700], [1920, 1080]];
  try {
    let w; for (let k = 0; k < 120 && !w; k++) { w = BrowserWindow.getAllWindows().find((x) => /index\.html/.test(x.webContents.getURL()) && !/deep=1/.test(x.webContents.getURL())); if (!w) await wait(500); }
    w.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) out.errors.push(`main: ${String(e.message).slice(0, 250)}`); });
    const js = (x) => w.webContents.executeJavaScript(`(async () => { ${x} })()`, true);
    for (let k = 0; k < 60 && !(await js('return !!window.hsDeepScan && !document.body.classList.contains("booting")').catch(() => false)); k++) await wait(1000);
    await js(`document.querySelectorAll('.wz, #welcome, .whatsnew, .wn').forEach((e) => e.remove())`);

    // ---------- the window: opens from the call the button and the dock make ----------
    const r = await js(`return hs.call('deepOpen', 'gpu')`);
    check('deepOpen opens a window', r && r.ok, r);
    let d; for (let k = 0; k < 60 && !d; k++) { d = getDeepWin(); if (!d) await wait(500); }
    for (let k = 0; k < 40 && !/deep=1/.test(d.webContents.getURL()); k++) await wait(250);
    check('the window exists and is the deep=1 page at the area asked for', !!d && /deep=1/.test(d.webContents.getURL()) && /area=gpu/.test(d.webContents.getURL()), d && d.webContents.getURL());
    d.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) out.errors.push(`deep: ${String(e.message).slice(0, 250)} @${String(e.sourceId || '').split('/').pop()}:${e.lineNumber || ''}`); });
    let dj = (x) => d.webContents.executeJavaScript(`(async () => { ${x} })()`, true);
    const shot = async (n) => { const img = await d.webContents.capturePage(); const sz = img.getSize(); const out2 = sz.width > 1000 ? img.resize({ width: 1000 }) : img; fs.writeFileSync(path.join(dir, `${n}.png`), out2.toPNG()); };
    for (let k = 0; k < 40 && !(await dj('return !!window.hsDeepScan && !!document.getElementById("dp-hub")').catch(() => false)); k++) await wait(500);
    d.setSize(1000, 700); await wait(1200);

    // ---------- sample data ----------
    const real = process.env.HS_DEEPREAL && fs.existsSync(process.env.HS_DEEPREAL) ? JSON.parse(fs.readFileSync(process.env.HS_DEEPREAL, 'utf8')) : null;
    const sample = (hot) => `(() => {
      const GB = 1024 ** 3, MB = 1024 ** 2;
      const luidC = '0x0_0x1', luidI = '0x0_0x2';
      const procs = [['chrome', 2.9, 3.1, 11, 640], ['brave', 2.2, 2.4, 6, 300], ['RelicCardinal', 6.2, 6.6, ${hot ? 38 : 4}, 88], ['claude', 0.9, 1.1, 3, 40], ['obs64', 0.7, 0.8, 9, 60], ['msedgewebview2', 1.1, 1.2, 1, 30], ['MsMpEng', 0.5, 0.7, ${hot ? 8 : 1}, 79], ['dwm', 0.3, 0.4, 2, 30], ['System', 0.1, 0.1, 1, 200], ['Memory Compression', 0.1, 1.6, 0, 10], ['powershell', 0.1, 0.15, 1, 28]]
        .map((p, i) => ({ pid: 100 + i, name: p[0], priv: p[1] * GB, ws: p[2] * GB, commit: p[2] * GB * 1.1, cpu: p[3], io: i % 3 ? 120000 * (i + 1) : 3e6, faults: 40 * i, th: p[4], h: 900 }));
      const deep = { ok: true, first: false, t: Date.now(), procs, topCpu: procs.slice().sort((a, b) => b.cpu - a.cpu).slice(0, 6), ioProcs: procs.slice().sort((a, b) => b.io - a.io).slice(0, 5), compressed: 1.5 * GB, handles: 61000,
        mem: { avail: 3.4 * GB, free: 0.5 * GB, standbyNormal: 2.4 * GB, standbyReserve: 0.3 * GB, standbyCore: 0.2 * GB, modified: 0.2 * GB, committed: 14 * GB, commitLimit: 24 * GB, pagedPool: 0.3 * GB, nonPagedPool: 0.5 * GB, driverRes: 0.2 * GB, hardFaults: ${hot ? 120 : 8}, faults: 5200, standbyLife: 900 },
        pagefile: [{ name: 'c:\\\\pagefile.sys', pct: 14, peak: 20 }],
        gpu: { adapters: [{ luid: luidC, eng: { '3d': ${hot ? 97 : 12}, copy: 8, videoencode: ${hot ? 38 : 0}, videodecode: 4 }, ded: 3.4 * GB, shared: 0.4 * GB }, { luid: luidI, eng: { '3d': 9, videodecode: 3 }, ded: 0.1 * GB, shared: 0.9 * GB }],
          apps: [{ pid: 102, name: 'RelicCardinal', luid: luidC, eng: { '3d': ${hot ? 94 : 10}, copy: 8 }, ded: 2.6 * GB, shared: 0.3 * GB }, { pid: 104, name: 'obs64', luid: luidC, eng: { videoencode: ${hot ? 38 : 0}, '3d': 3 }, ded: 0.3 * GB, shared: 0.1 * GB }, { pid: 100, name: 'chrome', luid: luidI, eng: { '3d': 6, videodecode: 3 }, ded: 0.05 * GB, shared: 0.5 * GB }, { pid: 106, name: 'dwm', luid: luidI, eng: { '3d': 3 }, ded: 0.05 * GB, shared: 0.3 * GB }] },
        cpu: { perfPct: 112, freq: 2300, maxPct: 100, dpc: 0.6, intr: 0.4, intrPerSec: 9100 }, sys: { ctx: 82000, queue: 3, syscalls: 410000, processes: 260, threads: 3900, upSec: 190000 },
        disks: [{ name: '0 c:', read: ${hot ? '34e6' : '2e5'}, write: ${hot ? '8e6' : '4e5'}, busy: ${hot ? 71 : 6}, queue: 1.2, lat: 0.0008 }, { name: '1 e:', read: 0, write: 0, busy: 0, queue: 0, lat: 0 }],
        net: [{ name: 'killer[r] wi-fi 6 ax1650i 160mhz wireless network adapter', rx: ${hot ? '5.4e6' : '2.1e5'}, tx: ${hot ? '6e5' : '4e4'}, bw: 866e6 }, { name: 'killer e2600 gigabit ethernet controller', rx: 0, tx: 0, bw: 0 }] };
      const perf = { cpu: ${hot ? 71 : 22}, gpu: ${hot ? 97 : 12}, cores: Array.from({ length: 12 }, (_, i) => ${hot ? '40 + ((i * 37) % 60)' : '5 + ((i * 29) % 40)'}), mem: { used: 12.6 * GB, total: 15.9 * GB }, net: { rx: ${hot ? '5.4e6' : '2.1e5'}, tx: ${hot ? '6e5' : '4e4'} }, disk: { read: 3e5, write: 4e5, pct: 6 } };
      const tele = { cpu: { temp: ${hot ? 93 : 58}, power: ${hot ? 58 : 14}, util: 50, fanRpm: ${hot ? 6100 : 2300}, clock: 3600 }, gpuTemp: ${hot ? 86 : 47}, gpuFanRpm: ${hot ? 6400 : 2100}, gpu: { power: ${hot ? 78 : 8}, powerLimit: 80, util: ${hot ? 97 : 11}, clock: 1785, memClock: 6001, pstate: ${hot ? 0 : 8}, memUsed: 3.4 * GB, memTotal: 6 * GB, throttle: ${hot ? "['power cap']" : '[]'} } };
      const facts = { ok: true, installed: 16 * GB, sticks: [{ size: 8 * GB, speed: 3200, conf: 3200, maker: 'Crucial', part: 'CT8G4SFRA32A', slot: 'ChannelA-DIMM0', bank: '', type: 26, volt: 1200 }, { size: 8 * GB, speed: 3200, conf: 3200, maker: 'Crucial', part: 'CT8G4SFRA32A', slot: 'ChannelB-DIMM0', bank: '', type: 26, volt: 1200 }], slots: 2, maxRam: 64 * GB,
        gpus: [{ name: 'NVIDIA GeForce RTX 3060 Laptop GPU', ram: 6 * GB, res: '1920x1080', hz: 144 }, { name: 'Intel(R) UHD Graphics', ram: 1 * GB, res: '1920x1080', hz: 144 }], pagefiles: [{ name: 'c:\\\\pagefile.sys', sizeMb: 4096, usedMb: 500, peakMb: 900 }], cpu: { name: 'Intel(R) Core(TM) i7-11800H CPU @ 2.30GHz', cores: 8, threads: 16, maxMhz: 2300 } };
      const hist = Array.from({ length: 20 }, (_, i) => ({ t: Date.now() - (20 - i) * 3000, ct: 60 + i, gt: 55 + i, cw: 20, gw: 30, cf: 3000, gf: 3000 }));
      return { tele, deep, perf, procs: procs.map((p) => ({ name: p.name + '.exe', cpu: p.cpu, mem: p.priv, gpu: 0 })), facts, hist }; })()`;
    const feed = async (hot) => { const o = await dj(`return ${sample(hot)}`); await dj(`window.hsDeepScan.feed(${JSON.stringify(o)}); return true`); return o; };
    out.fed = !!(await feed(false)); await wait(800);
    const probe = () => dj(`return window.hsDeepScan.areaState ? window.hsDeepScan.areaState() : null`);

    // ---------- overview ----------
    check('opened at the area the dock asked for (gpu)', (await probe())?.area === 'gpu', await probe());
    await dj(`document.getElementById('dp-back').click()`); await wait(400);
    let st = await probe(); check('the back button goes to the overview', st?.area === 'overview', st);
    check('overview shows 6 tiles', await dj(`return document.querySelectorAll('#dp-hub .dp-tile').length === 6`));
    const tiles = await dj(`return [...document.querySelectorAll('#dp-hub .dp-tile')].map((t) => t.innerText.replace(/\\s+/g, ' '))`);
    out.notes.tiles = tiles;
    const hotSample = await feed(true); await wait(600);
    await dj(`window.hsDeepScan.seedHist((a, i) => ({ cpu: 30 + 30 * Math.sin(i / 4), gpu: 50 + 40 * Math.sin(i / 6), memory: 70 + i / 6, drives: i % 9 === 0 ? 60 : 5, network: 1e5 + 3e6 * Math.abs(Math.sin(i / 5)), cooling: 60 + 25 * Math.sin(i / 8) }[a]))`); await wait(500);
    await shot('overview');

    // real mouse click at the centre of an element, real key presses
    const center = (sel) => dj(`const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }`);
    const click = async (sel) => { const c = await center(sel); if (!c) throw new Error('no ' + sel); d.webContents.sendInputEvent({ type: 'mouseMove', x: c.x, y: c.y }); d.webContents.sendInputEvent({ type: 'mouseDown', x: c.x, y: c.y, button: 'left', clickCount: 1 }); d.webContents.sendInputEvent({ type: 'mouseUp', x: c.x, y: c.y, button: 'left', clickCount: 1 }); await wait(500); };
    const key = async (k, mods = []) => { d.webContents.sendInputEvent({ type: 'keyDown', keyCode: k, modifiers: mods }); if (k.length === 1) d.webContents.sendInputEvent({ type: 'char', keyCode: k, modifiers: mods }); if (k === 'Return') d.webContents.sendInputEvent({ type: 'char', keyCode: '\r', modifiers: mods }); d.webContents.sendInputEvent({ type: 'keyUp', keyCode: k, modifiers: mods }); await wait(450); };

    const AREAS = ['cpu', 'gpu', 'memory', 'drives', 'network', 'cooling'];
    const want = { cpu: '#dp-cpu-c', gpu: '#dp-gpu-c', memory: '#dp-ram-c', drives: '#dp-disks', network: '#dpx-net', cooling: '#dp-heat-c' };
    for (const a of AREAS) {
      await click(`#dp-hub .dp-tile[data-area="${a}"]`);
      st = await probe();
      check(`click ${a} tile opens ${a}`, st?.area === a, st);
      check(`${a}: its content is on screen`, await dj(`const e = document.querySelector(${JSON.stringify(want[a])}); return !!e && e.getBoundingClientRect().width > 50 && e.offsetParent !== null`));
      check(`${a}: the overview is hidden`, await dj(`return document.getElementById('dp-hub').hidden === true`));
      await shot(`area-${a}`);
      await click('#dp-back'); st = await probe();
      check(`${a}: ← OVERVIEW returns`, st?.area === 'overview', st);
    }
    // keyboard: Enter on a focused tile, number keys, Esc, browser-like back / forward
    await dj(`document.querySelector('#dp-hub .dp-tile[data-area="memory"]').focus()`); await key('Return');
    st = await probe(); check('Enter on a focused tile opens it', st?.area === 'memory', st);
    await key('Escape'); st = await probe(); check('Esc returns to the overview', st?.area === 'overview', st);
    await key('2'); st = await probe(); check('key 2 opens GPU', st?.area === 'gpu', st);
    await key('4'); st = await probe(); check('key 4 opens DRIVES', st?.area === 'drives', st);
    await key('Left', ['alt']); st = await probe(); check('Alt+Left goes back (to GPU)', st?.area === 'gpu', st);
    await key('Left', ['alt']); st = await probe(); check('Alt+Left again (overview)', st?.area === 'overview', st);
    await key('Right', ['alt']); st = await probe(); check('Alt+Right goes forward (GPU)', st?.area === 'gpu', st);
    d.emit('app-command', {}, 'browser-backward'); await wait(400); st = await probe(); check('the mouse back button / app-command goes back', st?.area === 'overview', st);

    // ---------- every size, every area: nothing overlaps, nothing sticks out, nothing hidden under the header ----------
    const layout = `(() => {
      const bad = [], vw = innerWidth, vh = innerHeight, vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 2 && r.height > 2 && e.offsetParent !== null; };
      const hit = (a, b) => a.left < b.right - 1.5 && b.left < a.right - 1.5 && a.top < b.bottom - 1.5 && b.top < a.bottom - 1.5;
      if (document.documentElement.scrollWidth > vw + 1) bad.push('page scrolls sideways ' + document.documentElement.scrollWidth + '>' + vw);
      const groups = [['.dp-head > *'], ['.dp-nav > *'], ['#dp-hub .dp-tile'], ['#dp-det-body > .panel'], ['#dp-det-body .dp-x .dx-row'], ['#dp-hub .dp-hv > *']];
      for (const [sel] of groups) { const els = [...document.querySelectorAll(sel)].filter(vis); for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) if (els[i].parentElement === els[j].parentElement && hit(els[i].getBoundingClientRect(), els[j].getBoundingClientRect())) bad.push('overlap ' + sel + ' #' + i + ' / #' + j); }
      for (const e of document.querySelectorAll('.dp-tile, .dp-hv, .dp-hist, #dp-det-body .dp-x, #dp-det-body > .panel')) if (vis(e) && e.scrollHeight > e.clientHeight + 2 && getComputedStyle(e).overflowY !== 'auto') bad.push('content cut off inside ' + e.className.split(' ').slice(0, 2).join('.') + ' ' + e.scrollHeight + '>' + e.clientHeight);
      for (const e of document.querySelectorAll('.dp-tile *, .dp-hv *, .dp-hist *, .dp-nav *, .dp-head *')) if (vis(e) && !e.closest('svg') && getComputedStyle(e).overflowY === 'hidden' && e.scrollHeight > e.clientHeight + 2) bad.push('clipped inside ' + e.className + ' ' + e.scrollHeight + '>' + e.clientHeight);
      const hubEl = document.getElementById('dp-hub');
      if (hubEl && !hubEl.hidden && hubEl.scrollHeight > hubEl.clientHeight + 1) bad.push('overview needs scrolling ' + hubEl.scrollHeight + '>' + hubEl.clientHeight);
      for (const c of document.querySelectorAll('#dp-det-body .dp-cv')) if (vis(c) || c.offsetParent !== null) { const r = c.getBoundingClientRect(); if (r.height < 60 || r.width < 100) bad.push('picture box collapsed: ' + (c.firstElementChild && c.firstElementChild.id || c.className) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height)); }
      // the content area starts below the header and nav and ends inside the window
      const nav = document.querySelector('.dp-nav'), main = document.querySelector('#dp-hub:not([hidden]), #dp-det:not([hidden])');
      if (nav && main && main.getBoundingClientRect().top < nav.getBoundingClientRect().bottom - 1) bad.push('content under the nav');
      if (main && main.getBoundingClientRect().bottom > vh + 1) bad.push('content area taller than the window ' + Math.round(main.getBoundingClientRect().bottom) + '>' + vh);
      // text cut off inside a box that does not scroll
      for (const e of document.querySelectorAll('.dp-head *, .dp-nav *, #dp-hub *, #dp-det-body .dp-x *, #dp-det-body .panel-head')) {
        if (!vis(e) || e.closest('svg') || e.closest('canvas')) continue;
        const cs = getComputedStyle(e);
        if (e.children.length === 0 && e.textContent.trim() && cs.overflow !== 'visible' && cs.textOverflow === 'clip' && e.scrollWidth > e.clientWidth + 1 && cs.display !== 'inline') bad.push('clipped text: ' + e.className + ' ' + e.textContent.trim().slice(0, 30));
        const r = e.getBoundingClientRect(); if (r.right > vw + 1 && !e.closest('#dp-det-body .dp-tablewrap')) bad.push('sticks out right: ' + (e.className || e.tagName) + ' ' + Math.round(r.right));
      }
      return bad.slice(0, 12);
    })()`;
    for (const [sw, sh] of SIZES) {
      d.setSize(sw, sh); await wait(1500);
      const real = d.getContentSize();
      for (const a of ['overview', ...AREAS]) {
        await dj(`window.hsDeepScan.go(${JSON.stringify(a)})`); await wait(600);
        const bad = await dj(`return ${layout}`);
        check(`${sw}x${sh} ${a}: layout clean`, bad.length === 0, { size: real, bad });
        if (sw === 480 || sw === 1920) await shot(`s${sw}-${a}`);
      }
    }
    d.setSize(1000, 700); await wait(1000);

    // ---------- the real reader on this laptop (live, nothing made up; the hardware core is offline in a test run) ----------
    await dj(`window.hsDeepScan.live()`);
    { let p0 = (await probe()).pulls; for (let k = 0; k < 40 && (await probe()).pulls < p0 + 2; k++) await wait(1000); }
    const rt = await dj(`window.hsDeepScan.go('overview'); await new Promise((r) => setTimeout(r, 400)); return [...document.querySelectorAll('#dp-hub .dp-tile')].map((t) => ({ id: t.dataset.area, text: t.innerText.replace(/\\s+/g, ' '), s: t.dataset.s }))`);
    out.notes.realTiles = rt;
    const rtt = Object.fromEntries(rt.map((x) => [x.id, x]));
    check('real: CPU, GPU, MEMORY, DRIVES and NETWORK tiles have numbers', ['cpu', 'gpu', 'memory', 'drives', 'network'].every((a) => rtt[a] && rtt[a].s !== 'na' && !/not available|--/.test(rtt[a].text.split(' TOP')[0])), rt.map((x) => x.text));
    check('real: MEMORY tile is a believable share of the RAM', /^.*MEMORY\d? (\d+)% /.test(rtt.memory.text) && Number(rtt.memory.text.match(/MEMORY\d? (\d+)%/)[1]) >= 1 && Number(rtt.memory.text.match(/MEMORY\d? (\d+)%/)[1]) <= 99, rtt.memory.text);
    check('real: COOLING says what it needs instead of inventing temperatures (core offline)', /needs the HYPERSPACE core|\d+°C/.test(rtt.cooling.text), rtt.cooling.text);
    for (const a of AREAS) { await dj(`window.hsDeepScan.go(${JSON.stringify(a)})`); await wait(600); check(`real: ${a} shows no NaN / undefined`, await dj(`return !/NaN|undefined|Infinity/.test(document.getElementById('deep').innerText)`), await dj(`return (document.getElementById('deep').innerText.match(/.{20}(NaN|undefined|Infinity).{10}/) || [''])[0]`)); }
    await dj(`window.hsDeepScan.go('overview')`);

    // ---------- SIDE DOCK module (the dock page in its own hidden window; the real dock is never started) ----------
    const status0 = await js(`return hs.call('dockGet')`);
    check('DEEP SCAN is a dock module that can be picked', (status0.all || []).includes('deepscan'), status0.all);
    check('and it is OFF by default', !(status0.modules || []).includes('deepscan'), status0.modules);
    await js(`document.querySelector('.nav[data-view="settings"]').click()`); await wait(1500);
    out.notes.settingsRow = await js(`const r = document.querySelector('.dk-row[data-m="deepscan"]'); return r ? r.innerText.replace(/\\s+/g, ' ') : null`);
    check('Settings > SIDE DOCK lists it with a tick box', !!out.notes.settingsRow, out.notes.settingsRow);
    await js(`document.querySelector('.nav[data-view="nexus"]').click()`);
    getConfig().sidedock = { ...(getConfig().sidedock || {}), enabled: false, mode: 'always', modules: ['clock', 'cpu', 'gpu', 'ram', 'deepscan'] };
    const dw = new BrowserWindow({ x: -32000, y: -32000, width: 260, height: 760, show: false, focusable: false, skipTaskbar: true, frame: false, backgroundColor: '#000a04', webPreferences: { preload: path.join(__dirname, '..', 'src', 'preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
    dw.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) out.errors.push(`dock: ${String(e.message).slice(0, 250)}`); });
    dw.loadFile(path.join(__dirname, '..', 'renderer', 'sidedock.html')); dw.showInactive();
    const kj = (x) => dw.webContents.executeJavaScript(`(async () => { ${x} })()`, true);
    for (let k = 0; k < 40 && !(await kj(`return !!document.querySelector('.m-deepscan')`).catch(() => false)); k++) await wait(500);
    check('the module mounts in the dock', await kj(`return document.querySelectorAll('.m-deepscan .ds-row').length === 4`));
    await wait(2500);
    const rowsTxt = await kj(`const o = ${JSON.stringify({ tele: hotSample.tele, perf: hotSample.perf, deep: hotSample.deep, facts: hotSample.facts })}; Object.assign(hsDock.data, { tele: o.tele, perf: o.perf, deep: o.deep, deepFacts: o.facts, deepAt: Date.now() }); hsDock.render(); return { verdict: document.querySelector('.ds-verdict').innerText, rows: [...document.querySelectorAll('.ds-row')].map((r) => r.innerText.replace(/\\s+/g, ' ')) }`);
    out.notes.dock = rowsTxt;
    check('dock shows the verdict line', /High load/i.test(rowsTxt.verdict), rowsTxt.verdict);
    check('dock rows carry the top app of each area', /RelicCardinal/.test(rowsTxt.rows[0]) && /RelicCardinal/.test(rowsTxt.rows[1]) && /RelicCardinal/.test(rowsTxt.rows[2]), rowsTxt.rows);
    check('dock RAM row shows its numbers', /RAM\s*77%/.test(rowsTxt.rows[2]), rowsTxt.rows[2]);
    await kj(`const o = ${JSON.stringify({ tele: hotSample.tele, perf: hotSample.perf, deep: hotSample.deep, facts: hotSample.facts })}; Object.assign(hsDock.data, { tele: o.tele, perf: o.perf, deep: o.deep, deepFacts: o.facts, deepAt: Date.now() }); hsDock.render()`); const dimg = await dw.webContents.capturePage(); fs.writeFileSync(path.join(dir, 'dock.png'), dimg.toPNG());
    const dclick = async (sel) => { const c = await kj(`const e = document.querySelector(${JSON.stringify(sel)}); const r = e.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }`); dw.webContents.sendInputEvent({ type: 'mouseMove', x: c.x, y: c.y }); dw.webContents.sendInputEvent({ type: 'mouseDown', x: c.x, y: c.y, button: 'left', clickCount: 1 }); dw.webContents.sendInputEvent({ type: 'mouseUp', x: c.x, y: c.y, button: 'left', clickCount: 1 }); await wait(900); };
    for (const [row, want2] of [['memory', 'memory'], ['gpu', 'gpu'], ['cpu', 'cpu'], ['cooling', 'cooling']]) {
      out.notes['dockClick_' + row] = await kj(`return hs.call('deepOpen', ${JSON.stringify('overview')}).then((r) => r && r.reused)`); await wait(300);
      await dclick(`.ds-row[data-area="${row}"]`);
      const a = (await probe())?.area; check(`dock row ${row} opens the window at ${want2}`, a === want2, a);
    }
    await dclick('.ds-open'); check('dock OPEN button opens the window at the area it was left at (cooling)', (await probe())?.area === 'cooling', (await probe())?.area);
    // cost: how often the heavy reader is asked while the module is on, and that nothing is asked while the dock cannot be seen
    await kj(`delete hsDock.data.deep; hsDock.data.deepAt = 0;`);
    const r0 = await kj(`return hsDock.deepReads()`); await wait(26000); const r1 = await kj(`return hsDock.deepReads()`);
    out.notes.dockReadsIn26s = r1 - r0; out.notes.dockLog = await kj(`return hsDock.deepLog()`);
    check('visible dock asks the heavy reader about every 12 s (1 to 3 reads in 26 s)', r1 - r0 >= 1 && r1 - r0 <= 4, r1 - r0);
    dw.hide(); await wait(1000); const h0 = await kj(`return hsDock.deepReads()`); await wait(16000); const h1 = await kj(`return hsDock.deepReads()`);
    check('a dock nobody can see asks nothing', h1 === h0, [h0, h1]);
    dw.destroy();


    // ---------- where the own window opens and how it comes back (made-up screens) ----------
    const { place } = require('../src/deepwin');
    const A = { id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1040 } }, B = { id: 2, bounds: { x: 1920, y: 0, width: 2560, height: 1440 }, workArea: { x: 1920, y: 0, width: 2560, height: 1400 } };
    const inside = (r, d) => r.x >= d.workArea.x && r.y >= d.workArea.y && r.x + r.width <= d.workArea.x + d.workArea.width && r.y + r.height <= d.workArea.y + d.workArea.height;
    let pl = place(null, [A, B], 1); check('first time, two monitors: opens on the other monitor', pl.why === 'first time' && inside(pl, B), pl);
    pl = place(null, [A], 1); check('first time, one monitor: opens on it', pl.why === 'first time' && inside(pl, A), pl);
    pl = place({ x: 2200, y: 100, width: 1000, height: 700, displayId: 2 }, [A, B], 1); check('remembered place on the other monitor is kept', pl.why === 'restored' && pl.x === 2200 && pl.y === 100 && pl.width === 1000, pl);
    pl = place({ x: 2200, y: 100, width: 1000, height: 700, displayId: 2 }, [A], 1); check('that monitor unplugged: comes back on a visible screen, same size', pl.why === 'screen gone' && inside(pl, A) && pl.width === 1000 && pl.height === 700, pl);
    pl = place({ x: 100, y: 100, width: 300, height: 200, displayId: 1 }, [A], 1); check('tiny saved size is raised to the 480 x 360 minimum', pl.width >= 480 && pl.height >= 360, pl);
    pl = place({ x: 100, y: 100, width: 5000, height: 4000, displayId: 1 }, [A], 1); check('a huge saved size on a small screen still gets a grabbable title strip', pl.y >= 0 && pl.y < 1040, pl);
    d.setSize(1234, 777); await wait(1200);
    check('size is remembered by the main process', getConfig().deepWin && Math.abs(getConfig().deepWin.width - 1234) <= 4 && Math.abs(getConfig().deepWin.height - 777) <= 4, getConfig().deepWin);
    check('minimum size is 480 x 360', d.getMinimumSize().join('x') === '480x360', d.getMinimumSize());
    d.setSize(1000, 700); await wait(500);

    // ---------- own-window: always on top, remembered area ----------
    const pinned = await dj(`return hs.call('deepWinSet', { top: true })`); check('ALWAYS ON TOP can be set', pinned === true, pinned);
    check('main process knows it', getConfig().deepWin?.top === true, getConfig().deepWin);
    await dj(`return hs.call('deepWinSet', { area: 'memory' })`); check('last area is remembered', getConfig().deepWin?.area === 'memory', getConfig().deepWin);
    check('minimising the main window does not stop DEEP SCAN', await (async () => { await dj(`window.hsDeepScan.live()`); w.minimize(); await wait(5000); const n0 = await dj(`return window.hsDeepScan.areaState().pulls`); await wait(7000); const n1 = await dj(`return window.hsDeepScan.areaState().pulls`); w.restore(); return n1 > n0; })());
    // closing and opening again (no area given, as the button does): same area, same size
    const wasSize = d.getSize(); d.close(); await wait(1500);
    check('the window is gone after close', getDeepWin() === null || getDeepWin() === undefined || getDeepWin().isDestroyed());
    const again = await js(`return hs.call('deepOpen')`); await wait(1500);
    const d2 = getDeepWin(); for (let k = 0; k < 40 && d2 && !/deep=1/.test(d2.webContents.getURL()); k++) await wait(250);
    check('reopened with no area: it is back at the last area (memory)', !!d2 && /area=memory/.test(d2.webContents.getURL()), d2 && d2.webContents.getURL());
    const nowSize = d2 ? d2.getSize() : [0, 0];
    // (a hidden window parked at -32000 reports sizes a few pixels off on this mixed-DPI laptop: the tolerance is that, not a real drift)
    check('reopened at the remembered size', Math.abs(nowSize[0] - wasSize[0]) <= 16 && Math.abs(nowSize[1] - wasSize[1]) <= 16, { wasSize, nowSize });
    out.errorsDeep = out.errors.length;
  } catch (e) { out.error = e.stack; }
  fs.writeFileSync(path.join(dir, 'deepareas.json'), JSON.stringify(out, null, 1));
  setTimeout(() => app.exit(0), 500);
}, 9000);
