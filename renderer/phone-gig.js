// GIG DESK on the phone: the laptop's GIG RADAR manager, read only. TODAY (what to do, most urgent first) and PIPELINE (found,
// contacted, replied, negotiating, booked, played, paid, passed). The old GIG RADAR page (shows, contacts, projects, library)
// stays where it was. Nothing is sent or changed from here: drafts, emails and notes stay on the laptop.
(() => {
  const N = window.PhoneNative;
  if (!N) return;
  const { esc } = N;
  const LABEL = { found: 'FOUND', contacted: 'CONTACTED', replied: 'REPLIED', negotiating: 'NEGOTIATING', booked: 'BOOKED', played: 'PLAYED', paid: 'PAID', passed: 'PASSED' };
  let cur = 'today', ctl = null;
  const money = (n) => (n == null ? '' : `$${Math.round(n).toLocaleString('en-US')}`);
  const day = (s) => { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(s || ''); return m ? new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString([], { month: 'short', day: 'numeric' }) : ''; };
  const today = (d) => (d.today.length
    ? d.today.map((a) => `<div class="nt-app"><div class="nt-an"><span style="white-space:normal">${esc(a.title)}</span>${a.quiet ? '' : '<i class="nt-pill" data-s="busy">DUE</i>'}</div><small>${esc(a.why)}</small></div>`).join('')
    : '<div class="card"><div class="h">NOTHING TO DO TODAY</div><div class="sub nt-wrap">Nothing is waiting on you. New ideas show up on the laptop each morning.</div></div>');
  const pipe = (d) => d.order.map((k) => {
    const l = d.stages[k] || []; if (!l.length) return '';
    return `<div class="h nt-h">${LABEL[k] || esc(k)} <em>${l.length}</em></div>${l.map((x) => `<div class="nt-app"><div class="nt-an"><span>${esc(x.name)}</span><b>${x.owed ? `${money(x.owed)} owed` : x.fee != null ? money(x.fee) : ''}</b></div><small>${[day(x.date), x.venue, k === 'contacted' || k === 'found' ? `${esc(+x.days || 0)} day${x.days === 1 ? '' : 's'} quiet` : ''].filter(Boolean).map(esc).join(' · ')}</small></div>`).join('')}`;
  }).join('') || '<div class="hint">the pipeline is empty</div>';
  ctl = N.page({
    id: 'gigdesk', icon: '♫', label: 'GIG DESK', group: 'WORK', call: 'phoneGig',
    render: (d) => {
      const sw = `<div class="nt-cards" style="grid-template-columns:1fr 1fr;margin-bottom:10px">${[['today', `TODAY${d.due ? ` (${esc(d.due)})` : ''}`], ['pipeline', 'PIPELINE']].map(([k, l]) => `<button class="nt-card${k === cur ? ' lvl-warm' : ''}" style="min-height:48px" data-v="${k}">${l}</button>`).join('')}</div>`;
      return `${sw}${cur === 'today' ? today(d) : pipe(d)}<div class="hint nt-wrap" style="margin-top:10px">Read only. Writing the messages and moving people along happens on the laptop.</div>`;
    },
    click: (e) => { const b = e.target.closest('[data-v]'); if (!b || b.dataset.v === cur) return; cur = b.dataset.v; ctl.draw(true); },
  });
})();
