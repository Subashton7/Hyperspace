// DEEP SCAN on the phone (OPERATIONS > DEEP SCAN on the laptop): the verdict ("why is it loud / slow"), then CPU, GPU, MEMORY,
// DRIVES and COOLING cards; tap one for the detail (top apps, memory categories, every processor thread, video memory per app).
// Read-only. LIVE (a new reading every 2 s) only while this page is showing and the phone's screen is on this app; the frame
// (phone-native.js) stops asking the moment the tab changes or the page is hidden. With the laptop away it shows the last
// reading with its time. The worked-out parts are in phone-deep-calc.js (checked in node).
(() => {
  const N = window.PhoneNative, C = window.PhoneDeepCalc;
  if (!N || !C) return;
  const { esc, bytes } = N;
  const num = (x, d = 0) => (x == null || !isFinite(x) ? '--' : Number(x).toFixed(d));
  const kv = (k, v, cls = '') => `<div class="nt-kv ${cls}"><span>${esc(k)}</span><b>${esc(v)}</b></div>`;
  const bar = (p, cls = '') => `<div class="nt-bar ${cls}"><i style="width:${Math.max(0, Math.min(100, +p || 0))}%"></i></div>`;
  const back = (t) => `<div class="nt-top"><button class="nt-back" data-nt="back">‹ BACK</button><span>${esc(t)}</span></div>`;
  const head = (t, em = '') => `<div class="h nt-h">${esc(t)}${em ? `<em>${esc(em)}</em>` : ''}</div>`;
  const list = (rows, empty) => (rows.length ? rows.join('') : `<div class="hint">${esc(empty)}</div>`);
  const appRow = (name, a, b, p) => `<div class="nt-app"><div class="nt-an"><span>${esc(name)}</span><b>${esc(a)}</b></div>${p != null ? bar(p) : ''}${b ? `<small>${esc(b)}</small>` : ''}</div>`;
  const ENG = { '3d': '3D', videodecode: 'VIDEO DECODE', videoencode: 'VIDEO ENCODE', copy: 'COPY', compute: 'COMPUTE', videoprocessing: 'VIDEO PROCESSING', other: 'OTHER' };

  function home(d, x) {
    const v = C.verdict(d), cards = C.cards(d);
    const causes = v.causes.slice(0, 3).map((c) => `<li><b>${esc(c.t)}${c.likely ? ' <i class="nt-likely">likely</i>' : ''}</b><span>${esc(c.why)}</span><div class="nt-ev">${c.ev.filter(Boolean).map((e) => `<i>${esc(e)}</i>`).join('')}</div></li>`).join('');
    return `<div class="card nt-verdict" data-s="${v.k}"><div class="h">DIAGNOSIS <em class="nt-pill" data-s="${v.k}">${esc(v.w)}</em></div>
      <div class="nt-say">${esc(v.say)}</div>${causes ? `<ul class="nt-causes">${causes}</ul>` : ''}</div>
      <div class="nt-cards">${cards.map((c) => `<button class="nt-card lvl-${c.lvl}" data-open="${c.id}"><div class="h">${esc(c.title)}</div><div class="big">${esc(c.big)}</div>${bar(c.pct, c.lvl)}<div class="sub nt-sub2">${esc(c.sub)}</div></button>`).join('')}</div>
      <div class="hint">Tap a card for the detail. ${x.live ? 'Updates every 2 seconds while this page is open.' : ''}</div>`;
  }
  function cpu(d) {
    const p = d.cpu, c = d.cool, apps = d.appsCpu || [];
    const th = p.cores || [];
    return `${back('CPU')}<div class="card"><div class="big">${num(p.pct)}%</div>${bar(p.pct)}
      ${kv('Temperature', c.cpuTemp != null ? `${c.cpuTemp}°C` : 'needs the hardware helper')}${kv('Power', c.cpuW != null ? `${num(c.cpuW)} W` : '--')}
      ${kv('Clock', p.clock ? `${(p.clock / 1000).toFixed(2)} GHz` : p.freq ? `${(p.freq / 1000).toFixed(2)} GHz` : '--')}${kv('Of its top speed', p.perfPct != null ? `${Math.round(p.perfPct)}%${p.perfPct > 105 ? ' (turbo)' : ''}` : '--')}
      ${kv('Waiting for a core', p.queue != null ? `${num(p.queue)} threads` : '--', p.queue > th.length * 2 && th.length ? 'bad' : '')}${kv('Processes · threads', `${C.fmtN(p.procs)} · ${C.fmtN(p.threads)}`)}</div>
      ${head('EVERY PROCESSOR THREAD', `${th.length}`)}<div class="nt-th">${th.map((v, i) => `<div class="nt-t${v >= 80 ? ' hot' : v >= 50 ? ' warm' : ''}" title="thread ${i}"><i style="height:${Math.max(3, v)}%"></i><b>${v}</b></div>`).join('') || '<div class="hint">no per-thread numbers yet</div>'}</div>
      ${head('TOP APPS BY PROCESSOR', 'share of the whole chip')}${list(apps.map((a) => appRow(a.name, `${num(a.cpu, 1)}%`, `${a.n} process${a.n === 1 ? '' : 'es'} · ${C.fmtB(a.mem)}`, Math.min(100, (a.cpu || 0) * 2))), 'nothing using the processor')}`;
  }
  const WHERE = { card: 'on the card', igpu: 'on built-in graphics', other: 'other chip' };
  function gpuAppRow(a, max) {
    const busy = Object.entries(a.eng).sort((x, y) => y[1] - x[1]).slice(0, 2).map(([k, v]) => `${ENG[k] || k} ${Math.round(v)}%`).join(', ') || 'idle';
    const sub = `${a.kinds.map((k) => WHERE[k]).join(' + ')} · ${busy}${a.shared ? ` · ${C.fmtB(a.shared)} shared` : ''}`;
    return appRow(a.name, a.ded + a.shared > 0 ? C.fmtB(a.ded) : '', sub, a.ded / max * 100);
  }
  function gpu(d) {
    const g = d.gpu, c = d.cool, ads = C.adapters(d), apps = C.gpuApps(d);
    const eng = (a) => Object.entries(a.eng || {}).sort((x, y) => y[1] - x[1]).slice(0, 6).map(([k, v]) => `<div class="nt-eng"><span>${esc(ENG[k] || k.toUpperCase())}</span>${bar(v)}<b>${Math.round(v)}%</b></div>`).join('');
    return `${back('GPU')}<div class="card"><div class="big">${num(g.util)}%</div>${bar(g.util)}
      ${kv('Temperature', c.gpuTemp != null ? `${c.gpuTemp}°C` : '--')}${kv('Power', c.gpuW != null ? `${num(c.gpuW)} W${g.limit ? ` of ${num(g.limit)} W` : ''}` : '--')}
      ${kv('Clock', g.clock ? `${Math.round(g.clock)} MHz` : '--')}${kv('Fan', c.gpuFan != null ? `${C.fmtN(c.gpuFan)} rpm` : '--')}
      ${g.throttle && g.throttle.length ? kv('Throttling', g.throttle.join(', '), 'bad') : ''}</div>
      ${ads.map((a) => `<div class="card">${head(a.label, a.kind === 'card' ? 'own memory' : 'borrows RAM')}${kv('Video memory', `${C.fmtB(a.ded)} own · ${C.fmtB(a.shared)} shared`)}${eng(a) || '<div class="hint">idle</div>'}</div>`).join('')}
      ${head('VIDEO MEMORY AND ENGINES PER APP')}${list(apps.slice(0, 10).map((a) => gpuAppRow(a, Math.max(1, ...apps.map((x) => x.ded)))), 'no app is drawing right now')}`;
  }
  function mem(d) {
    const r = C.ramSplit(d), m = d.mem;
    if (!r) return `${back('MEMORY')}<div class="hint">no memory reading yet</div>`;
    const seg = [['APPS', r.top.reduce((a, t) => a + t.size, 0) + r.rest, 'a'], ['COMPRESSED', r.compressed, 'c'], ['WINDOWS', r.kernel, 'k'], ['MODIFIED', r.modified, 'm'], ['STANDBY CACHE', r.standby, 's'], ['FREE', r.free, 'f']];
    const sum = seg.reduce((a, s) => a + s[1], 0) || 1;
    return `${back('MEMORY')}<div class="card"><div class="big">${num(r.pct)}%</div><div class="sub nt-wrap">${C.fmtB(r.inUse)} in use of ${C.fmtB(r.total)} · ${C.fmtB(r.avail)} available</div>
      <div class="nt-stack">${seg.map((s) => `<i class="sg-${s[2]}" style="flex:${Math.max(0.5, s[1] / sum * 100)}" title="${esc(s[0])}"></i>`).join('')}</div>
      ${seg.map((s) => `<div class="nt-kv"><span><i class="nt-dot sg-${s[2]}"></i>${esc(s[0])}</span><b>${C.fmtB(s[1])}</b></div>`).join('')}
      <div class="hint">Standby cache is kept for speed and is given up the moment something needs it: it is not "used".</div></div>
      <div class="card">${head('PRESSURE')}${kv('Fetched from the drive', m.hardFaults != null ? `${C.fmtN(m.hardFaults)} / s` : '--', m.hardFaults > 400 ? 'bad' : '')}${kv('Pages in / out', `${C.fmtN(m.pagesIn)} / ${C.fmtN(m.pagesOut)} per s`)}${kv('Committed', m.committed ? `${C.fmtB(m.committed)} of ${C.fmtB(m.commitLimit)}` : '--')}${m.pagefile && m.pagefile[0] ? kv('Page file used', `${num(m.pagefile[0].pct)}% (peak ${num(m.pagefile[0].peak)}%)`) : ''}</div>
      ${head('TOP APPS BY MEMORY')}${list((d.apps || []).slice(0, 10).map((a) => appRow(a.name, C.fmtB(a.mem), `${a.n} process${a.n === 1 ? '' : 'es'}${a.cpu ? ` · ${num(a.cpu, 1)}% processor` : ''}`, a.mem / Math.max(1, (d.apps[0] || {}).mem) * 100)), 'no app list yet')}`;
  }
  function drives(d) {
    const dr = d.drives || [];
    return `${back('DRIVES')}${list(dr.map((x) => `<div class="card">${head(String(x.name).toUpperCase(), `${num(x.busy)}% busy`)}${bar(x.busy, x.busy > 80 ? 'hot' : x.busy > 50 ? 'warm' : '')}${kv('Reading', C.fmtRate(x.read))}${kv('Writing', C.fmtRate(x.write))}${kv('Response time', x.lat != null ? `${num(x.lat * 1000, 1)} ms` : '--')}${kv('Waiting requests', num(x.queue, 1))}</div>`), 'no drive readings yet')}
      ${(d.space || []).length ? `${head('SPACE')}<div class="card">${d.space.map((s) => `<div class="nt-sp"><div class="nt-an"><span>${esc(s.mount)}</span><b>${C.fmtB(s.size - s.used)} free of ${C.fmtB(s.size)}</b></div>${bar(s.used / s.size * 100, s.used / s.size > 0.92 ? 'hot' : s.used / s.size > 0.8 ? 'warm' : '')}</div>`).join('')}</div>` : ''}
      ${head('WHO IS USING THE DRIVES')}${list((d.io || []).map((a) => appRow(a.name, C.fmtRate(a.io), '', null)), 'nothing is reading or writing much')}`;
  }
  function cool(d) {
    const c = d.cool, v = C.verdict(d);
    return `${back('COOLING')}<div class="card">${head('FANS', c.mode ? c.mode.toUpperCase() : '')}<div class="big">${c.cpuFan != null || c.gpuFan != null ? `${C.fmtN(Math.max(c.cpuFan || 0, c.gpuFan || 0))} <small>rpm</small>` : '--'}</div>
      <div class="sub nt-wrap">${v.band ? `Fan speed ${v.band.toLowerCase()}. ` : ''}This is measured fan speed, not loudness.</div>
      ${kv('CPU fan', c.cpuFan != null ? `${C.fmtN(c.cpuFan)} rpm` : '--')}${kv('GPU fan', c.gpuFan != null ? `${C.fmtN(c.gpuFan)} rpm` : '--')}</div>
      <div class="card">${head('TEMPERATURES')}${kv('CPU', c.cpuTemp != null ? `${c.cpuTemp}°C` : '--', c.cpuTemp >= 90 ? 'bad' : '')}${bar(c.cpuTemp != null ? c.cpuTemp / (c.cpuLimit || 100) * 100 : 0, c.cpuTemp >= 90 ? 'hot' : c.cpuTemp >= 80 ? 'warm' : '')}
        ${kv('GPU', c.gpuTemp != null ? `${c.gpuTemp}°C` : '--', c.gpuTemp >= 85 ? 'bad' : '')}${bar(c.gpuTemp != null ? c.gpuTemp / (c.gpuLimit || 90) * 100 : 0, c.gpuTemp >= 85 ? 'hot' : c.gpuTemp >= 75 ? 'warm' : '')}
        ${c.alarm ? kv('Overheat protection', 'ACTIVE', 'bad') : ''}</div>
      <div class="card">${head('HEAT BEING MADE')}${kv('Processor', c.cpuW != null ? `${num(c.cpuW)} W` : '--')}${kv('Graphics card', c.gpuW != null ? `${num(c.gpuW)} W` : '--')}
        <div class="hint">Nearly all of that power turns into heat the fans must remove.</div></div>
      ${v.causes.length ? `${head('WHY')}<ul class="nt-causes">${v.causes.slice(0, 3).map((x) => `<li><b>${esc(x.t)}</b><span>${esc(x.why)}</span></li>`).join('')}</ul>` : ''}`;
  }
  const VIEWS = { cpu, gpu, mem, drives, cool };
  N.page({
    id: 'deep', icon: '⌖', label: 'DEEP SCAN', group: 'THE LAPTOP', call: 'phoneDeep', every: 2000,
    render: (d, x) => (VIEWS[x.view] ? VIEWS[x.view](d) : home(d, x)),
  });
})();
