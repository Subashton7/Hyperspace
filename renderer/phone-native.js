// NATIVE PHONE PAGES: the small frame every phone-shaped page of the laptop's tools uses (DEEP SCAN, OPERATIONS, ...).
//   PhoneNative.page({ id, icon, label, group, call, args?, every?, render(data, ctx) -> html, click?(e, ctx) })
// What the frame does, so each page does not have to:
//   - adds the tab (both modes) and a page, and hides the tab when the laptop answers "no such call" (no dead buttons)
//   - keeps the last good answer on the phone (key hs-m-nat-<id>, so FORGET on the laptop wipes it) and shows it at once,
//     stamped "AS OF <time> · LAPTOP AWAY" when the laptop cannot be reached; never waits on the laptop to draw
//   - with nothing saved and no laptop: the normal "LAPTOP NOT CONNECTED" card, with RECONNECT
//   - LIVE pages (every = ms) ask only while that tab is showing AND the phone's screen is on this app; the moment the
//     tab changes or the page is hidden the timer stops and nothing more is asked
//   - a detail view (ctx.open(name) / ctx.back()) takes the phone's Back gesture
// render() returns HTML; the page is only redrawn when that HTML changed, so a tap or a scroll is never undone by a refresh.
(() => {
  const UI = window.PhoneUI;
  if (!UI?.addTab || !window.hs || hs.plain) return;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } } };
  const clock = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const ago = (t) => { const m = Math.max(0, Math.round((Date.now() - t) / 60000)); return m < 1 ? 'just now' : m < 120 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
  const bytes = (b) => { if (b == null || isNaN(b)) return '—'; const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; b = +b; while (Math.abs(b) >= 1024 && i < 4) { b /= 1024; i++; } return `${b.toFixed(b >= 100 || !i ? 0 : 1)} ${u[i]}`; };
  const pages = new Map();

  function page(o) {
    if (pages.has(o.id)) return pages.get(o.id).ctl;
    const KEY = `hs-m-nat-${o.id}`;
    const main = document.querySelector('main');
    const sec = document.createElement('section');
    sec.className = 'page nt-page'; sec.dataset.page = o.id;
    sec.innerHTML = '<div class="nt-stamp"></div><div class="nt-body"></div>';
    main.appendChild(sec);
    const stampEl = sec.querySelector('.nt-stamp'), body = sec.querySelector('.nt-body');
    UI.addTab(o.id, o.icon, o.label, o.group);

    const saved = store.get(KEY, null);
    const S = { data: saved?.data ?? null, at: saved?.at || 0, err: '', live: false, warm: false, view: '', busy: null, timer: null, last: '', calls: 0 };
    const active = () => UI.tab() === o.id && !document.hidden;
    const ctx = () => ({ at: S.at, up: UI.up(), err: S.err, warm: S.warm, stale: !S.live, view: S.view, esc, bytes, ago, clock, open, back, reload: () => load(), live: S.live });

    function stamp() {
      let t = '', cls = 'nt-stamp';
      if (S.err === 'nocall') { t = ''; }
      else if (S.data && S.live) t = `● LIVE · ${clock(S.at)}`;
      else if (S.data) { t = `AS OF ${clock(S.at)}${S.at && Date.now() - S.at > 36e5 ? ` (${ago(S.at)})` : ''} · ${S.warm ? 'THE LAPTOP IS WARMING UP' : UI.up() ? 'UPDATING…' : 'LAPTOP AWAY'}`; cls += ' old'; }
      stampEl.textContent = t; stampEl.className = cls;
    }
    function draw(force) {
      stamp();
      let html;
      if (S.err === 'nocall') html = '<div class="card nt-none"><div class="h">NOT ON THIS LAPTOP</div><div class="sub nt-wrap">This page needs an add-on that this laptop\'s HYPERSPACE does not have. Nothing is broken. If HYPERSPACE on the laptop is an older version, updating it may add the page.</div></div>';
      else if (!S.data) {
        html = UI.up() || S.warm
          ? `<div class="card"><div class="h">${S.warm ? 'THE LAPTOP IS WARMING UP' : 'ASKING THE LAPTOP…'}</div><div class="sub nt-wrap">${S.warm ? 'The first reading takes up to a minute. It fills in here by itself.' : 'One moment.'}</div></div>`
          : `<div class="card away"><div class="h">LAPTOP NOT CONNECTED</div><div class="sub nt-wrap">${S.err && S.err !== 'away' ? esc(S.err) : `Nothing from ${esc(o.label)} is saved on this phone yet. It fills in the next time the phone reaches the laptop.`}</div><div class="btns"><button data-nt="reconnect">RECONNECT</button></div></div>`;
      } else { try { html = o.render(S.data, ctx()); } catch (e) { html = `<div class="card"><div class="sub nt-wrap">Could not draw this page: ${esc(e.message)}</div></div>`; } }
      if (force || html !== S.last) { S.last = html; body.innerHTML = html; }
    }
    async function load() {
      if (S.busy) return S.busy;
      S.busy = (async () => {
        S.calls++;
        try {
          const r = await hs.call(o.call, ...(o.args ? o.args() : []));
          if (r && r.warming) { S.warm = true; S.live = false; }
          else { S.warm = false; S.live = true; S.err = ''; S.data = r; S.at = Date.now(); store.set(KEY, { at: S.at, data: r }); UI.avail(o.id, true); }
        } catch (e) {
          S.live = false;
          if (/no such call/.test(e.message)) { S.err = 'nocall'; UI.avail(o.id, false); }
          else S.err = e.net ? 'away' : /not paired/.test(e.message) ? 'away' : e.message;
        } finally { S.busy = null; }
        draw(); schedule();
      })();
      return S.busy;
    }
    function schedule() {
      clearTimeout(S.timer); S.timer = null;
      if (!o.every || !active() || S.err === 'nocall') return;
      S.timer = setTimeout(() => { S.timer = null; if (active()) load(); }, S.warm ? 4000 : !UI.up() && !S.live ? Math.max(o.every, 8000) : o.every);
    }
    function stop() { clearTimeout(S.timer); S.timer = null; }
    function open(v) { S.view = v; try { history.pushState({ ntSub: o.id }, ''); } catch {} draw(true); $('main').scrollTop = 0; }
    function back() { if (history.state && history.state.ntSub === o.id) history.back(); else { S.view = ''; draw(true); } }
    const $ = (s) => document.querySelector(s);
    window.addEventListener('popstate', () => { if (S.view) { S.view = ''; draw(true); } });

    sec.addEventListener('click', (e) => {
      if (e.target.closest('[data-nt="reconnect"]')) { hs.retry?.(); load(); return; }
      if (e.target.closest('[data-nt="back"]')) { back(); return; }
      const t = e.target.closest('[data-open]');
      if (t) { open(t.dataset.open); return; }
      o.click?.(e, ctx());
    });
    addEventListener('hs-tab', (e) => {
      if (e.detail === o.id) { draw(true); load(); } else { stop(); if (S.view) { S.view = ''; } }
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); else if (active()) load(); });
    addEventListener('hs-up', (e) => { if (!e.detail) S.live = false; if (active() && e.detail) load(); else if (active()) draw(); });
    addEventListener('hs-refresh', (e) => { if (e.detail.tab === o.id) e.detail.wait.push(load()); });
    draw(true);
    const ctl = { id: o.id, sec, load, draw: (f) => draw(f), state: S, stop, esc };
    pages.set(o.id, { ctl });
    return ctl;
  }
  window.PhoneNative = { page, esc, bytes, ago, clock, store, get: (id) => pages.get(id)?.ctl };
})();
