// MARKETS, WATCH and HARDWARE on the phone, off-screen: the real phone server (127.0.0.1:7794, throwaway profile) with MADE-UP laptop
// answers (the real MY BUYS maths from modules/markets/buys.js on made-up prices), the phone page in a hidden 375x812 window.
//   QUIET=1 npx electron scripts/test-phone-mhw.js [screenshots folder]     (MHW_LOG=<file> also appends the results to a file)
const { app, BrowserWindow } = require('electron');
const fs = require('fs'), os = require('os'), path = require('path');
const { Remote } = require('../src/remote');
const B = require('../modules/markets/buys');
const phoneMarkets = require('../src/phone-markets'), phoneWatch = require('../src/phone-watch'), phoneHardware = require('../src/phone-hardware');
const shots = process.argv.slice(2).filter((a) => !a.startsWith('-') && !/test-phone-mhw/.test(a))[0];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-mhw-'));
process.env.HS_USERDATA = path.join(tmp, 'profile'); process.env.HS_NOTES_DIR = path.join(tmp, 'notes');
app.setPath('userData', path.join(tmp, 'profile'));
const PORT = 7794, KEY = 'k'.repeat(32), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 20000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (await fn()) return true; } catch {} await wait(500); } return false; };
let bad = 0, n = 0;
const say = (...a) => { console.log(...a); if (process.env.MHW_LOG) fs.appendFileSync(process.env.MHW_LOG, a.join(' ') + '\n'); };
const ok = (name, c, x = '') => { n++; if (!c) bad++; say(c ? 'ok   ' : 'FAIL ', name, c ? '' : x); };
const XSS = '<img src=x onerror="window.__xss=1">';
let xssOn = false; const nm = (plain) => (xssOn ? XSS : plain); // (the hostile names only appear in one dedicated step, never in the screenshots)

// ---- made-up prices: weekdays of the last 60 days, one company going up, one down
const today = B.todayOf(new Date());
const days = []; for (let i = 60; i >= 0; i--) { const d = B.addDays(today, -i); if (!['Saturday', 'Sunday'].includes(B.dowOf(d))) days.push(d); }
const closes = (a, b) => days.map((_, i) => Math.round((a + (b - a) * i / (days.length - 1)) * 100) / 100);
const HIST = { AAPL: closes(100, 120), TSLA: closes(300, 270) };
const daily = async (s, from) => { if (!HIST[s]) throw new Error('no such ticker'); const idx = days.map((d, i) => (d >= from ? i : -1)).filter((i) => i >= 0); return { meta: { cur: 'USD', tz: 'UTC', gmtoffset: 0, regEnd: 0, name: s }, d: idx.map((i) => days[i]), c: idx.map((i) => HIST[s][i]), splits: [] }; };
const quote = async (s) => { if (!HIST[s]) throw new Error('no such ticker'); return { price: HIST[s][HIST[s].length - 1], time: Math.floor(Date.now() / 1000), cur: 'USD' }; };
const LOTS = [
  { id: 'lot-a', sym: 'AAPL', name: 'Apple', date: days[10], dollars: 1000, shares: null, price: null, fee: null, note: 'first one', sells: [] },
  { id: 'lot-b', sym: 'TSLA', name: 'Tesla', date: days[20], dollars: 500, shares: null, price: null, fee: null, note: '', sells: [] },
  { id: 'lot-c', sym: 'AAPL', name: 'Apple', date: days[30], dollars: 600, shares: null, price: null, fee: null, note: '', sells: [] }];
