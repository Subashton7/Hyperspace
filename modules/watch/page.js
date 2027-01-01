// WATCH (HYPERSPACE Core module): the WATCH page. Left: a live copy of the watch's round screen. Right: whether the
// watch is found and linked, its battery, Wi-Fi signal, software version and when it was last heard, LINK (with the
// 4-digit check code both sides show) / FORGET,
// a message to send, and four buttons (BUZZ, FIND MY WATCH, WAKE, SET TIME).
// Everything comes from the background side (main.js) through hs.call('watch...') and the 'watch' event; the page
// never talks to the watch itself and nothing is typed twice. The screen copy is only fetched while this page is on
// screen and the watch is linked and awake (about twice a second). Needs logic.js loaded first (window.hsWatchLogic).
(() => {
  const root = document.getElementById('view-watch');
  if (!root || root.dataset.wt) return;
  const H = typeof window.hs !== 'undefined' && window.hs && !window.hs.remote && typeof window.hs.call === 'function' ? window.hs : null;
  const L = window.hsWatchLogic;
  if (!H || !L) return;
  root.dataset.wt = '1';
  const $ = (sel) => root.querySelector(sel);
  const ls = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} } };

  root.innerHTML = `
  <div class="wt">
    <div class="panel wt-mirror">
      <div class="panel-head"><span class="glyph">&#9684;</span> WATCH SCREEN <span class="hint wt-live"></span></div>
      <div class="wt-stage">
        <div class="wt-bezel">
          <canvas class="wt-canvas" width="${L.SCREEN_W}" height="${L.SCREEN_W}"></canvas>
          <div class="wt-over"></div>
          <div class="wt-match" hidden><button class="wt-b wt-main wt-yes">CODES MATCH</button></div>
        </div>
      </div>
      <div class="wt-did" hidden><div class="wt-did-head"><b>WHAT HAPPENED</b><button class="wt-b wt-did-shut">CLOSE</button></div><ol></ol></div>
      <div class="wt-hsw">
        <label class="wt-sw"><input type="checkbox" data-sw="pages"><span>LET MY WATCH READ MY PAGES<i>HYPERSPACE Watch only: to-do, calendar, notes and what else your phone gets. It can also tick and add to-dos and fill in the LIFE check-in</i></span></label>
        <label class="wt-sw"><input type="checkbox" data-sw="wifi"><span>HAND MY WATCH THE WI-FI<i class="wt-ble"></i></span></label>
        <label class="wt-sw"><input type="checkbox" data-sw="test"><span>TEST MODE<i class="wt-cable"></i></span></label>
        <label class="wt-sw"><input type="checkbox" data-sw="control"><span>LET MY WATCH CONTROL THIS LAPTOP<i>Its mouse, fans, ONE-TAP and power buttons, over Wi-Fi. The cable already allows it</i></span></label>
        <div class="wt-cl" hidden>
          <label class="wt-sw" title="Claude's questions and permission prompts show on the watch too, and one touch answers them. Whoever holds the watch can then allow commands on this laptop"><input type="checkbox" data-claude="1"><span>MY WATCH MAY ANSWER CLAUDE<i class="wt-cl-what">One touch answers Claude. Whoever holds it can allow commands</i></span></label>
          <div class="wt-cl-row wt-cl-ask" hidden><span></span><button class="wt-b wt-cl-yes"></button><button class="wt-b wt-cl-no">NO</button></div>
          <div class="wt-cl-row wt-cl-hook" hidden><span></span><button class="wt-b wt-cl-add"></button></div>
          <button class="wt-cl-out" hidden>Take HYPERSPACE's entry out of Claude's settings too</button>
        </div>
        <label class="wt-sw wt-old" hidden><input type="checkbox" data-old="1"><span>ALSO LET THE OLD WATCH SOFTWARE IN<i>It uses the weaker key. Turn this off once you have chosen the new one</i></span></label>
        <div class="wt-warn">Plug the watch only into your own laptop or a plain charger.</div>
      </div>
    </div>
    <div class="wt-side">
      <div class="panel">
        <div class="panel-head">WATCH <select class="wt-pick" title="Which watch" hidden></select><span class="hint wt-name"></span></div>
        <div class="wt-body">
          <div class="wt-state"><i class="wt-dot"></i><b>LOOKING</b></div>
          <div class="wt-steps" hidden>${L.STEPS.map((x) => `<span>${x}</span>`).join('')}<button class="wt-did-open" title="The last 20 things that happened on the cable">WHAT HAPPENED</button></div>
          <div class="wt-rows">
            <div><span>BATTERY</span><b class="wt-bat">--</b></div>
            <div><span>WI-FI SIGNAL</span><b class="wt-sig">--</b></div>
            <div><span>WATCH SOFTWARE</span><b class="wt-fw">--</b></div>
            <div><span>LAST SEEN</span><b class="wt-seen">--</b></div>
          </div>
          <ol class="wt-how" hidden>
            <li>On the watch open Devices &gt; Wi-Fi.</li>
            <li>Join the same network as this laptop.</li>
            <li>The watch shows up here by itself.</li>
          </ol>
          <div class="wt-btns">
            <button class="wt-b wt-main wt-link" hidden>LINK THIS WATCH</button>
            <button class="wt-b wt-main wt-sec" hidden>SECURE LINK</button>
            <button class="wt-b wt-sec-no" hidden>CANCEL</button>
            <button class="wt-b wt-look" hidden title="Listen to the cable once more">LOOK AGAIN</button>
            <button class="wt-b wt-stop" hidden>STOP THE WATCH'S MOUSE</button>
            <button class="wt-b wt-again" hidden>LET THE WATCH USE THE MOUSE AGAIN</button>
            <button class="wt-b wt-air" hidden>ALSO USE IT WITHOUT THE CABLE</button>
            <button class="wt-b wt-forget" hidden>FORGET</button>
          </div>
          <div class="wt-note"></div>
        </div>
      </div>
      <div class="panel">
        <div class="panel-head">SEND TO WATCH</div>
        <div class="wt-body wt-send">
          <input class="wt-title" placeholder="title" maxlength="32" spellcheck="false" />
          <input class="wt-text" placeholder="message" maxlength="160" />
          <button class="wt-b wt-main wt-go">SEND</button>
        </div>
      </div>
      <div class="panel">
        <div class="wt-body wt-acts">
          <button class="wt-b" data-act="buzz" title="Make the watch vibrate">BUZZ</button>
          <button class="wt-b" data-act="find" title="The watch rings until you touch it">FIND MY WATCH</button>
          <button class="wt-b" data-act="wake" title="Turn the watch screen on">WAKE</button>
          <button class="wt-b" data-act="time" title="Set the watch clock from this laptop">SET TIME</button>
        </div>
      </div>
      <div class="wt-msg"></div>
    </div>
  </div>`;

  const canvas = $('.wt-canvas'), g = canvas.getContext('2d'), img = g.createImageData(L.SCREEN_W, L.SCREEN_W);
  let S = null, pick = ls.get('hs-watch-pick') || '', status = null, statusAt = 0, stateAt = 0, misses = 0, hasPicture = false, shownId = '', armed = 0, msgTimer = 0, digits = '', digitsAt = 0;
  const cur = () => (S && S.watches && S.watches.length ? S.watches.find((w) => w.id === pick) || S.watches[0] : null);
  const shown = () => root.classList.contains('active') && document.visibilityState === 'visible';
  const set = (sel, text) => { const el = $(sel); if (el.textContent !== text) el.textContent = text; };

  let unsure = null; // the message on the page that the watch has not confirmed: { w, id, done }
  function say(text, bad) {
    unsure = null;
    const el = $('.wt-msg');
    el.textContent = text || ''; el.classList.toggle('bad', !!bad);
    clearTimeout(msgTimer);
    if (text) msgTimer = setTimeout(() => { el.textContent = ''; }, 9000);
  }
  function clearPicture() { hasPicture = false; g.clearRect(0, 0, canvas.width, canvas.height); }

  // a late receipt: NO ANSWER YET becomes SENT
  function lateSent() { const w = S && cur(); if (unsure && w && w.id === unsure.w && (w.late || []).includes(unsure.id)) say(unsure.done); }
  function render() {
    if (!S) return;
    lateSent();
    const w = cur(), pairingThis = !!(S.pairing && w && S.pairing.id === w.id), live = !!(w && w.linked && w.found);
    if ((w ? w.id : '') !== shownId) { shownId = w ? w.id : ''; status = null; statusAt = 0; misses = 0; clearPicture(); }
    if (!live && hasPicture) clearPicture();

    // which watch (only when there is more than one)
    const sel = $('.wt-pick'), many = S.watches.length > 1;
    sel.hidden = !many;
    if (many) {
      const want = S.watches.map((x) => `${x.id}|${x.name}`).join(',');
      if (sel.dataset.have !== want) { sel.dataset.have = want; sel.textContent = ''; for (const x of S.watches) { const op = document.createElement('option'); op.value = x.id; op.textContent = x.name; sel.appendChild(op); } }
      sel.value = w.id;
    }
    set('.wt-name', w && !many ? w.name : '');

    // the state line. On the cable it comes from logic.js (cableLine): every step from the helper to the connection has its own words
    const line = S.off ? null : L.cableLine(S, w);
    let text = 'NOT FOUND', dot = 'off';
    if (S.off) text = 'OFF IN TEST RUNS';
    else if (pairingThis) { text = S.pairing.code ? `CODE ${S.pairing.code} · ${S.pairing.left} s` : 'LINKING'; dot = 'wait'; }
    else if (w) {
      text = `${w.found ? 'FOUND' : 'NOT FOUND'} · ${w.linked ? 'LINKED' : w.elsewhere ? 'LINKED TO ANOTHER LAPTOP' : 'NOT LINKED'}`;
      dot = live ? 'ok' : w.found ? 'wait' : 'off';
    }
    if (line && !pairingThis) { text = line.head; dot = line.dot; }
    set('.wt-state b', text);
    $('.wt-dot').className = 'wt-dot ' + dot;

    const row = $('.wt-steps'); row.hidden = !(S.cable && S.cable.on) || !!S.off;
    [...row.querySelectorAll('span')].forEach((x, i) => { x.className = !line ? '' : i < line.step ? 'on' : i === line.step ? (line.bad ? 'bad' : 'next') : ''; });
    $('.wt-look').hidden = !(line && line.again);
    if (row.hidden || S.securing) $('.wt-did').hidden = true; // (the digits and CODES MATCH are under it)
    if (!$('.wt-did').hidden) {
      const l = S.cable.steps || [], key = l.map((x) => `${x.at}${x.w}${x.n}`).join(), ol = $('.wt-did ol');
      if (ol.dataset.have !== key) { ol.dataset.have = key; ol.textContent = ''; for (const x of [...l].reverse()) { const li = document.createElement('li'), t = document.createElement('i'); t.textContent = new Date(x.at).toLocaleTimeString([], { hour12: false }); li.append(t, L.didWords(x)); ol.appendChild(li); } }
    }

    const sig = w ? L.signalWords(w.rssi) : { bars: 0, words: '' };
    set('.wt-bat', (w && L.batteryWords(w.battery, w.charging)) || '--');
    set('.wt-sig', sig.words ? `${'▂▄▆█'.slice(0, sig.bars)} ${sig.words}` : '--');
    set('.wt-fw', (w && w.fw) || '--');
    set('.wt-seen', !w ? '--' : live && S.now - w.seen < 15000 ? 'just now' : w.seen ? L.ago(S.now - w.seen) : 'never');
    $('.wt-rows').hidden = !w;
    const asking = !!(S.securing && w && S.securing.id === w.id);
    $('.wt-stop').hidden = !S.mouse; $('.wt-again').hidden = !!S.mouse || !(S.switches && S.switches.mouse === false);
    $('.wt-how').hidden = !!w || !!S.off || !S.trusted || !!(line && line.step > 1); // (on a Wi-Fi that isn't trusted no new watch shows up)

    // LINK / FORGET and the one-line note under them
    const link = $('.wt-link'), forget = $('.wt-forget');
    // (on a Wi-Fi that isn't trusted LINK stays in view, switched off, with the reason under it)
    link.hidden = !!S.off || (w ? w.linked && !w.link && !pairingThis : !!S.trusted);
    link.textContent = pairingThis ? 'CANCEL' : 'LINK THIS WATCH';
    if (asking) link.hidden = true; // (CANCEL and CODES MATCH are there then)
    link.disabled = !pairingThis && (!w || !!S.pairing || !!S.securing || !(w.link || (w.found && S.trusted))); // (on the cable no Wi-Fi is needed)
    forget.hidden = !w || !w.mine || pairingThis;
    if (Date.now() > armed) forget.textContent = 'FORGET';
    let note = '';
    const here = S.network ? `"${S.network}"` : 'this network';
    if (S.off) note = '';
    else if (S.securing && w && S.securing.id === w.id) note = S.securing.mine ? 'Now tap Yes on the watch.' : S.securing.code ? `Does the watch show ${S.securing.code.slice(0, 3)} ${S.securing.code.slice(3)}? Only then press CODES MATCH.` : 'Asking the watch...';
    else if (pairingThis && S.pairing.cable) note = 'Open LINK on the watch.';
    else if (w && w.forgot && w.cable) note = 'Forgotten: it stays out. Want it back? Open LINK on the watch, then press LINK THIS WATCH.';
    else if (w && w.link && !w.linked && w.elsewhere) note = 'This watch belongs to another laptop. Tap UNLINK on the watch, then unplug it and plug it in again.';
    else if (w && w.link && w.self) note = 'It links itself in a moment. If not, press LINK THIS WATCH.';
    else if (w && w.link) note = 'On the cable. Open LINK on the watch, then press LINK THIS WATCH here.';
    else if (w && w.hsw && !w.sec) note = 'One more step: press SECURE LINK. Your watch and this laptop then get a key nobody else could have heard.';
    else if (w && w.mail && w.mail.lost) note = w.mail.lost.n === 1 ? `The watch never confirmed ${w.mail.lost.x ? `"${w.mail.lost.x}"` : 'an alert'}, so it may not have arrived.` : `The watch never confirmed ${w.mail.lost.n} messages, so they may not have arrived.`;
    else if (w && w.mail) note = w.mail.wait === 1 ? '1 message waits for the watch to come back.' : `${w.mail.wait} messages wait for the watch to come back.`;
    else if (w && w.linked && S.volatile) note = 'This link will be forgotten when HYPERSPACE closes.';
    else if (w && w.cable && w.sec) note = w.air ? 'On the cable: everything works without Wi-Fi.' : 'It linked itself. Everything works, on the cable only.';
    else if (line && w && w.linked && line.tell) note = line.tell;
    else if (w && w.linked && !S.trusted) note = `${S.network ? here : 'This network'} isn't one of your trusted Wi-Fi networks, so the watch gets less detail here.`;
    else if (line && line.tell) note = line.tell;
    else if (w && !w.linked && w.cable) note = 'Your watch is on the cable. One moment...';
    else if (!S.trusted) note = `Linking only works on a trusted Wi-Fi (your home network). At home? Trust ${here} in PHONE LINK.`;
    else if (pairingThis) note = S.pairing.code ? `Check the watch shows ${S.pairing.code}, then tap Yes on the watch.` : 'Asking the watch...';
    else if (w && !w.linked && w.found) note = 'Do this on your home Wi-Fi. Open the Laptop app on your watch, then press LINK.';
    else if (w && !w.linked) note = 'Wake the watch and make sure it is on this Wi-Fi.';
    set('.wt-note', note);
    $('.wt-note').classList.toggle('warn', !S.off && ((!S.trusted && !(w && w.cable) && !(line && line.tell)) || !!(w && w.linked && S.volatile)));

    // SECURE LINK (HYPERSPACE Watch without a key of its own yet). CODES MATCH is a button of its own in another place, and it
    // waits 2 s after the digits appear: a double click must never say yes to digits nobody has looked at.
    $('.wt-air').hidden = !(w && w.linked && w.cable && w.sec && w.air === false) || !!S.securing;
    const need = !!(w && w.hsw && !w.sec && !w.bare);
    const sec = $('.wt-sec'); sec.hidden = !need || !w.linked; sec.disabled = !!S.securing;
    const code = asking ? S.securing.code : '';
    if (code !== digits) { digits = code; digitsAt = Date.now(); if (code) setTimeout(render, 2050); }
    $('.wt-match').hidden = !code; $('.wt-yes').disabled = !code || S.securing.mine || Date.now() - digitsAt < 2000;
    $('.wt-sec-no').hidden = !asking;
    for (const b of root.querySelectorAll('[data-sw]')) { b.checked = !!(S.switches && S.switches[b.dataset.sw]); b.disabled = !S.switches; }
    renderClaude();
    $('.wt-old').hidden = !(w && w.secure); $('[data-old]').checked = !!(w && w.old);
    const C = S.cable, plugged = !!(C && C.id);
    set('.wt-cable', !C || !C.on ? 'Off: the cable only charges your watch' : line && line.row ? line.row : plugged ? (w && w.cable && w.sec ? 'ON THE CABLE NOW: everything is allowed' : 'YOUR WATCH IS ON THE CABLE') : C.left === 'restarts' ? 'The watch kept restarting on the cable. Unplug it and plug it in again' : C.left ? 'Something is on the cable, but it isn\'t HYPERSPACE Watch in test mode' : 'Plug your watch into this laptop: it then talks over the cable, not Wi-Fi');
    $('.wt-cable').classList.toggle('on', plugged);
    set('.wt-ble', (S.switches && S.switches.wifi && S.handover) || 'By Bluetooth, on a trusted Wi-Fi, when the watch isn\'t connected');

    for (const b of root.querySelectorAll('.wt-acts .wt-b, .wt-go')) b.disabled = !live || need || (w.hsw && /^(wake|time)$/.test(b.dataset.act || '')); // (its clock sets itself)
    $('.wt-title').disabled = $('.wt-text').disabled = !live || need;

    // what covers the picture
    let over = '';
    if (S.off) over = 'OFF IN TEST RUNS';
    else if (!w) over = 'NO WATCH YET';
    else if (w.quiet) over = S.now - w.seen >= 60e3 ? 'NOT HEARD FROM FOR A MINUTE' : 'NOT HEARD FROM FOR A MOMENT';
    else if (!w.found) over = line && line.step >= 3 ? line.head : 'WATCH NOT FOUND'; // (on the cable it is found, only not connected)
    else if (asking && S.securing.code) over = `${S.securing.code.slice(0, 3)} ${S.securing.code.slice(3)}`;
    else if (!w.linked) over = 'NOT LINKED';
    else if (w.hsw) over = w.sec ? (w.cable ? 'CONNECTED BY CABLE' : 'CONNECTED') : 'CONNECTED, NOT SECURE YET';
    else if (status && status.screen === false) over = 'WATCH ASLEEP';
    else if (misses >= 3) over = 'NO ANSWER';
    else if (!hasPicture) over = 'CONNECTING';
    set('.wt-over', over);
    $('.wt-bezel').classList.toggle('dim', !!over);
    set('.wt-live', live && hasPicture && !over ? 'LIVE' : '');
  }

  // ---------- MY WATCH MAY ANSWER CLAUDE: one press, one yes or no, then the entry in Claude's settings and the switch are both in ----------
  const HOOK = { no: ['Claude doesn\'t know HYPERSPACE yet, so nothing is asked here.', 'CONNECT TO CLAUDE'], old: ['Claude still has an older HYPERSPACE entry.', 'UPDATE'], odd: ['Claude\'s settings can\'t be read, so nothing is asked here.', ''] };
  let claudeAsk = ''; // 'on' = turn it on? 'hook' = only the entry (the THREADS page needs it too)
  function renderClaude() {
    const c = S.claude, box = $('.wt-cl'), w = cur(); box.hidden = !c; if (!c) return;
    $('[data-claude]').checked = c.on; $('.wt-cl-ask').hidden = !claudeAsk;
    $('.wt-cl-what').hidden = !!claudeAsk; // (the question says it itself)
    set('.wt-cl-ask span', [c.hook === 'yes' ? '' : 'Adds one entry to Claude\'s settings (a backup is made).', claudeAsk === 'on' ? 'Whoever holds the watch can then allow commands on this laptop.' : ''].filter(Boolean).join(' '));
    set('.wt-cl-yes', claudeAsk === 'on' ? 'YES, TURN IT ON' : 'YES, ADD IT');
    const h = c.wanted && HOOK[c.hook], self = c.on && w && w.air === false; // (all is well: no words needed)
    $('.wt-cl-hook').hidden = !!claudeAsk || !(h || self); set('.wt-cl-hook span', h ? h[0] : 'This watch linked itself. Press ALSO USE IT WITHOUT THE CABLE once, then it may answer.');
    $('.wt-cl-add').hidden = !(h && h[1]); set('.wt-cl-add', h ? h[1] : '');
    $('.wt-cl-out').hidden = !!claudeAsk || c.wanted || (c.hook !== 'yes' && c.hook !== 'old');
  }
  const claudeCall = async (name, on, done) => { const r = await H.call(name, on).catch(() => ({ ok: false, error: 'That didn\'t work.' })); say(r.ok ? done : r.error, !r.ok); refresh(); };
  $('[data-claude]').addEventListener('change', (e) => {
    if (e.target.checked) { e.target.checked = false; claudeAsk = 'on'; return renderClaude(); }
    claudeAsk = ''; claudeCall('watchClaude', false, 'YOUR WATCH NO LONGER ANSWERS CLAUDE');
  });
  $('.wt-cl-yes').addEventListener('click', () => { const on = claudeAsk === 'on'; claudeAsk = ''; claudeCall(on ? 'watchClaude' : 'watchClaudeHook', true, on ? 'YOUR WATCH MAY ANSWER CLAUDE NOW' : 'CONNECTED TO CLAUDE'); });
  $('.wt-cl-no').addEventListener('click', () => { claudeAsk = ''; renderClaude(); });
  $('.wt-cl-add').addEventListener('click', () => { claudeAsk = 'hook'; renderClaude(); });
  $('.wt-cl-out').addEventListener('click', () => claudeCall('watchClaudeHook', false, 'THE ENTRY IS OUT OF CLAUDE\'S SETTINGS'));

  // ---------- buttons ----------
  async function act(call, done, ...args) {
    const w = cur();
    if (!w) return;
    const r = await H.call(call, w.id, ...args).catch(() => ({ ok: false, error: 'That didn\'t work.' }));
    // (a HYPERSPACE Watch confirms what it got: only then it says SENT and nothing more)
    const no = r.ok && (r.got === 'wait' ? 'NO ANSWER YET' : r.got === 'no' ? 'NOT CONFIRMED BY THE WATCH' : '');
    say(!r.ok ? r.error : no || done, !r.ok || !!no);
    if (no) { unsure = { w: w.id, id: r.id, done }; lateSent(); }
    return r;
  }
  $('.wt-link').addEventListener('click', async () => {
    const w = cur();
    if (!w) return;
    if (S.pairing) { await H.call('watchPairCancel'); return; }
    say('');
    const r = await act('watchPair', 'LINKED');
    if (r && r.ok) { statusAt = 0; refresh(); }
  });
  $('.wt-forget').addEventListener('click', async (e) => {
    if (Date.now() > armed) { armed = Date.now() + 4000; e.currentTarget.textContent = 'CLICK AGAIN TO FORGET'; setTimeout(render, 4100); return; }
    armed = 0;
    const r = await act('watchForget', 'FORGOTTEN');
    if (r && r.ok && r.told === false) say('FORGOTTEN HERE · THE WATCH WASN\'T REACHABLE, SO UNLINK IT ON THE WATCH TOO');
    refresh();
  });
  $('.wt-air').addEventListener('click', async () => { const w = cur(); if (w) { say(''); await act('watchSecure', 'NOW IT WORKS WITHOUT THE CABLE TOO'); } refresh(); }); // (the 6 digits on both screens, like every link that is good for Wi-Fi)
  $('.wt-look').addEventListener('click', async () => {
    const r = await H.call('watchLook').catch(() => null);
    say(r && r.ok ? 'LOOKING AGAIN' : 'HYPERSPACE\'S HELPER ISN\'T READY YET. TRY AGAIN IN A MOMENT', !(r && r.ok)); refresh();
  });
  $('.wt-did-open').addEventListener('click', () => { $('.wt-did').hidden = !$('.wt-did').hidden; render(); });
  $('.wt-did-shut').addEventListener('click', () => { $('.wt-did').hidden = true; });
  $('.wt-sec').addEventListener('click', async () => {
    say('');
    await act('watchSecure', 'SECURE LINK MADE');
    refresh();
  });
  $('.wt-yes').addEventListener('click', async () => { // a yes to the digits on this page, for the watch that is picked here
    const w = cur(), q = S.securing;
    if (!w || !q || q.id !== w.id || !q.code || q.code !== digits || Date.now() - digitsAt < 2000) return;
    await H.call('watchSecureAnswer', true, q.code); refresh();
  });
  $('.wt-stop').addEventListener('click', async () => { await H.call('watchMouseStop'); refresh(); });
  $('.wt-again').addEventListener('click', async () => { const r = await H.call('watchSwitch', 'mouse', true); if (!r.ok) say(r.error, true); refresh(); });
  H.on('watch-mouse', () => refresh());
  $('.wt-sec-no').addEventListener('click', async () => { await H.call('watchSecureAnswer', false); refresh(); });
  $('.wt-hsw').addEventListener('change', async (e) => {
    const b = e.target.closest('[data-sw], [data-old]'), w = cur(); if (!b || (b.dataset.old && !w)) return;
    const r = await (b.dataset.old ? H.call('watchOld', w.id, b.checked) : H.call('watchSwitch', b.dataset.sw, b.checked)).catch(() => ({ ok: false, error: 'That didn\'t work.' }));
    if (!r.ok) say(r.error, true);
    refresh();
  });
  async function send() {
    const title = $('.wt-title').value.trim(), text = $('.wt-text').value.trim();
    if (!title && !text) { say('Type a title or a message first.', true); return; }
    const r = await act('watchNotify', 'SENT', title || 'HYPERSPACE', text);
    if (r && r.ok) { $('.wt-title').value = ''; $('.wt-text').value = ''; }
  }
  $('.wt-go').addEventListener('click', send);
  for (const el of [$('.wt-title'), $('.wt-text')]) el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); send(); } e.stopPropagation(); });
  const ACTS = {
    buzz: () => act('watchBuzz', 'BUZZED', 'double'),
    find: () => act('watchFind', 'YOUR WATCH IS RINGING · TOUCH IT TO STOP'),
    wake: async () => { const r = await act('watchWake', 'AWAKE'); if (r && r.ok) statusAt = 0; },
    time: () => act('watchTime', 'TIME SET'),
  };
  $('.wt-acts').addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b && !b.disabled) ACTS[b.dataset.act](); });
  $('.wt-pick').addEventListener('change', (e) => { pick = e.target.value; ls.set('hs-watch-pick', pick); render(); });

  // ---------- keeping it fresh ----------
  async function refresh() {
    stateAt = Date.now();
    const s = await H.call('watchState').catch(() => null);
    if (s) { S = s; render(); }
  }
  H.on('watch', (s) => { if (s && Array.isArray(s.watches)) { S = s; stateAt = Date.now(); render(); } });
  async function tick() {
    try {
      if (shown()) {
        const now = Date.now();
        if (now - stateAt > 5000) await refresh();
        const w = cur();
        // only a watch that has just asked the laptop (signed) is called: FOUND comes from the watch, never from a guess
        if (w && w.linked && !S.pairing && w.found && !w.hsw) {
          if (now - statusAt > 3000) {
            statusAt = now;
            const r = await H.call('watchStatus', w.id);
            if (r.ok) { status = r.status; misses = 0; } else misses++;
          }
          if (w.found && (!status || status.screen !== false)) {
            const r = await H.call('watchScreen', w.id);
            if (r.ok && r.data && r.data.length === L.SCREEN_BYTES) { L.rgb565ToRgba(r.data, img.data); g.putImageData(img, 0, 0); hasPicture = true; misses = 0; }
            else if (!r.ok) misses++;
          }
          render();
        }
      }
    } catch {}
    setTimeout(tick, 500);
  }
  // the background side knows when this page is in front: the watch's own pointer can't click then
  let front = null, frontAt = 0;
  const tellFront = () => { const f = shown() && document.hasFocus(), now = Date.now(); if (f !== front || (f && now - frontAt > 400)) { front = f; frontAt = now; H.call('watchFront', f).catch(() => {}); } };
  new MutationObserver(tellFront).observe(root, { attributes: true, attributeFilter: ['class'] });
  for (const ev of ['focus', 'blur']) window.addEventListener(ev, tellFront);
  document.addEventListener('visibilitychange', tellFront); setInterval(tellFront, 500); tellFront();
  refresh().then(tick);
})();
