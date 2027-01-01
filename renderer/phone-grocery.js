// GROCERIES on the phone (tab SHOP): type or tap to add, big ticks for the shop, guesses that learn (phone-grocery-brain.js).
// All of it lives on this phone and works with the laptop off; the laptop only keeps a spare copy. LISTS is not touched.
(() => {
  const B = window.GroceryBrain, UI = window.PhoneUI, M = window.PhoneMobile, page = document.querySelector('[data-page="grocery"]');
  if (!B || !UI || !page) return;
  const $ = (s) => page.querySelector(s), KEY = 'hs-m-grocery';
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
  let s = B.clean(read()), linked = !!read()?.linked, focus = '', more = false, ideas = [], asking = false, pushT = 0, gen = 0;
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ ...s, linked })); } catch { UI.toast('THE PHONE IS OUT OF ROOM: GROCERIES NOT SAVED', true); }
    clearTimeout(pushT); pushT = setTimeout(push, 2500);
  }
  // the laptop's spare copy: taken over once on a new phone, then only written
  let pushing = false;
  async function push() {
    if (pushing || !window.hs || hs.plain || !UI.up()) return;
    pushing = true; const g = gen;
    try {
      if (!linked) {
        const c = await hs.call('phoneGrocery'); if (g !== gen) return;
        if (c) s = B.merge(s, c);
        linked = true; try { localStorage.setItem(KEY, JSON.stringify({ ...s, linked })); } catch {}
        render();
      }
      await hs.call('phoneGrocery', B.forLaptop(s));
    } catch {} finally { pushing = false; } // (laptop away or older: the phone has it all anyway)
  }

  page.innerHTML = `<div class="gr-top"><div class="hint" id="gr-st"></div><button id="gr-done" class="gr-hot hidden">DONE SHOPPING</button><button id="gr-more" aria-label="grocery settings" aria-expanded="false">⚙</button></div>
    <div class="gr-more hidden" id="gr-set"></div><div id="gr-list"></div>
    <div class="gr-dock no-swipe"><div id="gr-recs"></div>
    <form class="m-bar" id="gr-form"><input id="gr-in" placeholder="add groceries" enterkeyhint="done" autocomplete="off" autocapitalize="sentences" /><button>ADD</button></form></div>`;

  function recs() {
    const q = $('#gr-in').value.split(/[,;]/).pop().trim();
    const have = new Set(s.items.map((x) => x.k)), l = B.guess(s, { focus, q });
    const mine = q ? [] : ideas.filter((x) => !have.has(x.k) && !s.sess.hide[x.k]);
    const all = [...mine, ...l.filter((x) => !mine.some((y) => y.k === x.k))];
    $('#gr-recs').innerHTML = all.map((x) => `<div class="gr-r"><button class="gr-a" data-add="${esc(x.n)}"><b>${esc(x.n)}</b><i>${esc(x.why)}</i></button>${q ? '' : `<button class="gr-x" data-hide="${esc(x.k)}" aria-label="not this time: ${esc(x.n)}">✕</button>`}</div>`).join('');
  }
  function render() {
    const left = s.items.filter((x) => !x.on), got = s.items.filter((x) => x.on);
    $('#gr-st').textContent = s.items.length ? `${left.length} to get${got.length ? ` · ${got.length} in the cart` : ''}` : 'Nothing on the list. Tap a suggestion or type below.';
    $('#gr-done').classList.toggle('hidden', !got.length);
    $('#gr-list').innerHTML = [...left, ...got].map((x) => `<div class="gr-i${x.on ? ' on' : ''}${x.k === focus ? ' focus' : ''}"><button class="gr-t" data-tick="${esc(x.k)}" aria-pressed="${x.on}" aria-label="${esc(x.n)} in the cart"></button><button class="gr-n" data-focus="${esc(x.k)}">${esc(x.n)}${x.q > 1 ? `<em>×${x.q}</em>` : ''}</button>${x.k === focus ? `<button class="gr-b" data-q="-1" aria-label="one less">−</button><button class="gr-b" data-q="1" aria-label="one more">+</button><button class="gr-b" data-drop="${esc(x.k)}" aria-label="take off the list">✕</button>` : ''}</div>`).join('');
    $('#gr-set').classList.toggle('hidden', !more); $('#gr-more').setAttribute('aria-expanded', String(more));
    if (more) {
      const known = Object.entries(s.known).filter(([, y]) => !y.no).sort((a, b) => b[1].buys.length - a[1].buys.length || (a[0] < b[0] ? -1 : 1));
      $('#gr-set').innerHTML = `<p>Starter suggestions${s.style ? '' : ' (plant foods until you pick)'}:</p><div class="seg">${[['any', 'ANYTHING'], ['veggie', 'VEGETARIAN'], ['vegan', 'VEGAN']].map(([k, t]) => `<button data-style="${k}" class="${s.style === k ? 'on' : ''}" aria-pressed="${s.style === k}">${t}</button>`).join('')}</div>
        ${M?.hasKey?.() && M.ask ? `<button id="gr-ask"${asking ? ' disabled' : ''}>${asking ? 'ASKING…' : 'ASK CLAUDE FOR IDEAS'}</button><p>Uses your own key, a small cost each tap. Sends only food names.</p>` : ''}
        <p>✕ on a suggestion hides it until you tap DONE SHOPPING, or until the list has been left alone for 4 hours.</p>
        ${known.length ? `<p>What it has learned. FORGET stops it suggesting one:</p>${known.map(([k, y]) => `<div class="gr-k"><span>${esc(y.n)}${y.buys.length ? ` · bought ${y.buys.length}×` : ''}</span><button data-forget="${esc(k)}">FORGET</button></div>`).join('')}` : ''}`;
    }
    recs();
  }
  async function ask() {
    if (asking) return;
    asking = true; render(); const g = gen;
    try {
      const often = Object.values(s.known).filter((y) => y.buys.length).sort((a, b) => b.buys.length - a.buys.length).slice(0, 30).map((y) => y.n);
      const t = await M.ask('Suggest groceries that go well with a shopping list. Answer with only a JSON array of up to 8 short grocery names, nothing else.', JSON.stringify({ list: s.items.map((x) => x.n), often, food_style: s.style || 'plant foods' }));
      if (g !== gen) return;
      const l = JSON.parse((t.match(/\[[\s\S]*\]/) || ['[]'])[0]);
      ideas = l.filter((x) => typeof x === 'string' && B.keyOf(x)).slice(0, 8).map((x) => ({ k: B.keyOf(x), n: x.replace(/[,;\n]+/g, ' ').slice(0, 40), why: 'Claude\'s idea' }));
      UI.toast(ideas.length ? `${ideas.length} IDEAS ADDED TO THE SUGGESTIONS` : 'NO IDEAS CAME BACK', !ideas.length); if (ideas.length) more = false;
    } catch (e) { UI.toast(String(e.message || e).toUpperCase().slice(0, 120), true); }
    finally { asking = false; render(); $('#gr-recs').scrollLeft = 0; }
  }
  const start = () => { if (B.touch(s)) { ideas = []; focus = ''; } };
  function add(text) {
    start(); const ks = B.put(s, text); if (!ks.length) return;
    focus = ''; save(); render(); // (the new item steers the guesses without opening its buttons)
  }
  $('#gr-form').addEventListener('submit', (e) => { e.preventDefault(); const i = $('#gr-in'), v = i.value; i.value = ''; add(v); recs(); });
  $('#gr-in').addEventListener('input', recs);
  page.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || b.closest('form')) return;
    const d = b.dataset, it = (k) => s.items.find((x) => x.k === k);
    if (d.add != null) { // (typing "rice, ban" and tapping Bananas keeps the rice)
      const i = $('#gr-in'), before = i.value.split(/[,;]/).slice(0, -1).join(','); i.value = ''; return add(`${before},${d.add}`);
    }
    start();
    if (d.hide != null) { const at = $('#gr-recs').scrollLeft; B.hide(s, d.hide); save(); recs(); $('#gr-recs').scrollLeft = at; return; }
    if (d.tick != null) { const x = it(d.tick); if (x) x.on = !x.on; focus = ''; }
    else if (d.focus != null) { focus = focus === d.focus ? '' : d.focus; if (focus) B.tap(s, focus); $('#gr-recs').scrollLeft = 0; }
    else if (d.q) { const x = it(focus); if (x) x.q = Math.min(99, Math.max(1, x.q + +d.q)); }
    else if (d.drop != null) { B.drop(s, d.drop); focus = ''; }
    else if (d.style) s.style = d.style;
    else if (d.forget != null) B.forget(s, d.forget);
    else if (b.id === 'gr-more') more = !more;
    else if (b.id === 'gr-ask') return ask();
    else if (b.id === 'gr-done') { const n = B.finish(s); ideas = []; focus = ''; UI.toast(`${n} BOUGHT · ${s.items.length ? `${s.items.length} STILL ON THE LIST` : 'LIST DONE'}`); }
    save(); render();
  });
  // the dock sits above the music player when that is showing
  const player = document.querySelector('.player');
  const dock = () => { const h = player && player.getClientRects().length ? player.offsetHeight : 0; document.body.classList.toggle('gr-play', !!h); document.body.style.setProperty('--gr-play', `${h}px`); };
  if (player && window.ResizeObserver) new ResizeObserver(dock).observe(player);
  const open = () => { start(); save(); dock(); render(); };
  addEventListener('hs-tab', (e) => { if (e.detail === 'grocery') open(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && UI.tab() === 'grocery') open(); });
  addEventListener('hs-up', (e) => { if (e.detail) push(); });
  // a note opened on this phone: foods named in it come up as suggestions (the names only, for two days)
  addEventListener('hs-looking', (e) => { if (B.look(s, e.detail.title, e.detail.text)) save(); });
  window.PhoneBox?.on?.('wiped', () => { gen++; clearTimeout(pushT); s = B.fresh(); linked = false; ideas = []; focus = ''; try { localStorage.removeItem(KEY); } catch {} render(); });
  render(); if (UI.tab() === 'grocery') open();
  window.PhoneGrocery = { state: () => s, push }; // (dev checks)
})();
