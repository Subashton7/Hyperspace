// MAPS on the phone (the laptop's AUDIO / NETWORK / STARTUP maps), read only. One page with three views. Not live: it asks when
// the page opens, when a view is chosen, and on pull-to-refresh (the network and startup lists are slow to read and are kept
// by the laptop for a short while). What comes over: app names, counts and yes/no only. No IP addresses, no folders, no window
// titles, no command lines.
(() => {
  const N = window.PhoneNative;
  if (!N) return;
  const { esc } = N;
  const VIEWS = [['audio', 'AUDIO'], ['network', 'NETWORK'], ['startup', 'STARTUP']];
  let cur = 'audio', ctl = null;
  const chip = (t, c = '') => `<i class="nt-pill" ${c ? `data-s="${c}"` : ''}>${esc(t)}</i>`;
  const row = (name, right, small) => `<div class="nt-app"><div class="nt-an"><span>${esc(name)}</span><b>${right}</b></div>${small ? `<small>${esc(small)}</small>` : ''}</div>`;
  const body = {
    audio: (d) => d.err ? `<div class="card"><div class="sub nt-wrap">${esc(d.err)}</div></div>`
      : d.rows.length ? d.rows.map((r) => row(r.app, r.open ? chip('PLAYING', '') : chip('IDLE', 'wait'), `${r.device}${r.system ? ' · system sounds' : ''}${r.open ? ` · level ${Math.round(r.peak * 100)}%` : ''}`)).join('') : '<div class="hint">no app is using sound right now</div>',
    network: (d) => d.apps.length ? d.apps.map((a) => row(a.app, `${a.internet} online`, `${a.lan} on the home network · ${a.listening} listening${a.hosts.length ? ` · ${a.hosts.join(', ')}` : ''}`)).join('') : '<div class="hint">nothing is talking to the network</div>',
    startup: (d) => d.items.length ? d.items.map((i) => row(i.name, i.on ? chip('ON') : chip('OFF', 'wait'), `${i.kind === 'task' ? 'scheduled task' : i.kind === 'folder' ? 'startup folder' : 'registry'}${i.who ? ` · ${i.who}` : ''}`)).join('') : '<div class="hint">nothing starts with the laptop</div>',
  };
  ctl = N.page({
    id: 'maps', icon: '▦', label: 'MAPS', group: 'THE LAPTOP', call: 'phoneMaps', args: () => [cur],
    render: (d) => {
      const tabs = `<div class="nt-cards" style="grid-template-columns:repeat(3,1fr);margin-bottom:10px">${VIEWS.map(([k, l]) => `<button class="nt-card${k === cur ? ' lvl-warm' : ''}" style="min-height:48px" data-v="${k}">${l}</button>`).join('')}</div>`;
      if (d.view !== cur) return `${tabs}<div class="hint">reading ${cur}…</div>`;
      return `${tabs}${body[cur](d)}<div class="hint nt-wrap" style="margin-top:10px">Read only. Pull down to read again. The laptop keeps the network list for under a minute and the startup list for a few.</div>`;
    },
    click: (e) => { const b = e.target.closest('[data-v]'); if (!b || b.dataset.v === cur) return; cur = b.dataset.v; ctl.draw(true); ctl.load(); },
  });
})();
