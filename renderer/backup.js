// BACKUP HEALTH: small card on SETTINGS > GENERAL. NOTES copies per mirror (the calendar and to-do lists travel inside
// them), SSD reachable, CRATE backup record, C: free space. RESTORE puts an older calendar or to-do list back.
(() => {
  if (hs.remote) return;
  const DAY = 864e5;
  const ago = (t) => { if (!t) return 'never'; const d = Math.floor((Date.now() - t) / DAY); return d < 1 ? 'today' : d === 1 ? '1 day ago' : `${d} days ago`; };
  let card = null, busy = false;
  async function draw() {
    if (!card) return;
    let st = null, drives = [];
    try { st = await call('notesState'); } catch {}
    try { drives = await call('notesDrives'); } catch {}
    const mirrors = st?.mirrors || [];
    const last = Math.max(0, ...mirrors.map((m) => m.at || 0));
    const days = last ? (Date.now() - last) / DAY : Infinity;
    const anyHere = mirrors.some((m) => m.here);
    const light = !mirrors.length || days >= 7 ? 'red' : (days >= 2 || !anyHere || mirrors.some((m) => m.ok === false)) ? 'amber' : 'green';
    const col = { green: '#00ff6e', amber: '#ffc400', red: '#ff3b5c' }[light];
    const c = (HS.data.perf?.drives || []).find((d) => /^c/i.test(d.mount || ''));
    const free = c ? `${((c.size - c.used) / 1073741824).toFixed(0)} GB free of ${(c.size / 1073741824).toFixed(0)} GB` : '—';
    let crate = null; try { crate = JSON.parse(localStorage.getItem('hs-crate-last-backup') || 'null'); } catch {}
    const warn = !mirrors.length ? 'No backup copy of your notes is set up yet. Add one in NOTES.' : days >= 7 ? (last ? `Your notes were last copied ${Math.floor(days)} days ago.` : 'Your notes have never been copied to a backup.') : '';
    const lists = !st?.open ? 'waits until NOTES is open' : !mirrors.length ? 'no copy yet' : last ? 'in every NOTES copy' : 'in the next copy';
    card.innerHTML = `<div class="panel-head"><span class="glyph" style="color:${col};text-shadow:0 0 8px ${col}">●</span> BACKUP HEALTH</div><div class="set-body">
      <div class="core-rows">
        ${mirrors.map((m) => `<div><span>NOTES copy · ${esc(m.dir)}</span><b style="color:${m.here ? '' : '#ffc400'}">${m.here ? (m.ok === false ? 'FAILED' : ago(m.at)) : 'NOT PLUGGED IN'}</b></div>`).join('') || '<div><span>NOTES copies</span><b>none set up</b></div>'}
        <div><span>Calendar and to-do lists</span><b>${lists}</b></div>
        <div><span>SSD / drive mirror</span><b>${anyHere ? 'reachable' : (drives.length ? 'not reachable' : 'no extra drive found')}</b></div>
        <div><span>CRATE backup</span><b>${crate?.at ? ago(crate.at) : 'no record'}</b></div>
        <div><span>C: drive</span><b>${esc(free)}</b></div>
      </div>
      ${warn ? `<div style="color:${col};padding:8px 0">${esc(warn)}</div>` : ''}
      ${crate?.at ? '' : '<div class="dim tiny" style="padding:4px 0">CRATE: no backup recorded yet. In CRATE, back up your rekordbox library to the SSD, then it shows here.</div>'}
      <div class="core-actions" style="padding:8px 0 0"><button class="act" id="bk-now"${busy ? ' disabled' : ''}>${busy ? 'COPYING…' : 'COPY NOW'}</button><button class="act" id="bk-lists">RESTORE CALENDAR OR TO-DOS</button></div>
    </div>`;
    $('#bk-now').addEventListener('click', async () => {
      busy = true; draw();
      try { await call('notesSyncNow'); toast('NOTES, CALENDAR AND TO-DOS COPIED'); } catch (e) { toast(e.message || 'copy failed', true); }
      busy = false; draw();
    });
    $('#bk-lists').addEventListener('click', () => restoreBox());
  }

  // ---------- an older calendar or to-do list ----------
  const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
  const inside = (c) => (c.kind === 'calendar' ? n(c.count.events, 'event', 'events')
    : [n(c.count.open, 'to-do', 'to-dos'), c.count.done ? `${c.count.done} done` : '', c.count.daily ? `${c.count.daily} daily` : ''].filter(Boolean).join(', '));
  const when = (t) => new Date(t).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const why = (c) => (c.current ? 'what you have now' : c.slot.startsWith('undo') ? 'before a restore' : c.slot.startsWith('big') ? 'before a big clear-out' : !c.mine ? `from ${c.host || 'another laptop'}` : '');
  const shut = () => { $('#bk-modal')?.remove(); removeEventListener('keydown', onEsc, true); };
  const onEsc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); shut(); } };
  async function restoreBox() {
    let r; try { r = await call('listsCopies'); } catch (e) { return toast(e.message || 'could not look at the copies', true); }
    shut();
    const group = (kind, name) => {
      const list = r.copies.filter((c) => c.kind === kind);
      return `<label>${name}</label>${list.length ? `<div class="nt-mir bk-list">${list.map((c) => `<div><span>${esc(when(c.at))}</span><span class="dim">${esc(inside(c))}</span><em>${esc(why(c))}</em>${c.current ? '' : `<button class="act" data-back="${esc(c.name)}">RESTORE</button>`}</div>`).join('')}</div>` : '<p class="dim">No copies yet.</p>'}`;
    };
    const m = document.createElement('div');
    m.className = 'nt-modal'; m.id = 'bk-modal';
    m.innerHTML = `<div class="nt-mbox panel" role="dialog" aria-label="Restore calendar or to-do lists"><button class="nt-x" id="bk-x" aria-label="Close">✕</button><h3>Restore calendar or to-do lists</h3>
      ${r.open ? `<p class="dim">One copy per day for the past week and one per month for the past year. Restoring swaps the whole list. What you have now is kept, so you can switch back.</p>${group('calendar', 'Calendar')}${group('todo', 'To-do lists')}`
        : '<p class="dim">The copies are locked with your notes. Open NOTES first, then come back here.</p>'}</div>`;
    document.body.appendChild(m);
    addEventListener('keydown', onEsc, true);
    m.addEventListener('click', async (e) => {
      if (e.target === m || e.target.id === 'bk-x') return shut();
      const b = e.target.closest('[data-back]'); if (!b) return;
      if (!b.classList.contains('sure')) { // a second press within 4 s does it
        m.querySelectorAll('.sure').forEach((x) => { x.classList.remove('sure'); x.textContent = 'RESTORE'; });
        b.classList.add('sure'); b.textContent = 'SWAP IT NOW?';
        setTimeout(() => { if (b.isConnected && !b.disabled) { b.classList.remove('sure'); b.textContent = 'RESTORE'; } }, 4000);
        return;
      }
      b.disabled = true;
      try {
        const d = await call('listsRestore', b.dataset.back);
        toast(d.kind === 'calendar' ? 'CALENDAR RESTORED' : 'TO-DO LISTS RESTORED');
        if ($('#bk-modal')) restoreBox();
      } catch (er) { toast(er.message || 'could not restore', true); b.disabled = false; }
    });
  }
  function mount() {
    const host = $('#set-general'); if (!host) return;
    if (!card || !host.contains(card)) { card = document.createElement('div'); card.className = 'panel set-card backup-card'; host.appendChild(card); }
    draw();
  }
  HS.onView((v) => { if (v === 'settings') setTimeout(mount, 250); });
  hs.on('notes-state', () => { if (card && HS.view === 'settings') draw(); });
})();
