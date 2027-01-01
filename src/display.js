// OPERATIONS > DISPLAY: screen brightness and the like. External monitors over DDC/CI, the laptop screen over WMI, through
// a small PowerShell helper (src/vendor/display.ps1) that only lives while the widget is being used (quits after 3 minutes unused).
// Test copies (HS_SNAPSHOT) can only READ: every write is refused here, so a test never touches the real screens.
const { spawn } = require('child_process');
const path = require('path');
const readline = require('readline');

const CODES = { brightness: '10', contrast: '12', volume: '62', input: '60', power: 'D6' };
const INPUTS = { 1: 'VGA', 2: 'VGA 2', 3: 'DVI', 4: 'DVI 2', 15: 'DISPLAYPORT', 16: 'DISPLAYPORT 2', 17: 'HDMI', 18: 'HDMI 2', 27: 'USB-C' };
const KEY = /^[A-Z0-9_]{1,40}\/[A-Z0-9&_.{}-]{1,120}$/; // goes into a request line: one word, nothing odd

// the values a monitor lists for one code in its capabilities text: vcp(... 60(01 0F 11) ...)
function capValues(caps, code) {
  const v = String(caps || '').match(/vcp\s*\((.*)/is);
  const m = v && v[1].match(new RegExp(`(?:^|[\\s)])${code}\\s*\\(([0-9A-F\\s]+)\\)`, 'i'));
  return m ? m[1].trim().split(/\s+/).map((x) => parseInt(x, 16)) : [];
}
// what the page gets: plain numbers (percent) and only the controls this screen really answered for
function tidy(s) {
  const pct = (r) => (Array.isArray(r) && r[1] > 0 ? Math.max(0, Math.min(100, Math.round((r[0] / r[1]) * 100))) : null);
  const o = { key: s.key, kind: s.kind, name: s.name || (s.kind === 'panel' ? 'LAPTOP SCREEN' : 'MONITOR'), brightness: pct(s.brightness), contrast: pct(s.contrast), volume: pct(s.volume), input: null, power: false, max: {} };
  for (const k of ['brightness', 'contrast', 'volume']) if (Array.isArray(s[k])) o.max[k] = s[k][1];
  const ins = capValues(s.caps, '60');
  if (Array.isArray(s.input) && ins.length > 1) o.input = { now: s.input[0] & 255, list: ins.map((v) => ({ v, name: INPUTS[v] || `INPUT ${v}` })) };
  o.power = !!s.power && capValues(s.caps, 'D6').includes(4);
  return o;
}

function attach({ readOnly = false } = {}) {
  let ps = null, seq = 0, idle = null, screens = [];
  const listing = {};
  const pending = new Map();
  const script = path.join(__dirname, 'vendor', 'display.ps1').replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
  function stop() { clearTimeout(idle); const p = ps; ps = null; if (p) { try { p.stdin.end(); } catch {} try { p.kill(); } catch {} } }
  function start() {
    const me = ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    me.stdin.on('error', () => {});
    readline.createInterface({ input: me.stdout }).on('line', (l) => {
      const i = l.indexOf('|'), cb = pending.get(l.slice(0, i));
      if (cb) { try { cb(JSON.parse(l.slice(i + 1))); } catch { cb({ ok: false, error: 'bad reply' }); } }
    });
    const gone = () => { if (ps === me) ps = null; for (const [k, cb] of [...pending]) if (cb.ps === me) { pending.delete(k); cb({ ok: false, error: 'the screen helper stopped' }); } };
    me.on('exit', gone); me.on('error', gone);
  }
  function ask(cmd) {
    if (process.platform !== 'win32') return Promise.resolve({ ok: false, error: 'screen controls are Windows only for now' });
    if (!ps) start();
    clearTimeout(idle); idle = setTimeout(stop, 180000); idle.unref?.();
    return new Promise((res) => {
      const id = String(++seq);
      const t = setTimeout(() => { pending.delete(id); res({ ok: false, error: 'the screens did not answer in time' }); stop(); }, 60000); // a busy laptop can take 20 s just to start the helper
      const cb = (r) => { clearTimeout(t); pending.delete(id); res(r); };
      cb.ps = ps; pending.set(id, cb);
      ps.stdin.write(`${id} ${cmd}\n`);
    });
  }
  const refuse = () => ({ ok: false, readOnly: true, error: 'test copy: screens are read-only' });
  return {
    stop,
    api: {
      // full: also contrast, volume, input and power (slow the first time); without it just every screen's brightness
      displayList: (full) => {
        const k = full === true ? 'full' : 'quick';
        return (listing[k] = listing[k] || ask(full === true ? 'list full' : 'list').then((r) => {
          if (!r.ok) return r;
          const was = new Map(screens.map((s) => [s.key, s]));
          screens = [].concat(r.screens || []).map(tidy).map((s) => (k === 'quick' && s.kind === 'ddc' && was.get(s.key)?.kind === 'ddc' ? { ...was.get(s.key), brightness: s.brightness, max: { ...was.get(s.key).max, ...s.max } } : s));
          return { ok: true, readOnly, full: k === 'full', screens };
        }).finally(() => { delete listing[k]; }));
      },
      // what: brightness (5-100: 0 can leave a screen black) | contrast | volume (0-100), input (a listed value), power ('off' = standby)
      displaySet: (key, what, value) => {
        const s = screens.find((x) => x.key === key);
        if (!s || !KEY.test(key) || !Object.hasOwn(CODES, what)) return { ok: false, error: 'unknown screen or control' };
        let v;
        if (what === 'input') v = s.input?.list.some((i) => i.v === value) ? value : null;
        else if (what === 'power') v = s.power && value === 'off' ? 4 : null;
        else v = s[what] != null && Number.isFinite(value) ? Math.max(what === 'brightness' ? 5 : 0, Math.min(100, Math.round(value))) : null;
        if (v == null) return { ok: false, error: 'this screen does not support that' };
        if (readOnly) return refuse();
        if (s.kind === 'panel') return ask(`panel ${key} ${v}`);
        return ask(`set ${key} ${CODES[what]} ${s.max[what] ? Math.round((v / 100) * s.max[what]) : v}`);
      },
      displayOff: () => (readOnly ? refuse() : ask('off')), // every screen sleeps until the mouse or a key moves
    },
  };
}
module.exports = { attach, tidy, capValues };
