// MAPS on the phone, off-screen: real phone server (127.0.0.1:7793, throwaway profile), MADE-UP map data, hidden 375x812 window.
//   QUIET=1 npx electron scripts/test-phone-maps.js [screenshots folder]
const { app, BrowserWindow } = require('electron');
const fs = require('fs'), os = require('os'), path = require('path');
const { Remote } = require('../src/remote');
const phoneExtra = require('../src/phone-extra');
const shots = process.argv.slice(2).filter((a) => !a.startsWith('-') && !/test-phone-maps/.test(a))[0];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-maps-'));
app.setPath('userData', path.join(tmp, 'profile'));
const PORT = 7793, KEY = 'k'.repeat(32), wait = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0, n = 0; const ok = (name, c, x = '') => { n++; if (!c) bad++; console.log(c ? 'ok   ' : 'FAIL ', name, c ? '' : x); };
const asked = [];
const GIG = { at: Date.now(), due: 2, lastScan: 0, order: ['found', 'contacted', 'replied', 'negotiating', 'booked', 'played', 'paid', 'passed'], today: [{ kind: 'answer', title: 'Answer Club Nova <b>x</b>', why: 'They replied today.', quiet: false }, { kind: 'first', title: 'Send Bar Lux the first message', why: 'You saved this one.', quiet: true }], stages: { found: [{ name: 'Bar Lux', date: '', venue: '', fee: null, owed: 0, days: 3 }], contacted: [], replied: [{ name: 'Club Nova', date: '', venue: '', fee: null, owed: 0, days: 0 }], negotiating: [], booked: [{ name: 'Night Shift', date: '2026-12-19', venue: 'The Loft', fee: 300, owed: 0, days: 1 }], played: [{ name: 'Old Gig', date: '2026-11-20', venue: 'Pier 9', fee: 200, owed: 200, days: 17 }], paid: [], passed: [] } };
const fake = { phoneMaps: async (v) => { asked.push(v); const at = Date.now();
  if (v === 'audio') return { view: v, at, err: '', running: true, rows: [{ app: 'Spotify', device: 'Speakers', open: true, system: false, peak: 0.42 }, { app: '<img src=x onerror=alert(1)>', device: 'Headset', open: false, system: true, peak: 0 }] };
  if (v === 'network') return { view: v, at, apps: [{ app: 'chrome', listening: 0, internet: 14, lan: 1, hosts: ['google.com', 'github.com'] }, { app: 'Plex', listening: 3, internet: 0, lan: 2, hosts: [] }] };
  if (v === 'startup') return { view: v, at, items: [{ name: 'Discord', kind: 'run', who: 'you', on: true }, { name: 'OneDrive', kind: 'task', who: 'system', on: false }] };
  throw new Error('unknown view'); }, gigradarPhone: async () => GIG, perf: async () => ({ cpu: 1, cores: [1], mem: { used: 1, total: 2 }, net: { rx: 0, tx: 0 }, drives: [] }), getState: async () => ({}) };
