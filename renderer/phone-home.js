// HOME on the phone (2026-12-10, the maker: "a home in the middle bottom ... shows tabs for all the parts of hyperspace mobile, like a
// central hub, and have this be the default tab"). The middle button of the bar; the app opens on it every time.
// What it shows, top to bottom: today's date, the next calendar items (PhoneCal.peek, from the phone's saved copy), the one-tap
// photo backup, then every page of HYPERSPACE MOBILE in groups. The page list is PhoneUI.pages(): the same list the bar uses, so a
// page the laptop does not have is not shown here either. Nothing here waits on the laptop.
(() => {
  const UI = window.PhoneUI;
  const root = document.getElementById('hub');
  if (!UI?.pages || !root) return;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ago = (t) => { if (!t) return ''; const m = Math.max(0, Math.round((Date.now() - t) / 60e3)); return m < 2 ? 'just now' : m < 120 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
  const glances = new Map(); // page id -> one short line under its tile
  let q = '';

  // extra tiles that are not tabs of their own: CALENDAR lives inside NOTES (phone-cal.js)
  const extras = () => (window.PhoneCal?.open ? [{ id: 'cal', label: 'CALENDAR', group: 'EVERYDAY', words: 'calendar events agenda month gig dates', after: 'notes' }] : []);
  function list() {
    const out = UI.pages().filter((p) => p.id !== 'hub');
    for (const x of extras()) { const i = out.findIndex((p) => p.id === x.after); out.splice(i < 0 ? out.length : i + 1, 0, x); }
    return out;
  }
  const hit = (p) => !q || `${p.label} ${p.id} ${p.words || ''}`.toLowerCase().includes(q);

  function nextUp() {
    let items = [];
    try { items = (window.PhoneCal?.peek?.() || []).slice(0, 3); } catch {}
    if (!items.length) return '';
    return `<button class="hb-next" data-go="cal">${items.map((x) => `<span class="hb-ev"><i>${esc(x.when)}</i><b>${esc(x.title)}</b></span>`).join('')}</button>`;
  }
  function photoRow() {
    const P = window.PhonePhotoTap;
    if (!P) return '';
    const s = P.status();
    const sub = s ? (s.auto ? (s.last ? `last backup ${ago(s.last)}` : '') : 'set up once, then one tap') : '';
    return `<button class="hb-act" data-act="photos"><span>${PhoneIcon('photos')}</span><b>BACK UP PHOTOS</b>${sub ? `<i>${esc(sub)}</i>` : ''}</button>`;
  }
  function tile(p) {
    const inner = `<span>${p.id === 'cal' ? PhoneIcon('cal') : UI.icon(p.id, p.ic)}</span><b>${esc(p.label)}</b>${glances.get(p.id) ? `<i>${esc(glances.get(p.id))}</i>` : ''}`;
    return p.id === 'full' ? `<a class="hb-t" href="index.html">${inner}</a>` : `<button class="hb-t" data-go="${esc(p.id)}">${inner}</button>`;
  }
  function draw() {
    const all = list(), shown = all.filter(hit);
    let groups = '';
    for (const g of UI.groups()) {
      const l = shown.filter((p) => (p.group || 'OTHER') === g);
      if (l.length) groups += `<div class="hb-gh">${esc(g)}</div><div class="hb-grid">${l.map(tile).join('')}</div>`;
    }
    const day = new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' }).toUpperCase();
    const keepFocus = document.activeElement?.id === 'hb-q';
    root.innerHTML = `<div class="hb-day">${esc(day)}</div>${q ? '' : nextUp() + photoRow()}
      <input id="hb-q" class="hb-q" type="search" placeholder="find a page" autocomplete="off" aria-label="find a page" value="${esc(q)}">
      ${groups || '<div class="hb-none">NOTHING MATCHES</div>'}`;
    if (keepFocus) { const i = root.querySelector('#hb-q'); i.focus(); i.setSelectionRange(q.length, q.length); }
  }
  function go(id) {
    if (id === 'cal') return window.PhoneCal?.open?.();
    UI.show(id);
  }
  root.addEventListener('click', (e) => {
    const t = e.target.closest('[data-go]'); if (t) return go(t.dataset.go);
    if (e.target.closest('[data-act="photos"]')) window.PhonePhotoTap?.run();
  });
  root.addEventListener('input', (e) => { if (e.target.id === 'hb-q') { q = e.target.value.trim().toLowerCase(); draw(); } });
  root.addEventListener('keydown', (e) => {
    if (e.target.id !== 'hb-q' || e.key !== 'Enter') return;
    const first = list().find(hit); if (first) { q = ''; go(first.id); }
  });

  // a short line under a tile, set by the page it belongs to (or here, from what the phone already knows)
  window.PhoneHome = { glance(id, text) { if (text) glances.set(id, String(text).slice(0, 40)); else glances.delete(id); if (UI.tab() === 'hub') draw(); }, draw };
  const redraw = () => { if (UI.tab() === 'hub') draw(); };
  const photos = () => { if (UI.up() && UI.tab() === 'hub') window.PhonePhotoTap?.refresh?.().then(redraw, () => {}); };
  addEventListener('hs-tab', (e) => { if (e.detail === 'hub') { q = ''; draw(); photos(); } });
  addEventListener('hs-up', (e) => { if (e.detail) photos(); });
  for (const ev of ['hs-tabs-changed', 'hs-cal-changed', 'hs-photos-changed', 'hs-up']) addEventListener(ev, redraw);
  // the date line and "next up" move on by themselves when the day changes or the phone wakes
  document.addEventListener('visibilitychange', () => { if (!document.hidden) redraw(); });
  setInterval(redraw, 60e3);
  draw();
})();
