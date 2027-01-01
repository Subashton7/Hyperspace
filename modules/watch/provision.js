// WATCH module: HAND MY WATCH THE WI-FI (hsw/1, CONTRACT.md section 8). When a watch with its own key isn't connected, HyperCore
// looks for it by Bluetooth and hands it the Wi-Fi this laptop is on, sealed so only that watch can read it. HyperCore does all
// of the radio, the password and the sealing (core/WatchBle.cs, docs/WATCH-BLE.md: one call = one try of at most 18 s). This
// file only decides WHEN to ask and what the page says. Plain Node; it never sees the password, and the watch's key goes
// into the call and nowhere else: not into the status line, not into a log.
'use strict';
const S = 1000, MIN = 60 * S;
// The watch asks for a minute at a time, so the first tries come close together, then calmer. A new start: another network,
// the switch, or a watch that was connected and left.
const GAPS = [30, 30, 30, 30, 30, 30, 60, 60, 60, 120].map((x) => x * S);
// what each answer means for the next try: ms, or null = not again until the network, the switch or the key changes
const NEXT = { lost: 15 * S, 'no-answer': 30 * S, refused: 30 * S, busy: 20 * S, 'bluetooth-off': 5 * MIN, 'no-bluetooth': 5 * MIN, 'no-wifi': 5 * MIN, 'other-network': 5 * MIN, failed: 5 * MIN,
  open: null, enterprise: null, unsupported: null, 'own-hotspot': null, 'no-password': null, 'needs-admin': null, 'not-trusted': null, 'bad-args': null };
const QUIET = 'Your watch isn\'t asking for the Wi-Fi right now. Looking again now and then.', FAILED = 'That didn\'t work. Trying again later.';
const TEXT = { ok: 'The watch has the Wi-Fi and is joining.', 'no-watch': QUIET, 'other-watch': QUIET, failed: FAILED, lost: 'The watch dropped off halfway. Trying again.',
  'no-answer': 'Sent. Waiting for the watch to join.', refused: 'The watch could not read it. Trying once more.', busy: 'Bluetooth is busy. Trying again.', 'bluetooth-off': 'Bluetooth is off on this laptop.', 'no-bluetooth': 'This laptop has no Bluetooth.',
  'no-wifi': 'This laptop isn\'t on Wi-Fi right now.', 'other-network': 'This laptop isn\'t on that Wi-Fi right now.', open: 'This Wi-Fi has no password, so it isn\'t handed over.', enterprise: 'This is a company Wi-Fi, so it isn\'t handed over.',
  unsupported: 'This kind of Wi-Fi can\'t be handed over.', 'own-hotspot': 'This laptop\'s own hotspot isn\'t handed over.', 'no-password': 'Windows has no saved password for this Wi-Fi.', 'needs-admin': 'Windows doesn\'t give the password of this Wi-Fi.',
  'not-trusted': 'This Wi-Fi can\'t be handed over.', 'bad-args': 'This Wi-Fi can\'t be handed over.' };
const STUCK = 'The watch can\'t read it. Press FORGET and link it again.', TOO_OLD = 'The HyperCore on this laptop can\'t do this yet. It comes with a HYPERSPACE update.';

// d = { enabled() = the switch, watches() -> [{ id, k2, here }] with a proved key of their own (here = on the Wi-Fi already),
//       network() = the exact name of the trusted Wi-Fi this laptop is on, or null, ask(args) = core.call('hsw.ble', args), changed(), log, now }
function create(d) {
  const o = { enabled: () => false, watches: () => [], network: () => null, ask: () => Promise.reject(new Error('not available to modules')), changed: () => {}, log: () => {}, now: Date.now, ...d };
  const per = new Map(); // id -> { k2, next, tries, refused, stop }
  let net = null, running = false, tooOld = false, text = '';
  const say = (t) => { if (t !== text) { text = t; o.changed(); } };

  // once a second, from main.js. Resolves when a try it started is over (the tests wait for that)
  async function tick() {
    const n = (o.enabled() === true && o.network()) || null;
    if (n !== net) { net = n; per.clear(); say(''); } // (also when the switch goes off and on)
    if (!n || running || tooOld) return;
    const now = o.now(), list = o.watches();
    for (const id of [...per.keys()]) if (!list.some((w) => w.id === id)) per.delete(id);
    for (const w of list) {
      let p = per.get(w.id);
      if (!p || p.k2 !== w.k2) per.set(w.id, p = { k2: w.k2, next: 0, tries: 0, refused: 0, stop: false });
      if (w.here) Object.assign(p, { next: now + 10 * S, tries: 0, refused: 0, stop: false }); // (gone for a moment is not gone)
    }
    if (list.length && list.every((w) => w.here)) say('');
    const w = list.find((x) => !x.here && !per.get(x.id).stop && per.get(x.id).next <= now);
    if (!w) return;
    const p = per.get(w.id);
    running = true; if (!p.tries) say('Looking for your watch by Bluetooth.');
    let r = null, err = '';
    try { r = await o.ask({ id: w.id, k2: w.k2, ssid: n, trusted: true }); } catch (e) { err = String((e && e.message) || ''); }
    running = false;
    if (/unknown command|not available to modules/.test(err)) { tooOld = true; o.log('this HyperCore can\'t hand over the Wi-Fi yet'); return say(TOO_OLD); } // (said once, never asked again in this run)
    if (per.get(w.id) !== p || net !== n || o.enabled() !== true) return; // forgotten, another network or switched off meanwhile
    const why = r && r.ok === true ? 'ok' : r && typeof r.why === 'string' && r.why !== 'ok' && Object.hasOwn(TEXT, r.why) ? r.why : 'failed', t = o.now();
    if (why === 'refused' && ++p.refused > 1) { p.stop = true; return say(STUCK); } // the two keys are out of step: more tries don't help
    if (why === 'ok') p.next = t + MIN; // (it is only really there once it connects)
    else if (why === 'no-watch' || why === 'other-watch') p.next = t + GAPS[Math.min(p.tries, GAPS.length - 1)];
    else if (NEXT[why] === null) p.stop = true;
    else p.next = t + NEXT[why];
    p.tries++;
    say(TEXT[why]);
  }
  // one plain line for the page, '' = nothing to say. Only sentences from this file: nothing from the call or the helper.
  function status() {
    if (o.enabled() !== true) return '';
    if (tooOld) return TOO_OLD;
    const list = o.watches();
    if (!list.length) return 'Needs a watch with a SECURE LINK first.';
    if (list.every((w) => w.here)) return 'Your watch is connected, so there is nothing to do.';
    return o.network() ? text : 'Waits until this laptop is on a trusted Wi-Fi.';
  }
  return { tick, status };
}
module.exports = { create };
