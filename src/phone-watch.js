// WATCH on the phone (the linked DIY watch from modules/watch): what the laptop knows about it, read-only, plus one safe
// action: ring it (FIND MY WATCH), which goes through the module's own watchFind and so keeps the module's own checks (the watch
// must have just shown it is on this Wi-Fi). Looked up by name, so a laptop without the module answers "no such call".
// The phone never gets: the pairing key, the watch's id, its address, the 4-digit link code, the laptop's id or Wi-Fi name.
let L = null; try { L = require('../modules/watch/logic.js'); } catch {}
const num = (x) => (typeof x === 'number' && isFinite(x) ? x : null);
const str = (x, n) => (typeof x === 'string' ? x.replace(/[^\x20-\x7e]/g, '').slice(0, n) : '');

module.exports = function phoneWatch({ api, ms = 8000 }) {
  const need = (name) => { if (typeof api[name] !== 'function') throw new Error('no such call'); return api[name]; };
  let lastRing = 0;
  // (a slow watch link fails plainly after ms: the phone keeps its last copy)
  const state = () => { let t; return Promise.race([Promise.resolve(need('watchState')()), new Promise((_, rej) => { t = setTimeout(() => rej(new Error('The laptop is slow to answer.')), ms); })]).finally(() => clearTimeout(t)); };
  async function phoneWatch() {
    const s = await state();
    const now = num(s && s.now) || Date.now();
    const all = Array.isArray(s && s.watches) ? s.watches : [];
    const mine = all.filter((w) => w && w.linked).slice(0, 4).map((w) => {
      const sig = L && L.signalWords ? L.signalWords(num(w.rssi)) : { bars: 0, words: '' };
      return { name: str(w.name, 24) || 'watch', found: !!w.found, battery: num(w.battery), charging: !!w.charging, bars: num(sig.bars) || 0, signal: str(sig.words, 30), fw: str(w.fw, 16),
        ageMs: num(w.seen) && w.seen > 0 ? Math.max(0, now - w.seen) : null, uptime: num(w.uptime) };
    });
    return { t: Date.now(), off: !!(s && s.off), running: !!(s && s.running), trusted: !!(s && s.trusted), linked: mine, others: all.filter((w) => w && !w.linked).length, pairing: !!(s && s.pairing) };
  }
  // rings the one linked watch; the watch's id is looked up here, the phone never sends or sees one
  async function phoneWatchFind() {
    const find = need('watchFind');
    if (Date.now() - lastRing < 5000) throw new Error('Wait a few seconds before ringing it again.');
    const s = await state();
    const linked = (Array.isArray(s && s.watches) ? s.watches : []).filter((w) => w && w.linked && w.found && typeof w.id === 'string');
    if (linked.length !== 1) throw new Error(linked.length ? 'More than one watch is linked: ring it from the laptop.' : 'The watch is not in reach of the laptop right now.');
    lastRing = Date.now();
    const r = await find(linked[0].id);
    if (r && r.ok === false) throw new Error(String(r.error || 'The watch did not answer.').slice(0, 160));
    if (r && r.got === 'no') throw new Error('The watch did not confirm it.');
    return { ok: true };
  }
  return { phoneWatch, phoneWatchFind };
};