const WATCHLIST = ['AAPL', 'TSLA', 'XSSY'];
const mk = { quotes: 0, report: 0, chart: 0 };
const mkApi = {
  mkGet: () => ({ watch: WATCHLIST, ranges: ['1d', '1m', '1y', 'max'], source: 'Made-up prices', hasKey: true, needsKey: false, history: true, range: '1d', alerts: [], sourceId: 'yahoo' }),
  mkQuotes: async (list) => { mk.quotes++; return list.map((s) => (s === 'XSSY' ? { s, name: nm('Nano Corp'), cur: 'USD', price: 5, base: 4, chg: 25, spark: [4, 5, 4.5, 5] } : HIST[s] ? { s, name: s === 'AAPL' ? 'Apple Inc' : 'Tesla Inc', cur: 'USD', price: HIST[s].at(-1), base: HIST[s].at(-2), chg: (HIST[s].at(-1) / HIST[s].at(-2) - 1) * 100, spark: HIST[s].slice(-30) } : { s, error: 'no such ticker' })); },
  mkChart: async (s) => { mk.chart++; if (chartFail || !HIST[s]) throw new Error('no such ticker'); return { meta: { s, name: s + ' Inc', cur: 'USD', price: HIST[s].at(-1), base: HIST[s][0], chg: 20, high52: 130, low52: 80, dayHigh: 121, dayLow: 119, vol: 123456, time: Math.floor(Date.now() / 1000) }, t: days.map((d) => Date.parse(d) / 1000), c: HIST[s] }; },
  mkBuys: () => ({ lots: LOTS, source: 'Made-up prices', history: true, hasKey: true, needsKey: false, today }),
  mkBuyReport: async (view) => { mk.report++; return B.build(LOTS, { daily, quote }, view, { today }); },
};
let wState = null; const rings = [];
const WATCH_STATE = { running: true, port: 8765, hears: 1, host: 'LAPTOP', laptopId: 'LAPTOPID-SECRET', trusted: true, network: 'Home Wifi', now: Date.now(), pairing: { id: 'w1', left: 30, code: '4242' },
  watches: [{ id: 'WATCHID-SECRET', name: 'the maker watch', fw: '1.2.0', ip: '192.168.1.77', seen: Date.now() - 4000, found: true, linked: true, mine: true, battery: 62, charging: true, rssi: -55, uptime: 7300, key: 'PAIRKEY-SECRET' },
    { id: 'w2', name: 'Stranger', fw: '1', ip: '192.168.1.99', seen: Date.now(), found: true, linked: false, battery: 50 }] };
const watchApi = { watchState: async () => ({ ...(wState || WATCH_STATE), now: Date.now() }), watchFind: async (id) => { rings.push(id); return { ok: true }; } };
const hwTree = { ok: true, totalMa: 600, power: { battery: true, volts: 12.4, plugged: true, charging: true, critical: false, chargeW: 30, dischargeW: 0, amps: 2.4, remainWh: 40, fullWh: 55, designWh: 60, percent: 72.5, health: 91.6, cycles: 120, minutesToFull: 45, maker: 'ACME', model: 'SERIALISH-BAT-0042', chemistry: 'LION' },
  sockets: [{ id: 'USB-C-c', kind: 'USB-C', label: 'USB-C', supplyMa: 3000, usedMa: 500, device: { name: 'USB Composite Device', product: 'Sandisk Extreme', maker: 'SanDisk', speed: '5 Gbps', gen: 'USB 3', maxMa: 500, selfPowered: false, cls: 'Mass storage', id: 'USB\\VID_0781&PID_5581\\SERIAL123456', vid: '0781', pid: '5581', address: 7, driver: 'usbstor.sys', drives: [{ letter: 'E:', label: 'STICK', fs: 'exFAT', free: 20e9, size: 64e9 }], functions: ['USB Mass Storage'] } },
    { id: 'USB-A-1', kind: 'USB-A 3', label: 'USB-A 1', supplyMa: 900, usedMa: 100, device: { name: 'Generic USB Hub', isHub: true, speed: '480 Mbps', gen: 'USB 2', maxMa: 100, selfPowered: false, hub: { busPowered: true, usedMa: 100, ports: [{ port: 1, get device() { return { name: nm('Keyboard'), speed: '12 Mbps', gen: 'USB 1', maxMa: 100, id: 'USB\SERIAL999' }; } }, { port: 2, device: null }] } } },
    { id: 'USB-A-2', kind: 'USB-A 2', label: 'USB-A 2', supplyMa: 500, usedMa: 0, device: null }],
  builtin: [{ name: 'Integrated Camera', maker: 'Chicony', speed: '480 Mbps', gen: 'USB 2', maxMa: 200, id: 'USB\\SERIAL555' }] };
