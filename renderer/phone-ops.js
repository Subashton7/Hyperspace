// OPERATIONS on the phone (the laptop's OPERATIONS page): temperatures, fans, memory, the busiest apps. Read-only (but for RESTART / POWER OFF) and LIVE
// (every 3 s) only while this page is showing (phone-native.js). The switches the phone already has live on CONTROL
// (modes, fan mode, mic / camera, volume, keep awake, power by load): this page shows where they stand and links there
// instead of copying them. DEEP SCAN is one tap away.
(() => {
  const N = window.PhoneNative, UI = window.PhoneUI;
  if (!N || !UI) return;
  const { esc } = N;
  const fmtB = (b) => { if (b == null || !isFinite(b)) return '—'; const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; b = +b; while (Math.abs(b) >= 1024 && i < 4) { b /= 1024; i++; } return `${b.toFixed(b >= 100 || !i ? 0 : 1)} ${u[i]}`; };
  const r0 = (x) => (x == null || !isFinite(x) ? '--' : String(Math.round(x)));
  const lvl = (v, warm, hot) => (v == null ? '' : v >= hot ? 'hot' : v >= warm ? 'warm' : '');
  const bar = (p, cls = '') => `<div class="nt-bar ${cls}"><i style="width:${Math.max(0, Math.min(100, +p || 0))}%"></i></div>`;
  const tile = (t, big, sub, cls = '', p = null) => `<div class="nt-tile ${cls}"><div class="h">${esc(t)}</div><div class="big">${big}</div>${p == null ? '' : bar(p, cls)}<div class="sub nt-wrap">${esc(sub)}</div></div>`;
  const apps = (list, mode) => (list.length ? list.map((a) => `<div class="nt-app"><div class="nt-an"><span>${esc(a.name)}</span><b>${mode === 'cpu' ? `${r0(a.cpu)}%` : fmtB(a.mem)}</b></div>${bar(mode === 'cpu' ? Math.min(100, a.cpu * 2) : a.mem / Math.max(1, list[0].mem) * 100)}<small>${a.n} process${a.n === 1 ? '' : 'es'} · ${mode === 'cpu' ? fmtB(a.mem) : `${r0(a.cpu)}% processor`}</small></div>`).join('') : '<div class="hint">nothing to list yet</div>');
  const up = (s) => { s = s || 0; const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60); return `${d ? `${d}d ` : ''}${h}h ${m}m`; };

  N.page({
    id: 'ops', icon: '◈', label: 'OPERATIONS', group: 'THE LAPTOP', call: 'phoneOps', every: 3000,
    render: (d) => {
      const t = d.temps, f = d.fans, m = d.mem, pct = m.total ? m.used / m.total * 100 : null;
      const fan = Math.max(f.cpu || 0, f.gpu || 0);
      return `${t.alarm ? '<div class="card warn"><div class="h">OVERHEAT PROTECTION IS ACTIVE</div></div>' : ''}
        <div class="nt-tiles">
          ${tile('CPU TEMP', t.cpu != null ? `${t.cpu}°` : '--', d.sensors ? `${r0(d.cpu.pct)}% busy${d.power.cpuW != null ? ` · ${r0(d.power.cpuW)} W` : ''}` : 'needs the hardware helper', lvl(t.cpu, 80, t.cpuLimit || 90), t.cpu != null ? t.cpu / (t.cpuLimit || 100) * 100 : null)}
          ${tile('GPU TEMP', t.gpu != null ? `${t.gpu}°` : '--', d.sensors ? `${r0(d.gpu.pct)}% busy${d.power.gpuW != null ? ` · ${r0(d.power.gpuW)} W` : ''}` : 'needs the hardware helper', lvl(t.gpu, 75, t.gpuLimit || 85), t.gpu != null ? t.gpu / (t.gpuLimit || 90) * 100 : null)}
          ${tile('FANS', f.cpu != null || f.gpu != null ? `${fan ? fan.toLocaleString('en-US') : 'OFF'}` : '--', f.cpu != null || f.gpu != null ? `CPU ${f.cpu ?? '--'} · GPU ${f.gpu ?? '--'} rpm${f.mode ? ` · ${f.mode.toUpperCase()}` : ''}` : 'no fan sensor', lvl(fan, 3600, 5000), fan ? Math.min(100, fan / 6500 * 100) : null)}
          ${tile('MEMORY', pct != null ? `${r0(pct)}%` : '--', m.total ? `${fmtB(m.used)} of ${fmtB(m.total)}` : '', lvl(pct, 75, 88), pct)}
        </div>
        <div class="card"><div class="h">STANDS NOW</div>
          <div class="nt-kv"><span>Mode</span><b>${esc((f.preset || '--').toUpperCase())}</b></div>
          <div class="nt-kv"><span>Fan mode</span><b>${esc((f.mode || '--').toUpperCase())}</b></div>
          ${d.battery ? `<div class="nt-kv"><span>Battery</span><b>${r0(d.battery.pct)}%${d.battery.charging ? ' · charging' : ''}</b></div>` : ''}
          ${d.net ? `<div class="nt-kv"><span>Network</span><b>↓ ${fmtB(d.net.rx)}/s · ↑ ${fmtB(d.net.tx)}/s</b></div>` : ''}
          ${d.uptime != null ? `<div class="nt-kv"><span>Up for</span><b>${up(d.uptime)}</b></div>` : ''}
          <button class="nt-link" data-go="control">CHANGE MODE · FANS · SWITCHES ON CONTROL ›</button></div>
        ${window.PhoneRestart ? PhoneRestart.card() : ''}
        <div class="h nt-h">BUSIEST APPS <em>by processor</em></div>${apps(d.byCpu, 'cpu')}
        <div class="h nt-h">BIGGEST APPS <em>by memory</em></div>${apps(d.byMem, 'mem')}
        <button class="nt-link" data-go="deep">DEEP SCAN: WHY IS IT LOUD OR SLOW ›</button>`;
    },
    click: (e) => {
      const p = e.target.closest('[data-pr]'); if (p) return PhoneRestart.open(p.dataset.pr); // RESTART / POWER OFF (phone-restart.js)
      const b = e.target.closest('[data-go]'); if (!b) return;
      UI.show(b.dataset.go === 'control' ? (UI.mode() === 'laptop' ? 'control' : 'laptop') : b.dataset.go);
    },
  });
})();
