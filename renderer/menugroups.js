// MENU GROUPS: related pages share one left-menu button, so the menu stays short. Every page stays its own page: the
// button opens the group's first page, and a slim bar above the page lists the others. Nothing is removed: FIND, tabs,
// shortcuts and showView('<page>') work as before.
//  - A grouped button keeps its place in the page (class "grouped" = not drawn), so code that clicks it still works.
//  - "hidden" (the welcome quiz, a moved page) always wins: a hidden page is in no group bar, and if a group's first page is
//    hidden the next one becomes the button. A page alone in its group looks like a normal button.
//  - Right-click a page in the bar: give it its own button. Right-click that button: put it back, or turn grouping off.
// Loads AFTER tabs.js (tab names come from the buttons' own labels). Skipped on the phone remote and in torn-off windows.
(() => {
  if (hs.remote || HS.solo) return;
  const side = $('.side'), main = $('main');
  if (!side || !main) return;
  const GROUPS = [
    { pages: ['nexus', 'chipmap', 'hacking'] }, // (WATCH has its own button right under OPERATIONS since 0.61: in the bar nobody found it)
    { pages: ['crate', 'guitar'] },
    { pages: ['gamehub', 'jackin'] },
    { pages: ['notes', 'whiteboard'] },
    { pages: ['claude', 'forge'] },
    { pages: ['budget', 'markets'], label: 'MONEY' },
    { pages: ['subashton', 'videobench', 'camp'] },
  ];
  const KEY = 'hs-menu-groups'; // { off: true, solo: ['guitar'] }
  let st = {};
  try { st = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch {}
  if (!Array.isArray(st.solo)) st.solo = [];
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch {} };
  const nav = (v) => side.querySelector(`:scope > .nav[data-view="${v}"]`);
  const nameOf = (b) => b.querySelector('span')?.textContent || b.dataset.view;
  const shown = (b) => b && !b.classList.contains('hidden') && !b.classList.contains('sealed');
  const set = (b, c, on) => { if (b.classList.contains(c) !== on) b.classList.toggle(c, on); }; // (no write when nothing changes: the observer below watches classes)

  // a button that is already a group of pages (SUBASHTON, VIDEO BENCH + REEL EDITOR): its pages go straight into the bar
  const inner = (v) => [...(document.querySelector(`.grp-strip.grp-${v}`)?.querySelectorAll('button[data-v]') || [])].map((b) => ({ view: b.dataset.v, label: b.textContent, top: v }));

  const bar = document.createElement('div');
  bar.id = 'mg-bar'; bar.hidden = true; main.prepend(bar);

  let live = []; // [{ lead, items: [{ view, label, top }] }]
  function build() {
    live = [];
    for (const g of GROUPS) {
      const all = g.pages.map(nav).filter(Boolean);
      const on = st.off ? [] : all.filter((b) => shown(b) && !st.solo.includes(b.dataset.view));
      const lead = on.length > 1 ? on[0] : null;
      for (const b of all) {
        set(b, 'grouped', !!lead && b !== lead && on.includes(b));
        let l = b.querySelector('.mg-label');
        const want = b === lead && g.label;
        if (want && !l) { l = document.createElement('span'); l.className = 'mg-label'; l.textContent = g.label; b.querySelector('span').after(l); }
        set(b, 'mg-named', !!want);
      }
      if (!lead) continue;
      // a number or dot on a page that has no button right now shows on the group's button
      set(lead, 'mg-alert', on.some((b) => b !== lead && [...b.querySelectorAll('i[class*="navbadge"]')].some((i) => i.textContent.trim() && i.style.display !== 'none' && !i.hidden)));
      live.push({ lead, name: g.label || nameOf(lead), items: on.flatMap((b) => { const i = inner(b.dataset.view); return i.length ? i : [{ view: b.dataset.view, label: nameOf(b), top: b.dataset.view }]; }) });
    }
    draw();
  }
  let drawn = '';
  function draw() {
    const g = live.find((x) => x.items.some((i) => i.view === HS.view));
    bar.hidden = !g;
    document.body.classList.toggle('mg-on', !!g);
    if (!g) { drawn = ''; return; }
    set(g.lead, 'active', true);
    const sig = JSON.stringify([g.name, g.items, HS.view]);
    if (sig === drawn) return;
    drawn = sig; bar.textContent = '';
    for (const i of g.items) {
      const b = document.createElement('button');
      b.type = 'button'; b.dataset.v = i.view; b.textContent = i.label; b.className = i.view === HS.view ? 'on' : '';
      b.title = 'Ctrl+click: open in a new tab · right-click: give it its own menu button';
      bar.appendChild(b);
    }
  }
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const own = nav(b.dataset.v);
    if (e.ctrlKey && own) own.dispatchEvent(new MouseEvent('click', { ctrlKey: true, bubbles: true }));
    else if (own && !own.dataset.group) own.click(); // the page's own button, so anything listening to it still runs
    else window.showView(b.dataset.v);
  });
  bar.addEventListener('contextmenu', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const g = live.find((x) => x.items.some((i) => i.view === b.dataset.v)), it = g?.items.find((i) => i.view === b.dataset.v);
    if (!it) return;
    const t = nav(it.top), name = nameOf(t);
    window.hsMenu?.(e, [
      { label: `Give ${name} its own menu button`, off: t === g.lead, run: () => { st.solo.push(it.top); save(); build(); } },
      { label: 'Turn menu groups off', run: () => hsMenuGroups.off(true) },
    ], name);
  });
  // extra lines for the right-click menu of a left-menu button (ctxmenu.js)
  window.hsMenuGroups = {
    off: (v) => { st.off = !!v; save(); build(); },
    items: (view) => {
      const g = GROUPS.find((x) => x.pages.includes(view)), out = [];
      if (!st.off && st.solo.includes(view)) { const home = g?.pages.map(nav).find((b) => shown(b) && b.dataset.view !== view && !st.solo.includes(b.dataset.view)); out.push({ label: home ? `Put back under ${g.label || nameOf(home)}` : 'Put back in its group', run: () => { st.solo = st.solo.filter((v) => v !== view); save(); build(); } }); }
      out.push({ label: st.off ? 'Turn menu groups on' : 'Turn menu groups off', run: () => hsMenuGroups.off(!st.off) });
      return out;
    },
    state: () => ({ off: !!st.off, solo: [...st.solo], groups: live.map((g) => ({ lead: g.lead.dataset.view, name: g.name, pages: g.items.map((i) => i.view) })) }),
  };

  HS.onView(() => { draw(); queueMicrotask(draw); });
  // pages hidden or shown later (welcome quiz, RED PILL), buttons added late, badges changing
  let due = 0;
  new MutationObserver((ms) => {
    if (due || !ms.some((m) => m.type !== 'attributes' || m.target.classList?.contains('nav') || /navbadge/.test(m.target.className))) return;
    due = setTimeout(() => { due = 0; build(); }, 60);
  }).observe(side, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
  build();
})();
