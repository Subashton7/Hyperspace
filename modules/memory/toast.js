// The corner pop-up of the MEMORY module (opened by main.js). No bridge: a button sets the title, which main.js watches for.
const q = new URLSearchParams(location.search), $ = (id) => document.getElementById(id);
$('pct').textContent = `${q.get('pct') || '?'}%`;
$('line').textContent = `${q.get('left') || '?'} left. ` + (Number(q.get('n')) ? `${q.get('mb')} can be cleared.` : 'Close something big first.');
$('open').onclick = () => { document.title = 'open'; };
$('close').onclick = () => { document.title = 'close'; };