app.whenReady().then(async () => {
  // the bridge
  const calls = phoneExtra({ api: fake });
  ok('bridge passes the view through', (await calls.phoneMaps('audio')).rows.length === 2);
  let e1 = ''; try { await phoneExtra({ api: {} }).phoneMaps('audio'); } catch (e) { e1 = e.message; } ok('no add-on: "no such call"', /no such call/.test(e1));
  const badArgs = []; for (const a of [[{ x: 1 }], [['audio']], ['a'.repeat(65)], ['audio', 1, 2], [null], [() => 1]]) { try { await calls.phoneMaps(...a); badArgs.push('let through'); } catch (e) { if (!/bad arguments/.test(e.message)) badArgs.push(e.message); } }
  ok('bridge: objects, lists, long text, too many arguments are refused', !badArgs.length, badArgs.join());
  let e2 = ''; try { await calls.phoneMaps('x'); } catch (e) { e2 = e.message; } ok('unknown view refused', /unknown view/.test(e2));
  const r = new Remote({ root: path.join(__dirname, '..'), trustFile: path.join(tmp, 't.json'), api: { ...fake, ...calls } });
  await r.start(PORT, KEY, '127.0.0.1');
  const w = new BrowserWindow({ show: false, width: 375, height: 812, useContentSize: true, webPreferences: { offscreen: true, backgroundThrottling: false } });
  w.webContents.setAudioMuted(true);
  const errs = []; w.webContents.on('console-message', (e) => { const m = e.message || ''; if (e.level === 'error' && /Uncaught|SyntaxError|TypeError|ReferenceError/.test(m)) errs.push(m); });
  const js = (s) => w.webContents.executeJavaScript(s);
  const click = (s) => js(`(()=>{const b=document.querySelector(${JSON.stringify(s)});if(b)b.click();return !!b})()`);
  const txt = (s) => js(`document.querySelector(${JSON.stringify(s)})?.innerText||''`);
  const shot = async (name) => { if (!shots) return; fs.mkdirSync(shots, { recursive: true }); w.webContents.invalidate(); await wait(500); fs.writeFileSync(path.join(shots, `${name}.png`), (await w.webContents.capturePage()).toPNG()); };
  try {
    await w.loadURL(`http://127.0.0.1:${PORT}/renderer/phone.html?mode=laptop#k=${KEY}`); await wait(3500);
    await click('#tabs .tb-hub'); await wait(300);
    ok('MAPS is on HOME', await js(`!!document.querySelector('#hub [data-go="maps"]')`));
    await click('#hub [data-go="maps"]'); await wait(1500);
    let t = await txt('[data-page="maps"]');
    ok('AUDIO first: apps, playing and idle', /Spotify/.test(t) && /PLAYING/.test(t) && /IDLE/.test(t), t);
    ok('a hostile app name is shown as text, not run', !(await js(`!!document.querySelector('[data-page="maps"] img')`)) && /<img/.test(t));
    await shot('maps-audio');
    await click('[data-page="maps"] [data-v="network"]'); await wait(1500); t = await txt('[data-page="maps"]');
    ok('NETWORK: counts and host names, no addresses', /chrome/.test(t) && /14 online/.test(t) && /google\.com/.test(t) && !/\d+\.\d+\.\d+\.\d+/.test(t), t);
    await shot('maps-network');
    await click('[data-page="maps"] [data-v="startup"]'); await wait(1500); t = await txt('[data-page="maps"]');
    ok('STARTUP: on and off', /Discord/.test(t) && /ON/.test(t) && /OFF/.test(t) && /scheduled task/.test(t), t);
    await shot('maps-startup');
    ok('each view was asked for', ['audio', 'network', 'startup'].every((v) => asked.includes(v)), asked.join());
    ok('not live: no repeat asking while it sits there', await (async () => { const c = asked.length; await wait(6000); return asked.length === c; })());
    // GIG DESK
    await click('#tabs .tb-hub'); await wait(300); await click('#hub [data-go="gigdesk"]'); await wait(1500); t = await txt('[data-page="gigdesk"]');
    ok('GIG DESK: TODAY with what is due', /Answer Club Nova/.test(t) && /DUE/.test(t) && /TODAY \(2\)/.test(t), t);
    ok('GIG DESK: laptop text is shown as text, not run', !(await js(`!!document.querySelector('[data-page="gigdesk"] .nt-an b')`)) && /<b>x<\/b>/.test(t));
    await shot('gig-today');
    await click('[data-page="gigdesk"] [data-v="pipeline"]'); await wait(500); t = await txt('[data-page="gigdesk"]');
    ok('GIG DESK: pipeline by stage, money owed, dates', /BOOKED/.test(t) && /Night Shift/.test(t) && /Dec 19/.test(t) && /\$200 owed/.test(t) && /3 days quiet/.test(t) && !/CONTACTED/.test(t), t);
    ok('GIG DESK: no emails or paths', !/@|[A-Z]:\\/.test(t));
    await shot('gig-pipeline');
    ok('nothing wider than the phone', await js(`document.querySelector('main').scrollWidth<=document.querySelector('main').clientWidth`));
    ok('no page errors', !errs.length, errs.join('\n'));
  } catch (e) { bad++; console.log('FAIL ', e.stack); }
  console.log(bad ? `${bad} FAILED of ${n}` : `ALL ${n} PASS`); app.exit(bad ? 1 : 0);
});
