// WATCH on the phone (the laptop's WATCH tab, view only): is the linked DIY watch found, its battery, Wi-Fi signal, software and when the
// laptop last heard from it. One safe button, RING MY WATCH, goes through the laptop's own find call (two taps; the laptop refuses it
// unless the watch has just shown it is on the Wi-Fi). Linking, forgetting, messages and the live screen stay on the laptop.
// The watch's link key, address and link code never reach the phone. LIVE (every 5 s) only while this page shows.
(() => {
  const N = window.PhoneNative, UI = window.PhoneUI;
  if (!N || !UI) return;
  const { esc, clock, ago } = N;
  let arm = 0, busy = false, msg = '';
  const bar = (p, cls = '') => `<div class="nt-bar ${cls}"><i style="width:${Math.max(0, Math.min(100, +p || 0))}%"></i></div>`;
  const kv = (k, v) => `<div class="nt-kv"><span>${esc(k)}</span><b>${esc(v)}</b></div>`;
  const uptime = (s) => { if (s == null) return '--'; const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return h ? `${h} h ${m} min` : `${m} min`; };
  const redraw = () => N.get('watch')?.draw(true);

  function watchCard(w, x, many) {
    const at = w.ageMs != null ? x.at - w.ageMs : null, fresh = w.ageMs != null && w.ageMs < 15000;
    const bat = w.battery, usb = bat != null && bat < 0, lvl = bat == null || usb ? '' : bat <= 15 ? 'hot' : bat <= 30 ? 'warm' : '';
    const state = w.found ? 'FOUND' : 'NOT FOUND';
    return `<div class="card"><div class="h"><span class="wt-dot ${x.stale ? '' : w.found ? 'ok' : 'wait'}"></span>${esc(w.name)}${many ? '' : ''}</div>
      <div class="wt-big">${esc(state)}</div><div class="sub nt-wrap">${w.found ? 'The laptop can reach it right now.' : 'The laptop has not heard from it lately. Is it asleep, charging elsewhere or away from the Wi-Fi?'}</div>
      ${bat != null ? `<div class="nt-kv"><span>Battery</span><b>${usb ? 'ON USB POWER' : `${Math.round(bat)}%${w.charging ? ' · CHARGING' : ''}`}</b></div>${usb ? '' : bar(bat, lvl)}` : kv('Battery', '--')}
      ${kv('Wi-Fi signal', w.signal ? `${'▂▄▆█'.slice(0, w.bars)} ${w.signal}` : '--')}${kv('Software', w.fw || '--')}${kv('Last heard', at == null ? 'never' : fresh && !x.stale ? 'just now' : `${clock(at)} (${ago(at)})`)}${w.uptime != null ? kv('Switched on for', uptime(w.uptime)) : ''}
      ${w.found && !x.stale && x.up ? `<button class="wt-ring ${arm ? 'sure' : ''}" data-ring="1" ${busy ? 'disabled' : ''}>${busy ? 'RINGING…' : arm ? 'TAP AGAIN TO RING IT' : '♪ RING MY WATCH'}</button>` : ''}
      ${msg ? `<div class="mk-note">${esc(msg)}</div>` : ''}</div>`;
  }
  N.page({
    id: 'watch', icon: '◔', label: 'WATCH', group: 'THE LAPTOP', call: 'phoneWatch', every: 5000,
    render: (d, x) => {
      if (d.off) return '<div class="card"><div class="h">WATCH LINK IS OFF</div><div class="sub nt-wrap">The laptop\'s watch link is switched off in this run.</div></div>';
      if (!d.linked.length) return `<div class="card"><div class="h">NO WATCH LINKED</div><div class="sub nt-wrap">${d.others ? `The laptop hears ${d.others} watch${d.others === 1 ? '' : 'es'} nearby that ${d.others === 1 ? 'is' : 'are'} not linked. ` : ''}Link the watch once on the laptop (WATCH tab, on your home Wi-Fi). Then its battery and last seen show here.</div></div>`;
      return d.linked.map((w) => watchCard(w, x, d.linked.length > 1)).join('') + `<div class="hint">View only. ${d.trusted ? '' : 'The laptop is not on a trusted Wi-Fi right now, so it will not talk to the watch. '}Linking, messages and the live screen are on the laptop.</div>`;
    },
    click: async (e) => {
      if (!e.target.closest('[data-ring]') || busy) return;
      if (!arm) { arm = Date.now(); msg = ''; redraw(); setTimeout(() => { if (arm && !busy) { arm = 0; redraw(); } }, 4000); return; }
      arm = 0; busy = true; msg = ''; redraw();
      try { await hs.call('phoneWatchFind'); msg = 'Asked the watch to ring.'; } catch (er) { msg = er.net ? 'The laptop is away.' : er.message; }
      busy = false; redraw();
    },
  });
})();
