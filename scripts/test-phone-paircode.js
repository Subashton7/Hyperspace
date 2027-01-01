// ADD THIS LAPTOP TO A PHONE, typed into the real phone page (hidden 375x812 window), with made-up laptops and codes:
// "mylaptop" serves the app (127.0.0.1), "otherlap" is a second laptop (127.0.0.2), both behind real https and real CORS.
// QUIET=1 npx electron scripts/test-phone-paircode.js [shots folder]     (needs openssl, which comes with Git)
const { app, BrowserWindow } = require('electron');
const fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process');
const { Remote } = require('../src/remote');
const phoneSend = require('../src/phone-send');
const shots = process.argv.slice(2).find((a) => !a.startsWith('-') && !/test-phone-paircode/.test(a));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-code-'));
app.setPath('userData', path.join(tmp, 'profile'));
app.commandLine.appendSwitch('host-resolver-rules', 'MAP mylaptop* 127.0.0.1, MAP hyperspace.local 127.0.0.1, MAP otherlap* 127.0.0.2, MAP gonelap* 127.0.0.3');
const PORT = 7794, SPORT = 7795, KEY = 'k'.repeat(32), NET = 'tail1234.ts.net', wait = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0, n = 0; const ok = (t, c, x = '') => { n++; if (!c) bad++; console.log(c ? 'ok   ' : 'FAIL ', t, c ? '' : `-> ${x}`); };
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=hs-test', '-keyout', 'key.pem', '-out', 'cert.pem'], { cwd: tmp, stdio: 'ignore', env: { ...process.env, MSYS_NO_PATHCONV: '1' } });
const pem = { cert: fs.readFileSync(path.join(tmp, 'cert.pem')), key: fs.readFileSync(path.join(tmp, 'key.pem')) };
async function laptop(name, ip, key) {
  const send = phoneSend({ dir: path.join(tmp, name) });
  const r = new Remote({ root: path.join(__dirname, '..'), trustFile: path.join(tmp, `${name}.json`), api: { ...send.api, perf: async () => ({ cpu: 9, mem: { used: 8e9, total: 16e9, pct: 50 } }), getState: async () => ({}) } });
  r.send = send; send.names = () => r.names?.() || []; // (as src/main.js does)
  const h = r.handle.bind(r); // (a plain page that came over Tailscale: the laptop says so with this cookie)
  r.handle = (req, res, secure) => { const set = res.setHeader.bind(res); res.setHeader = (k, v) => set(k, k === 'Set-Cookie' ? String(v).replace('hs-tailnet=0', 'hs-tailnet=1') : v); return h(req, res, secure); };
  await r.start(PORT, key, ip, { port: SPORT, tail: { ...pem, host: `${name}.${NET}` } });
  r.announce = () => {}; r.mdns?.destroy(); r.mdns = null;
  return r;
}
app.on('certificate-error', (e, w, u, er, c, cb) => { e.preventDefault(); cb(true); });
app.whenReady().then(async () => {
  const A = await laptop('mylaptop', '127.0.0.1', KEY), B = await laptop('otherlap', '127.0.0.2', 'b'.repeat(32));
  const w = new BrowserWindow({ show: false, width: 375, height: 812, useContentSize: true, webPreferences: { offscreen: true, backgroundThrottling: false } });
  w.webContents.setAudioMuted(true);
  w.webContents.session.setCertificateVerifyProc((q, cb) => cb(0));
  const js = (s) => w.webContents.executeJavaScript(s);
  const shot = async (f) => { if (!shots) return; fs.mkdirSync(shots, { recursive: true }); w.webContents.invalidate(); await wait(500); fs.writeFileSync(path.join(shots, `${f}.png`), (await w.webContents.capturePage()).toPNG()); };
  const open = async (origin) => {
    A.fails.clear(); B.fails.clear();
    await w.loadURL('about:blank'); await w.loadURL(`${origin}/renderer/phone.html?mode=phone#k=${KEY}`); await wait(4200);
    await js(`PhoneUI.show('inbox');document.querySelector('[data-ib="laptops"]').click()`); await wait(700);
  };
  const type = (name, code) => js(`(()=>{const a=document.querySelector('#ib-name'),b=document.querySelector('#ib-code');a.value=${JSON.stringify(name)};b.value=${JSON.stringify(code)};})()`);
  // every message the page shows after ADD
  const add = async (name, code, ms = 2500) => {
    await type(name, code);
    await js(`(()=>{window.__m=[];window.__o?.disconnect();window.__o=new MutationObserver(()=>window.__m.push(document.querySelector('#toast')?.innerText||'',document.querySelector('#ib-msg')?.innerText||''));window.__o.observe(document.body,{subtree:true,childList:true,characterData:true});document.querySelector('#ib-pair').click()})()`);
    await wait(ms); return js(`[...new Set(window.__m)].filter(Boolean).join(' | ')`);
  };
  const others = () => js(`PhoneInbox.laptops().filter(l=>!l.home).length`);
  const WAYS = { 'secure Tailscale address': `https://mylaptop.${NET}:${SPORT}`, 'home Wi-Fi address': `https://hyperspace.local:${SPORT}`, 'plain Tailscale name': `http://mylaptop:${PORT}` };
  try {
    for (const [way, origin] of Object.entries(WAYS)) {
      await open(origin);
      const pc = A.pairCode(), m = await add(pc.name, pc.code);
      ok(`${way}: right code for the laptop the phone already uses is accepted`, /already connected/i.test(m) && !/could not|need the secure|it is already here/i.test(m), m);
    }
    await shot('already-connected');
    await open(WAYS['secure Tailscale address']);
    await type('otherl', 'ABCD'); await js(`PhoneInbox.pull(true)`); await wait(900);
    ok('typing survives the app checking for files', (await js(`(document.querySelector('#ib-name').value+document.querySelector('#ib-code').value)`)) === 'otherlABCD', 'the form was emptied');
    let pc = B.pairCode(), m = await add('otherlap', 'ZZZZ-ZZZZ');
    ok('wrong code: says so', /wrong/i.test(m) && !(await others()), m);
    m = await add('gonelap', pc.code, 4000); ok('laptop that is off: says it can\'t be reached', /could not reach/i.test(m), m);
    m = await add('Otherlap ', ` ${pc.code.toLowerCase().replace('-', '—')} `); // (what an iPhone's smart dash makes of it)
    ok('second laptop: right code with a phone\'s long dash works', (await others()) === 1, m);
    m = await add('otherlap', pc.code); ok('a used code is refused, and says it ran out', /run out|used/i.test(m), m);
    pc = B.pairCode(); B.pairCodeNow.until = Date.now() - 1; m = await add('otherlap', pc.code); ok('an old code is refused, and says it ran out', /run out/i.test(m), m);
    pc = B.pairCode(); m = await add(`otherlap.${NET}`, pc.code); ok('full Tailscale name works too', (await others()) === 1 && !B.pairCodeNow, m);
    for (let i = 0; i < 10; i++) B.fails.set('127.0.0.1', { n: 10, first: Date.now(), until: Date.now() + 9e5 });
    pc = B.pairCode(); m = await add('otherlap', pc.code); ok('locked out: right code still waits, and the page says why', /15 minutes/.test(m) && !!B.pairCodeNow, m);
    await open(WAYS['home Wi-Fi address']); pc = B.pairCode(); m = await add('otherlap', pc.code);
    ok('second laptop from the home Wi-Fi address: names the real reason', /secure Tailscale address/i.test(m) && !!B.pairCodeNow, m);
    await open(WAYS['secure Tailscale address']);
    for (const a of ['https://otherlap.tail9999.ts.net:7795', 'http://127.0.0.2:7794']) { m = await add(a, pc.code); ok(`the code is never sent to ${a}`, /laptop name/i.test(m) && !!B.pairCodeNow, m); }
    m = await add('evil.example.com', pc.code); ok('the code is never sent to a stranger\'s address', /laptop name/i.test(m) && !!B.pairCodeNow, m);
  } catch (e) { bad++; console.log('FAIL ', e.stack); }
  console.log(bad ? `${bad} of ${n} FAILED` : `ALL ${n} PASS`); A.stop(); B.stop(); app.exit(bad ? 1 : 0);
});
