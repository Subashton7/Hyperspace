// The countdown window before a restart or power off (src/power-window.js). No bridge: STOP sets the title, which the main process watches.
const $ = (id) => document.getElementById(id), stop = $('stop'), AROUND = 308;
let ended = false, n = 0;
const press = () => { document.title = `${ended ? 'close' : 'stop'}:${++n}`; };
stop.addEventListener('click', press);
addEventListener('keydown', (e) => { if (e.key === 'Escape') press(); });
window.hsPower = (s) => {
  const off = s.k === 'off';
  ended = !s.st;
  document.body.className = s.st === 'now' ? 'now' : ended ? 'end' : '';
  if (s.st === 'count') {
    $('what').textContent = off ? 'POWER OFF THIS LAPTOP' : 'RESTART THIS LAPTOP';
    $('sec').textContent = String(s.left);
    $('arc').setAttribute('stroke-dasharray', `${Math.max(0, (s.left - 1) / 15) * AROUND} ${AROUND}`);
    $('who').textContent = `Asked from your ${s.by}${s.name && s.name !== s.by ? ` (${s.name})` : ''}.`;
    $('note').textContent = 'Save your work, or stop it here.';
    stop.innerHTML = s.esc ? 'STOP<small>OR ESC</small>' : 'STOP';
  } else if (s.st === 'now') {
    $('what').textContent = off ? 'POWERING OFF' : 'RESTARTING';
    $('sec').textContent = '0'; $('arc').setAttribute('stroke-dasharray', `0 ${AROUND}`);
    $('who').textContent = 'Saving, then Windows closes everything.';
    $('note').textContent = 'A program with unsaved work can hold it back.';
  } else {
    $('what').textContent = 'THE LAPTOP STAYS ON';
    $('who').textContent = s.m || ''; $('note').textContent = '';
    stop.textContent = 'OK';
  }
};