let usbCalls = 0, usbFail = false, chartFail = false;
const hw = phoneHardware({ usb: async () => { usbCalls++; if (usbFail) throw new Error('could not read the USB ports'); return JSON.parse(JSON.stringify(hwTree)); }, perf: async () => ({ battery: { pct: 50, charging: false } }) });
const markets = phoneMarkets({ api: mkApi }), watch = phoneWatch({ api: watchApi });
const counts = { watch: 0 };
const wrapped = { ...markets, ...watch, ...hw, phoneWatch: async () => { counts.watch++; return watch.phoneWatch(); }, getState: async () => ({}), perf: async () => ({ cpu: 5, cores: [1, 2], mem: { used: 1, total: 2 }, drives: [] }) };

app.whenReady().then(async () => {
  // ---- what the phone is told
  const m = await markets.phoneMarkets();
  ok('markets: watchlist with price and day change', m.quotes[0].s === 'AAPL' && m.quotes[0].price === 120 && m.quotes[0].chg > 0 && m.quotes[1].chg < 0);
  ok('markets: every listed ticker is there', m.quotes.find((q) => q.s === 'XSSY').price === 5 && m.quotes.length === 3);
  const expAll = await B.build(LOTS, { daily, quote }, { type: 'all' }, { today });
  ok('buys: the phone shows the module\'s own maths (all purchases)', Math.abs(m.buys.report.groups[0].gain - expAll.groups[0].gain) < 1e-6 && m.buys.report.groups[0].gain > 0, JSON.stringify(m.buys.report.groups));
  ok('buys: the rising purchase gained, the falling one lost', m.buys.report.rows.find((r) => r.id === 'lot-a').gain > 0 && m.buys.report.rows.find((r) => r.id === 'lot-b').gain < 0);
  ok('buys: one line per company', m.buys.companies.map((c) => c.sym).sort().join() === 'AAPL,TSLA');
  const co = await B.build(LOTS, { daily, quote }, { type: 'company', sym: 'AAPL' }, { today });
  ok('buys: company group = the module\'s company view', Math.abs(m.buys.companies.find((c) => c.sym === 'AAPL').groups[0].gain - co.groups[0].gain) < 1e-6);
  const dv = await markets.phoneBuys({ type: 'day', date: days[10], mode: 'since' });
  ok('buys: a day returns that day\'s purchases', dv.rows.length === 1 && dv.rows[0].id === 'lot-a' && dv.asked.date === days[10]);
  const rep0 = mk.report;
  for (const [name, v] of [['not an object', 'x'], ['bad type', { type: 'rm' }], ['bad symbol', { type: 'company', sym: '../../x' }], ['bad id', { type: 'lot', id: '../a' }], ['bad date', { type: 'day', date: '2026-13-45', mode: 'since' }], ['bad mode', { type: 'day', date: days[5], mode: 'x' }], ['date injection', { type: 'day', date: days[5] + '<script>', mode: 'since' }]]) {
    let e = null; try { await markets.phoneBuys(v); } catch (er) { e = er.message; } ok(`validated: ${name} is refused`, !!e, String(e));
  }
  ok('validated: a refused view never reaches the module', mk.report === rep0);
  let e1 = null; try { await markets.phoneMarketChart('../../etc', '1y'); } catch (er) { e1 = er.message; } ok('validated: a bad ticker for the chart is refused', !!e1);
  const ch = await markets.phoneMarketChart('AAPL', 'bogus'); ok('chart: an unknown range falls back to a real one; at most 90 points', ch.range === '1y' && ch.c.length <= 90 && ch.c.length > 10);
  let none = null; try { await phoneMarkets({ api: {} }).phoneMarkets(); } catch (er) { none = er.message; } ok('no MARKETS module: "no such call"', /no such call/.test(none || ''));
  let none2 = null; try { await phoneWatch({ api: {} }).phoneWatch(); } catch (er) { none2 = er.message; } ok('no WATCH module: "no such call"', /no such call/.test(none2 || ''));
  const w = await watch.phoneWatch(); const wraw = JSON.stringify(w);
  ok('watch: battery, charging, found, last heard', w.linked.length === 1 && w.linked[0].battery === 62 && w.linked[0].charging && w.linked[0].found && w.linked[0].ageMs >= 3000 && w.linked[0].signal.length > 0, wraw);
  ok('watch: no link key, id, address, link code, laptop id, Wi-Fi name', !/SECRET|192\.168|4242|Home Wifi|"id"|"ip"|"key"|code/i.test(wraw), wraw);
  ok('watch: unlinked watches are only counted', w.others === 1 && !/Stranger/.test(wraw));
  let ringE = null; wState = { ...WATCH_STATE, watches: [WATCH_STATE.watches[0], { ...WATCH_STATE.watches[0], id: 'other' }] }; try { await watch.phoneWatchFind(); } catch (er) { ringE = er.message; } ok('ring: refused when two watches are linked', /laptop/.test(ringE || '') && !rings.length, ringE);
  wState = { ...WATCH_STATE, watches: [{ ...WATCH_STATE.watches[0], found: false }] }; ringE = null; try { await watch.phoneWatchFind(); } catch (er) { ringE = er.message; } ok('ring: refused when the watch is not in reach', !!ringE && !rings.length);
  wState = null; await watch.phoneWatchFind(); ok('ring: goes to the module\'s watchFind with the id found on the laptop', rings.join() === 'WATCHID-SECRET');
  let ringE2 = null; try { await watch.phoneWatchFind(); } catch (er) { ringE2 = er.message; } ok('ring: not twice within 5 s', /Wait/.test(ringE2 || '') && rings.length === 1);
  for (const [got, want] of [['got', ''], ['sent', ''], ['no', 'The watch did not confirm it.']]) { let e = ''; try { await phoneWatch({ api: { ...watchApi, watchFind: async () => ({ ok: true, got }) } }).phoneWatchFind(); } catch (er) { e = er.message; } ok(`ring: a HYPERSPACE Watch that says "${got}"`, e === want, e); }
  const h = await hw.phoneHardware(); const hraw = JSON.stringify(h);
  ok('hardware: sockets, devices, hub ports, built-in, battery', h.sockets.length === 3 && h.sockets[0].device.name === 'Sandisk Extreme' && h.sockets[1].device.hub.ports.length === 2 && h.builtin.length === 1 && h.batteries[0].pct === 72.5, hraw.slice(0, 300));
  ok('hardware: no serial numbers, instance ids, vendor ids, addresses, drivers, battery model code', !/SERIAL|VID_|"vid"|"pid"|"address"|usbstor|"id"|"model"/i.test(hraw), hraw.match(/.{15}(SERIAL|VID_|usbstor).{15}/i)?.[0]);
  usbFail = true; await wait(4100); const h2 = await hw.phoneHardware(); ok('hardware: USB read fails -> the last good ports, marked, never an empty copy', h2.usb && h2.staleAt && h2.sockets.length === 3 && /could not read/.test(h2.error) && h2.batteries.length === 1);
  const hw0 = phoneHardware({ usb: async () => { throw new Error('could not read the USB ports'); }, perf: async () => ({ battery: { pct: 50, charging: false } }) }), h3 = await hw0.phoneHardware();
  ok('hardware: never scanned and failing -> the battery and the reason', !h3.usb && h3.batteries[0].pct === 50 && /could not read/.test(h3.error));
  const hw1 = phoneHardware({ usb: () => new Promise(() => {}), ms: 300 }), t1 = Date.now(); let h4 = null; try { h4 = await hw1.phoneHardware(); } catch (e) { h4 = { err: e.message }; } ok('hardware: a scan that never ends does not hang the call', Date.now() - t1 < 3000, String(Date.now() - t1)); usbFail = false;
  const t2 = Date.now(); let e2 = null; try { await phoneMarkets({ api: { ...mkApi, mkQuotes: () => new Promise(() => {}) }, ms: 300 }).phoneMarkets(); } catch (e) { e2 = e.message; } ok('markets: prices that never arrive fail plainly, not hang', /slow/.test(e2 || '') && Date.now() - t2 < 3000, `${e2} ${Date.now() - t2}`);
  let late = false; const slowApi = { ...mkApi, mkBuyReport: (v) => (late ? new Promise(() => {}) : mkApi.mkBuyReport(v)) }; const mS = phoneMarkets({ api: slowApi, ms: 300, ttl: 0 }); await mS.phoneMarkets(); late = true;
  const mL = await mS.phoneMarkets(); ok('markets: a slow price history sends the last good MY BUYS, marked as old', mL.buys.report && mL.buys.old > 0 && mL.buys.report.groups.length === 1);
  const t3 = Date.now(); let e3 = null; try { await phoneWatch({ api: { watchState: () => new Promise(() => {}) }, ms: 300 }).phoneWatch(); } catch (e) { e3 = e.message; } ok('watch: a link that never answers fails plainly, not hang', /slow/.test(e3 || '') && Date.now() - t3 < 3000);
  await wait(4100); const c0 = usbCalls; await Promise.all([hw.phoneHardware(), hw.phoneHardware(), hw.phoneHardware()]); ok('hardware: three asks at once = one scan', usbCalls - c0 === 1, `${usbCalls - c0}`);

  const r = new Remote({ root: path.join(__dirname, '..'), trustFile: path.join(tmp, 't.json'), api: wrapped });
  await r.start(PORT, KEY, '127.0.0.1');
  const socks = new Set(); r.server.on('connection', (s) => socks.add(s));
  const win = new BrowserWindow({ show: false, width: 375, height: 812, useContentSize: true, webPreferences: { offscreen: true, backgroundThrottling: false } });
  win.webContents.setAudioMuted(true);
  const errs = []; win.webContents.on('console-message', (e) => { const t = e.message || ''; if (e.level === 'error' && /Uncaught|SyntaxError|TypeError|ReferenceError/.test(t)) errs.push(t); });
  const js = (s) => win.webContents.executeJavaScript(s);
  const click = (s) => js(`(()=>{const b=document.querySelector(${JSON.stringify(s)});if(b)b.click();return !!b})()`);
  const vis = (s) => js(`!!document.querySelector(${JSON.stringify(s)})?.getClientRects().length`);
  const txt = (s) => js(`document.querySelector(${JSON.stringify(s)})?.innerText||''`);
  const shot = async (name) => { if (!shots) return; fs.mkdirSync(shots, { recursive: true }); win.webContents.invalidate(); await wait(500); fs.writeFileSync(path.join(shots, `${name}.png`), (await win.webContents.capturePage()).toPNG()); };
  const fits = () => js(`document.querySelector('main').scrollWidth<=document.querySelector('main').clientWidth`);
  let P = PORT;
  const load = async (q = '') => { await win.loadURL(`http://127.0.0.1:${P}/renderer/phone.html?mode=laptop${q}#k=${KEY}`); await wait(3500); };
  try {
    await load();
    ok('laptop seen', await js('PhoneUI.up()'));
    await click('#tabs .tb-hub'); await wait(300);
    ok('HOME lists MARKETS, WATCH and HARDWARE', await vis('#hub [data-go="markets"]') && await vis('#hub [data-go="watch"]') && await vis('#hub [data-go="hardware"]'));
    // ---- MARKETS
    await js(`PhoneUI.show('markets')`); await wait(2500);
    const P1 = '[data-page="markets"]';
    ok('MARKETS: LIVE stamp and the three rows', /LIVE/.test(await txt(`${P1} .nt-stamp`)) && (await js(`document.querySelectorAll('${P1} .mk-row').length`)) === 3);
    ok('MARKETS: price and day change shown', /\$120\.00/.test(await txt(P1)) && /\+\d/.test(await txt(P1)) && /[−-]\d/.test(await txt(P1)));
    ok('MARKETS: nothing wider than the phone; rows thumb sized', await fits() && await js(`[...document.querySelectorAll('${P1} .mk-row')].every(b=>b.offsetHeight>=56)`));
    await shot('markets-watchlist');
    await click(`${P1} [data-open="q:AAPL"]`); await wait(1800);
    ok('MARKETS: tap opens the chart with BACK and range buttons', await vis(`${P1} .nt-back`) && await vis(`${P1} .mk-chart`) && (await js(`document.querySelectorAll('${P1} [data-rg]').length`)) === 4, await txt(P1));
    await click(`${P1} [data-rg="1m"]`); await wait(1500); ok('MARKETS: a range button asks for that range', mk.chart >= 2 && await vis(`${P1} .mk-chart`));
    await shot('markets-chart');
    await js('history.back()'); await wait(300); ok('MARKETS: Back returns to the list', await vis(`${P1} .mk-row`));
    await click(`${P1} [data-sub="buys"]`); await wait(400);
    const t = await txt(P1);
    ok('MY BUYS: all together, each company, each purchase', /ALL PURCHASES TOGETHER/.test(t) && /EACH COMPANY/.test(t) && /EACH PURCHASE/.test(t) && /AAPL/.test(t) && /TSLA/.test(t), t.slice(0, 200));
    const gainTxt = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: Math.abs(expAll.groups[0].gain) >= 1000 ? 0 : 2 }).format(expAll.groups[0].gain);
    ok('MY BUYS: the total is the module\'s number', t.includes(gainTxt), `${gainTxt} not in ${t.slice(0, 160)}`);
    ok('MY BUYS: "prices at" shows the real time of day', new RegExp('prices at ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }).slice(0, 2), 'i').test(t), t.slice(0, 120));
    ok('MY BUYS: "Dividends are not included" is on screen', /Dividends are not included/.test(t));
    await shot('markets-buys');
    await click(`${P1} [data-open="c:AAPL"]`); await wait(300); ok('MY BUYS: a company lists its purchases', /PURCHASES/.test(await txt(P1)) && (await js(`document.querySelectorAll('${P1} .mk-row').length`)) === 2);
    await shot('markets-company');
    await js('history.back()'); await wait(300);
    await click(`${P1} [data-open="l:lot-a"]`); await wait(300); const lt = await txt(P1);
    ok('MY BUYS: one purchase shows paid, worth now, price then and now', /Paid/.test(lt) && /Worth now/.test(lt) && /Price then/.test(lt), lt);
    await shot('markets-purchase');
    await js('history.back()'); await wait(300);
    await click(`${P1} [data-open="d"]`); await wait(300);
    ok('MY BUYS day: date box and two clearly named choices', await vis(`${P1} [data-dday]`) && /WHAT I BOUGHT THAT DAY/.test(await txt(P1)) && /WHAT EVERYTHING I HELD/.test(await txt(P1)));
    await js(`(()=>{const i=document.querySelector('${P1} [data-dday]');i.value=${JSON.stringify(days[10])};i.dispatchEvent(new Event('change',{bubbles:true}))})()`); await wait(300);
    await click(`${P1} [data-dgo]`); await wait(1500);
    ok('MY BUYS day: that day\'s purchase and what it has made since', /AAPL/.test(await txt(P1)) && /\+\$/.test(await txt(P1)), await txt(P1));
    await shot('markets-day');
    await js('history.back()'); await wait(300);
    // a chart that fails is asked again only now and then, not in a loop
    chartFail = true; await click(`${P1} [data-sub="watch"]`); await wait(300); await click(`${P1} [data-open="q:TSLA"]`); await wait(300); const ch0 = mk.chart; await wait(5000);
    ok('MARKETS: a failing chart shows the reason and does not retry in a loop', mk.chart - ch0 <= 1 && /laptop|slow|no such|ticker/i.test(await txt(P1)), `${mk.chart - ch0} ${await txt(P1)}`); chartFail = false;
    await js('history.back()'); await wait(300);
    // laptop text is shown as text, never run (the hostile names appear only in this step)
    xssOn = true; await js(`PhoneNative.get('markets').load()`); await wait(1500);
    ok('MARKETS: a hostile name from the laptop is text, not run', (await js('window.__xss')) === undefined && /<img src=x/.test(await txt(P1)));
    xssOn = false; await js(`PhoneNative.get('markets').load()`); await wait(1000);
    // live only while shown
    await js(`PhoneUI.show('notes')`); await wait(300); const q2 = mk.quotes; await wait(3000);
    ok('MARKETS: another tab, nothing more asked', mk.quotes === q2, `${mk.quotes - q2}`);
    // ---- WATCH
    const P2 = '[data-page="watch"]';
    await js(`PhoneUI.show('watch')`); await wait(2500);
    const wt = await txt(P2);
    ok('WATCH: found, battery, charging, signal, software, last heard', /FOUND/.test(wt) && /62%/.test(wt) && /CHARGING/.test(wt) && /1\.2\.0/.test(wt) && /Wi-Fi signal/.test(wt) && /Last heard/.test(wt), wt);
    ok('WATCH: no key, address or link code on the page', !/SECRET|192\.168|4242/.test(wt) && !/Stranger/.test(wt));
    ok('WATCH: nothing wider than the phone', await fits());
    await shot('watch');
    await click(`${P2} [data-ring]`); await wait(300); ok('WATCH: ring needs two taps (first only arms it)', /TAP AGAIN/.test(await txt(P2)) && rings.length === 1);
    await click(`${P2} [data-ring]`); await wait(1500); ok('WATCH: the second tap rings it, through the real server', rings.length === 2 && /Asked the watch to ring/.test(await txt(P2)), `${rings.length} ${await txt(P2)}`);
    ok('WATCH: no link / forget / send controls', !/LINK THIS|FORGET|SEND TO/.test(await txt(P2)));
    const wc1 = counts.watch; await wait(6500); ok('WATCH: live while shown', counts.watch - wc1 >= 1, `${counts.watch - wc1}`);
    await js(`PhoneUI.show('notes')`); await wait(300); const wc2 = counts.watch; await wait(6500); ok('WATCH: another tab, no more asking', counts.watch === wc2, `${counts.watch - wc2}`);
    // ---- HARDWARE
    const P3 = '[data-page="hardware"]';
    await js(`PhoneUI.show('hardware')`); await wait(2500);
    const ht = await txt(P3);
    ok('HARDWARE: battery, sockets, device, hub port, empty socket, built in', /BATTERY/.test(ht) && /73%|72%/.test(ht) && /USB-C/.test(ht) && /Sandisk Extreme/.test(ht) && /PORT 1/.test(ht) && /empty/.test(ht) && /Integrated Camera/.test(ht) && /E: STICK/.test(ht), ht.slice(0, 300));
    ok('HARDWARE: no serial number on the page', !/SERIAL/.test(ht));
    ok('HARDWARE: nothing wider than the phone', await fits());
    await js(`document.querySelector('main').scrollTop=520`); await shot('hardware-usb'); await js(`document.querySelector('main').scrollTop=0`); await shot('hardware');
    xssOn = true; await until(async () => { await js(`PhoneNative.get('hardware').load()`); await wait(1500); return /<img src=x/.test(await txt(P3)); }, 45000); // (the laptop's scan is kept 4 s)
    ok('HARDWARE: a hostile device name is text, not run', (await js('window.__xss')) === undefined && /<img src=x/.test(await txt(P3)), await txt(P3));
    xssOn = false; await until(async () => { await js(`PhoneNative.get('hardware').load()`); await wait(1500); return !/<img src=x/.test(await txt(P3)); }, 45000);
    // ---- the laptop goes off: last copy with its time; never hangs
    r.stop(); socks.forEach((s) => s.destroy());
    for (let i = 0; i < 60 && await js('PhoneUI.up()'); i++) await wait(1000);
    ok('phone sees the laptop is off', !(await js('PhoneUI.up()')));
    await wait(1500);
    ok('laptop off: HARDWARE keeps the last copy stamped AS OF', /AS OF/.test(await txt(`${P3} .nt-stamp`)) && /Sandisk/.test(await txt(P3)));
    await shot('hardware-laptop-off');
    await js(`PhoneUI.show('markets')`); await until(async () => /AS OF/.test(await txt(`${P1} .nt-stamp`))); ok('laptop off: MARKETS keeps the last copy stamped AS OF', /AS OF/.test(await txt(`${P1} .nt-stamp`)) && /AAPL/.test(await txt(P1)), await txt(`${P1} .nt-stamp`));
    await shot('markets-laptop-off');
    await js(`PhoneUI.show('watch')`); await until(async () => /AS OF/.test(await txt(`${P2} .nt-stamp`))); ok('laptop off: WATCH keeps the last copy stamped AS OF, no ring button', /AS OF/.test(await txt(`${P2} .nt-stamp`)) && /62%/.test(await txt(P2)) && !(await vis(`${P2} [data-ring]`)));
    await js(`(()=>{localStorage.removeItem('hs-m-nat-watch');const s=PhoneNative.get('watch').state;s.data=null;s.at=0;s.live=false;s.err='away';PhoneNative.get('watch').draw(true)})()`); await wait(300);
    ok('laptop off, nothing saved: the not-connected card, no hang', /LAPTOP NOT CONNECTED/.test(await txt(P2)) && await vis(`${P2} [data-nt="reconnect"]`));
    // ---- an older laptop without the modules
    const r3 = new Remote({ root: path.join(__dirname, '..'), trustFile: path.join(tmp, 't.json'), api: { getState: async () => ({}) } });
    P = PORT + 1; await r3.start(P, KEY, '127.0.0.1'); await js(`localStorage.clear()`); await load('&x=3');
    for (const id of ['markets', 'watch', 'hardware']) { await js(`PhoneUI.show('${id}')`); await until(async () => /NOT ON THIS LAPTOP/.test(await txt(`[data-page="${id}"]`))); ok(`no module: ${id} says NOT ON THIS LAPTOP`, /NOT ON THIS LAPTOP/.test(await txt(`[data-page="${id}"]`)), await txt(`[data-page="${id}"]`)); }
    await click('#tabs .tb-hub'); await wait(300);
    ok('no module: the three tabs leave HOME', !(await vis('#hub [data-go="markets"]')) && !(await vis('#hub [data-go="watch"]')) && !(await vis('#hub [data-go="hardware"]')));
    ok('no page errors', !errs.length, errs.join('\n'));
  } catch (e) { bad++; say('FAIL ', e.stack); }
  say(bad ? `${bad} FAILED of ${n}` : `ALL ${n} PASS`); app.exit(bad ? 1 : 0);
});
