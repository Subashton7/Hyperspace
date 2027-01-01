// Brings HyperCore back when it went away by itself (it crashed, somebody ended it) or never came (a laptop that is busy right after
// signing in). Before, it was tried three times in all and never when it had not connected, and then the watch's cable, the fans page
// and the mouse stayed dead until HYPERSPACE was restarted. Never with an admin prompt nobody asked for: that is up to start().
//   soon after the first times, then less and less often, for as long as HYPERSPACE runs. Ten good minutes and it counts from the start
// Not when HYPERSPACE stopped it, and not when the program itself is missing (nothing to start).
'use strict';
const WAITS = [2e3, 2e3, 5e3, 15e3, 60e3, 5 * 60e3], GOOD_MS = 10 * 60e3;
// core = src/core.js, start() starts it the silent way, quitting() = HYPERSPACE is closing
module.exports = function keep(core, { start, quitting = () => false, waits = WAITS, goodMs = GOOD_MS }) {
  let tries = 0, again = null, good = null;
  core.on('status', (s) => {
    if (s.state === 'online') {
      clearTimeout(again); again = null;
      if (!good) { good = setTimeout(() => { good = null; tries = 0; }, goodMs); good.unref?.(); }
      return;
    }
    if (s.state !== 'offline') return;
    clearTimeout(good); good = null;
    if (again || quitting() || !/^core (exited|did not connect)$/.test(s.error || '')) return;
    again = setTimeout(() => { again = null; if (!quitting() && core.status.state === 'offline') start(); }, waits[Math.min(tries++, waits.length - 1)]);
    again.unref?.();
  });
  return { reset: () => { tries = 0; }, tries: () => tries, waiting: () => !!again };
};
