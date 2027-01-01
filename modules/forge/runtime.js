// Runs INSIDE every forged tab, before the tab's own code (the host puts it in the page). It is a convenience, not the
// lock: the lock is the sandbox + the page's CSP + the process boundary, so hostile code can ignore this file and nothing
// gets weaker. It offers `forge.load()`, `forge.save(value)` and `forge.onTheme(fn)`, and answers the host's pings.
(() => {
  const P = window.parent;
  // WebRTC is the one way out that the page's CSP does not cover. Take it away from the tab (the host also tells the browser to use
  // no UDP, and stops a tab that opens a second page inside itself, the only way to get a fresh copy of these).
  for (const k of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCDataChannel', 'RTCSessionDescription', 'RTCIceCandidate', 'MediaRecorder']) { try { delete window[k]; } catch (e) {} }
  // Sound only after a real click or tap inside this tab (the app lets pages start audio on their own, which would be bad in a set).
  // Programmatic clicks do not count as user activity. Speech is removed. The old constructor is hidden too (prototype.constructor).
  // the real check is kept from before the tab's code runs (a tab can replace navigator.userActivation)
  const UA = navigator.userActivation, active = UA ? Function.prototype.call.bind(Object.getOwnPropertyDescriptor(UserActivation.prototype, 'isActive').get, UA) : () => false;
  const gate = (name) => {
    const O = window[name]; if (typeof O !== 'function') return;
    const G = function (...a) {
      if (!active()) throw new DOMException('Sound can only start after you click or tap in this tab.', 'NotAllowedError');
      return Reflect.construct(O, a, new.target === G ? O : new.target);
    };
    G.prototype = O.prototype;
    try { Object.defineProperty(O.prototype, 'constructor', { value: G, writable: false, configurable: false }); } catch (e) {}
    try { Object.defineProperty(window, name, { value: G, writable: false, configurable: false }); } catch (e) {}
  };
  gate('AudioContext'); gate('webkitAudioContext');
  for (const k of ['speechSynthesis', 'SpeechSynthesisUtterance', 'SpeechSynthesis', 'SpeechRecognition', 'webkitSpeechRecognition']) { try { delete window[k]; } catch (e) {} try { if (k in window) Object.defineProperty(window, k, { value: undefined, configurable: false }); } catch (e) {} }
  let n = 0, wait = null, latest, dirty = false, lastSend = 0, themeFn = null;
  const pend = new Map();
  let port = null, early = []; // messages go through a private port the host hands over once the page has loaded
  const send = (m) => { m = Object.assign({ forge: 1 }, m); if (!port) { if (early.length < 50) early.push(m); return; } try { port.postMessage(m); } catch (e) {} };
  // A second page inside the tab (iframe, frame, object, embed) is how a tab would get a fresh copy of WebRTC. Take such elements out the moment they
  // appear (a microtask after the insertion, before the new page can load or run anything). The host also stops the whole tab when it sees a nested
  // frame being created. This is defence in depth, not a proof: shadow roots made before this ran, or a page that races the host, are why MODULE.md
  // calls the nested page the thinnest part of the lock.
  try {
    const cut = (n) => { if (!n || n.nodeType !== 1) return; if (/^(IFRAME|FRAME|OBJECT|EMBED)$/.test(n.nodeName)) { try { n.remove(); } catch (e) {} send({ op: 'nested' }); } else if (n.querySelectorAll) n.querySelectorAll('iframe,frame,object,embed').forEach((x) => { try { x.remove(); } catch (e) {} send({ op: 'nested' }); }); };
    const mo = new MutationObserver((recs) => { for (const r of recs) for (const n of r.addedNodes) cut(n); });
    mo.observe(document, { childList: true, subtree: true });
    const attach = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (o) { const r = attach.call(this, o); try { mo.observe(r, { childList: true, subtree: true }); } catch (e) {} return r; };
  } catch (e) {}
  const ask = (op, data) => new Promise((res) => { const id = ++n; pend.set(id, res); send({ op, id, data }); setTimeout(() => { if (pend.delete(id)) res({ ok: false, error: 'timeout' }); }, 8000); });
  const root = document.documentElement;
  function applyTheme(t) {
    if (!t || typeof t !== 'object') return;
    for (const k of ['bg', 'fg', 'accent', 'dim', 'panel', 'edge', 'warn', 'bad']) if (typeof t[k] === 'string') root.style.setProperty('--' + k, t[k]);
    if (themeFn) try { themeFn(t); } catch (e) {}
  }
  window.addEventListener('message', (e) => {
    if (e.source !== P || port || !e.data || e.data.op !== 'port' || !e.ports[0]) return;
    port = e.ports[0]; port.onmessage = fromHost; for (const m of early) send(m); early = [];
  });
  function fromHost(e) {
    const m = e.data; if (!m || typeof m !== 'object' || m.forge !== 1) return;
    if (m.op === 'ping') send({ op: 'pong', n: m.n });
    else if (m.op === 'theme') applyTheme(m.theme);
    else if (m.re) { const r = pend.get(m.re); if (r) { pend.delete(m.re); r(m); } }
  }
  function flush() {
    wait = null; if (!dirty) return; dirty = false; lastSend = Date.now();
    let text; try { text = JSON.stringify(latest); } catch (e) { return; }
    if (typeof text !== 'string') return;
    ask('save', text);
  }
  const forge = {
    load: async () => { const r = await ask('load'); if (!r.ok || typeof r.data !== 'string') return null; try { return JSON.parse(r.data); } catch (e) { return null; } },
    save: (v) => { latest = v; dirty = true; if (!wait) wait = setTimeout(flush, Math.max(0, 500 - (Date.now() - lastSend))); return true; },
    onTheme: (fn) => { themeFn = typeof fn === 'function' ? fn : null; },
  };
  Object.defineProperty(window, 'forge', { value: Object.freeze(forge), writable: false, configurable: false });
  window.addEventListener('pagehide', flush);
  send({ op: 'hello' });
})();
