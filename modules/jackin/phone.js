// JACK IN: the phone page (plain http, so no sensors, camera or anything that needs https). Touch only. Everything the
// room sends is shown with textContent, never as html. It talks to one address: the room it was opened from.
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const code = location.pathname.split('/')[1] || '';
  const KEY = 'jackin-' + code;
  const store = { get(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { sessionStorage.setItem(k, v); } catch (e) {} } };
  let ws = null, W = null, S = null, ME = null, tries = 0, over = false, recvAt = 0, voteMine = -1, lastPh = '', padDown = false, lastSend = 0, lastPts = [], chargeAt = 0;
  const vib = (ms) => { try { if (navigator.vibrate && !(navigator.userActivation && !navigator.userActivation.hasBeenActive)) navigator.vibrate(ms); } catch (e) {} }; // (browsers refuse, with a warning, before the first touch)
  const hsl = (h, l) => `hsl(${h} 95% ${l || 58}%)`;
  const show = (id) => { for (const s of ['join', 'play', 'gone']) $(s).hidden = s !== id; };
  const setColor = (hue) => document.documentElement.style.setProperty('--c', hsl(hue));
  const send = (o) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };

  // ---------- connecting ----------
  function connect() {
    if (over) return;
    const me = (ws = new WebSocket('ws://' + location.host + '/' + code + '/ws')); // (events from an older socket are ignored)
    ws.onopen = () => { if (me !== ws) return; tries = 0; $('lost').hidden = true; send({ t: 'hi', n: ($('nm').value || '').trim(), k: store.get(KEY + '-k') || undefined }); };
    ws.onmessage = (e) => { if (me !== ws) return; let m; try { m = JSON.parse(e.data); } catch (x) { return; } onMsg(m); };
    ws.onclose = (e) => {
      if (over || me !== ws) return;
      if (e.code === 4000) return end('OPEN IN ANOTHER TAB', 'This room is open in another tab of this browser. Close this one.');
      if (e.code === 4002) return end('YOU WERE REMOVED', 'The host removed you from this room.');
      if (e.code === 1001 && e.reason === 'room closed') return end('ROOM CLOSED', 'The host stopped JACK IN. Thanks for playing!');
      if (W) $('lost').hidden = false;
      tries++;
      if (tries > 40) return end('LOST THE ROOM', 'Could not reconnect. Scan the code on the big screen again.');
      setTimeout(connect, Math.min(3000, 600 + tries * 400));
    };
  }
  function end(title, msg) { over = true; $('gonetitle').textContent = title; $('gonemsg').textContent = msg; show('gone'); $('lost').hidden = true; try { ws && ws.close(); } catch (e) {} }
  const ERR = { full: ['ROOM IS FULL', 'No more phones fit in this room.'], locked: ['ROOM IS LOCKED', 'The host closed the room to new guests.'], kicked: ['YOU WERE REMOVED', 'The host removed you from this room.'], busy: ['TOO MANY SEATS', 'This phone already holds 3 seats here. Wait a minute, or ask the host.'] };

  function onMsg(m) {
    switch (m.t) {
      case 'ping': send({ t: 'pg', n: m.n }); break;
      case 'err': { const e = ERR[m.c] || ['CAN NOT JOIN', 'Something went wrong.']; end(e[0], e[1]); break; }
      case 'w':
        W = m; store.set(KEY + '-k', m.token); store.set(KEY + '-n', m.name);
        setColor(m.hue); $('glyph').textContent = m.glyphs[m.glyph]; $('name').textContent = m.name;
        buildShapes(); buildVotes(); show('play'); sizePad(); render(); break;
      case 's': S = m; recvAt = performance.now(); render(); break;
      case 'me': ME = m; render(); break;
      default: break;
    }
  }

  // ---------- the paint pad ----------
  const pad = $('pad'), pc = pad.getContext('2d');
  function sizePad() { const r = pad.getBoundingClientRect(); const d = Math.min(2, window.devicePixelRatio || 1); pad.width = Math.max(10, Math.round(r.width * d)); pad.height = Math.max(10, Math.round(r.height * d)); }
  window.addEventListener('resize', () => setTimeout(sizePad, 50));
  const pos = (e) => { const r = pad.getBoundingClientRect(); return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))]; };
  let trail = [];
  pad.addEventListener('pointerdown', (e) => { e.preventDefault(); try { pad.setPointerCapture(e.pointerId); } catch (x) {} padDown = true; lastPts = []; const [x, y] = pos(e); mark(x, y); send({ t: 'p', x, y, s: 1 }); $('padhint').classList.add('gone'); vib(8); });
  pad.addEventListener('pointermove', (e) => {
    if (!padDown) return; e.preventDefault();
    const [x, y] = pos(e); mark(x, y);
    const n = performance.now(); if (n - lastSend < 33) return; lastSend = n; send({ t: 'p', x, y, s: 0 });
  });
  const up = (e) => {
    if (!padDown) return; padDown = false; const [x, y] = pos(e);
    // a flick = it was moving fast over the last 120 ms
    const n = performance.now(), a = lastPts.filter((p) => n - p[2] < 120);
    if (a.length > 1) { const f = a[0], l = a[a.length - 1], dt = Math.max(16, l[2] - f[2]), dx = l[0] - f[0], dy = l[1] - f[1], sp = Math.hypot(dx, dy) / dt * 1000; if (sp > 1.3) { const d = Math.hypot(dx, dy) || 1; send({ t: 'f', x, y, dx: dx / d, dy: dy / d, v: Math.min(1, sp / 4) }); vib(20); } }
    send({ t: 'p', x, y, s: 2 });
  };
  pad.addEventListener('pointerup', up); pad.addEventListener('pointercancel', up);
  pad.addEventListener('contextmenu', (e) => e.preventDefault());
  function mark(x, y) { lastPts.push([x, y, performance.now()]); if (lastPts.length > 12) lastPts.shift(); trail.push([x, y, performance.now()]); if (trail.length > 60) trail.shift(); }
  function paintLoop() {
    const w = pad.width, h = pad.height, n = performance.now();
    pc.clearRect(0, 0, w, h);
    if (W) { pc.lineCap = 'round'; pc.lineWidth = Math.max(4, w / 40); pc.strokeStyle = hsl(W.hue);
      for (let i = 1; i < trail.length; i++) { const a = trail[i - 1], b = trail[i], age = n - b[2]; if (age > 900 || b[2] - a[2] > 120) continue; pc.globalAlpha = 1 - age / 900; pc.beginPath(); pc.moveTo(a[0] * w, a[1] * h); pc.lineTo(b[0] * w, b[1] * h); pc.stroke(); } pc.globalAlpha = 1; }
    if (chargeAt) $('dropfill').style.width = Math.min(100, (Date.now() - chargeAt) / 25) + '%';
    pulse(n);
    requestAnimationFrame(paintLoop);
  }

  // ---------- DROP (hold to charge, let go to throw) ----------
  const drop = $('drop');
  drop.addEventListener('pointerdown', (e) => { e.preventDefault(); try { drop.setPointerCapture(e.pointerId); } catch (x) {} if (chargeAt) return; chargeAt = Date.now(); send({ t: 'c', on: 1 }); vib(15); });
  const rel = () => { if (!chargeAt) return; chargeAt = 0; $('dropfill').style.width = '0'; send({ t: 'c', on: 0 }); vib([10, 30, 10]); };
  drop.addEventListener('pointerup', rel); drop.addEventListener('pointercancel', rel); drop.addEventListener('contextmenu', (e) => e.preventDefault());

  // ---------- votes ----------
  function buildVotes() {
    const g = $('votegrid'); g.textContent = '';
    W.scenes.forEach((nm, i) => { const b = document.createElement('button'); const t = document.createElement('span'); t.textContent = nm; const c = document.createElement('b'); c.textContent = '0'; b.append(t, c); b.dataset.i = String(i);
      b.addEventListener('click', () => { voteMine = i; send({ t: 'v', i }); vib(12); renderVotes(); }); g.append(b); });
  }
  function renderVotes() {
    const v = S && S.vote, box = $('votes');
    box.hidden = !(v && v.open && S.ph === 'vis');
    if (box.hidden) { if (!(v && v.open)) voteMine = -1; return; }
    $('votehead').textContent = 'VOTE THE NEXT SCENE · ' + Math.ceil(Math.max(0, v.left - (performance.now() - recvAt)) / 1000) + 'S';
    [...$('votegrid').children].forEach((b, i) => { b.classList.toggle('mine', voteMine === i); b.lastChild.textContent = String(v.tally ? v.tally[i] : 0); });
  }

  // ---------- games ----------
  function buildShapes() {
    const g = $('shapes'); g.textContent = '';
    for (let i = 0; i < 4; i++) { const b = document.createElement('button'); b.textContent = W.glyphs[i]; b.dataset.i = String(i); b.addEventListener('pointerdown', (e) => { e.preventDefault(); send({ t: 'tap', i }); vib(15); }); g.append(b); }
  }
  const tapBtn = (id) => $(id).addEventListener('pointerdown', (e) => { e.preventDefault(); send({ t: 'tap', i: 0 }); vib(10); });
  tapBtn('tugbtn'); tapBtn('beatbtn');
  const TEAM_HUE = [140, 330];
  function pulse(n) {
    const g = S && S.game; if (!g || g.k !== 'beat' || S.ph !== 'game') return;
    const t = n - recvAt - g.t0; const k = t / g.beat; const f = k - Math.floor(k);
    $('beatbtn').classList.toggle('pulse', t > -2000 && f < 0.14);
  }

  // ---------- one function draws whatever the room says ----------
  const MODES = ['vis', 'tug', 'beat', 'last', 'res', 'wait', 'draw', 'zap'];
  function mode(m) { for (const k of MODES) $('v-' + k).hidden = k !== m; if (m === 'vis') setTimeout(sizePad, 30); }
  function render() {
    if (!W || !S) return;
    const g = S.game, mg = ME && ME.g;
    setColor(W.hue);
    $('stat').textContent = S.n + ' IN THE ROOM' + (ME && ME.wins ? ' · ' + ME.wins + ' WIN' + (ME.wins > 1 ? 'S' : '') : '');
    $('drop').hidden = S.ph !== 'vis';
    if (window.jk2) window.jk2.clear(S);
    if (S.ph === 'vis') { mode('vis'); renderVotes(); }
    else { $('votes').hidden = true; }
    if (S.ph === 'result' && S.res) {
      mode('res'); $('restitle').textContent = S.res.title; const ol = $('reslines'); ol.textContent = '';
      for (const l of S.res.lines.slice(0, 5)) { const li = document.createElement('li'); li.textContent = l.name + '  ' + l.score + ' ' + S.res.unit; ol.append(li); }
    } else if (S.ph === 'game' && g) {
      if (g.k === 'tug') {
        const t = mg ? mg.team : -1;
        if (g.s === 'over') { mode('wait'); $('waitmsg').textContent = g.msg || 'GAME OVER'; return; }
        mode('tug');
        const hue = t >= 0 ? TEAM_HUE[t] : W.hue; document.documentElement.style.setProperty('--c', hsl(hue));
        $('ropefill').style.width = ((g.rope + 1) * 50) + '%';
        $('tugmsg').textContent = (t >= 0 ? (t === 0 ? 'TEAM GREEN' : 'TEAM PINK') + ' · ' : '') + (g.s === 'play' ? 'TAP TAP TAP' : g.s === 'count' ? 'GET READY ' + Math.ceil(g.left / 1000) : g.msg) + '  ' + (mg ? mg.taps : 0);
        $('tugbtn').disabled = g.s !== 'play';
      } else if (g.k === 'beat') {
        mode('beat'); setColor(W.hue);
        $('beatmsg').textContent = g.s === 'play' ? (mg && mg.j) || 'TAP ON THE BEAT' : g.s === 'count' ? 'GET READY...' : 'TAP IN TIME WITH THE SCREEN';
        $('beatscore').textContent = (mg ? mg.score : 0) + (mg && mg.combo > 1 ? '  x' + mg.combo : '');
        $('beatbtn').textContent = W.glyphs[W.glyph];
      } else if (g.k === 'last') {
        mode('last'); setColor(W.hue);
        const alive = mg && mg.alive, spec = mg && mg.spec;
        $('lastmsg').textContent = spec ? 'WATCH THIS ONE. YOU ARE IN THE NEXT GAME' : !alive ? 'YOU ARE OUT. WATCH THE SCREEN' : g.s === 'call' ? 'TAP ' + W.glyphs[g.target] + ' NOW' : g.s === 'intro' ? 'WHEN A SHAPE IS CALLED, TAP IT' : g.s === 'resolve' ? g.msg : 'READY';
        [...$('shapes').children].forEach((b, i) => { b.disabled = !(alive && g.s === 'call') || !!(mg && mg.done); b.classList.toggle('target', alive && g.s === 'call' && i === g.target); });
      } else if (window.jk2) { setColor(W.hue); window.jk2.render(g, mg, W, { send, vib, mode }); }
    }
    lastPh = S.ph;
  }

  // ---------- start ----------
  $('nm').value = store.get(KEY + '-n') || '';
  $('go').addEventListener('click', () => { $('go').disabled = true; $('joinmsg').textContent = 'JOINING...'; connect(); setTimeout(() => { $('go').disabled = false; }, 4000); });
  if (store.get(KEY + '-k')) { $('joinmsg').textContent = 'WELCOME BACK...'; connect(); }
  requestAnimationFrame(paintLoop);
  setInterval(() => { if (S && S.vote && S.vote.open) renderVotes(); }, 500);
  document.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('gesturestart', (e) => e.preventDefault());
})();
