// HYPERSPACE Watch as this laptop's touchpad (hsw/1 section 10). The laptop's side, and every rule for it; the same rules as PHONE
// MOUSE (src/phone-mouse.js), through the same helper (core/Mouse.cs) and the same line of calls. The WATCH module can only open,
// close and hand over steps: what they may be is decided here, not there.
//   - only while allowed: TEST MODE for a watch on the cable, LET MY WATCH CONTROL THIS LAPTOP on Wi-Fi. Read again at every message
//   - one at a time: never next to a phone that is controlling the mouse, and no phone next to it
//   - movement, wheel and the two buttons. No typing, no keys, no windows that run as admin, ever
//   - never a stuck button: let go when it closes, stops, is switched off, the helper is gone, or nothing came for 2.5 s
//   - never its own judge: no steps while a watch is being linked, no clicks while the WATCH page is in front (guard, from the module)
//   - STOP on the laptop stays: allowed() is false until it is switched on again there
//   - you see it: a line in HYPERSPACE and a silent Windows note when it starts, STOP on the WATCH page
'use strict';
const { limits } = require('./phone-mouse');
const STEPS_MAX = 16, WHEEL_UNIT = 120, WHEEL_MAX = limits.WHEEL_MAX * WHEEL_UNIT, MERGE = 3000, QUEUE_MAX = 100;
const LINKING = 'Not while a watch is being linked';
const clamp = (v, n) => Math.max(-n, Math.min(n, v)), isNum = (v) => typeof v === 'number' && Number.isFinite(v);

