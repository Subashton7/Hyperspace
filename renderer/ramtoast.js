// RAM warning toast (one per screen, opened by src/ramwatch.js). No bridge: a click sets the title to "open",
// which the main process watches for.
const q = new URLSearchParams(location.search);
const pct = Math.max(0, Math.min(100, Number(q.get('pct')) || 0));
document.getElementById('pct').textContent = `${pct}%`;
document.getElementById('arc').setAttribute('stroke-dasharray', `${(pct / 100) * 169.6} 170`);
document.getElementById('line').textContent = `${q.get('used') || '?'} of ${q.get('total') || '?'} GB used · ${q.get('free') || '?'} GB free`;
// the app using the most RAM (all its processes added together), when the main process could tell in time
if (q.get('top')) {
  const top = document.getElementById('top'), b = document.createElement('b');
  b.textContent = `${q.get('top')} ${q.get('topMem') || ''}`.trim();
  top.append('Biggest: ', b);
  top.title = 'The app using the most memory right now (all its windows and helpers added together)';
}
document.body.addEventListener('click', () => { document.title = 'open'; });
// FREE UP RAM: title "free:<time>" tells the main process to run the OPERATIONS cleanup; it answers with hsFreed().
const freeBtn = document.getElementById('free');
freeBtn.addEventListener('click', (e) => { e.stopPropagation(); freeBtn.disabled = true; document.title = `free:${Date.now()}`; });
window.hsFreed = (text, ok) => {
  document.querySelector('.t1').textContent = String(text);
  document.body.classList.add('msg');
  if (/^FREEING/.test(text)) return;
  document.body.classList.toggle('done', !!ok);
  freeBtn.disabled = false;
  freeBtn.textContent = ok ? 'AGAIN' : 'TRY AGAIN';
};
