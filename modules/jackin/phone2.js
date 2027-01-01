// JACK IN, second pack: the phone side of DRAW IT, FIREWALL and REFLEX. Same rules as phone.js: touch only, plain
// http, text set with textContent. It sends nothing new: 'tap' and the paint-pad message 'p' the room already takes.
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  let api = null, W = null, turnKey = '', down = false, last = null, lastSend = 0, HINT = '', walled = false;

  // ---------- DRAW IT: the artist's square pad ----------
  const pad = $('drawpad'), pc = pad.getContext('2d');
  const size = () => { const b = $('drawbox').getBoundingClientRect(); const s = Math.floor(Math.min(b.width, b.height)); if (s < 20) return; const d = Math.min(2, window.devicePixelRatio || 1); if (pad.width !== Math.round(s * d)) { pad.style.width = pad.style.height = s + 'px'; pad.width = pad.height = Math.round(s * d); } };
  const pos = (e) => { const r = pad.getBoundingClientRect(); return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))]; };
  function line(a, b) {
    pc.lineCap = 'round'; pc.lineWidth = Math.max(4, pad.width / 55); pc.strokeStyle = `hsl(${W.hue} 95% 62%)`;
    pc.beginPath(); pc.moveTo(a[0] * pad.width, a[1] * pad.height); pc.lineTo(b[0] * pad.width + 0.1, b[1] * pad.height); pc.stroke();
  }
  pad.addEventListener('pointerdown', (e) => { e.preventDefault(); try { pad.setPointerCapture(e.pointerId); } catch (x) {} down = true; const [x, y] = pos(e); last = [x, y]; line(last, last); api.send({ t: 'p', x, y, s: 1 }); });
  pad.addEventListener('pointermove', (e) => {
    if (!down) return; e.preventDefault(); const p = pos(e); line(last, p); last = p;
    const n = performance.now(); if (n - lastSend < 33) return; lastSend = n; api.send({ t: 'p', x: p[0], y: p[1], s: 0 });
  });
  const up = (e) => { if (!down) return; down = false; const [x, y] = pos(e); api.send({ t: 'p', x, y, s: 0 }); api.send({ t: 'p', x, y, s: 2 }); };
  pad.addEventListener('pointerup', up); pad.addEventListener('pointercancel', up); pad.addEventListener('contextmenu', (e) => e.preventDefault());

  const guesses = [];
  for (let i = 0; i < 4; i++) {
    const b = document.createElement('button'); b.dataset.i = String(i);
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); if (b.disabled) return; api.send({ t: 'tap', i }); api.vib(15); });
    $('drawgrid').append(b); guesses.push(b);
  }

  function draw(g, mg) {
    api.mode('draw');
    const artist = !!mg && mg.role === 'draw' && g.s !== 'intro';
    const msg = $('drawmsg');
    $('drawbox').hidden = !artist; $('drawpic').hidden = !artist; $('drawgrid').hidden = artist || !g.opts.length || g.s === 'intro';
    if (artist) {
      $('drawpic').textContent = mg.pic;
      msg.textContent = g.s === 'draw' ? 'DRAW THIS. NO LETTERS' : 'LOOK AT THE BIG SCREEN';
      const key = g.turn + ':' + g.drawer;
      if (key !== turnKey) { turnKey = key; down = false; size(); pc.clearRect(0, 0, pad.width, pad.height); api.vib([30, 60, 30]); }
      size();
      return;
    }
    const pick = mg ? mg.pick : -1;
    g.opts.forEach((e, i) => {
      const b = guesses[i]; if (b.textContent !== e) b.textContent = e;
      b.disabled = g.s !== 'draw' || !g.ink || pick >= 0;
      b.className = g.answer === i ? 'right' : pick === i ? (g.s === 'draw' && mg.right ? 'right' : 'mine') : '';
    });
    msg.textContent = g.s === 'intro' ? 'GET READY TO GUESS' : g.s === 'reveal' ? (mg && mg.right ? '✓ YOU GOT IT' : 'LOOK AT THE BIG SCREEN') : pick >= 0 ? (mg.right ? '✓ YES!' : '✖ NOT THAT ONE') : g.ink ? 'WHAT IS IT?' : 'WATCH THE BIG SCREEN';
  }

  // ---------- FIREWALL: the normal paint pad moves your light ----------
  function wall(g, mg) {
    api.mode('vis'); walled = true;
    const hint = $('padhint'); if (!HINT) HINT = hint.textContent;
    hint.textContent = mg && mg.core ? 'TOO CLOSE TO THE CORE. MOVE OUT' : 'KEEP MOVING: THIS IS YOUR LIGHT';
    hint.classList.remove('gone'); hint.classList.add('wall');
    $('wallbar').hidden = false; $('wallfill').style.width = g.hp + '%'; $('wallfill').className = g.hp > 50 ? '' : g.hp > 25 ? 'low' : 'bad';
    $('walltxt').textContent = (g.s === 'intro' ? 'GET READY' : g.s === 'end' ? (g.won ? 'THE ROOM WINS' : 'BREACH') : 'CORE ' + g.hp + '%') + (mg && mg.zaps ? ' · YOU ' + mg.zaps : '');
  }

  // ---------- REFLEX ----------
  const zb = $('zapbtn');
  zb.addEventListener('pointerdown', (e) => { e.preventDefault(); if (zb.disabled) return; api.send({ t: 'tap', i: 0 }); api.vib(12); });
  function zap(g, mg) {
    api.mode('zap');
    const early = !!mg && mg.early, ms = mg ? mg.ms : -1, live = g.s === 'wait' || g.s === 'go';
    zb.disabled = !live || early || ms >= 0;
    zb.textContent = early && live ? '✖' : ms >= 0 && g.s !== 'wait' ? ms + ' ms' : '👆';
    $('zapmsg').textContent = g.s === 'intro' ? 'WATCH THE BIG SCREEN' : early && g.s !== 'show' ? 'TOO SOON!' : g.s === 'wait' ? 'TAP WHEN IT TURNS GREEN' : g.s === 'go' ? (ms >= 0 ? 'GOT IT' : 'NOW!') : 'ROUND ' + g.round + ' OF ' + g.rounds;
    $('zapscore').textContent = String(mg ? mg.score : 0);
  }

  const MINE = { draw, wall, zap };
  window.jk2 = {
    // called by phone.js for the games it does not know itself
    render(g, mg, welcome, calls) { W = welcome; api = calls; if (MINE[g.k]) MINE[g.k](g, mg); },
    // called on every render: puts the paint pad back to normal once FIREWALL is over
    clear(S) {
      if (!walled || (S.ph === 'game' && S.game && S.game.k === 'wall')) return;
      walled = false; $('wallbar').hidden = true; const hint = $('padhint'); hint.textContent = HINT; hint.classList.remove('wall'); hint.classList.add('gone');
    },
  };
  window.addEventListener('resize', () => setTimeout(size, 60));
})();
