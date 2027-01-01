// FORGE: the only place a tab's messages are unpacked. It is a worker, so a giant message can only hold up this worker, never HYPERSPACE's page.
// It passes on small, plain, checked messages and reports anything else as bad (the page then stops the tab).
'use strict';
const MAX = 1024 * 1024; let port = null, start = 0, count = 0, chars = 0, dead = false;
const bad = (why) => { if (dead) return; dead = true; try { port.close(); } catch (e) {} postMessage({ bad: why }); };
function fromTab(e) {
  if (dead) return;
  const now = Date.now(); if (now - start > 1000) { start = now; count = 0; chars = 0; }
  if (++count > 300) return bad('many');
  const m = e.data, out = {}; let seen = 0;
  if (!m || typeof m !== 'object' || Object.getPrototypeOf(m) !== Object.prototype) return bad('shape');
  for (const k in m) {
    const v = m[k], t = typeof v;
    if (++seen > 5 || !['forge', 'op', 'id', 'data', 'n'].includes(k) || !['string', 'number', 'undefined'].includes(t) || (t === 'string' && v.length > (k === 'data' ? MAX : 64))) return bad('shape');
    if (t === 'string') chars += v.length;
    out[k] = v;
  }
  if (chars > 2 * MAX) return bad('shape');
  postMessage({ m: out });
}
onmessage = (e) => { if (e.ports[0]) { port = e.ports[0]; port.onmessage = fromTab; port.onmessageerror = () => bad('shape'); } else if (port && !dead) port.postMessage(e.data); };