// deps: allowed(cable) coreUp() others() = is somebody else controlling, serial(fn) (phone-mouse's own), inject(ops) release() alive(),
//       notify('start' | 'stop' | 'admin' | 'own', { name }), onState(state), silentMs, now
module.exports = function create(deps) {
  const now = deps.now || Date.now, SILENT = deps.silentMs || limits.SILENT_MS;
  let c = null, n = 0, leftAt = -1e12, adminAt = -1e12; // c = the one session that has the touchpad open
  const state = () => ({ who: c && !c.idle ? { name: c.name, cable: c.cable, since: c.since } : null });
  const emit = () => { try { deps.onState?.(state()); } catch {} };
  const say = (kind, x) => { try { deps.notify?.(kind, x); } catch {} };
  const release = () => { leftAt = now(); deps.serial(() => deps.release()).catch(() => { const t = setTimeout(() => deps.serial(() => deps.release()).catch(() => {}), 700); t.unref?.(); }); };

  function letGo(s) { s.q = []; s.btn = 0; s.held = { l: false, r: false }; release(); }
  function end(s, why, tell) {
    if (c !== s) return;
    c = null; s.dead = true; letGo(s);
    if (!s.idle) say('stop', { name: s.name, why });
    if (tell) { try { s.ended(why); } catch {} }
    emit();
  }
  // checked for every message: undefined = go on, else why not
  const refuse = (cable) => (!deps.allowed(cable) ? 'Switched off on the laptop' : !deps.coreUp() ? 'The laptop\'s helper isn\'t running' : deps.others() ? 'A phone is using the mouse' : '');

  function pump(s) {
    if (s.busy || s.dead || !s.q.length) return;
    const ops = [];
    for (const e of s.q.splice(0)) {
      if (e[0] === 'd' || e[0] === 'u') { ops.push(e); continue; }
      const f = s.rest[e[0]], x = f[0] + e[1], y = f[1] + e[2], ix = Math.trunc(x), iy = Math.trunc(y);
      s.rest[e[0]] = [x - ix, y - iy]; // (whole pixels go out, the fraction waits)
      if (ix || iy) ops.push([e[0], ix, iy]);
    }
    s.btn = 0; if (!ops.length) return;
    s.busy = true;
    deps.serial(() => (s.dead || s.idle ? null : deps.inject(ops))).then((r) => { if (r && r.blocked && now() - adminAt > 10e3) { adminAt = now(); say('admin', { name: s.name }); } }, () => end(s, 'The laptop\'s helper stopped answering', true))
      .then(() => { s.busy = false; pump(s); });
  }

  const timer = setInterval(() => {
    if (!c || c.idle) return;
    if (!deps.allowed(c.cable)) return end(c, 'Switched off on the laptop', true);
    // quiet for 2.5 s: let go at once and make room for a phone. The touchpad itself stays open, the next step goes on with it
    if (now() - c.rx > SILENT) { c.idle = true; letGo(c); say('stop', { name: c.name, why: 'went quiet' }); emit(); }
  }, Math.max(20, Math.min(250, SILENT / 5)));
  timer.unref?.();

  return {
    state,
    // -> { ok: true, id } or { ok: false, why }. ended(why) = the laptop stopped it
    open({ name, cable, ended, guard = () => '' }) {
      const why = refuse(!!cable) || (guard() === 'all' ? LINKING : '') || (c && !c.idle ? 'Another watch is using the mouse' : ''); if (why) return { ok: false, why };
      if (c) end(c, 'Another watch took over', true);
      c = { id: ++n, name: String(name || 'watch').slice(0, 24), cable: !!cable, ended, guard, q: [], btn: 0, held: { l: false, r: false }, rest: { m: [0, 0], w: [0, 0] }, rx: now(), since: now(), tok: limits.RATE.burst, tokAt: now(), idle: false, told: -1e12 };
      say('start', { name: c.name }); emit();
      return { ok: true, id: c.id };
    },
    steps(id, list) {
      const s = c; if (!s || s.id !== id) return false;
      const g = s.guard(), why = refuse(s.cable) || (g === 'all' ? LINKING : ''); if (why) { end(s, why, true); return false; }
      const t = now(); s.tok = Math.min(limits.RATE.burst, s.tok + ((t - s.tokAt) / 1000) * limits.RATE.perSec); s.tokAt = t;
      if (--s.tok < 0) { end(s, 'Too fast for the laptop', true); return false; }
      // all of it is looked at before any of it is done
      if (!Array.isArray(list) || list.length > STEPS_MAX || !list.every((e) => Array.isArray(e) && ((e.length === 3 && (e[0] === 'm' || e[0] === 'w') && isNum(e[1]) && isNum(e[2])) || (e.length === 2 && (e[0] === 'd' || e[0] === 'u') && (e[1] === 'l' || e[1] === 'r'))))) { end(s, 'The laptop didn\'t understand the watch', true); return false; }
      s.rx = t;
      if (s.idle) { s.idle = false; say('start', { name: s.name }); emit(); }
      if (!list.length) { if (s.held.l || s.held.r) deps.serial(() => deps.alive()).catch(() => {}); return true; }
      for (const e of list) {
        if (e[0] === 'd' || e[0] === 'u') {
          if (s.held[e[1]] === (e[0] === 'd')) continue; // down while down, up while up
          if (s.btn >= QUEUE_MAX) { end(s, 'The laptop\'s helper is too slow', true); return false; }
          if (e[0] === 'd' && g === 'clicks') { if (t - s.told > 5000) { s.told = t; say('own', { name: s.name }); } continue; }
          s.held[e[1]] = e[0] === 'd'; s.btn++; s.q.push([e[0], e[1]]); continue;
        }
        const w = e[0] === 'w', one = w ? WHEEL_MAX : limits.MOVE_MAX, all = w ? 60 * WHEEL_UNIT : MERGE, last = s.q.at(-1), x = clamp(e[1], one), y = clamp(e[2], one);
        if (last && last[0] === e[0]) { last[1] = clamp(last[1] + x, all); last[2] = clamp(last[2] + y, all); } else s.q.push([e[0], x, y]);
        if (s.q.length > 4 * QUEUE_MAX) { end(s, 'The laptop\'s helper is too slow', true); return false; }
      }
      pump(s); return true;
    },
    close(id, why = 'closed') { if (c && c.id === id) end(c, why, false); },
    stop(why = 'Stopped on the laptop') { if (c) end(c, why, true); return state(); },
    // controlling now, or a moment ago: then no switch goes ON (a click could still be on its way to that very switch)
    active: () => !!(c && !c.idle),
    busy: () => !!(c && !c.idle) || now() - leftAt < (deps.coolMs ?? 10000),
  };
};
