// DISPLAY widget (OPERATIONS board): a brightness slider per screen; the big size adds contrast, input, speaker volume,
// standby and the laptop's own volume. Talks to src/display.js. The last known values show at once; a slider moved while
// the helper is still waking up is sent as soon as the screens answer. One write at a time, the newest value wins.
(() => {
  const KEY = 'hs-display';
  const S = { screens: [], at: 0, full: false, err: '', busy: false };
  try { S.screens = (JSON.parse(localStorage.getItem(KEY) || '[]') || []).filter((s) => s && s.key); } catch {}
  let cur = null; // the widget on screen: { el, size, dirty }
  const queue = new Map(); // 'screen|what' -> newest value still to send
  let sending = false;

  async function load(full) {
    if (S.busy) return;
    S.busy = true; paintNote();
    try {
      const r = await hs.call('displayList', !!full);
      S.err = r.ok ? '' : r.error || 'the screens did not answer';
      if (r.ok) {
        S.at = Date.now(); S.full = !!full;
        for (const s of r.screens) for (const k of ['brightness', 'contrast', 'volume']) { const q = queue.get(`${s.key}|${k}`); if (q != null) s[k] = q; } // a slider you just moved stays put
        S.screens = r.screens;
        try { localStorage.setItem(KEY, JSON.stringify(r.screens)); } catch {}
      }
    } catch (e) { S.err = e.message; }
    S.busy = false;
    if (S.err) queue.clear();
    draw(); pump();
    if (cur?.size === 'L' && !S.full && !S.err) load(true);
  }
  async function pump() {
    if (sending || !queue.size) return;
    if (!S.at) { load(); return; }
    sending = true;
    let failed = false;
    while (queue.size) {
      const [k, v] = queue.entries().next().value; queue.delete(k);
      const i = k.lastIndexOf('|');
      let r; try { r = await hs.call('displaySet', k.slice(0, i), k.slice(i + 1), v); } catch (e) { r = { ok: false, error: e.message }; }
      if (!r.ok) { queue.clear(); failed = true; toast(`SCREEN: ${r.error}`, true); break; }
      await new Promise((ok) => setTimeout(ok, 120)); // monitors need a breath between commands
    }
    sending = false;
    if (failed) load(cur?.size === 'L'); // show what the screens really say
  }
  const set = (key, what, v) => { const s = S.screens.find((x) => x.key === key); if (s && what !== 'input') s[what] = v; queue.set(`${key}|${what}`, v); pump(); };
  const able = () => S.screens.filter((s) => s.brightness != null);
  const avg = () => { const l = able(); return Math.round(l.reduce((a, s) => a + s.brightness, 0) / l.length); };
  const all = (v) => { for (const s of able()) set(s.key, 'brightness', v); };
  const vol = () => Math.round((HS.data?.vol?.level || 0) * 100);

  const slider = (key, what, label, v) => `<label class="dy-row"><span title="${esc(label)}">${esc(label)}</span><input type="range" class="slider" min="${what === 'brightness' ? 5 : 0}" max="100" value="${v}" data-key="${esc(key)}" data-what="${what}" aria-label="${esc(label)} ${what}"><b>${v}%</b></label>`;
  function screen(s, big) {
    if (s.brightness == null) return `<div class="dy-none"><b>${esc(s.name)}</b> doesn't answer brightness commands. Turn on DDC/CI in the monitor's own menu; some adapters and docks block it.</div>`;
    if (!big) return slider(s.key, 'brightness', s.name, s.brightness);
    const more = (s.input ? `<label>INPUT <select data-input="${esc(s.key)}">${s.input.list.map((i) => `<option value="${i.v}"${i.v === s.input.now ? ' selected' : ''}>${esc(i.name)}</option>`).join('')}</select></label>` : '')
      + (s.power ? `<button data-off="${esc(s.key)}" title="Puts this monitor in standby. Some need their own button to wake up">STANDBY</button>` : '');
    return `<section class="dy-screen"><h5>${esc(s.name)}</h5>${slider(s.key, 'brightness', 'BRIGHTNESS', s.brightness)}${s.contrast != null ? slider(s.key, 'contrast', 'CONTRAST', s.contrast) : ''}${s.volume != null ? slider(s.key, 'volume', 'SPEAKERS', s.volume) : ''}${more ? `<div class="dy-more">${more}</div>` : ''}</section>`;
  }
  function draw() {
    if (!cur) return;
    if (cur.el.querySelector('input:active, select:focus')) { cur.dirty = true; return; } // never redraw under a finger or an open menu
    cur.dirty = false;
    const big = cur.size === 'L', more = cur.size !== 'S';
    cur.el.innerHTML = `<div class="dy ${cur.size}">${big ? S.screens.map((s) => screen(s, big)).join('') : ''}
      <div class="${more ? 'dy-pair' : 'dy-one'}">${big ? '' : S.screens.map((s) => screen(s, big)).join('')}${more && able().length > 1 ? slider('*', 'brightness', 'ALL SCREENS', avg()) : ''}
      ${big && HS.data?.vol ? slider('*', 'sound', 'PC VOLUME', vol()) : ''}</div>
      ${more ? `<div class="ob-btns">${able().length ? '<button data-all="100">DAY</button><button data-all="60">EVENING</button><button data-all="20">NIGHT</button>' : ''}<button data-sleep title="Every screen goes dark until you move the mouse or press a key">SCREENS OFF</button></div>` : ''}
      <div class="dy-note"></div></div>`;
    paintNote();
  }
  function paintNote() {
    const n = cur?.el.querySelector('.dy-note'); if (!n) return;
    n.textContent = S.err ? `${S.err} · point here to try again` : !S.busy ? '' : S.at && cur.size === 'L' ? 'asking each monitor what it can do…' : 'waking the screen controls…';
  }
  // the ones that take your picture away ask for a second click
  let armed = null, armT = 0;
  function sure(b) {
    if (armed === b) { armed = null; clearTimeout(armT); b.textContent = b.dataset.was; return true; }
    armed = b; b.dataset.was = b.textContent; b.textContent = 'CLICK AGAIN';
    clearTimeout(armT); armT = setTimeout(() => { armed = null; b.textContent = b.dataset.was; }, 3000);
    return false;
  }
  async function off(...a) { try { const r = await hs.call(...a); if (!r.ok) toast(`SCREEN: ${r.error}`, true); } catch (e) { toast(`SCREEN: ${e.message}`, true); } }

  window.hsDisplay = {
    state: S,
    mount(el, size) {
      const me = cur = { el, size, dirty: false };
      const stale = () => Date.now() - S.at > 20000;
      el.addEventListener('input', (e) => {
        const i = e.target; if (i.type !== 'range') return;
        const v = +i.value; i.nextElementSibling.textContent = `${v}%`;
        if (i.dataset.what === 'sound') return;
        if (i.dataset.key !== '*') { set(i.dataset.key, i.dataset.what, v); return; }
        all(v);
        for (const x of el.querySelectorAll('input[data-what="brightness"]')) if (x !== i) { x.value = v; x.nextElementSibling.textContent = `${v}%`; }
      });
      el.addEventListener('change', (e) => {
        const i = e.target;
        if (i.type === 'range') { if (i.dataset.what === 'sound') HS.actions.volume?.(+i.value / 100); if (me.dirty) setTimeout(draw, 0); return; }
        if (!i.dataset.input) return;
        const s = S.screens.find((x) => x.key === i.dataset.input), v = +i.value, name = i.selectedOptions[0].textContent;
        i.blur();
        if (s?.input && confirm(`Switch ${s.name} to ${name}?\n\nIf nothing is plugged in there, this monitor goes dark. Its own buttons switch it back.`)) { s.input.now = v; set(s.key, 'input', v); }
        draw();
      });
      el.addEventListener('click', (e) => {
        const b = e.target.closest('button'); if (!b) return;
        if (b.dataset.all) { all(+b.dataset.all); draw(); }
        if (b.dataset.off && sure(b)) off('displaySet', b.dataset.off, 'power', 'off');
        if ('sleep' in b.dataset && sure(b)) { toast('SCREENS OFF IN 2 SECONDS · LET GO OF THE MOUSE'); setTimeout(() => off('displayOff'), 2000); } // the last nudge of the mouse would wake them again
      });
      // pointing at the widget wakes the helper, so it is ready by the time you drag
      el.addEventListener('pointerenter', () => { if (stale() && !queue.size && !sending) load(size === 'L'); });
      draw();
      let asked = false; // the first look happens in tick(), which only runs while OPERATIONS is on screen
      return {
        tick() {
          if (!asked) { asked = true; if (stale()) load(); else if (size === 'L' && !S.full) load(true); }
          const i = el.querySelector('input[data-what="sound"]'); if (i && !i.matches(':active, :focus') && +i.value !== vol()) { i.value = vol(); i.nextElementSibling.textContent = `${vol()}%`; }
        },
        stop() { if (cur === me) cur = null; },
      };
    },
  };
})();
