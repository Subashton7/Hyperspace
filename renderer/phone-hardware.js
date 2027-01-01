// HARDWARE on the phone (the laptop's HARDWARE page, read-only): the battery, then every USB socket with what is plugged in (hubs show
// what hangs off them), then what is built into the laptop. No serial numbers, ids or addresses ever reach the phone. LIVE (every 8 s)
// only while this page shows; the laptop reads its ports about every 4 s at most.
(() => {
  const N = window.PhoneNative;
  if (!N) return;
  const { esc, bytes } = N;
  const fin = (x) => typeof x === 'number' && isFinite(x);
  const bar = (p, cls = '') => `<div class="nt-bar ${cls}"><i style="width:${Math.max(0, Math.min(100, +p || 0))}%"></i></div>`;
  const kv = (k, v) => `<div class="nt-kv"><span>${esc(k)}</span><b>${esc(v)}</b></div>`;
  const head = (t, em = '') => `<div class="h nt-h">${esc(t)}${em ? `<em>${esc(em)}</em>` : ''}</div>`;
  const mins = (m) => (!fin(m) ? '--' : m >= 60 ? `${Math.floor(m / 60)} h ${Math.round(m % 60)} min` : `${Math.round(m)} min`);
  const amp = (ma) => (fin(ma) ? `${(ma / 1000).toFixed(2)} A · ${(ma * 5 / 1000).toFixed(ma >= 1000 ? 1 : 2)} W asked` : '');
  function dev(d) {
    if (!d) return '';
    const meta = [d.maker, [d.gen, d.speed].filter(Boolean).join(' · '), amp(d.maxMa), d.selfPowered ? 'own power' : ''].filter(Boolean).join(' · ');
    const drives = (d.drives || []).map((x) => `${x.letter}${x.label ? ` ${x.label}` : ''}: ${bytes(x.free)} free of ${bytes(x.size)}`);
    const nets = (d.nets || []).map((x) => `${x.name} ${x.up ? 'connected' : 'not connected'}${x.mbps ? ` · ${x.mbps} Mbps` : ''}`);
    const hub = d.hub ? `<div class="hw-dm">${d.hub.busPowered === false ? 'hub has its own power' : 'hub powered by the laptop'}${fin(d.hub.usedMa) ? ` · ${d.hub.usedMa} mA asked` : ''}</div>${d.hub.ports.map((p) => `<div class="hw-dm">PORT ${esc(p.port)}</div>${p.device ? dev(p.device) : '<div class="hw-empty">empty</div>'}`).join('')}` : '';
    return `<div class="hw-dev"><div class="hw-dn">${d.isHub ? '⑂ ' : ''}${esc(d.name)}</div>${meta ? `<div class="hw-dm">${esc(meta)}</div>` : ''}${[...drives, ...nets].map((t) => `<div class="hw-dm">${esc(t)}</div>`).join('')}${hub}</div>`;
  }
  function battery(b) {
    const lvl = !fin(b.pct) ? '' : b.pct <= 15 ? 'hot' : b.pct <= 30 ? 'warm' : '';
    const flow = b.charging ? 'into the battery' : fin(b.watts) && b.watts > 0 ? 'out of the battery' : 'resting';
    return `<div class="card hw-bat"><div class="h">BATTERY${b.critical ? ' · CRITICAL' : ''}</div><div class="big">${fin(b.pct) ? `${Math.round(b.pct)}%` : '--'}</div>${bar(b.pct, lvl)}
      ${kv('Power', b.plugged ? `charger in${b.charging ? ' · charging' : ''}` : 'on battery')}${b.charging ? kv('Full in', mins(b.minutesToFull)) : b.plugged ? '' : kv('Time left', mins(b.minutesLeft))}
      ${fin(b.watts) ? kv('Flow', `${b.watts} W ${flow}`) : ''}${fin(b.volts) ? kv('Volts · amps', `${b.volts} V${fin(b.amps) ? ` · ${b.amps > 0 ? '+' : ''}${b.amps} A` : ''}`) : ''}
      ${fin(b.fullWh) ? kv('Holds', `${b.remainWh} of ${b.fullWh} Wh${fin(b.designWh) ? ` (${b.designWh} Wh when new)` : ''}`) : ''}${fin(b.health) ? kv('Health', `${Math.round(b.health)}%`) : ''}${fin(b.cycles) ? kv('Charge cycles', String(b.cycles)) : ''}
      ${b.maker || b.chemistry ? kv('Made by', [b.maker, b.chemistry].filter(Boolean).join(' · ')) : ''}</div>`;
  }
  N.page({
    id: 'hardware', icon: '⌁', label: 'HARDWARE', group: 'THE LAPTOP', call: 'phoneHardware', every: 8000,
    render: (d) => {
      const bats = d.batteries.length ? d.batteries.map(battery).join('') : '<div class="card"><div class="h">BATTERY</div><div class="sub nt-wrap">No battery found.</div></div>';
      if (!d.usb) return `${bats}<div class="card warn"><div class="h">USB PORTS</div><div class="sub nt-wrap">${esc(d.error || 'The laptop could not read its USB ports.')} It needs the hardware helper.</div></div>`;
      const socks = d.sockets.map((s) => {
        const pct = s.supplyMa ? Math.min(100, Math.round(s.usedMa / s.supplyMa * 100)) : 0;
        return `<div class="hw-sock"><div class="hw-sh"><span>${esc(s.label)} <small>${esc(s.kind)}</small></span><span>${((s.usedMa || 0) / 1000).toFixed(2)} / ${((s.supplyMa || 0) / 1000).toFixed(1)} A</span></div>${bar(pct, pct > 90 ? 'hot' : pct > 70 ? 'warm' : '')}${s.device ? dev(s.device) : '<div class="hw-empty">empty</div>'}</div>`;
      }).join('');
      const old = d.staleAt ? `<div class="mk-note">The USB read is slow or failed: these ports are from ${esc(N.clock(d.staleAt))}.</div>` : '';
      return `${bats}${old}${head('USB SOCKETS', `${d.devices} device${d.devices === 1 ? '' : 's'} · ${((d.totalMa || 0) / 1000).toFixed(2)} A asked`)}${socks || '<div class="hint">no sockets found</div>'}
        ${d.builtin.length ? `${head('BUILT INTO THE LAPTOP')}<div class="hw-sock">${d.builtin.map(dev).join('')}</div>` : ''}
        <div class="hint">USB power is what each device asks for at 5 V, not a measurement. Read only; renaming sockets is on the laptop.</div>`;
    },
  });
})();
