// The watch's USB cable for the WATCH module (ctx.shared.cable): three calls of HyperCore (core/WatchCable.cs) and its events, nothing
// else of the core. A file of its own so a test can hold it to what modules/watch/cable.js really asks for.
//   start(hello, { known, again })   known = ids of the watches linked here: only those are listened to again by themselves when they
//                                    said nothing at first. again = LOOK AGAIN was pressed
'use strict';
const WID = /^[0-9a-f]{6}$/;
module.exports = function watchPort(call) {
  let hook = null;
  const port = {
    start: (hello, { known = [], again = false } = {}) => call('hsw.cable.start', { hello: String(hello), known: (Array.isArray(known) ? known : []).filter((x) => WID.test(x)).slice(0, 16), ...(again === true ? { again: true } : {}) }, 5000),
    stop: () => call('hsw.cable.stop', {}, 5000),
    send: (p) => call('hsw.cable.send', { p }, 5000),
    listen: (fn) => { hook = fn; },
  };
  return { port, event: (data) => { try { hook?.(data); } catch {} } }; // (event: for main.js alone)
};
