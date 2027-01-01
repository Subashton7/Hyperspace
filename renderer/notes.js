// NOTES: the encrypted notebook + journal that replaces OneNote. Everything is decrypted in the laptop's main
// process only while unlocked; this page asks for one note at a time. See src/notes.js for the vault itself.
(($0) => {
  const root = $0('#view-notes');
  // editor ids exist once per pane (two panes can be open), so these lookups are scoped to the ACTIVE pane
  const PANE_IDS = /^#nt-(title|body|read|saved|path|prev|file|files|attach|del|restore|forever|hist|move|empty-new|empty-unlock)$/;
  const $ = (s, el) => (el === undefined && PANE_IDS.test(s) && paneEl() ? paneEl().querySelector(s) : $0(s, el));
  if (!root || hs.remote) { if (root) root.innerHTML = '<div class="nt-center"><p>NOTES only opens on the laptop itself.</p></div>'; return; }
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // the drawn padlocks (closed, open): same line as the text, in its colour
  const pad = (d) => `<svg class="nt-pad" viewBox="0 0 16 16" aria-hidden="true"><path d="${d}"/><rect x="3" y="7" width="10" height="7"/></svg>`;
  const LOCK = pad('M5 7V5a3 3 0 0 1 6 0v2'), LOCKO = pad('M5 7V5a3 3 0 0 1 5.8-1');
  // two editor panes (the second only shows in SPLIT mode). S.cur / S.dirty always mean the ACTIVE pane's page.
  const PANES = [{ cur: null, dirty: false }, { cur: null, dirty: false }];
  const PK = 'hs-notes-panes'; // open tabs + split layout: page ids and numbers only, nothing secret
  const SAVED = (() => { try { const v = JSON.parse(localStorage.getItem('hs-notes-panes') || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } })();
  const S = { hist: [], state: null, list: [], book: 'all', shelf: true, section: null, q: '', hits: null, blobs: new Map(), ap: SAVED.split && SAVED.ap === 1 ? 1 : 0, split: !!SAVED.split, stack: !!SAVED.stack, pr: SAVED.pr >= 20 && SAVED.pr <= 80 ? SAVED.pr : 50, tabs: Array.isArray(SAVED.tabs) ? SAVED.tabs.filter((x) => typeof x === 'string').slice(0, 12) : [] };
  Object.defineProperties(S, {
    cur: { get() { return PANES[S.ap].cur; }, set(v) { PANES[S.ap].cur = v; }, configurable: true },
    dirty: { get() { return PANES[S.ap].dirty; }, set(v) { PANES[S.ap].dirty = v; }, configurable: true },
  });
  const when = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' }); };
  const ago = (t) => { if (!t) return 'never'; const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };

  // ---------------- Markdown → HTML (escaped first, so a note can never run code) ----------------
  const FONTS = { serif: 'Georgia, serif', sans: 'Arial, sans-serif', mono: 'Consolas, monospace', hand: "'Segoe Script', 'Comic Sans MS', cursive", display: 'Impact, sans-serif' };
  // {c:#ff0|text} colour · {h:#ff0|text} highlight · {s:20|text} size in px · {f:serif|text} font. Anything invalid is left as plain text.
  const span = (m, k, v, t) => {
    v = v.trim();
    if ((k === 'c' || k === 'h') && /^#[0-9a-f]{3,8}$/i.test(v)) return `<span style="${k === 'c' ? 'color' : 'background'}:${v}">${t}</span>`;
    if (k === 's' && /^\d{1,2}$/.test(v) && +v >= 8 && +v <= 72) return `<span style="font-size:${v}px">${t}</span>`;
    if (k === 'f' && FONTS[v]) return `<span style="font-family:${FONTS[v]}">${t}</span>`;
    return m;
  };
  function inline(s) {
    return esc(s)
      .replace(/\{([cshf]):([^|{}]{1,20})\|([^{}]*)\}/g, (m, k, v, t) => span(m, k, v, t))
      .replace(/\+\+([^+]+)\+\+/g, '<u>$1</u>')
      .replace(/==([^=]+)==/g, '<mark>$1</mark>')
      .replace(/!\[([^\]]*)\]\(hs-blob:([0-9a-f]{24})\)/g, '<img class="nt-img" data-blob="$2" alt="$1">')
      .replace(/\[([^\]]+)\]\(hs-blob:([0-9a-f]{24})\)/g, (_, name, bid) => `<span class="nt-file" data-blob="${bid}" data-name="${name}"><i>${fileKind(name)}</i><b>${name}</b><button data-fact="open">OPEN</button><button data-fact="save">SAVE A COPY</button></span>`)
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" data-ext="1">$1</a>')
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
      .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>')
      .replace(/~~([^~]+)~~/g, '<s>$1</s>');
  }
  const fileKind = (name) => { const x = (String(name).match(/\.([a-z0-9]{1,5})$/i)?.[1] || '').toUpperCase(); return x || (/pdf/i.test(name) ? 'PDF' : 'FILE'); };
  function md(src, { ro = false } = {}) {
    const lines = String(src || '').replace(/\r/g, '').split('\n');
    const out = [];
    let i = 0;
    while (i < lines.length) {
      const l = lines[i];
      if (/^```budget\s*$/i.test(l) && window.hsBudget) { // budget block (notes-budget.js): its lines are start+1 .. end-1
        let e = i + 1; while (e < lines.length && !/^```/.test(lines[e])) e++;
        // no closing ``` yet: falls through to plain text below, so an edit can never swallow the rest of the page
        if (e < lines.length) { out.push(window.hsBudget.html(lines.slice(i + 1, e), i, e, { ro })); i = e + 1; continue; }
      }
      if (/^```/.test(l)) { const buf = []; i++; while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]); i++; out.push(`<pre>${esc(buf.join('\n'))}</pre>`); continue; }
      if (/^#{1,4}\s/.test(l)) { const n = l.match(/^#+/)[0].length; out.push(`<h${n + 1}>${inline(l.replace(/^#+\s*/, ''))}</h${n + 1}>`); i++; continue; }
      if (/^(-{3,}|\*{3,})\s*$/.test(l)) { out.push('<hr>'); i++; continue; }
      const al = /^\{a:(left|center|right)\|(.*)\}$/.exec(l);
      if (al) { out.push(`<p style="text-align:${al[1]}">${inline(al[2])}</p>`); i++; continue; }
      if (/^\|.*\|\s*$/.test(l)) {
        const rows = [];
        while (i < lines.length && /^\|.*\|\s*$/.test(lines[i])) { if (!/^\|[\s:|-]+\|\s*$/.test(lines[i])) rows.push(lines[i].trim().slice(1, -1).split(/(?<!\\)\|/).map((c) => inline(c.trim().replace(/\\\|/g, '|')))); i++; }
        out.push(`<table>${rows.map((r, k) => `<tr>${r.map((c) => (k ? `<td>${c}</td>` : `<th>${c}</th>`)).join('')}</tr>`).join('')}</table>`);
        continue;
      }
      if (/^\s*([-*]|\d+\.)\s/.test(l)) {
        const items = [];
        while (i < lines.length && /^\s*([-*]|\d+\.)\s/.test(lines[i])) {
          const m = lines[i].match(/^(\s*)([-*]|\d+\.)\s(\[[ xX]\]\s)?(.*)$/);
          items.push({ depth: Math.floor(m[1].length / 2), box: m[3] ? (/x/i.test(m[3]) ? 'x' : ' ') : null, text: m[4], line: i });
          i++;
        }
        out.push(`<ul class="nt-ul">${items.map((it) => `<li style="margin-left:${it.depth * 18}px">${it.box ? `<input type="checkbox" data-line="${it.line}" ${it.box === 'x' ? 'checked' : ''}>` : ''}${inline(it.text)}</li>`).join('')}</ul>`);
        continue;
      }
      if (/^>\s?/.test(l)) { const buf = []; while (i < lines.length && /^>\s?/.test(lines[i])) buf.push(lines[i++].replace(/^>\s?/, '')); out.push(`<blockquote>${buf.map(inline).join('<br>')}</blockquote>`); continue; }
      if (!l.trim()) { i++; continue; }
      const buf = [];
      while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|```|\||\s*([-*]|\d+\.)\s|>|\{a:)/.test(lines[i])) buf.push(lines[i++]);
      out.push(`<p>${buf.map(inline).join('<br>')}</p>`);
    }
    return out.join('');
  }
  async function fillBlobs(el) {
    for (const img of el.querySelectorAll('img[data-blob]')) {
      const id = img.dataset.blob;
      if (!S.blobs.has(id)) S.blobs.set(id, call('notesBlob', id).catch(() => ''));
      img.src = await S.blobs.get(id);
    }
  }

  // ---------------- screens ----------------
  async function refresh() {
    S.state = await call('notesState');
    if (!S.state.exists) return setup();
    if (!S.state.open) return lockScreen();
    // NOTES itself never asks for the password: if it was left on THE VAULT, it opens on the NOTEBOOK while the
    // journal is locked (THE VAULT asks for the password only when you click it)
    if (!root.querySelector('.nt-app')) { if (S.sec === 'vault' && !S.state.unlocked) S.sec = 'notebook'; shell(); }
    await loadList();
    copies(); lockButton();
    restoreDrafts();
  }

  function setup(step = 1, data = {}) {
    if (step === 1) {
      root.innerHTML = `<div class="nt-center"><div class="nt-card">
        <div class="nt-kicker">NOTES · STEP 1 OF 3</div><h2>Make your master password</h2>
        <p>Your journal is locked with this password, on this computer and on any backup drive you add. Everyday notes open without it. Pick something long you'll remember: a sentence works well.</p>
        <input type="password" id="nt-p1" placeholder="master password (10+ characters)" autocomplete="new-password">
        <input type="password" id="nt-p2" placeholder="type it again" autocomplete="new-password">
        <div class="nt-meter"><i id="nt-meter"></i></div><p class="dim" id="nt-meter-t">&nbsp;</p>
        <button class="nt-go" id="nt-next">NEXT ›</button></div></div>`;
      const meter = () => {
        const p = $('#nt-p1').value, kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^\w]/, /\s/].filter((r) => r.test(p)).length;
        const score = Math.min(100, p.length * 4 + kinds * 8);
        $('#nt-meter').style.width = `${score}%`;
        $('#nt-meter').style.background = score < 50 ? 'var(--red)' : score < 75 ? 'var(--amber)' : 'var(--g)';
        $('#nt-meter-t').textContent = !p ? ' ' : p.length < 10 ? `${10 - p.length} more characters` : score < 75 ? 'okay: longer is stronger' : 'strong';
      };
      $('#nt-p1').addEventListener('input', meter);
      $('#nt-next').addEventListener('click', () => {
        const a = $('#nt-p1').value, b = $('#nt-p2').value;
        if (a.length < 10) return toast('USE AT LEAST 10 CHARACTERS', true);
        if (a !== b) return toast("THE TWO PASSWORDS DON'T MATCH", true);
        setup(2, { pw: a });
      });
      $('#nt-p1').focus();
    } else if (step === 2) {
      root.innerHTML = `<div class="nt-center"><div class="nt-card">
        <div class="nt-kicker">NOTES · STEP 2 OF 3</div><h2>Where should the copies go?</h2>
        <p>The main copy lives on this laptop (Documents\\HYPERSPACE Notes). Tick where the extra copies go: they update by themselves every few minutes and whenever the drive is plugged in. Everything in them is encrypted.</p>
        <div id="nt-drives" class="nt-drives">checking drives…</div>
        <p class="dim">Your home server can be added later, from the vault settings.</p>
        <button class="nt-go" id="nt-create">CREATE MY NOTES ›</button></div></div>`;
      call('notesDrives').then((d) => {
        $('#nt-drives').innerHTML = d.length ? d.map((x) => `<label><input type="checkbox" value="${esc(x.suggest)}" checked> ${esc(x.root)} ${x.label ? `<b>${esc(x.label)}</b>` : ''} <span class="dim">→ ${esc(x.suggest)}</span></label>`).join('') : '<p class="dim">No other drive is plugged in right now. Plug in the SSD and you can add it from the vault settings.</p>';
      });
      $('#nt-create').addEventListener('click', async (e) => {
        e.target.disabled = true; e.target.textContent = 'LOCKING IT DOWN…';
        try {
          const mirrors = $$('#nt-drives input:checked').map((x) => x.value);
          S.setup = true; // the recovery key comes next: nothing may draw over it until OPEN MY NOTES
          const r = await call('notesCreate', data.pw, mirrors);
          setup(3, { recovery: r.recovery });
        } catch (er) { S.setup = false; toast(er.message, true); e.target.disabled = false; e.target.textContent = 'CREATE MY NOTES ›'; }
      });
    } else {
      root.innerHTML = `<div class="nt-center"><div class="nt-card">
        <div class="nt-kicker">NOTES · STEP 3 OF 3</div><h2>Your recovery key</h2>
        <p>If you ever forget your password, this key is the only other way in. Nobody, not even HYPERSPACE, can reset it. <b>Write it on paper</b> and keep it somewhere safe, away from this laptop.</p>
        <div class="nt-recovery">${esc(data.recovery)}</div>
        <button class="nt-go ghost" id="nt-copy">COPY IT</button>
        <label class="nt-tick"><input type="checkbox" id="nt-saved"> I've written it down somewhere safe</label>
        <button class="nt-go" id="nt-done" disabled>OPEN MY NOTES ›</button></div></div>`;
      $('#nt-copy').addEventListener('click', () => { navigator.clipboard.writeText(data.recovery); twr({ do: 'react', name: 'copied' }); toast('COPIED · PASTE IT SOMEWHERE SAFE, THEN CLEAR IT'); });
      $('#nt-saved').addEventListener('change', (e) => { $('#nt-done').disabled = !e.target.checked; });
      $('#nt-done').addEventListener('click', () => { data.recovery = null; S.setup = false; root.innerHTML = ''; refresh(); });
    }
  }

  // Only shown once per laptop (or for a vault from before 0.10.7): after this, everyday notes open by
  // themselves and only the journal asks for the password.
  function lockScreen() {
    root.innerHTML = `<div class="nt-center"><div class="nt-card">
      <div class="nt-kicker">${LOCK}NOTES · ENCRYPTED</div><h2>Type your password once</h2>
      <p class="dim">After this, your notes open by themselves on this laptop. Only the <b>journal</b> asks for the password.</p>
      <div id="nt-unl" class="nt-unl"></div></div></div>`;
    unlockForm($('#nt-unl'), () => { S.cur = null; root.innerHTML = ''; refresh(); });
  }
  // password box + recovery-key link; onDone runs once it worked
  function unlockForm(el, onDone, label = 'UNLOCK') {
    el.innerHTML = `<input type="password" class="nt-pw" placeholder="master password" autocomplete="current-password">
      <button class="nt-go nt-open">${label}</button>
      <p class="dim"><a href="#" class="nt-rec">Forgot it? Use your recovery key</a></p>`;
    const pw = el.querySelector('.nt-pw'), btn = el.querySelector('.nt-open');
    let rec = false;
    const go = async () => {
      const v = pw.value;
      if (!v) return;
      btn.disabled = true; btn.textContent = 'UNLOCKING…';
      try { await call('notesUnlock', v, rec); onDone(); }
      catch (e) {
        const msg = /wrong/i.test(e.message) ? (rec ? "That recovery key didn't work. Check every group of letters." : "That password didn't work. Check Caps Lock, or use your recovery key.") : e.message;
        let err = el.querySelector('.nt-err'); if (!err) { err = document.createElement('p'); err.className = 'nt-err'; btn.after(err); }
        err.textContent = msg; btn.disabled = false; btn.textContent = label; pw.select();
      }
    };
    btn.addEventListener('click', go);
    pw.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    el.querySelector('.nt-rec').addEventListener('click', (e) => { e.preventDefault(); rec = true; pw.type = 'text'; pw.placeholder = 'XXXXX-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX'; pw.value = ''; pw.focus(); e.target.parentElement.textContent = 'Type your recovery key. Afterwards, set a new password in the vault settings.'; });
    setTimeout(() => pw.focus(), 50);
  }
  // the journal is locked: ask for the password in the middle of the page, then carry on
  function journalPrompt(then) {
    S.cur = null;
    if (S.sec === 'bujo') { S.sec = 'vault'; pref.set({ sec: 'vault' }); applySec(); renderBooks(); renderList(); }
    paneEl().innerHTML = `<div class="nt-center"><div class="nt-card">
      <div class="nt-kicker">${LOCK}JOURNAL</div><h2>Your journal is locked</h2>
      <p class="dim">${S.state.lockedJournal ? `${S.state.lockedJournal} journal ${S.state.lockedJournal === 1 ? 'entry is' : 'entries are'} hidden until you type your password. ` : ''}Only the dated journal entries are locked. Your everyday notes in the NOTES tab never need the password.</p>
      ${S.state.why ? `<p class="dim">Locked because ${esc(S.state.why)}.</p>` : ''}
      <div id="nt-junl" class="nt-unl"></div></div></div>`;
    unlockForm($('#nt-junl'), async () => { await loadList(); if (then) then(); else { paneEl().innerHTML = '<div class="nt-empty">Journal unlocked. Pick an entry, or start a new one.</div>'; } }, 'UNLOCK JOURNAL');
  }
  function lockButton() {
    try { const u = !!S.state?.unlocked; if (S.lastUnlocked !== undefined && S.lastUnlocked !== u) twr({ do: 'react', name: u ? 'unlock' : 'locked' }); S.lastUnlocked = u; } catch {}    const b = $('#nt-lock');
    if (b) b.textContent = S.state?.unlocked ? 'LOCK JOURNAL' : 'UNLOCK JOURNAL';
    const jt = $('#nt-jtab'); if (jt) jt.innerHTML = `${S.state?.unlocked ? LOCKO : LOCK}JOURNAL`;
    const c = $('#nt-jchip');
    if (c) c.textContent = S.state?.unlocked ? 'JOURNAL OPEN' : 'JOURNAL LOCKED';
    topLabel();
  }
  // the bar of vault chips and tools folds away like the sidebar does; its button says how things stand
  function topLabel() {
    const t = $('#nt-topt'), bar = $('.nt-top');
    if (!t || !bar) return;
    bar.classList.toggle('closed', !S.top);
    t.classList.toggle('on', !!S.top);
    t.textContent = `MORE ${S.top ? '▴' : '▾'}`;
  }

  // ---------------- the screen ----------------
  // One sidebar on the left (notebooks, then the pages inside the one you picked, with search / filter / sort) and
  // the whole rest of the window is the page you're writing. There is no READ / EDIT switch: a page is always a
  // text box you can type in, with the finished look (pictures, files, ticking to-dos) beside it.
  const pref = {
    get() { try { return JSON.parse(localStorage.getItem('hs-notes-view') || '{}'); } catch { return {}; } },
    set(p) { try { localStorage.setItem('hs-notes-view', JSON.stringify({ ...pref.get(), ...p })); } catch {} },
  };
  const SORTS = [['edited-new', 'EDITED · NEWEST'], ['edited-old', 'EDITED · OLDEST'], ['created-new', 'CREATED · NEWEST'], ['created-old', 'CREATED · OLDEST'], ['title-az', 'TITLE · A → Z'], ['title-za', 'TITLE · Z → A'], ['manual', 'MY ORDER · DRAG PAGES']];
  const FILTERS = [['all', 'ALL PAGES'], ['files', 'PICTURES / FILES'], ['todos', 'OPEN TO-DOS'], ['today', 'EDITED TODAY'], ['week', 'EDITED THIS WEEK']];
  // MY ORDER: the order you dragged pages into, remembered per notebook / section (ids only, nothing secret)
  const ORD = {
    get() { try { return JSON.parse(localStorage.getItem('hs-notes-order') || '{}'); } catch { return {}; } },
    set(k, ids) { try { localStorage.setItem('hs-notes-order', JSON.stringify({ ...ORD.get(), [k]: ids })); } catch {} },
  };
  const scopeKey = () => `${S.book}|${S.section || ''}`;
  // where journal pages live (notebook + section names only), remembered so the locked section can still show up in the tree
  const JP = {
    get() { try { const a = JSON.parse(localStorage.getItem('hs-notes-jplaces') || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } },
    set(a) { try { localStorage.setItem('hs-notes-jplaces', JSON.stringify(a)); } catch {} },
  };
  const rememberPlaces = () => {
    if (!S.state?.unlocked) return;
    const seen = new Map();
    for (const n of S.list) if (n.journal && !n.deleted) seen.set(`${n.notebook || 'Notes'} ${n.section || ''}`, [n.notebook || 'Notes', n.section || '']);
    JP.set([...seen.values()]);
  };
  const isLockPlace = (b, s) => JP.get().some(([pb, ps]) => pb === b && (s ? (ps === s || ps === '') : ps === ''));
  const lockedNow = (b, s) => b === 'journal' || (!S.state?.unlocked && isLockPlace(b, s));
  Object.assign(S, { sort: 'edited-new', filter: 'all', preview: false, adding: null, fresh: null, tok: 0 }, (() => { const v = pref.get(); return { sort: SORTS.some((x) => x[0] === v.sort) ? v.sort : 'edited-new', filter: FILTERS.some((x) => x[0] === v.filter) ? v.filter : 'all', preview: false, top: v.top === 'open', sec: ['notebook', 'why', 'vault', 'bujo', 'cal'].includes(v.sec) ? v.sec : 'notebook', beside: v.beside === true, bw: v.bw >= 25 && v.bw <= 75 ? v.bw : 50 }; })());
  // The Notes page has two tabs: NOTES (everyday pages, never locked) and JOURNAL (internally 'vault', with the bullet journal
  // ('bujo') as its second view). JOURNAL holds every password-locked page and every page titled with a date.
  // WHY I BELIEVE (tab 'why'): reasons you collect, filed in folders. It is one reserved notebook whose sections are the
  // folders, so saving, pictures, history, trash and the phone work like any other page. NOTES leaves it off the shelf.
  const WHY = 'Why I Believe';
  const SUB = ' › '; // a sub-category is stored as the page's section "Vegan › Health" (the same sign the rest of NOTES uses for "notebook › section")
  const isWhy = (n) => n.notebook === WHY && !n.journal;
  // folder names are remembered so an empty folder stays; a folder that holds pages always shows
  const WF = {
    get() { try { const a = JSON.parse(localStorage.getItem('hs-notes-why') || 'null'); if (Array.isArray(a)) return a.filter((x) => typeof x === 'string' && x); } catch {} return ['Politics', 'Vegan']; },
    set(a) { try { localStorage.setItem('hs-notes-why', JSON.stringify([...new Set(a)])); } catch {} },
    split(s) { const i = String(s).indexOf(SUB); return i < 0 ? [String(s), ''] : [s.slice(0, i), s.slice(i + SUB.length)]; },
    // [[folder, [sub-categories]]]: stored (empty ones stay) plus whatever the pages use; a sub-category always has its folder
    tree() {
      const t = new Map(), add = (s) => { const [a, b] = WF.split(s); if (!a) return; if (!t.has(a)) t.set(a, new Set()); if (b) t.get(a).add(b); };
      WF.get().forEach(add); S.list.filter((n) => isWhy(n) && !n.deleted && n.section).forEach((n) => add(n.section));
      const by = (x, y) => x.localeCompare(y);
      return [...t].sort((x, y) => by(x[0], y[0])).map(([a, set]) => [a, [...set].sort(by)]);
    },
    all() { return WF.tree().flatMap(([a, subs]) => [a, ...subs.map((b) => a + SUB + b)]); },
    tops() { return WF.tree().map((x) => x[0]); },
    subs(top) { return (WF.tree().find((x) => x[0] === top) || [0, []])[1]; },
    // a name the vault would lock as a journal / password section, or one that is taken, is refused (folders and sub-categories alike)
    word(v) {
      if (/journal|diary|password/i.test(v)) return 'THAT WORD WOULD LOCK THE FOLDER AS A JOURNAL · PICK ANOTHER NAME';
      return v.includes('›') ? 'THE › SIGN IS KEPT FOR SUB-CATEGORIES · PICK ANOTHER NAME' : '';
    },
    bad(v, not) { return WF.word(v) || (WF.tops().some((x) => x !== not && plainName(x) === plainName(v)) ? 'YOU ALREADY HAVE A FOLDER WITH THAT NAME' : ''); },
    badSub(top, v, not) { return WF.word(v) || WF.word(top) || (WF.subs(top).some((x) => x !== not && plainName(x) === plainName(v)) ? 'THAT FOLDER ALREADY HAS A SUB-CATEGORY WITH THAT NAME' : ''); },
    // the pages that sit in a folder or sub-category (a folder includes its sub-categories)
    has(n, s) { const x = n.section || ''; return x === s || x.startsWith(s + SUB); },
  };
  const inVault = (n) => !isWhy(n) && (!!n.journal || !!n.dated);
  // the JOURNAL keeps its own order, by the date in each entry's title (newest first unless you pick otherwise)
  const JSORTS = [['date-new', 'ENTRY DATE · NEWEST'], ['date-old', 'ENTRY DATE · OLDEST'], ...SORTS];
  S.jsort = JSORTS.some((x) => x[0] === pref.get().jsort) ? pref.get().jsort : 'date-new';
  const sortNow = () => (S.sec === 'vault' ? S.jsort : S.sort);
  function setSort(v) { if (S.sec !== 'vault') { S.sort = v; pref.set({ sort: v }); } else { S.jsort = v; pref.set({ jsort: v }); } }
  function fillSort() {
    const sel = $0('#nt-sort', root); if (!sel) return;
    sel.innerHTML = (S.sec === 'vault' ? JSORTS : SORTS).map(([k, l]) => `<option value="${k}">${l}</option>`).join('');
    sel.value = sortNow();
  }
  // an entry's date as a number for sorting (from its title, e.g. "Nov 3 2026", "2026-11-03", "Monday, 3 November 2026"); null if none
  const entryTime = (n) => { const d = parseJDate(n.title); return d && d.getFullYear() > 1970 ? d.getTime() : null; };
  // newest first by entry date; pages without a date in the title go after the dated ones, newest made first
  function byEntryDate(a, b, sign = -1) {
    const x = entryTime(a), y = entryTime(b);
    if (x !== null && y !== null && x !== y) return sign * (x - y);
    if ((x === null) !== (y === null)) return x === null ? 1 : -1;
    return -sign * String(b.created || '').localeCompare(String(a.created || ''));
  }
  const pool = () => S.list.filter((n) => (S.sec === 'vault' ? inVault(n) : S.sec === 'why' ? isWhy(n) : !inVault(n) && (!isWhy(n) || !!S.hits))); // (searching in NOTES finds reasons too)

  function shell() {
    root.innerHTML = `<div class="nt-app sec-${S.sec}">
      <div class="nt-sec" id="nt-sec"><button data-sec="notebook" title="Your everyday notes. Never locked.">NOTES</button><button data-sec="why" title="Arguments, facts and screenshots that back up what you believe, in folders">WHY I BELIEVE</button><button data-sec="vault" id="nt-jtab" title="Your dated journal entries and the bullet journal. Needs your password."></button><button data-sec="cal" title="Your events, to-dos and journal days">CALENDAR</button><span class="grow"></span><button class="nt-topt" id="nt-topt" title="Show or hide the vault status, accent colours, OneNote import and vault settings"></button></div>
      <div class="nt-jbar" id="nt-jbar">
        <div class="nt-jsub" id="nt-jsub"><button data-jsub="vault" title="Your dated journal entries, newest first">DATED ENTRIES</button><button data-jsub="bujo" title="Cards for daily logs, habits, moods and lists">BULLET JOURNAL</button></div>
        <button class="act" id="nt-journal" title="Start today's journal entry">NEW ENTRY</button>
        <button class="act" id="nt-cal" title="Your journal days in the CALENDAR">CALENDAR</button>
        <button class="act nt-jnav" id="nt-older" title="Open the entry before this one">‹ OLDER</button><button class="act nt-jnav" id="nt-newer" title="Open the entry after this one">NEWER ›</button>
        <span class="grow"></span>
        <button class="nt-besideb" id="nt-beside" title="Show a notebook page next to the bullet journal, both usable at once"></button>
        <button class="act" id="nt-lock">LOCK JOURNAL</button>
      </div>
      <div class="nt-top closed">
        <span class="nt-lockchip">${LOCK}ENCRYPTED</span><span class="nt-lockchip" id="nt-jchip"></span><span id="nt-copies" class="nt-copies"></span>
        <span class="grow"></span>
        <span class="nt-accl">ACCENT</span><div class="acc-row" id="nt-acc"></div>
        <button class="act" id="nt-import">⇩ IMPORT ONENOTE</button><button class="act" id="nt-vault">⚙ VAULT SETTINGS</button>
      </div>
      <div class="nt-import hidden" id="nt-imp"></div>
      <div class="nt-main" id="nt-main"><div class="nt-cols">
        <div class="nt-side">
          <div class="nt-newrow"><button class="nt-addpage" id="nt-addpage">+ NEW PAGE</button><button class="nt-addbook" id="nt-addbook">+ NEW NOTEBOOK</button><button class="nt-addbook nt-tplbtn" id="nt-tpl" title="Start a page from a ready-made layout">NEW FROM TEMPLATE</button></div>
          <div class="nt-books" id="nt-books"></div>
          <div class="nt-split" id="nt-split" title="Drag up or down to resize the notebook list and the page list (double-click resets)"></div>
          <div class="nt-phead">
            <div class="nt-where" id="nt-where"></div>
            <input type="search" id="nt-q" placeholder="search every note…">
            <div class="nt-fs"><select id="nt-filter" title="Show only some pages">${FILTERS.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select><select id="nt-sort" title="Order of the pages">${SORTS.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></div>
          </div>
          <div class="nt-list" id="nt-list"></div>
        </div>
        <div class="nt-vdiv" id="nt-vdiv" title="Drag to make the notes list narrower or wider. Drag all the way left to hide it. Double-click resets."></div>
        <div class="nt-edit" id="nt-edit">
          <div class="nt-tabs" id="nt-tabs"></div>
          <div class="nt-panes" id="nt-panes"><div class="nt-pane on" data-p="0"></div><div class="nt-pdiv" id="nt-pdiv" title="Drag to resize the two panes (double-click resets)"></div><div class="nt-pane" data-p="1"></div></div>
        </div>
      </div>
      <div class="nt-bdiv" id="nt-bdiv" title="Drag to resize the bullet journal and the page (double-click resets)"></div>
      <div class="nt-bujo hidden" id="nt-bujo"></div></div><div class="nt-calhost hidden" id="nt-calhost"></div></div>`;
    $('#nt-filter').value = S.filter; fillSort();
    // two tabs only: NOTES, and JOURNAL (which holds the dated entries and the bullet journal underneath it)
    $('#nt-sec').addEventListener('click', (e) => { const b = e.target.closest('button[data-sec]'); if (!b) return; if (b.dataset.sec === 'vault' && S.sec === 'bujo') return; setSec(b.dataset.sec); });
    $('#nt-jsub').addEventListener('click', (e) => { const b = e.target.closest('button[data-jsub]'); if (b) setSec(b.dataset.jsub); });
    $('#nt-older').addEventListener('click', () => stepEntry(1));
    $('#nt-newer').addEventListener('click', () => stepEntry(-1));
    $('#nt-beside').addEventListener('click', () => toggleBeside());
    wireBeside();
    wireSplit(); applySec(); applyHead(); wireSideEdge();
    $('#nt-topt').addEventListener('click', () => { S.top = !S.top; pref.set({ top: S.top ? 'open' : 'closed' }); topLabel(); });
    topLabel();
    $('#nt-addpage').addEventListener('click', () => newNote());
    $('#nt-addbook').addEventListener('click', async () => { await flush(); S.adding = 'book'; renderBooks(); $('#nt-books').scrollTop = 0; });
    $('#nt-journal').addEventListener('click', () => newJournal());
    $('#nt-cal').addEventListener('click', () => { window.hsCal?.journal(true); setSec('cal'); });
    $('#nt-tpl').addEventListener('click', () => templatePicker());
    $('#nt-lock').addEventListener('click', async () => {
      if (!S.state.unlocked) { if (S.sec !== 'vault') return setSec('vault'); return journalPrompt(); }
      await flush(); call('notesLock');
    });
    $('#nt-import').addEventListener('click', () => (S.state.unlocked ? importOneNote() : journalPrompt(importOneNote)));
    $('#nt-vault').addEventListener('click', vaultSettings);
    $('#nt-filter').addEventListener('change', (e) => { S.filter = e.target.value; pref.set({ filter: S.filter }); renderList(); });
    $('#nt-sort').addEventListener('change', (e) => { setSort(e.target.value); renderList(); });
    window.drawAccentRow?.($('#nt-acc'));
    // files from Explorer: onto the open page = attach them; onto the sidebar = a new page holding them
    const hasFiles = (e) => e.dataTransfer.types.includes('Files');
    const dropTarget = (el, ok, onDrop) => {
      el.addEventListener('dragover', (e) => { if (hasFiles(e) && ok()) { e.preventDefault(); el.classList.add('drop'); } });
      el.addEventListener('dragleave', (e) => { if (!el.contains(e.relatedTarget)) el.classList.remove('drop'); });
      el.addEventListener('drop', (e) => { if (!hasFiles(e)) return; e.preventDefault(); el.classList.remove('drop'); if (ok()) onDrop([...e.dataTransfer.files]); });
    };
    PANES.forEach((P, i) => dropTarget(paneEl(i), () => P.cur && !P.cur.deleted, (files) => { setActive(i); addFiles(files); }));
    wirePanes();
    dropTarget($('.nt-side'), () => S.book !== 'trash', async (files) => {
      const f = files[0]; if (!f) return;
      await newNote({ title: f.name.replace(/\.[^.]+$/, '') });
      await addFiles(files);
    });
    let qt;
    $('#nt-q').addEventListener('input', (e) => { clearTimeout(qt); qt = setTimeout(async () => { S.q = e.target.value.trim(); S.hits = S.q ? new Set(await call('notesSearch', S.q)) : null; renderList(); }, 200); });
    applyLayout(); renderAll();
  }

  async function loadList() {
    S.list = await call('notesList'); rememberPlaces(); window.hsCal?.redraw?.(); // (journal days in CALENDAR)
    if (S.book === 'journal' && S.state.unlocked) { S.book = 'all'; S.section = null; }
    if (!S.lastTried) {
      S.lastTried = true;
      try {
        const l = JSON.parse(localStorage.getItem('hs-notes-last') || 'null');
        if (l && S.sec === 'notebook' && S.shelf && S.book === 'all' && pool().some((x) => !x.deleted && (x.notebook || 'Notes') === l.b)) { S.shelf = false; S.book = l.b; S.section = l.s && pool().some((x) => !x.deleted && x.notebook === l.b && x.section === l.s) ? l.s : null; }
      } catch {}
    }
    renderBooks(); renderList(); if (!S.restored) restorePanes(); else if (!S.cur) renderEditor();
    renderTabs(); // the pinned row shows as soon as the pages are in, before any page is opened
    if (!S.list.length && !S.offered) {
      S.offered = true;
      const guess = await call('notesExportFolderGuess').catch(() => null);
      if (guess) { $('#nt-imp').classList.remove('hidden'); $('#nt-imp').innerHTML = '<b>YOUR ONENOTE EXPORT IS HERE</b> Documents\\OneNote Notes has your exported notebooks ready to bring in. <button class="act" id="nt-imp-go">IMPORT IT NOW</button>'; $('#nt-imp-go').addEventListener('click', importOneNote); }
    }
  }

  const PALETTE = ['#00ff6e', '#1de9b6', '#c6ff00', '#ffc400', '#ff8a65', '#ff4fd8', '#8ab4ff', '#b388ff'];
  const SHELF = (() => { let v = { order: [], col: {} }; try { const x = JSON.parse(localStorage.getItem('hs-notes-shelf') || '{}'); if (Array.isArray(x.order)) v.order = x.order.filter((k) => typeof k === 'string').slice(0, 300); if (x.col && typeof x.col === 'object') for (const [k, c] of Object.entries(x.col)) if (/^#[0-9a-f]{6}$/i.test(c)) v.col[k] = c; } catch {} return { get: () => v, save: () => { try { localStorage.setItem('hs-notes-shelf', JSON.stringify(v)); } catch {} } }; })();
  function color(name) { const o = SHELF.get().col[name]; if (o) return o; let h = 0; for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return PALETTE[h % PALETTE.length]; }
  // what the sidebar shows for a page (the vault's own list() makes the same thing for pages it loads)
  const previewOf = (body) => (body || '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\(hs-blob:[^)]*\)/g, '📎 $1').replace(/[#*>`~_\[\]()|-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140);
  const metaOf = (n) => ({ id: n.id, title: n.title, notebook: n.notebook, section: n.section, created: n.created, updated: n.updated, project: n.project || '', journal: !!n.journal, deleted: !!n.deleted, preview: previewOf(n.body), pics: (n.blobs || []).length, todos: (String(n.body || '').match(/^\s*([-*]|\d+\.)\s\[ \]/gm) || []).length });

  // the notebook tree: the open notebook shows its sections underneath it; pages can be dragged onto any row
  // THE SHELF: with no notebook open you see your notebooks as cover cards and nothing else; open one and the shelf
  // gives way to just its pages (sections as chips, a breadcrumb back), so the page you write on gets the room.
  const shelfNow = () => S.sec === 'notebook' && S.shelf && !S.q && !S.hits;
  function applyShelf() {
    const cols = $('.nt-cols'); if (!cols) return;
    const sh = shelfNow(), was = cols.classList.contains('shelf');
    cols.classList.toggle('shelf', sh);
    if (sh !== was) { cols.classList.remove('go-shelf', 'go-open'); void cols.offsetWidth; cols.classList.add(sh ? 'go-shelf' : 'go-open'); }
  }
  function renderShelf(live, books, jlocked, same, row) {
    const sh = shelfNow(); S.navMode = sh;
    try { localStorage.setItem('hs-notes-last', JSON.stringify(S.shelf || ['all', 'journal', 'trash'].includes(S.book) ? null : { b: S.book, s: S.section || '' })); } catch {}
    const box = $('#nt-books'); box.classList.toggle('shelf', sh);
    const adding = S.adding === 'book' ? '<input class="nt-name" id="nt-name" maxlength="60" placeholder="name your notebook, press Enter">' : '';
    let h = '';
    if (sh) {
      const when = (iso) => { const d = Date.parse(iso); if (!d) return ''; const k = Math.floor((Date.now() - d) / 864e5); return k < 1 ? 'edited today' : k === 1 ? 'edited yesterday' : k < 30 ? `edited ${k} days ago` : 'edited ' + new Date(d).toLocaleDateString(); };
      const info = {};
      for (const n of [...live].sort((a, b) => String(b.updated || '').localeCompare(String(a.updated || '')))) {
        const i = (info[n.notebook || 'Notes'] ||= { t: n.updated, titles: [] });
        if (i.titles.length < 3 && (n.title || '').trim()) i.titles.push(n.title.trim());
      }
      let i = 0;
      const card = (cls, b, name, count, foot, drop, col, lines, extra = '', ring = 0, gl = 0) => `<div class="nt-b nt-cv ${cls}" style="--i:${i++};--cc:${col};--p:${ring}%;--gl:${gl}" data-book="${esc(b)}" data-sec="" data-drop="${drop}" ${drop === 'book' ? 'draggable="true"' : ''}><div class="nt-cvt"><span>${name}</span><em>${count || ''}</em></div><div class="nt-cvp">${lines.map((t) => `<p>${esc(t)}</p>`).join('') || '<p class="dim">empty</p>'}</div><div class="nt-cvf">${foot}</div>${extra}</div>`;
      const ord = SHELF.get().order, rank = (b) => { const k = ord.indexOf(b); return k < 0 ? 1e6 : k; };
      const names = Object.keys(books).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
      const top = Math.max(1, ...names.map((b) => books[b].n));
      for (const b of names) {
        const secs = Object.keys(books[b].sec).length, lk = jlocked(b) && !S.state?.unlocked;
        const age = (Date.now() - Date.parse(info[b]?.t || '')) / 864e5;
        h += card('book', b, `${lk ? LOCK : ''}${esc(b)}`, lk ? '' : `<b>${books[b].n}</b>`,  `${secs ? `${secs} section${secs === 1 ? '' : 's'} · ` : ''}${when(info[b]?.t)}`, 'book', color(b), info[b]?.titles || [], same.has(b) ? '<button class="nt-twin book" data-twinbook title="Another notebook has almost this name. Click to merge them.">SAME NAME</button>' : '', lk ? 0 : Math.round(books[b].n / top * 100), age < 1 ? 0.4 : age < 7 ? 0.18 : 0);
      }
      h = adding + h;
      h += card('all', 'all', 'ALL NOTES', `<b>${live.length}</b>`, 'every page, newest first', '', 'var(--g)', [...live].sort((a, b) => String(b.updated || '').localeCompare(String(a.updated || ''))).map((n) => (n.title || '').trim()).filter(Boolean).slice(0, 3));
      h += card('trash', 'trash', 'TRASH', `<b>${pool().filter((n) => n.deleted).length}</b>`, 'deleted pages wait here', 'trash', 'var(--g-dim)', []);
      if (!Object.keys(books).length && !adding) h = '<div class="nt-hint">No notebooks yet. Press <b>+ NEW NOTEBOOK</b> above.</div>' + h;
    } else if (!['all', 'journal', 'trash'].includes(S.book)) {
      const b = S.book, bk = books[b] || { n: 0, sec: {} };
      const on = (s) => (S.section || null) === s;
      const chip = (s, label, count, drop) => `<div class="nt-b nt-chip ${on(s) ? 'on' : ''}" data-book="${esc(b)}" data-sec="${esc(s || '')}" data-drop="${drop}" ${s ? 'draggable="true"' : ''}>${label}<em>${count}</em></div>`;
      h = chip(null, 'ALL', bk.n, 'book') + Object.keys(bk.sec).sort().map((s) => chip(s, `<i class="nt-bar2" style="background:${color(b + s)}"></i><span>${isLockPlace(b, s) ? LOCK : ''}${esc(s)}</span>`, bk.sec[s], 'sec')).join('')
        + (S.adding === 'sec' ? '<input class="nt-name sec" id="nt-name" maxlength="60" placeholder="name the section, press Enter">' : '<div class="nt-b nt-chip add" id="nt-addsec" title="Add a section to this notebook">+ SECTION</div>');
    }
    box.innerHTML = h;
    if (sh) wireReorder(box);
    wireBooks();
  }
  function wireReorder(box) {
    const real = (el) => el.dataset.book && !['all', 'trash', 'journal'].includes(el.dataset.book);
    const zone = (el, e) => { const r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width; return x < 0.24 ? 'l' : x > 0.76 ? 'r' : ''; };
    const clear = () => box.querySelectorAll('.ins-l, .ins-r').forEach((x) => x.classList.remove('ins-l', 'ins-r'));
    box.querySelectorAll('.nt-cv.book').forEach((el) => {
      const mine = () => S.dragCont && !S.dragCont.s && real(el) && S.dragCont.b !== el.dataset.book;
      el.addEventListener('dragover', (e) => {
        if (!e.dataTransfer.types.includes('text/hs-cont') || !mine()) return;
        const z = zone(el, e); clear();
        if (!z) return; // middle of the card: the old "file it inside" drop handles it
        e.preventDefault(); e.stopImmediatePropagation(); el.classList.remove('drop'); el.classList.add('ins-' + z);
      });
      el.addEventListener('dragleave', () => el.classList.remove('ins-l', 'ins-r'));
      el.addEventListener('drop', (e) => {
        if (!mine()) return; const z = zone(el, e); clear();
        if (!z) return;
        e.preventDefault(); e.stopImmediatePropagation();
        const src = S.dragCont.b; S.dragCont = null; root.classList.remove('nt-dragging');
        const order = [...box.querySelectorAll('.nt-cv.book')].map((x) => x.dataset.book).filter((b) => b !== src);
        order.splice(order.indexOf(el.dataset.book) + (z === 'r' ? 1 : 0), 0, src);
        SHELF.get().order = order; SHELF.save(); renderBooks();
      });
    });
  }
  function renderWhy() {
    if (S.book !== WHY && S.book !== 'trash') { S.book = WHY; S.section = null; }
    S.shelf = false; S.navMode = undefined;
    const all = pool(), live = all.filter((n) => !n.deleted), box = $('#nt-books');
    const row = (b, s, label, count, drop, sub) => `<div class="nt-b ${s ? 'sec' : ''}${sub ? ' sub' : ''} ${S.book === b && (S.section || null) === s ? 'on' : ''}" data-book="${esc(b)}" data-sec="${esc(s || '')}" data-drop="${drop}">${label}<em>${count}</em></div>`;
    box.classList.remove('shelf');
    const adder = (top) => (S.adding === 'sub' && S.addTop === top ? '<input class="nt-name sec sub" id="nt-name" maxlength="60" placeholder="name the sub-category, press Enter">' : '');
    box.innerHTML = row(WHY, null, '<span>ALL REASONS</span>', live.length, 'book')
      + WF.tree().map(([top, subs]) => row(WHY, top, `<i class="nt-bar2" style="background:${color(WHY + top)}"></i><span>${esc(top)}</span><u class="nt-addsub" data-addsub="${esc(top)}" title="Add a sub-category inside ${esc(top)}">+ SUB</u>`, live.filter((n) => WF.has(n, top)).length, 'sec')
        + subs.map((sub) => row(WHY, top + SUB + sub, `<i class="nt-bar2" style="background:${color(WHY + top + sub)}"></i><span>${esc(sub)}</span>`, live.filter((n) => n.section === top + SUB + sub).length, 'sec', true)).join('') + adder(top)).join('')
      + (S.adding === 'sec' ? '<input class="nt-name sec" id="nt-name" maxlength="60" placeholder="name the folder, press Enter">' : '<div class="nt-b sec add" id="nt-addsec">+ NEW FOLDER</div>')
      + row('trash', null, '<span>TRASH</span>', all.length - live.length, 'trash');
    wireBooks();
    box.querySelectorAll('[data-addsub]').forEach((u) => u.addEventListener('click', async (e) => { e.stopPropagation(); await flush(); S.adding = 'sub'; S.addTop = u.dataset.addsub; renderBooks(); }));
  }
  // a few names to pick from (empty until you put reasons in them); nothing is added unless you click it
  const SUB_IDEAS = ['Health', 'Animals', 'Environment', 'Ethics', 'Economics', 'Personal', 'Sources', 'Questions'];
  function suggestSubs(top) {
    modal(`<h3>Suggested sub-categories for ${esc(top)}</h3><p class="dim">They start empty. Click one to add it; add as many as you like.</p><div id="sg-box" class="nt-startbtns"></div>`, (box) => {
      const draw = () => {
        const have = WF.subs(top).map(plainName), left = SUB_IDEAS.filter((x) => !have.includes(plainName(x)));
        box.querySelector('#sg-box').innerHTML = left.length ? left.map((x) => `<button class="nt-go" data-sg="${esc(x)}">+ ${esc(x)}</button>`).join('') : '<span class="dim">All of them are already there.</span>';
        box.querySelectorAll('[data-sg]').forEach((b) => b.addEventListener('click', () => { const no = WF.badSub(top, b.dataset.sg); if (no) return toast(no, true); WF.set([...WF.get(), top + SUB + b.dataset.sg]); renderBooks(); draw(); }));
      };
      draw();
    });
  }
  async function renameWhy(s) {
    const [top, sub] = WF.split(s);
    modal(`<h3>Rename ${sub ? 'sub-category' : 'folder'}</h3><input id="rn-v" maxlength="60" value="${esc(sub || top)}"><button class="nt-go" id="rn-go">RENAME</button>`, (box) => {
      const inp = box.querySelector('#rn-v'); inp.focus(); inp.select();
      const go = async () => {
        const v = inp.value.trim().replace(/\s+/g, ' ');
        if (!v || v === (sub || top)) return closeModal();
        const no = sub ? WF.badSub(top, v, sub) : WF.bad(v, top); if (no) return toast(no, true);
        const next = sub ? top + SUB + v : v, map = (x) => (x === s ? next : !sub && x.startsWith(s + SUB) ? next + x.slice(s.length) : x);
        WF.set([...WF.get().map(map), next]);
        await flush(); closeModal(); toast('RENAMING…');
        for (const m of S.list.filter((n) => isWhy(n) && n.section && map(n.section) !== n.section)) {
          const n = await call('notesGet', m.id); if (!n) continue;
          await call('notesSave', { id: n.id, title: n.title, body: n.body, blobs: n.blobs, notebook: n.notebook, section: map(n.section), journal: n.journal, jm: n.jm, keepDates: true, updated: n.updated });
        }
        if (S.book === WHY && S.section) S.section = map(S.section);
        clearPanes(); loadList();
      };
      box.querySelector('#rn-go').addEventListener('click', go);
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    });
  }
  function whyMenu(e, s) {
    const go = () => { S.book = WHY; S.section = s; renderBooks(); renderList(); };
    const [top, sub] = s ? WF.split(s) : ['', ''];
    const pages = S.list.filter((n) => isWhy(n) && !n.deleted && (sub ? n.section === s : s ? WF.has(n, s) : n.section === s));
    const addSub = async () => { await flush(); S.adding = 'sub'; S.addTop = top; renderBooks(); };
    hsMenu(e, [
      { label: 'Open', run: go },
      { label: 'Add a reason here', run: () => { go(); newNote(); } },
      s && !sub ? { label: 'New sub-category…', run: addSub } : null,
      s && !sub ? { label: 'Suggested sub-categories…', run: () => suggestSubs(top) } : null,
      s ? { label: sub ? 'Rename sub-category…' : 'Rename folder…', run: () => renameWhy(s) } : { label: 'New folder', run: async () => { await flush(); S.adding = 'sec'; renderBooks(); } },
      sub ? { label: `Move its ${pages.length} ${pages.length === 1 ? 'reason' : 'reasons'} up to “${top}”`, off: !pages.length, run: async () => {
        await flush();
        for (const m of pages) { const n = await call('notesGet', m.id); if (n) await call('notesSave', { id: n.id, title: n.title, body: n.body, blobs: n.blobs, notebook: n.notebook, section: top, journal: n.journal, jm: n.jm, keepDates: true, updated: n.updated }); }
        toast(`MOVED UP TO ${top.toUpperCase()}`); loadList();
      } } : null,
      sub ? { label: pages.length ? 'Delete sub-category (empty it first)' : 'Delete sub-category', danger: true, off: pages.length > 0, run: () => {
        WF.set(WF.get().filter((x) => x !== s)); if (S.section === s) S.section = top; toast(`${sub.toUpperCase()} DELETED`); renderBooks(); renderList();
      } } : s ? { label: `Delete folder${pages.length ? ` (${pages.length} to trash)` : ''}`, danger: true, run: async () => {
        if (pages.length && !confirm(`Delete the folder “${s}”${WF.subs(s).length ? ` and its sub-categories` : ''}? The ${pages.length} ${pages.length === 1 ? 'reason' : 'reasons'} inside go to the trash, where you can restore them.`)) return;
        await flush(); for (const n of pages) { clearNote(n.id); await call('notesDelete', n.id); }
        WF.set(WF.get().filter((x) => x !== s && !x.startsWith(s + SUB))); if (S.section && WF.has({ section: S.section }, s)) S.section = null;
        toast(`${s.toUpperCase()} DELETED`); loadList();
      } } : null,
    ].filter(Boolean), sub ? `${top} › ${sub}` : s || 'ALL REASONS');
  }
  function renderBooks() {
    if (S.sec === 'why') return renderWhy();
    const live = pool().filter((n) => !n.deleted);
    const books = {};
    for (const n of live) { const b = (books[n.notebook || 'Notes'] ||= { n: 0, sec: {} }); b.n++; if (n.section) b.sec[n.section] = (b.sec[n.section] || 0) + 1; }
    // while the journal is locked its pages are hidden, but the place they live in still shows (with a lock) inside its notebook
    if (S.sec === 'vault' && !S.state?.unlocked) for (const [pb, ps] of JP.get()) { const b = (books[pb] ||= { n: 0, sec: {} }); if (ps) b.sec[ps] ||= 0; }
    const jlocked = (b, s = null) => isLockPlace(b, s);
    const same = twinBooks(Object.keys(books));
    if (!['all', 'journal', 'trash'].includes(S.book) && !books[S.book]) books[S.book] = { n: 0, sec: {} };
    if (S.section && books[S.book] && !books[S.book].sec[S.section]) books[S.book].sec[S.section] = 0;
    const on = (b, s = null) => S.book === b && (S.section || null) === s;
    const row = (cls, b, s, label, count, drop = '') => `<div class="nt-b ${cls} ${on(b, s) ? 'on' : ''}" data-book="${esc(b)}" data-sec="${esc(s || '')}" ${drop ? `data-drop="${drop}"` : ''} ${drop === 'book' || drop === 'sec' ? 'draggable="true"' : ''}>${label}<em>${count}</em></div>`;
    // only when this laptop has never seen where the locked pages live does a single locked row stand in for them
    if (S.sec === 'notebook') return renderShelf(live, books, jlocked, same, row);
    let h = row('', 'all', null, S.sec === 'vault' ? 'ALL JOURNAL ENTRIES' : 'ALL NOTES', live.length)
      + (S.sec === 'vault' && !S.state?.unlocked && S.state?.lockedJournal && !JP.get().length ? row('', 'journal', null, `${LOCK}LOCKED PAGES`, S.state.lockedJournal) : '')
      + '<div class="nt-bhead">NOTEBOOKS</div>'
      + (S.adding === 'book' ? '<input class="nt-name" id="nt-name" maxlength="60" placeholder="name your notebook, press Enter">' : '');
    if (!Object.keys(books).length && S.adding !== 'book') h += '<div class="nt-hint">No notebooks yet. Press <b>+ NEW NOTEBOOK</b> above.</div>';
    for (const b of Object.keys(books).sort()) {
      const open = S.book === b;
      h += row('book', b, null, `<i class="nt-caret">${open ? '▾' : '▸'}</i><i class="nt-dot" style="background:${color(b)}"></i><span>${jlocked(b) ? LOCK : ''}${esc(b)}</span>${same.has(b) ? '<button class="nt-twin book" data-twinbook title="Another notebook has almost this name. Click to merge them.">SAME NAME</button>' : ''}`, jlocked(b) && !S.state?.unlocked ? '' : books[b].n, 'book');
      if (!open) continue;
      h += Object.keys(books[b].sec).sort().map((s) => row('sec', b, s, `<i class="nt-bar2" style="background:${color(b + s)}"></i><span>${isLockPlace(b, s) ? LOCK : ''}${esc(s)}</span>`, jlocked(b, s) && !S.state?.unlocked ? '' : books[b].sec[s], 'sec')).join('');
      h += S.adding === 'sec' ? '<input class="nt-name sec" id="nt-name" maxlength="60" placeholder="name the section, press Enter">' : '<div class="nt-b sec add" id="nt-addsec">+ new section in this notebook</div>';
    }
    h += row('trash', 'trash', null, 'TRASH', pool().filter((n) => n.deleted).length, 'trash');
    $('#nt-books').classList.remove('shelf'); S.navMode = undefined;
    $('#nt-books').innerHTML = h;
    wireBooks();
  }
  document.addEventListener('keydown', async (e) => {
    if (!e.altKey || e.key !== 'ArrowLeft' || S.sec !== 'notebook' || S.shelf || !root.isConnected || !root.offsetParent) return;
    e.preventDefault(); root.querySelector('[data-crumb="shelf"]')?.click();
  });
  function coverColour(b) {
    modal(`<h3>Cover colour for “${esc(b)}”</h3><div class="nt-swatches">${PALETTE.map((c) => `<button data-c="${c}" style="background:${c}" title="${c}"></button>`).join('')}</div><button class="nt-go" id="cc-reset">USE THE AUTOMATIC COLOUR</button>`, (box) => {
      const done = () => { SHELF.save(); closeModal(); renderBooks(); renderList(); };
      box.querySelectorAll('[data-c]').forEach((x) => x.addEventListener('click', () => { SHELF.get().col[b] = x.dataset.c; done(); }));
      box.querySelector('#cc-reset').addEventListener('click', () => { delete SHELF.get().col[b]; done(); });
    });
  }
  function wireBooks() {
    $$('#nt-books .nt-b[data-book]').forEach((el) => {
      el.addEventListener('click', async (e) => {
        const b = el.dataset.book, s = el.dataset.sec || null;
        if (e.target.closest('[data-twinbook]')) return mergeBookDialog(b);
        S.section = s; S.book = b; S.adding = null; S.shelf = false;
        renderBooks(); renderList();
        if (!S.state.unlocked && lockedNow(b, s)) { await flush(); journalPrompt(); }
      });
      el.addEventListener('contextmenu', (e) => bookMenu(e, el.dataset.book, el.dataset.sec || null));
      if (!el.dataset.drop) return;
      el.addEventListener('dragover', (e) => {
        const t = e.dataTransfer.types;
        if (t.includes('text/hs-note') || (t.includes('text/hs-cont') && el.dataset.drop !== 'trash' && S.dragCont && !(S.dragCont.b === el.dataset.book && (S.dragCont.s || '') === (el.dataset.sec || '')))) { e.preventDefault(); e.stopPropagation(); el.classList.add('drop'); }
      });
      el.addEventListener('dragleave', () => el.classList.remove('drop'));
      el.addEventListener('drop', (e) => {
        e.preventDefault(); e.stopPropagation(); el.classList.remove('drop');
        if (e.dataTransfer.types.includes('text/hs-cont')) { const src = S.dragCont; S.dragCont = null; root.classList.remove('nt-dragging'); if (src) moveContainer(src, { b: el.dataset.book, s: el.dataset.sec || null }); return; }
        dropPage(e.dataTransfer.getData('text/hs-note'), el.dataset.drop, el.dataset.book, el.dataset.sec);
      });
    });
    // notebooks and sections are draggable too: drop one on another notebook (or section) to file it there
    $$('#nt-books .nt-b[draggable="true"]').forEach((el) => {
      el.addEventListener('dragstart', (e) => { S.dragCont = { b: el.dataset.book, s: el.dataset.sec || null }; e.dataTransfer.setData('text/hs-cont', JSON.stringify(S.dragCont)); e.dataTransfer.effectAllowed = 'move'; root.classList.add('nt-dragging'); });
      el.addEventListener('dragend', () => { S.dragCont = null; root.classList.remove('nt-dragging'); $$('#nt-books .drop').forEach((x) => x.classList.remove('drop')); });
    });
    // a section dropped on empty space in the list becomes a notebook of its own
    const bx = $('#nt-books');
    bx.ondragover = (e) => { if (S.dragCont?.s && e.dataTransfer.types.includes('text/hs-cont') && !e.target.closest('.nt-b')) { e.preventDefault(); bx.classList.add('drop'); } };
    bx.ondragleave = (e) => { if (!bx.contains(e.relatedTarget)) bx.classList.remove('drop'); };
    bx.ondrop = (e) => { bx.classList.remove('drop'); if (S.dragCont?.s && !e.target.closest('.nt-b')) { e.preventDefault(); const src = S.dragCont; S.dragCont = null; moveContainer(src, { top: true }); } };
    $('#nt-addsec')?.addEventListener('click', async () => { await flush(); S.adding = 'sec'; renderBooks(); });
    const name = $('#nt-name');
    if (name) {
      name.focus(); name.scrollIntoView({ block: 'nearest' });
      name.addEventListener('blur', () => setTimeout(() => { if (S.adding && document.activeElement?.id !== 'nt-name') { S.adding = null; renderBooks(); } }, 200));
      name.addEventListener('keydown', async (e) => {
        if (e.key === 'Escape') { S.adding = null; return renderBooks(); }
        if (e.key !== 'Enter' || !name.value.trim()) return;
        e.preventDefault();
        const v = name.value.trim(), kind = S.adding; S.adding = null;
        startContainer(kind, v);
      });
    }
    renderWhere();
  }
  // A notebook or section only exists once it holds a page, so making one starts its first page for you.
  async function startContainer(kind, name) {
    await flush(); await dropIfEmpty();
    if (S.sec === 'why' && kind === 'sub') { // a sub-category may stay empty too
      const top = S.addTop; S.addTop = null;
      const no = WF.badSub(top, name); if (no) { toast(no, true); return renderBooks(); }
      WF.set([...WF.get(), top + SUB + name]); S.book = WHY; S.section = top + SUB + name; renderBooks(); return renderList();
    }
    if (S.sec === 'why') { // a folder may stay empty until you add a reason
      const no = WF.bad(name); if (no) { toast(no, true); return renderBooks(); }
      WF.set([...WF.get(), name]); S.book = WHY; S.section = name; renderBooks(); return renderList();
    }
    if (kind === 'book' && plainName(name) === plainName(WHY)) return setSec('why');
    if (kind === 'book') { // never start a second notebook that only differs in capitals or spaces
      const has = [...new Set(S.list.filter((n) => !n.deleted).map((n) => n.notebook || 'Notes'))].find((b) => plainName(b) === plainName(name));
      if (has) { S.shelf = false; S.book = has; S.section = null; renderBooks(); renderList(); return toast(`YOU ALREADY HAVE “${has.toUpperCase()}” · OPENED IT`); }
    }
    S.shelf = false; if (kind === 'book') { S.book = name; S.section = null; } else S.section = name;
    await newNote({ title: 'First page', start: 'body' });
  }
  function renderWhere() {
    const el = $('#nt-where');
    if (!el) return;
    const fixed = { all: S.sec === 'vault' ? 'ALL JOURNAL ENTRIES' : 'ALL NOTES', journal: 'JOURNAL', trash: 'TRASH' }[S.book];
    const home = S.sec === 'notebook' ? '<button class="nt-crumb home" data-crumb="shelf" title="Back to your notebooks (Alt+Left)">‹ SHELF</button><i>/</i>' : '';
    const bookCrumb = S.section ? `<button class="nt-crumb" data-crumb="book" style="color:${color(S.book)}" title="All sections of this notebook">${esc(S.book)}</button><i>/</i><b>${esc(S.section)}</b>` : `<b style="color:${color(S.book)}">${esc(S.book)}</b>`;
    el.innerHTML = home + (fixed ? `<b>${fixed}</b>` : bookCrumb) + `<em id="nt-count"></em>`;
    el.querySelectorAll('[data-crumb]').forEach((b) => b.addEventListener('click', async () => {
      await flush();
      if (b.dataset.crumb === 'book') { S.section = null; renderBooks(); return renderList(); }
      S.q = ''; S.hits = null; if ($('#nt-q')) $('#nt-q').value = '';
      S.shelf = true; S.book = 'all'; S.section = null; S.adding = null; renderBooks(); renderList();
    }));
    $('#nt-addpage')?.classList.toggle('hidden', S.book === 'trash');
    applyShelf();
  }
  // a page dragged from the list onto a notebook, a section or the trash
  async function dropPage(id, kind, book, section) {
    if (!id) return;
    await flush();
    if (kind === 'trash') { await call('notesDelete', id); toast('MOVED TO TRASH'); clearNote(id); return loadList(); }
    const n = PANES.find((p) => p.cur?.id === id)?.cur || ov(await call('notesGet', id));
    if (!n || n.deleted) return;
    Object.assign(n, { notebook: book, section: kind === 'sec' ? section : '' });
    await call('notesSave', { id: n.id, title: n.title, body: n.body, blobs: n.blobs, notebook: n.notebook, section: n.section, journal: n.journal });
    toast(`MOVED TO ${book.toUpperCase()}${n.section ? ` › ${n.section.toUpperCase()}` : ''}`);
    await loadList(); if (PANES.some((p) => p.cur?.id === id)) renderAll();
  }

  // Move a whole notebook or section. dest = { b, s } (into that notebook / section) or { top: true } (a section becomes a notebook).
  // A notebook filed under another notebook becomes a section of it (its own sections become "name › section").
  async function moveContainer(src, dest) {
    const sb = src.b, ss = src.s || null;
    if (!dest.top && dest.b === sb && (dest.s || null) === ss) return;
    if (!dest.top && !ss && dest.b === sb) return toast("A NOTEBOOK CAN'T GO INTO ITSELF", true);
    if (dest.top && !ss) return;
    const pages = pool().filter((n) => !n.deleted && (n.notebook || 'Notes') === sb && (!ss || n.section === ss));
    if (!pages.length) return;
    await flush();
    const target = (n) => {
      if (dest.top) return { notebook: ss, section: '' };
      return { notebook: dest.b, section: dest.s || (ss ? ss : n.section ? `${sb} › ${n.section}` : sb) };
    };
    toast('MOVING…');
    let done = 0;
    for (const m of pages) {
      const n = await call('notesGet', m.id); if (!n) continue;
      const t = target(n);
      await call('notesSave', { id: n.id, title: n.title, body: n.body, blobs: n.blobs, notebook: t.notebook, section: t.section, journal: n.journal, jm: n.jm, keepDates: true, updated: n.updated }).then(() => done++).catch(() => {});
    }
    const where = dest.top ? { b: ss, s: null } : { b: dest.b, s: dest.s || (ss ? ss : sb) };
    S.shelf = false; S.book = where.b; S.section = where.s; S.cur = null; renderEditor();
    toast(`MOVED ${done} ${done === 1 ? 'PAGE' : 'PAGES'} TO ${(dest.top ? ss : dest.b + (where.s ? ' › ' + where.s : '')).toUpperCase()}`);
    await loadList();
  }
  // "Move to…": pick a notebook (and optionally a section) from the ones that exist
  function moveDialog(title, { top = false, skipBook = null, why = false } = {}, pick) {
    const live = pool().filter((n) => !n.deleted), books = new Map();
    if (S.sec === 'why') for (const n of S.list) if (!n.deleted && !inVault(n) && !isWhy(n)) live.push(n); // a reason can go back to an everyday notebook
    if (why) books.set(WHY, new Set(WF.all()));
    for (const n of live) { const b = n.notebook || 'Notes'; if (!books.has(b)) books.set(b, new Set()); if (n.section) books.get(b).add(n.section); }
    if (!books.size) books.set('Notes', new Set());
    const names = [...books.keys()].filter((b) => b !== skipBook).sort();
    modal(`<h3>Move ${esc(title)} to…</h3>
      <label>Notebook</label><select id="mc-b">${top ? '<option value="">— its own notebook (top level) —</option>' : ''}${names.map((b) => `<option>${esc(b)}</option>`).join('')}</select>
      <label>Section inside it (optional)</label><select id="mc-s"></select>
      <button class="nt-go" id="mc-go">MOVE</button>`, (box) => {
      const bs = box.querySelector('#mc-b'), ss = box.querySelector('#mc-s');
      const fill = () => { const secs = [...(books.get(bs.value) || [])].sort(); ss.innerHTML = '<option value="">— none —</option>' + secs.map((x) => `<option>${esc(x)}</option>`).join(''); ss.disabled = !bs.value; };
      bs.addEventListener('change', fill); fill();
      box.querySelector('#mc-go').addEventListener('click', () => { const b = bs.value, s = ss.value; closeModal(); pick(b ? { b, s: s || null } : { top: true }); });
    });
  }

  // NOTES | JOURNAL (dated entries 'vault', or the bullet journal 'bujo')
  function applySec() {
    const app = root.querySelector('.nt-app');
    if (!app) return;
    const why = S.sec === 'why';
    $('#nt-addpage').textContent = why ? '+ ADD A REASON' : '+ NEW PAGE';
    $0('#nt-q', root).placeholder = why ? 'search your reasons…' : 'search every note…';
    app.classList.remove('sec-notebook', 'sec-why', 'sec-vault', 'sec-bujo', 'sec-cal'); app.classList.add(`sec-${S.sec}`);
    $$('#nt-sec button[data-sec]').forEach((b) => b.classList.toggle('on', b.dataset.sec === (S.sec === 'bujo' ? 'vault' : S.sec)));
    $$('#nt-jsub button').forEach((b) => b.classList.toggle('on', b.dataset.jsub === S.sec));
    fillSort();
    const beside = S.sec === 'bujo' && S.beside;
    $('.nt-cols').classList.toggle('hidden', (S.sec === 'bujo' && !S.beside) || S.sec === 'cal');
    const ch = $('#nt-calhost'); // CALENDAR (notes-cal.js) in its own box next to the notes
    ch.classList.toggle('hidden', S.sec !== 'cal'); $('#nt-main')?.classList.toggle('hidden', S.sec === 'cal');
    if (S.sec === 'cal') { if (window.hsCal?.mount) window.hsCal.mount(ch); else ch.innerHTML = '<div class="nt-empty">The calendar did not load.</div>'; }
    $('#nt-main')?.classList.toggle('beside', beside); app.classList.toggle('beside', beside);
    $('#nt-main')?.style.setProperty('--bw', S.bw);
    const bb = $('#nt-beside'); if (bb) bb.textContent = S.beside ? '✕ CLOSE THE SIDE PAGE' : '📖 OPEN A PAGE BESIDE';
    const bj = $('#nt-bujo');
    bj.classList.toggle('hidden', S.sec !== 'bujo');
    if (S.sec === 'bujo' && !bj.dataset.mounted) {
      bj.dataset.mounted = '1';
      if (window.hsBujo?.mount) window.hsBujo.mount(bj); else bj.innerHTML = '<div class="nt-empty">The bullet journal did not load.</div>';
    }
  }
  async function setSec(sec) {
    if (sec === S.sec) return;
    await flush();
    // CALENDAR keeps the notes as they were: open pages stay open, and going back to the same tab shows them again
    if (sec === 'cal') { S.beforeCal = S.sec; S.sec = 'cal'; pref.set({ sec: 'cal' }); applySec(); lockButton(); return; }
    if (S.sec === 'cal' && S.beforeCal === sec && sec !== 'bujo') {
      S.sec = sec; pref.set({ sec }); applySec(); lockButton();
      renderBooks(); renderList(); renderAll();
      if (sec === 'vault' && !S.state?.unlocked) journalPrompt();
      return;
    }
    S.sec = sec; pref.set({ sec });
    S.book = 'all'; S.shelf = true; S.section = null; S.q = ''; S.hits = null; PANES.forEach((p) => { p.cur = null; p.dirty = false; }); S.adding = null;
    if ($('#nt-q')) $('#nt-q').value = '';
    applySec(); lockButton();
    if (sec === 'bujo' && !S.beside) return;
    renderBooks(); renderList(); renderAll();
    if (sec === 'vault' && !S.state?.unlocked) journalPrompt();
  }
  // the line between the notebook list (above) and the page list (below): drag it, the ratio is remembered
  const SPLIT_KEY = 'hs-notes-split';
  function applySplit(h) {
    const side = $('.nt-side'), b = $('#nt-books');
    if (!side || !b) return;
    const r = h != null ? h / side.clientHeight : parseFloat(localStorage.getItem(SPLIT_KEY));
    if (!(r > 0.05 && r < 0.9)) { b.style.height = ''; b.style.maxHeight = ''; return; }
    b.style.maxHeight = 'none'; b.style.height = `${Math.round(r * side.clientHeight)}px`;
  }
  function wireSplit() {
    const bar = $('#nt-split'), side = $('.nt-side');
    applySplit();
    window.addEventListener('resize', () => applySplit());
    bar.addEventListener('dblclick', () => { localStorage.removeItem(SPLIT_KEY); applySplit(); });
    bar.addEventListener('pointerdown', (e) => {
      e.preventDefault(); try { bar.setPointerCapture(e.pointerId); } catch {} bar.classList.add('drag');
      const top = $('#nt-books').getBoundingClientRect().top;
      const move = (ev) => { const h = Math.max(50, Math.min(side.clientHeight - 170, ev.clientY - top)); applySplit(h); };
      const up = () => {
        bar.classList.remove('drag'); bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', up); bar.removeEventListener('pointercancel', up);
        try { localStorage.setItem(SPLIT_KEY, String($('#nt-books').offsetHeight / side.clientHeight)); } catch {}
      };
      bar.addEventListener('pointermove', move); bar.addEventListener('pointerup', up); bar.addEventListener('pointercancel', up);
    });
  }

  // ---------------- drag the edges: how wide the list is, how tall the toolbar is ----------------
  // kept in 'hs-notes-view': side (px, 0 = default), sideOff (list hidden), head (0 full, 1 one slim row, 2 hidden)
  function applySide(w, off) {
    const cols = $0('.nt-cols', root);
    if (!cols) return;
    cols.classList.toggle('side-off', !!off);
    if (w >= 150) cols.style.setProperty('--nt-sw', `${Math.round(w)}px`); else cols.style.removeProperty('--nt-sw');
  }
  function wireSideEdge() {
    const bar = $0('#nt-vdiv', root), cols = $0('.nt-cols', root), v = pref.get();
    applySide(v.side, v.sideOff);
    const done = () => { applySplit(); window.dispatchEvent(new Event('resize')); };
    bar.addEventListener('dblclick', () => { pref.set({ side: 0, sideOff: false }); applySide(0, false); done(); });
    bar.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      e.preventDefault(); try { bar.setPointerCapture(e.pointerId); } catch {} bar.classList.add('drag');
      const x0 = e.clientX, start = pref.get();
      let side = start.side || 0, off = !!start.sideOff, moved = false;
      const move = (ev) => {
        if (!moved && Math.abs(ev.clientX - x0) < 4) return;
        moved = true;
        const r = cols.getBoundingClientRect(), w = ev.clientX - r.left;
        off = w < 110; // pulled almost to the edge: tuck the list away (its last width is kept for later)
        if (!off) side = Math.max(150, Math.min(600, r.width - 320, w));
        applySide(side, off);
      };
      const up = () => {
        bar.classList.remove('drag'); bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', up); bar.removeEventListener('pointercancel', up);
        if (!moved && off) off = false; // a plain click on the tucked-away edge brings the list back
        else if (!moved) return;
        if (off) side = start.side || 0; // hidden: remember the width from before this drag, not the squeezed one on the way out
        applySide(side, off); pref.set({ side, sideOff: off }); done();
      };
      bar.addEventListener('pointermove', move); bar.addEventListener('pointerup', up); bar.addEventListener('pointercancel', up);
    });
  }
  const headNow = () => { const h = pref.get().head; return h === 1 || h === 2 ? h : 0; };
  function applyHead(level = headNow()) {
    const app = $0('.nt-app', root);
    if (!app) return;
    app.classList.toggle('head-1', level === 1); app.classList.toggle('head-2', level === 2);
    root.querySelectorAll('.nt-hgrip span').forEach((s) => { s.textContent = level === 2 ? '▾ SHOW TOOLS' : ''; });
  }
  // the title box must be there to type into: with the toolbar hidden, show the slim row until the page is redrawn
  function focusTitle() {
    if (headNow() === 2) applyHead(1);
    const t = $('#nt-title'); t?.focus(); return t;
  }
  // the bar under a page's toolbar: drag up for a slimmer toolbar (then none), drag down to bring it back, or click it
  function wireHeadGrip(grip) {
    if (!grip) return;
    applyHead();
    grip.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      e.preventDefault(); try { grip.setPointerCapture(e.pointerId); } catch {} grip.classList.add('drag');
      const y0 = e.clientY, from = headNow();
      let level = from, moved = false;
      const move = (ev) => {
        const dy = ev.clientY - y0;
        if (!moved && Math.abs(dy) < 6) return;
        moved = true;
        level = Math.max(0, Math.min(2, from - Math.sign(dy) * Math.ceil((Math.abs(dy) - 12) / 45)));
        applyHead(level);
      };
      const up = () => {
        grip.classList.remove('drag'); grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up);
        if (!moved) level = from ? 0 : 1;
        pref.set({ head: level }); applyHead(level);
      };
      grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
    });
    // in the one-row toolbar the mouse wheel scrolls it sideways
    const tools = grip.parentElement.querySelector('.nt-tools');
    tools?.addEventListener('wheel', (ev) => { if (tools.scrollWidth > tools.clientWidth && !ev.ctrlKey) { ev.preventDefault(); tools.scrollLeft += ev.deltaY || ev.deltaX; } }, { passive: false });
  }

  const isSectionPdf = (n) => (/: whole section \(PDF\)$/.test(n.title || '') ? 1 : 0);
  function visible() {
    let l = pool().filter((n) => (S.book === 'trash' ? n.deleted : !n.deleted));
    if (S.book === 'journal') l = l.filter((n) => n.journal);
    else if (!['all', 'trash'].includes(S.book)) l = l.filter((n) => n.notebook === S.book && (!S.section || n.section === S.section || (S.book === WHY && WF.has(n, S.section))));
    if (S.hits) l = l.filter((n) => S.hits.has(n.id));
    const day = new Date(); day.setHours(0, 0, 0, 0);
    if (S.filter === 'files') l = l.filter((n) => n.pics > 0);
    else if (S.filter === 'todos') l = l.filter((n) => n.todos > 0);
    else if (S.filter === 'today') l = l.filter((n) => new Date(n.updated) >= day);
    else if (S.filter === 'week') l = l.filter((n) => Date.now() - new Date(n.updated) < 7 * 864e5);
    if (sortNow() === 'manual') {
      const ix = new Map((ORD.get()[scopeKey()] || []).map((id, i) => [id, i])), at = (n) => (ix.has(n.id) ? ix.get(n.id) : -1); // pages you haven't placed yet go on top
      return l.sort((a, b) => (isSectionPdf(a) - isSectionPdf(b)) || (at(a) - at(b)) || String(b.updated).localeCompare(String(a.updated)));
    }
    const [by, dir] = sortNow().split('-'), sign = dir === 'new' || dir === 'za' ? -1 : 1;
    const key = (n) => (by === 'title' ? String(n.title || 'Untitled').toLowerCase() : String(by === 'created' ? n.created : n.updated));
    // the OneNote import's "whole section (PDF)" pages are only a backup picture of each section: they always go last
    if (by === 'date') return l.sort((a, b) => (isSectionPdf(a) - isSectionPdf(b)) || byEntryDate(a, b, sign));
    return l.sort((a, b) => (isSectionPdf(a) - isSectionPdf(b)) || sign * key(a).localeCompare(key(b), undefined, { numeric: true }));
  }
  function renderList() {
    if (S.sec === 'notebook' && S.navMode !== undefined && S.navMode !== shelfNow()) renderBooks();
    const l = visible(), twins = twinPages(), pins = new Set(TOP.get().pins);
    let pdfHead = false;
    const locked = S.sec === 'vault' && !S.state?.unlocked && S.state?.lockedJournal;
    const banner = locked ? `<div class="nt-lockbanner">${LOCK}<b>${S.state.lockedJournal}</b> ${S.state.lockedJournal === 1 ? 'entry is' : 'entries are'} locked in your journal. <button id="nt-banner-unlock">UNLOCK</button></div>` : '';
    $('#nt-list').innerHTML = banner + (l.length ? l.slice(0, 400).map((n) => {
      const pdf = isSectionPdf(n);
      const head = pdf && !pdfHead && l.length > 1 ? ((pdfHead = true), '<div class="nt-lhead">SECTION PDFS · BACKUP PICTURES FROM ONENOTE</div>') : '';
      const twin = twins.get(n.id) || 0;
      // two pages with the same name always say where they live, so they can be told apart
      const where = twin ? ` · ${esc(placeOf(n))}` : S.book === 'all' || S.q ? ` · ${esc(n.notebook || '')}` : (!S.section || (S.book === WHY && n.section !== S.section)) && n.section ? ` · ${esc(n.section)}` : '';
      const pin = n.deleted || n.journal || pdf ? '' : `<button class="nt-pin ${pins.has(n.id) ? 'on' : ''}" data-pin title="${pins.has(n.id) ? 'Unpin from the top' : 'Pin to the top'}">${pins.has(n.id) ? '📌' : '☆'}</button>`;
      const same = twin ? `<button class="nt-twin" data-twin title="Another page has this name. Click to merge them, or to see which is which.">SAME NAME ×${twin} · MERGE…</button>` : '';
      const date = sortNow().startsWith('created') ? `new ${when(n.created)}` : when(n.updated);
      return `${head}<div class="nt-p ${pdf ? 'pdf' : ''} ${PANES.some((p, i) => p.cur?.id === n.id && (i === S.ap || S.split)) ? 'on' : ''}" data-id="${n.id}" draggable="${S.book !== 'trash'}" tabindex="0">
        ${pin}<b>${pdf ? `📄 ${esc((n.title || '').replace(/: whole section \(PDF\)$/, ''))} · section PDF` : esc(n.title || 'Untitled')}</b><span>${date}${where}${n.pics ? ` · ${n.pics} 📎` : ''}${n.todos ? ` · ${n.todos} ☐` : ''}</span>
        ${same}${pdf ? '' : `<p>${esc(n.preview)}</p>`}</div>`;
    }).join('') : `<div class="nt-empty">${S.q ? 'Nothing matches your search.' : S.filter !== 'all' ? 'No pages match this filter. Choose “ALL PAGES”.' : S.book === 'trash' ? 'Trash is empty.' : 'No pages here yet.<br>Press <b>+ NEW PAGE</b> to write one.'}</div>`);
    $('#nt-banner-unlock')?.addEventListener('click', () => journalPrompt());
    const clearMarks = () => $$('#nt-list .drop-before, #nt-list .drop-after').forEach((x) => x.classList.remove('drop-before', 'drop-after'));
    $$('#nt-list .nt-p').forEach((el) => {
      el.addEventListener('click', (e) => {
        if (e.target.closest('[data-pin]')) return pinTop(el.dataset.id);
        if (e.target.closest('[data-twin]')) return mergePageDialog(el.dataset.id);
        openNote(el.dataset.id);
      });
      el.addEventListener('contextmenu', (e) => pageMenu(e, el.dataset.id));
      el.addEventListener('keydown', (e) => { if (e.key === 'Delete') { e.preventDefault(); removePage(el.dataset.id); } else if (e.key === 'Enter') openNote(el.dataset.id); });
      el.addEventListener('dragstart', (e) => { S.dragId = el.dataset.id; e.dataTransfer.setData('text/hs-note', el.dataset.id); e.dataTransfer.effectAllowed = 'move'; root.classList.add('nt-dragging'); });
      el.addEventListener('dragend', () => { S.dragId = null; clearMarks(); root.classList.remove('nt-dragging'); });
      el.addEventListener('dragover', (e) => {
        if (!S.dragId || S.dragId === el.dataset.id || S.book === 'trash') return;
        e.preventDefault(); clearMarks();
        const r = el.getBoundingClientRect();
        el.classList.add(e.clientY > r.top + r.height / 2 ? 'drop-after' : 'drop-before');
      });
      el.addEventListener('dragleave', () => el.classList.remove('drop-before', 'drop-after'));
      el.addEventListener('drop', (e) => {
        if (!S.dragId || S.book === 'trash') return;
        e.preventDefault(); e.stopPropagation();
        const r = el.getBoundingClientRect(), after = e.clientY > r.top + r.height / 2, id = S.dragId;
        clearMarks(); reorder(id, el.dataset.id, after);
      });
    });
    const lst = $('#nt-list');
    lst.ondragover = (e) => { if (S.dragId && !e.target.closest('.nt-p') && S.book !== 'trash') e.preventDefault(); };
    lst.ondrop = (e) => { if (S.dragId && !e.target.closest('.nt-p') && S.book !== 'trash') { e.preventDefault(); reorder(S.dragId, null, true); } }; // dropped below the last page
    renderWhere();
    const c = $('#nt-count'); if (c) c.textContent = ` ${l.length} ${l.length === 1 ? 'page' : 'pages'}`;
  }

  // drag a page to a new spot in the list; the list switches to MY ORDER by itself
  // fire a twr event (mascot); never throws
  const twr = (detail) => { try { document.dispatchEvent(new CustomEvent('twr', { detail })); } catch {} };
  // tow: remember where an element was, re-render, then ask the rabbit to tow the new node from there to its new spot
  const towFrom = (el) => { try { return el ? el.getBoundingClientRect() : null; } catch { return null; } };
  const towTo = (from, el) => { try { if (!from || !el) return; const to = el.getBoundingClientRect(); if (Math.hypot(to.left - from.left, to.top - from.top) < 8) return; twr({ do: 'tow', el, from, to }); } catch {} };
  const pageEl = (id) => { try { return [...document.querySelectorAll('#nt-list .nt-p')].find((e) => e.dataset.id === id) || null; } catch { return null; } };
  function reorder(id, refId, after) {
    if (S.q || S.filter !== 'all') return toast('CLEAR THE SEARCH AND FILTER FIRST, THEN DRAG', true);
    const from = towFrom(pageEl(id));
    const ids = visible().map((n) => n.id).filter((x) => x !== id);
    let k = refId ? ids.indexOf(refId) : ids.length;
    if (k < 0) k = ids.length; else if (after && refId) k++;
    ids.splice(k, 0, id);
    ORD.set(scopeKey(), ids);
    if (sortNow() !== 'manual') { setSort('manual'); fillSort(); toast('SORT SET TO “MY ORDER”: DRAG PAGES ANYWHERE'); }
    renderList(); towTo(from, pageEl(id));
  }
  const moveTo = (id, where) => { // 'top' | 'bottom'
    if (S.q || S.filter !== 'all') return toast('CLEAR THE SEARCH AND FILTER FIRST', true);
    const ids = visible().map((n) => n.id).filter((x) => x !== id);
    const from = towFrom(pageEl(id));
    ORD.set(scopeKey(), where === 'top' ? [id, ...ids] : [...ids, id]);
    if (sortNow() !== 'manual') { setSort('manual'); fillSort(); }
    renderList(); towTo(from, pageEl(id));
  };
  async function trashPage(id) {
    await flush();
    clearNote(id);
    await call('notesDelete', id); twr({ do: 'react', name: 'deleted' }); toast('MOVED TO TRASH · RESTORE IT FROM THE TRASH FOLDER');
    await loadList();
  }
  async function removePage(id) {
    const n = S.list.find((x) => x.id === id);
    if (!n) return;
    if (n.deleted) { if (!confirm('Delete this page forever? It also disappears from the SSD and server copies.')) return; clearNote(id); await call('notesDelete', id, true); return loadList(); }
    return trashPage(id);
  }
  function pageMenu(e, id) {
    const n = S.list.find((x) => x.id === id);
    if (!n) return;
    const title = n.title || 'Untitled';
    if (n.deleted) return hsMenu(e, [
      { label: 'Restore', run: async () => { await call('notesRestore', id); toast('RESTORED'); loadList(); } },
      { label: 'Delete forever', danger: true, run: () => removePage(id) },
    ], title);
    hsMenu(e, [
      { label: 'Open', run: () => openNote(id) },
      { label: isPinned(id) ? 'Unpin from top' : 'Pin to top', off: !isPinned(id) && !canPinId(id), run: () => pinTop(id) },
      { label: 'Open in the other pane', run: () => sendToOther(id) },
      { label: 'Rename', run: async () => { await openNote(id); focusTitle()?.select(); } },
      { label: 'Move to…', run: () => moveDialog(`“${title}”`, { why: S.sec !== 'vault' }, (d) => dropPage(id, d.s ? 'sec' : 'book', d.b, d.s || '')) },
      { label: 'Merge into…', run: () => mergePageDialog(id) },
      { label: 'Move / lock options…', run: async () => { await openNote(id); if (S.cur) move(S.cur); } },
      { label: 'Earlier versions…', run: async () => { await openNote(id); if (S.cur) history(S.cur); } },
      '-',
      { label: 'Move to top of list', run: () => moveTo(id, 'top') },
      { label: 'Move to bottom of list', run: () => moveTo(id, 'bottom') },
      { label: 'Save as template…', run: async () => { await openNote(id); await flush(); if (S.cur) saveTemplate(S.cur); } },
      { label: 'Copy title', run: () => { navigator.clipboard.writeText(title).catch(() => {}); twr({ do: 'react', name: 'copied' }); } },
      '-',
      { label: 'Delete (to trash)', danger: true, run: () => removePage(id) },
    ], title);
  }
  // a notebook, a section or the trash, right-clicked in the tree
  function bookMenu(e, b, s) {
    if (S.sec === 'why' && b === WHY) return whyMenu(e, s);
    if (b === 'all' || b === 'journal') return hsMenu(e, [{ label: 'New page', run: () => newNote() }], b === 'all' ? 'ALL NOTES' : 'LOCKED PAGES');
    if (b === 'trash') {
      const gone = pool().filter((n) => n.deleted); // only what this tab's trash shows
      return hsMenu(e, [{ label: `Restore everything (${gone.length})`, off: !gone.length, run: async () => { for (const n of gone) await call('notesRestore', n.id); toast('RESTORED'); loadList(); } },
        { label: 'Empty the trash forever', danger: true, off: !gone.length, run: async () => { if (!confirm(`Delete ${gone.length} pages forever? They also disappear from the SSD and server copies.`)) return; for (const n of gone) await call('notesDelete', n.id, true); clearPanes(); loadList(); } }], 'TRASH');
    }
    const pages = S.list.filter((n) => !n.deleted && n.notebook === b && (!s || n.section === s));
    const locked = !S.state?.unlocked && lockedNow(b, s);
    hsMenu(e, [
      { label: 'Open', run: () => $$('#nt-books .nt-b').find((x) => x.dataset.book === b && (x.dataset.sec || null) === s)?.click() },
      locked ? { label: 'Unlock the journal…', run: () => { S.shelf = false; S.book = b; S.section = s; renderBooks(); renderList(); journalPrompt(); } } : { label: 'New page here', run: async () => { S.shelf = false; S.book = b; S.section = s; await newNote(); } },
      { label: 'Move to…', off: locked, run: () => moveDialog(`“${s || b}”`, { top: !!s, skipBook: s ? null : b }, (d) => moveContainer({ b, s }, d)) },
      s ? null : { label: 'Cover colour…', run: () => coverColour(b) },
      s ? null : { label: 'New section in this notebook', off: locked, run: async () => { S.shelf = false; S.book = b; S.section = null; await flush(); S.adding = 'sec'; renderBooks(); } },
      '-',
      { label: s ? 'Rename section…' : 'Rename notebook…', off: locked, run: () => renameContainer(b, s) },
      s ? null : { label: 'Merge notebook into…', off: locked, run: () => mergeBookDialog(b) },
      { label: `Delete ${s ? 'section' : 'notebook'} (${pages.length} ${pages.length === 1 ? 'page' : 'pages'} to trash)`, danger: true, off: locked || !pages.length, run: async () => {
        if (!confirm(`Move all ${pages.length} pages in “${s || b}” to the trash? You can restore them from the trash.`)) return;
        await flush(); clearPanes(); for (const n of pages) await call('notesDelete', n.id);
        if (S.book === b) { S.book = 'all'; S.section = null; S.shelf = true; }
        toast(`${(s || b).toUpperCase()} MOVED TO TRASH`); renderEditor(); loadList();
      } },
    ].filter(Boolean), s ? `${b} › ${s}` : b);
  }
  function renameContainer(b, s) {
    modal(`<h3>Rename ${b === WHY ? 'folder' : s ? 'section' : 'notebook'}</h3><input id="rn-v" maxlength="60" value="${esc(s || b)}"><button class="nt-go" id="rn-go">RENAME</button>`, (box) => {
      const inp = box.querySelector('#rn-v'); inp.focus(); inp.select();
      const go = async () => {
        const v = inp.value.trim();
        if (!v || v === (s || b)) return closeModal();
        if (b === WHY) { const no = WF.bad(v, s); if (no) return toast(no, true); WF.set([...WF.get().filter((x) => x !== s), v]); }
        else if (!s && plainName(v) === plainName(WHY)) return toast('THAT NAME BELONGS TO THE WHY I BELIEVE TAB', true);
        await flush(); closeModal(); toast('RENAMING…');
        for (const m of S.list.filter((n) => n.notebook === b && (!s || n.section === s))) {
          const n = await call('notesGet', m.id); if (!n) continue;
          await call('notesSave', { id: n.id, title: n.title, body: n.body, blobs: n.blobs, notebook: s ? n.notebook : v, section: s ? v : n.section, journal: n.journal, jm: n.jm, keepDates: true, updated: n.updated });
        }
        if (S.book === b) { if (s) S.section = v; else S.book = v; }
        clearPanes(); loadList();
      };
      box.querySelector('#rn-go').addEventListener('click', go);
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    });
  }

  // ---------------- same name + merge ----------------
  const plainName = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
  // looser: "HYPERSPACE", "Hyperspace notes" and "Hyperspace (new copy, 27 Nov)" all count as the same name
  const nameKey = (s) => {
    const k = plainName(s).replace(/ \(new copy[^)]*\)$/, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    return k.replace(/ (notes?|copy)$/, '') || k || plainName(s);
  };
  const GENERIC = new Set(['', 'untitled', 'first page']);
  const comparable = (n) => !n.deleted && !n.dated && !isSectionPdf(n) && !GENERIC.has(plainName(n.title));
  const placeOf = (n) => `${n.notebook || 'Notes'}${n.section ? ` › ${n.section}` : ''}`;
  // page id → how many pages share its name (only pages that share one)
  function twinPages() {
    const by = new Map();
    for (const n of S.list) if (comparable(n)) { const k = nameKey(n.title); if (!by.has(k)) by.set(k, []); by.get(k).push(n.id); }
    const out = new Map();
    for (const ids of by.values()) if (ids.length > 1) for (const id of ids) out.set(id, ids.length);
    return out;
  }
  function twinBooks(names) {
    const by = new Map();
    for (const b of names) { const k = nameKey(b); if (!by.has(k)) by.set(k, []); by.get(k).push(b); }
    return new Set([...by.values()].filter((l) => l.length > 1).flat());
  }
  const plainError = (e) => String(e.message || e).replace(/^Error invoking remote method 'api': (Error: )?/, '');
  // save what's typed, then take both pages off the screen, so an old copy can never be saved over the merged text
  async function releasePanes(ids) {
    await flush();
    if (PANES.some((p) => p.dirty && (!ids || ids.includes(p.cur?.id))) || [...PEND.keys()].some((id) => !ids || ids.includes(id))) throw new Error('your latest typing is not saved yet: try again in a moment');
    PANES.forEach((p) => { if (!ids || ids.includes(p.cur?.id)) { p.cur = null; p.dirty = false; } });
    renderAll();
  }
  function mergePageDialog(id) {
    const a = S.list.find((x) => x.id === id);
    if (!a || a.deleted) return;
    // journal pages only merge with journal pages: they are locked with a different key
    const others = S.list.filter((n) => n.id !== id && !n.deleted && !isSectionPdf(n) && !!n.journal === !!a.journal)
      .sort((x, y) => String(y.updated).localeCompare(String(x.updated)));
    if (!others.length) return toast('THERE IS NO OTHER PAGE TO MERGE IT WITH', true);
    const same = comparable(a) ? others.filter((n) => comparable(n) && nameKey(n.title) === nameKey(a.title)) : [];
    const opt = (n) => `<option value="${n.id}">${esc(n.title || 'Untitled')}  ·  ${esc(placeOf(n))}  ·  edited ${esc(when(n.updated))}</option>`;
    const card = (n, tag) => `<div class="nt-mcard"><small>${tag}</small><b>${esc(n.title || 'Untitled')}</b><span>${esc(placeOf(n))} · edited ${esc(when(n.updated))}</span><p>${esc(n.preview || 'empty page')}</p></div>`;
    modal(`<h3>Merge two pages</h3>
      <p class="dim">The text of the first page is added to the bottom of the second one. The first then goes to the Trash, and a safety copy of both is kept. Nothing is erased.</p>
      <div id="mg-a">${card(a, 'THIS PAGE')}</div>
      <label>Merge it into</label><select id="mg-to">${same.length ? `<optgroup label="Same name">${same.map(opt).join('')}</optgroup>` : ''}<optgroup label="Other pages">${others.filter((n) => !same.includes(n)).map(opt).join('')}</optgroup></select>
      <div id="mg-b"></div>
      <button class="nt-go" id="mg-go">MERGE</button>
      <button class="nt-go ghost" id="mg-flip">⇅ KEEP THIS PAGE INSTEAD</button>
      <button class="nt-go ghost" id="mg-ren">NO, JUST RENAME THIS PAGE</button>`, (box) => {
      const sel = box.querySelector('#mg-to');
      let flip = false;
      const other = () => others.find((n) => n.id === sel.value);
      const draw = () => {
        box.querySelector('#mg-a').innerHTML = card(a, flip ? 'THIS PAGE · STAYS' : 'THIS PAGE · GOES TO TRASH AFTER');
        box.querySelector('#mg-b').innerHTML = card(other(), flip ? 'GOES TO TRASH AFTER' : 'STAYS, WITH BOTH TEXTS');
      };
      sel.addEventListener('change', draw); draw();
      box.querySelector('#mg-flip').addEventListener('click', () => { flip = !flip; draw(); });
      box.querySelector('#mg-ren').addEventListener('click', async () => { closeModal(); await openNote(id); focusTitle()?.select(); });
      box.querySelector('#mg-go').addEventListener('click', async (e) => {
        const from = flip ? sel.value : id, into = flip ? id : sel.value;
        e.target.disabled = true; e.target.textContent = 'MERGING…';
        try {
          await releasePanes([from, into]);
          await call('notesMerge', from, into);
          const v = TOP.get();
          if (v.pins.includes(from)) { v.pins = [...new Set(v.pins.map((x) => (x === from ? into : x)))]; TOP.set(v); }
          S.tabs = S.tabs.filter((x) => x !== from); S.hist = S.hist.filter((x) => x !== from); persist();
          closeModal(); await loadList(); await openNote(into);
          toast('MERGED · THE OTHER PAGE IS IN THE TRASH');
        } catch (er) { toast(`NOT MERGED: ${plainError(er)}`, true); closeModal(); loadList(); }
      });
    });
  }
  function mergeBookDialog(b) {
    const names = [...new Set(pool().filter((n) => !n.deleted).map((n) => n.notebook || 'Notes'))].filter((x) => x !== b).sort();
    if (!names.length) return toast('THERE IS NO OTHER NOTEBOOK TO MERGE IT WITH', true);
    const same = names.filter((x) => nameKey(x) === nameKey(b));
    const count = (x) => S.list.filter((n) => !n.deleted && (n.notebook || 'Notes') === x).length;
    const opt = (x) => `<option value="${esc(x)}">${esc(x)}  ·  ${count(x)} ${count(x) === 1 ? 'page' : 'pages'}</option>`;
    modal(`<h3>Merge notebook “${esc(b)}”</h3>
      <p class="dim">All ${count(b)} of its pages move into the notebook you pick, sections included. Every page stays its own page, and a safety copy of each is kept.</p>
      <label>Merge it into</label><select id="mb-to">${same.length ? `<optgroup label="Same name">${same.map(opt).join('')}</optgroup>` : ''}<optgroup label="Other notebooks">${names.filter((x) => !same.includes(x)).map(opt).join('')}</optgroup></select>
      <button class="nt-go" id="mb-go">MERGE NOTEBOOKS</button>
      <button class="nt-go ghost" id="mb-ren">NO, JUST RENAME “${esc(b)}”</button>`, (box) => {
      box.querySelector('#mb-ren').addEventListener('click', () => { closeModal(); renameContainer(b, null); });
      box.querySelector('#mb-go').addEventListener('click', async (e) => {
        const into = box.querySelector('#mb-to').value;
        // locked pages are not loaded: moving without them would leave them behind under the old name
        S.state = await call('notesState');
        if (!S.state.unlocked && S.state.lockedJournal) { closeModal(); toast('UNLOCK THE JOURNAL FIRST, SO NO LOCKED PAGE IS LEFT BEHIND', true); return journalPrompt(() => mergeBookDialog(b)); }
        e.target.disabled = true; e.target.textContent = 'MERGING…';
        try {
          await releasePanes(null);
          const r = await call('notesMergeBook', b, into);
          S.shelf = false; S.book = into; S.section = null; closeModal(); await loadList();
          toast(`MOVED ${r.moved} ${r.moved === 1 ? 'PAGE' : 'PAGES'} INTO ${into.toUpperCase()}`);
        } catch (er) { toast(`NOT MERGED: ${plainError(er)}`, true); closeModal(); loadList(); }
      });
    });
  }

  // ---------------- one page ----------------
  // S.cur is THE page on screen, and it is never swapped for a copy: typing changes it in place, saving only adds
  // what the vault decides (dates). (The old code swapped it after each save, so later typing went into a stale copy.)
  async function openNote(id) {
    if (S.sec === 'cal') { const m = S.list.find((x) => x.id === id); await setSec(m && inVault(m) ? 'vault' : m && isWhy(m) ? 'why' : 'notebook'); } // (a page opened from the calendar or FIND: show it)
    const other = PANES.findIndex((p, i) => i !== S.ap && p.cur?.id === id && (i === 0 || S.split));
    if (other >= 0) { setActive(other); $('#nt-body')?.focus(); return; } // already open in the other pane: go there
    if (S.cur?.id === id) { $('#nt-body')?.focus(); return; }
    const tok = ++S.tok;
    const prevId = S.cur?.id;
    await flush(); await dropIfEmpty();
    // usage log lives in the main process (the side dock is another window); fall back to local storage if that call fails
    hs.call('notesUse', id).catch(() => { try { const u = JSON.parse(localStorage.getItem('hs-notes-use') || '{}'); (u[id] = (u[id] || []).filter((t) => Date.now() - t < 36 * 36e5)).push(Date.now()); localStorage.setItem('hs-notes-use', JSON.stringify(u)); } catch {} });
    const n = ov(await call('notesGet', id));
    if (!n || tok !== S.tok) return;
    if (prevId && prevId !== id && !S.noHist) { S.hist.push(prevId); if (S.hist.length > 50) S.hist.shift(); }
    S.noHist = false;
    S.cur = n; S.dirty = false; S.shelf = false;
    S.preview = /^```budget\s*$/im.test(n.body || ''); // every page opens ready to type; a budget page opens as the budget (its boxes are typed into directly)
    S.toEnd = n.id; // and a page you open starts at the bottom, where the newest writing is
    renderList(); renderEditor();
    if (!n.deleted) $('#nt-body')?.focus();
  }
  // the page you just made and left without typing anything goes away by itself (never one with a title, text or files)
  async function dropIfEmpty() {
    const c = S.cur;
    if (!c || c.deleted || S.fresh !== c.id) return;
    if (String(c.title || '').trim() || String(c.body || '').trim() || (c.blobs || []).length) { S.fresh = null; return; }
    S.fresh = null; S.cur = null;
    await call('notesDelete', c.id, true).catch(() => {});
    S.list = S.list.filter((x) => x.id !== c.id); renderBooks(); renderList();
  }

  // ---------------- two panes, note tabs, split screen ----------------
  // PANES[0] is always there; PANES[1] shows only in SPLIT mode (side by side, or stacked). One pane is ACTIVE (bright border):
  // clicking a page in the list loads it there, and S.cur / S.dirty / the scoped $('#nt-body') etc. all mean that pane.
  function paneEl(i = S.ap) { return root.querySelector(`.nt-pane[data-p="${i}"]`); }
  function persist() {
    try { localStorage.setItem(PK, JSON.stringify({ tabs: S.tabs, split: S.split, stack: S.stack, pr: S.pr, ap: S.ap, a: [PANES[0].cur?.id || null, PANES[1].cur?.id || null] })); } catch {}
  }
  function setActive(i) {
    if (i === S.ap || (i === 1 && !S.split)) return;
    S.ap = i;
    $0('.nt-panes', root)?.querySelectorAll('.nt-pane').forEach((el) => el.classList.toggle('on', +el.dataset.p === i));
    renderList(); renderTabs(); persist();
  }
  function applyLayout() {
    const box = $0('#nt-panes', root);
    if (!box) return;
    box.classList.toggle('split', S.split); box.classList.toggle('stack', S.stack);
    box.style.setProperty('--pr', S.pr);
    box.querySelectorAll('.nt-pane').forEach((el) => el.classList.toggle('on', +el.dataset.p === S.ap));
    persist();
  }
  // draw every visible pane (the second one is emptied when SPLIT is off, so its ids never clash)
  function renderAll() {
    const keep = S.ap;
    for (const i of S.split ? [0, 1] : [0]) { S.ap = i; renderEditor(); }
    S.ap = keep;
    if (!S.split) { const e = paneEl(1); if (e) e.innerHTML = ''; }
    renderTabs(); persist();
  }
  function clearNote(id) { // a page was trashed / deleted: close it wherever it is open
    clearPending(id, true);
    S.tabs = S.tabs.filter((x) => x !== id);
    let any = false;
    PANES.forEach((p) => { if (p.cur?.id === id) { p.cur = null; p.dirty = false; any = true; } });
    if (any) renderAll(); else renderTabs();
    persist();
  }
  function clearPanes() { PANES.forEach((p) => { p.cur = null; p.dirty = false; }); renderAll(); }
  function emptyPaneHTML() {
    const recent = S.list.filter((n) => !n.deleted && !isSectionPdf(n) && !PANES.some((p) => p.cur?.id === n.id)).sort((x, y) => String(y.updated).localeCompare(String(x.updated))).slice(0, 6);
    return `<div class="nt-empty big nt-start"><h2>${S.stack ? 'Lower' : 'Right'} pane</h2><p class="dim">Click any page in the list to open it here, drag one onto this pane, or right-click a page and choose <b>Open in the other pane</b>.</p>
      ${recent.length ? `<div class="nt-recent">${recent.map((n) => `<button data-open="${n.id}"><b>${esc(n.title || 'Untitled')}</b><span>${when(n.updated)}</span></button>`).join('')}</div>` : ''}</div>`;
  }
  async function toggleSplit() {
    await flush();
    if (S.split) {
      S.split = false;
      if (S.ap === 1 && PANES[1].cur) PANES[0].cur = PANES[1].cur; // keep the page you were on
      PANES[1].cur = null; PANES[1].dirty = false; S.ap = 0;
    } else {
      S.split = true; S.ap = 1;
      toast(`SPLIT ON \u00b7 CLICK A PAGE IN THE LIST TO OPEN IT IN THE ${S.stack ? 'LOWER' : 'RIGHT'} PANE`);
    }
    applyLayout(); renderAll(); renderList();
  }
  async function swapPanes() {
    if (!S.split) return;
    await flush();
    [PANES[0].cur, PANES[1].cur] = [PANES[1].cur, PANES[0].cur];
    applyLayout(); renderAll(); renderList();
  }
  async function sendToOther(id) {
    await flush();
    if (!S.split) { S.split = true; S.ap = 0; applyLayout(); renderAll(); }
    setActive(S.ap === 0 ? 1 : 0);
    return openNote(id);
  }
  function pact(a) {
    if (a === 'split') toggleSplit();
    else if (a === 'swap') swapPanes();
    else if (a === 'stack') { S.stack = !S.stack; applyLayout(); renderTabs(); }
  }
  function wirePact(el) { el.querySelectorAll('[data-pact]').forEach((b) => b.addEventListener('click', () => pact(b.dataset.pact))); }
  async function restorePanes() {
    S.restored = true;
    if (S.split) {
      for (const i of [0, 1]) {
        const id = (SAVED.a || [])[i];
        if (id && S.list.some((x) => x.id === id && !x.deleted)) { const n = ov(await call('notesGet', id).catch(() => null)); if (n && !n.deleted) PANES[i].cur = n; }
      }
      if (PANES.some((p) => p.cur)) S.shelf = false;
      renderAll(); renderBooks(); renderList();
    } else if (!S.cur) renderEditor();
  }

  // ---------------- PINNED PAGES: only what you pin, in the order you drag them ----------------
  // localStorage 'hs-notes-top' = { pins: [ids], use: {…} }. Page ids only, nothing secret. (Until 0.42 this strip was
  // "TOP 3" and filled itself with the pages opened most often; `use` is the old tally, kept but no longer read.)
  const TOP = {
    get() { try { const v = JSON.parse(localStorage.getItem('hs-notes-top') || '{}'); return { ...v, pins: Array.isArray(v.pins) ? [...new Set(v.pins.filter((x) => typeof x === 'string'))] : [] }; } catch { return { pins: [] }; } },
    set(v) { try { localStorage.setItem('hs-notes-top', JSON.stringify(v)); } catch {} },
  };
  // the pins that can be shown right now (a trashed or locked page keeps its pin and comes back with it)
  const pinned = () => TOP.get().pins.filter((id) => S.list.some((x) => x.id === id && !x.deleted && !x.journal));
  const isPinned = (id) => TOP.get().pins.includes(id);
  const canPinId = (id) => { const n = PANES.find((p) => p.cur?.id === id)?.cur || S.list.find((x) => x.id === id); return !!n && !n.journal && !n.deleted; };
  function pinTop(id) {
    if (!id) return;
    const v = TOP.get();
    if (v.pins.includes(id)) { v.pins = v.pins.filter((x) => x !== id); toast('UNPINNED'); }
    else {
      if (!canPinId(id)) return toast('JOURNAL PAGES STAY OUT OF THE PINNED ROW', true);
      v.pins.push(id); toast('PINNED TO THE TOP');
    }
    TOP.set(v); renderTabs(); renderList();
  }
  // put pin `id` just before or after pin `ref` (ref null = at the end); a page that wasn't pinned gets pinned there
  function movePin(id, ref, after) {
    if (!id || id === ref || (!isPinned(id) && !canPinId(id))) return;
    const v = TOP.get(), rest = v.pins.filter((x) => x !== id);
    let k = ref ? rest.indexOf(ref) : rest.length;
    if (k < 0) k = rest.length; else if (ref && after) k++;
    rest.splice(k, 0, id);
    v.pins = rest; TOP.set(v); renderTabs(); renderList();
  }
  function nudgePin(id, step) {
    const shown = pinned(), k = shown.indexOf(id), ref = shown[k + step];
    if (k >= 0 && ref) movePin(id, ref, step > 0);
  }
  function pinMenu(e, id) {
    const shown = pinned(), k = shown.indexOf(id);
    window.hsMenu?.(e, [
      { label: isPinned(id) ? 'Unpin from top' : 'Pin to top', off: !isPinned(id) && !canPinId(id), run: () => pinTop(id) },
      k > 0 ? { label: 'Move left', run: () => nudgePin(id, -1) } : null,
      k >= 0 && k < shown.length - 1 ? { label: 'Move right', run: () => nudgePin(id, 1) } : null,
      { label: 'Open', run: () => openNote(id) },
    ].filter(Boolean), tabTitle(id).slice(0, 40));
  }
  function top3Html() {
    const list = pinned(), cur = S.cur?.id, offer = !!cur && canPinId(cur) && !isPinned(cur);
    if (!list.length && !offer) return '';
    return `<div class="nt-top3" title="Your pinned pages. Drag to put them in order, press × or right-click to unpin.">`
      + `<span class="nt-top3l">PINNED</span>${list.map((id, k) => `<button class="nt-top3b ${cur === id ? 'on' : ''}" draggable="true" data-top="${id}" data-k="${k + 1}" aria-label="${esc(tabTitle(id))}"><i>📌</i><span>${esc(tabTitle(id).slice(0, 18))}</span><em data-unpin title="Unpin">×</em></button>`).join('')}`
      + (offer ? '<button class="nt-top3pin" data-toppin title="Pin the page you are on to this row">☆ PIN THIS PAGE</button>' : '')
      + '</div>';
  }
  // dragging inside the pinned row (or dropping a page from the list onto it)
  function wirePinDrag(tabs) {
    const types = (e) => e.dataTransfer.types.includes('text/hs-pin') || e.dataTransfer.types.includes('text/hs-note');
    const marks = () => tabs.querySelectorAll('.pin-before, .pin-after').forEach((x) => x.classList.remove('pin-before', 'pin-after'));
    const side = (e, b) => { const r = b.getBoundingClientRect(); return e.clientX > r.left + r.width / 2; };
    tabs.addEventListener('dragstart', (e) => {
      const b = e.target.closest?.('[data-top]'); if (!b) return;
      e.dataTransfer.setData('text/hs-pin', b.dataset.top); e.dataTransfer.effectAllowed = 'move'; S.dragPin = b.dataset.top; t3Hide();
    });
    tabs.addEventListener('dragend', () => { S.dragPin = null; marks(); });
    tabs.addEventListener('dragover', (e) => {
      if (!types(e) || !e.target.closest('.nt-top3')) return;
      e.preventDefault(); marks();
      const b = e.target.closest('[data-top]'); if (b) b.classList.add(side(e, b) ? 'pin-after' : 'pin-before');
    });
    tabs.addEventListener('drop', (e) => {
      if (!types(e) || !e.target.closest('.nt-top3')) return;
      e.preventDefault(); e.stopPropagation();
      const id = e.dataTransfer.getData('text/hs-pin') || e.dataTransfer.getData('text/hs-note'), b = e.target.closest('[data-top]'), after = b ? side(e, b) : false;
      marks(); S.dragPin = null; movePin(id, b?.dataset.top || null, after);
    });
  }

  // pinned page hover preview: title, the first ~3 lines and when it was last edited. Uses only what is already loaded here
  // (the open page's text, or the short preview notesList already gives), so nothing extra is decrypted.
  // Journal pages never reach the pinned row (pinned() leaves them out), so they never show here either.
  let t3Card = null, t3Timer = 0;
  const t3When = (iso) => { const d = new Date(iso); if (!iso || isNaN(d)) return 'not saved yet'; const days = Math.floor((Date.now() - d) / 864e5); return `${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })} ${d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}${days === 0 ? ' · today' : days === 1 ? ' · yesterday' : ` · ${days} days ago`}`; };
  function t3Lines(id) {
    const open = PANES.find((p) => p.cur?.id === id)?.cur;
    if (open && typeof open.body === 'string') {
      const lines = open.body.split(/\r?\n/).map((l) => previewOf(l)).filter(Boolean).slice(0, 3);
      return { lines, clamp: false, updated: open.updated };
    }
    const n = S.list.find((x) => x.id === id);
    return { lines: n?.preview ? [n.preview] : [], clamp: true, updated: n?.updated };
  }
  function t3Hide() { clearTimeout(t3Timer); if (t3Card) t3Card.hidden = true; }
  function t3Show(b) {
    const id = b.dataset.top, n = S.list.find((x) => x.id === id);
    if (!n || n.journal || n.deleted) return t3Hide();
    if (!t3Card) { t3Card = document.createElement('div'); t3Card.className = 'nt-t3card'; t3Card.hidden = true; document.body.appendChild(t3Card); }
    const { lines, clamp, updated } = t3Lines(id);
    t3Card.innerHTML = `<b>${esc(tabTitle(id))}</b>`
      + (lines.length ? `<div class="nt-t3lines ${clamp ? 'clamp' : ''}">${lines.map((l) => `<div>${esc(l.slice(0, 120))}</div>`).join('')}</div>` : '<div class="nt-t3lines nt-t3empty">empty page</div>')
      + `<small>last edited ${esc(t3When(updated))}</small><small class="nt-t3k">drag to reorder · right-click to unpin</small>`;
    const r = b.getBoundingClientRect();
    t3Card.hidden = false;
    const w = t3Card.offsetWidth;
    t3Card.style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`;
    t3Card.style.top = `${r.bottom + 6}px`;
  }
  function wireTop3Preview(tabs) {
    tabs.addEventListener('mouseover', (e) => {
      const b = e.target.closest('[data-top]');
      if (!b) return;
      if (b.contains(e.relatedTarget)) return;
      clearTimeout(t3Timer); t3Timer = setTimeout(() => { if (b.isConnected && b.matches(':hover')) t3Show(b); }, 280);
    });
    tabs.addEventListener('mouseout', (e) => { const b = e.target.closest('[data-top]'); if (b && !b.contains(e.relatedTarget)) t3Hide(); });
    tabs.addEventListener('pointerdown', t3Hide);
    tabs.addEventListener('contextmenu', t3Hide);
    window.addEventListener('blur', t3Hide);
    try { HS.onView(t3Hide); } catch {}
  }
  window.__hsTop3Preview = (k = 0) => { const b = $0('#nt-tabs [data-top]', root) && root.querySelectorAll('#nt-tabs [data-top]')[k]; if (b) t3Show(b); return t3Card && !t3Card.hidden ? t3Card.innerText : null; }; // dev/test hook

  // open a page with a quick page-turn (dir 1 = forward, -1 = back)
  async function turnTo(id, dir = 1) {
    if (!id || S.cur?.id === id) return;
    await openNote(id);
    const el = paneEl();
    if (!el || document.body.classList.contains('lite')) return;
    el.classList.remove('nt-turn', 'nt-turnb'); void el.offsetWidth;
    el.classList.add(dir < 0 ? 'nt-turnb' : 'nt-turn');
    setTimeout(() => el.classList.remove('nt-turn', 'nt-turnb'), 450);
  }

  // ---------------- BULLET JOURNAL with a notebook page beside it ----------------
  async function toggleBeside() {
    await flush();
    S.beside = !S.beside; pref.set({ beside: S.beside });
    applySec();
    if (S.beside) { renderBooks(); renderList(); renderAll(); }
    window.dispatchEvent(new Event('resize')); // the bullet journal's background redraws at its new size
  }
  function wireBeside() {
    const bar = $('#nt-bdiv'), box = $('#nt-main');
    if (!bar || !box) return;
    bar.addEventListener('dblclick', () => { S.bw = 50; pref.set({ bw: 50 }); applySec(); window.dispatchEvent(new Event('resize')); });
    bar.addEventListener('pointerdown', (e) => {
      e.preventDefault(); try { bar.setPointerCapture(e.pointerId); } catch {} bar.classList.add('drag');
      const move = (ev) => { const r = box.getBoundingClientRect(); S.bw = Math.round(Math.max(25, Math.min(75, ((ev.clientX - r.left) / r.width) * 100))); box.style.setProperty('--bw', S.bw); };
      const up = () => { bar.classList.remove('drag'); bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', up); bar.removeEventListener('pointercancel', up); pref.set({ bw: S.bw }); window.dispatchEvent(new Event('resize')); };
      bar.addEventListener('pointermove', move); bar.addEventListener('pointerup', up); bar.addEventListener('pointercancel', up);
    });
  }

  // note tabs: the pages you opened recently, kept above the editor (middle-click or x closes one)
  const liveTabs = () => S.tabs.filter((id) => PANES.some((p) => p.cur?.id === id) || S.list.some((x) => x.id === id && !x.deleted));
  const tabTitle = (id) => (PANES.find((p) => p.cur?.id === id)?.cur || S.list.find((x) => x.id === id))?.title || 'Untitled';
  function track(id) {
    if (!S.tabs.includes(id)) {
      S.tabs.push(id);
      while (S.tabs.length > 12) { const k = S.tabs.findIndex((t) => !PANES.some((p) => p.cur?.id === t)); S.tabs.splice(k < 0 ? 0 : k, 1); }
    }
    persist();
  }
  function renderTabs() {
    const el = $0('#nt-tabs', root);
    if (!el) return;
    const ids = liveTabs();
    t3Hide();
    el.innerHTML = top3Html() + ids.map((id, k) => `<div class="nt-tab ${S.cur?.id === id ? 'on' : ''} ${S.split && PANES[1 - S.ap].cur?.id === id ? 'on2' : ''}" data-id="${id}" title="${esc(tabTitle(id))}  (Alt+${k + 1})"><span>${esc(tabTitle(id).slice(0, 26))}</span><button data-x title="Close this tab (or middle-click it)">\u00d7</button></div>`).join('')
      + `<span class="grow"></span><button class="nt-tbtn ${S.split ? 'on' : ''}" data-pact="split" title="Two pages at once">${S.split ? 'SPLIT: ON' : 'SPLIT'}</button>`
      + (S.split ? `<button class="nt-tbtn" data-pact="stack" title="Put the panes side by side or one above the other">${S.stack ? 'SIDE BY SIDE' : 'STACK'}</button><button class="nt-tbtn" data-pact="swap" title="Swap the two panes">SWAP</button>` : '');
  }
  async function closeTab(id) {
    await flush();
    const was = S.tabs.indexOf(id);
    S.tabs = S.tabs.filter((x) => x !== id);
    const keep = S.ap;
    for (const i of S.split ? [0, 1] : [0]) {
      if (PANES[i].cur?.id !== id) continue;
      S.ap = i; await dropIfEmpty();
      const ids = liveTabs().filter((t) => !PANES.some((p, k) => k !== i && p.cur?.id === t));
      const next = ids[Math.min(Math.max(was, 0), ids.length - 1)];
      PANES[i].cur = null; PANES[i].dirty = false;
      if (next) { const n = ov(await call('notesGet', next).catch(() => null)); if (n && !n.deleted) PANES[i].cur = n; }
      renderEditor();
    }
    S.ap = keep;
    renderList(); renderTabs(); persist();
  }
  function wirePanes() {
    const tabs = $0('#nt-tabs', root), pd = $0('#nt-pdiv', root), box = $0('#nt-panes', root);
    wireTop3Preview(tabs); wirePinDrag(tabs);
    tabs.addEventListener('contextmenu', (e) => {
      const b = e.target.closest('[data-top], .nt-tab'); if (!b) return;
      pinMenu(e, b.dataset.top || b.dataset.id);
    });
    tabs.addEventListener('click', (e) => {
      const tp = e.target.closest('[data-top]'), pin = e.target.closest('[data-toppin]');
      if (pin) return pinTop(S.cur?.id);
      if (tp && e.target.closest('[data-unpin]')) return pinTop(tp.dataset.top);
      if (tp) return turnTo(tp.dataset.top);
      const pa = e.target.closest('[data-pact]'), t = e.target.closest('.nt-tab');
      if (pa) return pact(pa.dataset.pact);
      if (!t) return;
      if (e.target.closest('[data-x]')) closeTab(t.dataset.id); else openNote(t.dataset.id);
    });
    tabs.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); });
    tabs.addEventListener('auxclick', (e) => { const t = e.button === 1 && e.target.closest('.nt-tab'); if (t) { e.preventDefault(); closeTab(t.dataset.id); } });
    // the pane you touch becomes the active one (capture, so it happens before any button inside it runs)
    PANES.forEach((_, i) => {
      const el = paneEl(i), act = () => setActive(i);
      el.addEventListener('pointerdown', act, true); el.addEventListener('focusin', act);
      // a page dragged out of the list onto a pane opens there
      el.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/hs-note') && (i === 0 || S.split)) { e.preventDefault(); el.classList.add('ndrop'); } });
      el.addEventListener('dragleave', (e) => { if (!el.contains(e.relatedTarget)) el.classList.remove('ndrop'); });
      el.addEventListener('drop', (e) => { if (!e.dataTransfer.types.includes('text/hs-note')) return; e.preventDefault(); el.classList.remove('ndrop'); const id = e.dataTransfer.getData('text/hs-note'); if (id) { setActive(i); openNote(id); } });
    });
    // the draggable line between the panes (double-click: back to half and half)
    pd.addEventListener('dblclick', () => { S.pr = 50; applyLayout(); });
    pd.addEventListener('pointerdown', (e) => {
      e.preventDefault(); try { pd.setPointerCapture(e.pointerId); } catch {} pd.classList.add('drag');
      const move = (ev) => { const r = box.getBoundingClientRect(), f = S.stack ? (ev.clientY - r.top) / r.height : (ev.clientX - r.left) / r.width; S.pr = Math.round(Math.max(0.2, Math.min(0.8, f)) * 1000) / 10; box.style.setProperty('--pr', S.pr); };
      const up = () => { pd.classList.remove('drag'); pd.removeEventListener('pointermove', move); pd.removeEventListener('pointerup', up); pd.removeEventListener('pointercancel', up); persist(); };
      pd.addEventListener('pointermove', move); pd.addEventListener('pointerup', up); pd.addEventListener('pointercancel', up);
    });
  }
  // Ctrl+Tab / Ctrl+Shift+Tab cycle the note tabs, Alt+1..9 jump to one (only on the NOTES tab, and only when there are 2+ note tabs,
  // otherwise Ctrl+Tab keeps switching HYPERSPACE's own tabs)
  window.addEventListener('keydown', (e) => {
    if (HS.view !== 'notes' || (S.sec === 'bujo' && !S.beside) || S.sec === 'cal' || !root.querySelector('.nt-app') || document.getElementById('nt-modal')) return;
    if (e.ctrlKey && !e.altKey && !e.metaKey && ((e.shiftKey && /^Digit[1-3]$/.test(e.code)) || (!e.shiftKey && (e.key === 'PageDown' || e.key === 'PageUp')))) {
      const t3 = pinned(); if (!t3.length) return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.code.startsWith('Digit')) { const id = t3[+e.code.slice(5) - 1]; if (id) turnTo(id); return; }
      const k = t3.indexOf(S.cur?.id), step = e.key === 'PageDown' ? 1 : -1;
      turnTo(t3[k < 0 ? (step > 0 ? 0 : t3.length - 1) : (k + step + t3.length) % t3.length], step);
      return;
    }
    const ids = liveTabs();
    if (e.ctrlKey && !e.altKey && !e.metaKey && e.key === 'Tab') {
      if (ids.length < 2) return;
      const pool2 = ids.filter((t) => t === S.cur?.id || !(S.split && PANES[1 - S.ap].cur?.id === t));
      if (pool2.length < 2) return;
      e.preventDefault(); e.stopImmediatePropagation();
      const k = pool2.indexOf(S.cur?.id);
      openNote(pool2[(k < 0 ? 0 : k + (e.shiftKey ? -1 : 1) + pool2.length) % pool2.length]);
    } else if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && /^[1-9]$/.test(e.key)) {
      const id = ids[+e.key - 1];
      if (!id) return;
      e.preventDefault(); e.stopImmediatePropagation(); openNote(id);
    }
  }, true);

  // nothing open: a start page with your latest pages, not a blank prompt
  function emptyHTML() {
    if (S.sec === 'why') return `<div class="nt-empty big nt-start"><h2>Why I believe</h2><div class="nt-startbtns"><button class="nt-go" id="nt-empty-new">+ ADD A REASON</button></div><p class="dim">Pick a folder first and the reason goes in it. Text, links and screenshots all work.</p></div>`;
    const recent = S.list.filter((n) => !n.deleted && !isSectionPdf(n)).sort((x, y) => String(y.updated).localeCompare(String(x.updated))).slice(0, 8);
    const locked = !S.state?.unlocked && S.state?.lockedJournal;
    return `<div class="nt-empty big nt-start"><h2>Your notes</h2>
      <div class="nt-startbtns"><button class="nt-go" id="nt-empty-new">+ NEW PAGE</button>${locked ? `<button class="nt-go ghost" id="nt-empty-unlock">UNLOCK ${S.state.lockedJournal} HIDDEN ${S.state.lockedJournal === 1 ? 'PAGE' : 'PAGES'}</button>` : ''}</div>
      ${recent.length ? `<div class="nt-bhead">RECENT</div><div class="nt-recent">${recent.map((n) => `<button data-open="${n.id}"><b>${esc(n.title || 'Untitled')}</b><span>${when(n.updated)} · ${esc(n.notebook || 'Notes')}${n.section ? ' › ' + esc(n.section) : ''}</span></button>`).join('')}</div>` : '<p class="dim">No pages yet. Press <b>+ NEW PAGE</b>, or import your OneNote from the VAULT &amp; TOOLS bar.</p>'}
      <p class="dim">Everything you type is saved by itself and encrypted.</p></div>`;
  }
  function renderEditor() {
    const n = S.cur, ed = paneEl();
    if (!ed) return;
    if (!n) {
      ed.innerHTML = S.ap === 1 ? emptyPaneHTML() : emptyHTML();
      $('#nt-empty-new')?.addEventListener('click', () => newNote());
      $('#nt-empty-unlock')?.addEventListener('click', () => journalPrompt());
      ed.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => openNote(b.dataset.open)));
      return;
    }
    const gone = !!n.deleted, tool = (f, label, title) => `<button data-f="${f}" title="${title}">${label}</button>`;
    const keepTop = ed.dataset.nid === n.id ? ed.querySelector('#nt-body')?.scrollTop ?? null : null;
    ed.innerHTML = `
      <div class="nt-ehead ${gone ? 'gone' : ''}">
        <div class="nt-path"><em id="nt-path"></em></div>
        <input class="nt-title" id="nt-title" value="${esc(n.title || '')}" placeholder="Page title…" ${gone ? 'disabled' : ''} maxlength="200">
        <div class="nt-meta"><span>created ${when(n.created)} · edited ${when(n.updated)}</span>${projSelect(n, gone)}<span id="nt-saved" class="nt-saved"></span></div>
        <div class="nt-tools">
          ${gone ? '<button class="act" id="nt-restore">RESTORE</button><button class="act danger" id="nt-forever">DELETE FOREVER</button>' : `
          ${fmtBar(tool)}
          <button class="act ${S.preview ? 'on' : ''}" id="nt-prev" title="See the finished page instead of the text. Press again to go back to writing.">${S.preview ? 'EDIT' : 'VIEW'}</button>
          <span class="grow"></span><button class="act ${S.split ? 'on' : ''}" data-pact="split" title="Show a second page next to this one (press again to close the second pane)">SPLIT</button>${S.split ? '<button class="act" data-pact="swap" title="Swap the two panes">SWAP</button>' : ''}<button class="act" id="nt-move">MOVE</button><button class="act" id="nt-hist">HISTORY</button><button class="act danger" id="nt-del">DELETE</button>`}
        </div>
      </div>
      <div class="nt-hgrip" title="Drag up to shrink the toolbar and get more writing room. Drag down, or click, to bring it back."><span></span></div>
      <div class="nt-work ${S.preview && !gone ? 'viewing' : ''} ${gone ? 'only-read' : ''}">
        ${gone ? '' : '<textarea id="nt-body" spellcheck="true" placeholder="Start typing here…&#10;&#10;# heading   **bold**   - list   - [ ] to-do"></textarea>'}
        <div class="nt-read" id="nt-read"></div>
        <div class="nt-jump"><button data-jump="top" title="Jump to the top">▲</button><button data-jump="bottom" title="Jump to the bottom">▼</button></div>
      </div>
      <input type="file" id="nt-file" accept="image/*" hidden><input type="file" id="nt-files" multiple hidden>
      ${gone ? '' : '<div class="nt-dropzone">DROP FILES TO ADD THEM TO THIS PAGE · ENCRYPTED</div>'}`;
    showPath(); if (!gone) { track(n.id); renderTabs(); } wirePact(ed); wireProj(ed, n); wireHeadGrip(ed.querySelector('.nt-hgrip'));
    const ta = $('#nt-body'), read = $('#nt-read');
    if (ta) ta.value = n.body || '';
    renderPreview();
    // a newly opened page starts at the bottom; a redraw of the same page stays where you were
    if (S.toEnd === n.id && ta && !S.preview) { ta.setSelectionRange(ta.value.length, ta.value.length); ta.scrollTop = ta.scrollHeight; requestAnimationFrame(() => { ta.scrollTop = ta.scrollHeight; }); }
    else if (keepTop != null && ta) ta.scrollTop = keepTop;
    S.toEnd = null; ed.dataset.nid = n.id;
    // ▲ ▼ always in the corner of the page
    const jump = ed.querySelector('.nt-jump');
    jump?.addEventListener('mousedown', (e) => e.preventDefault()); // (typing keeps the cursor where it is)
    jump?.addEventListener('click', (e) => {
      const b = e.target.closest('[data-jump]'); if (!b) return;
      const box = ed.querySelector('.nt-work').classList.contains('viewing') || !ta ? read : ta;
      box.scrollTop = b.dataset.jump === 'top' ? 0 : box.scrollHeight;
    });
    // finished view: click on the writing and type, no EDIT button needed (links, ticks, files and budget boxes keep their own click)
    read.addEventListener('click', (e) => {
      if (!ta || !S.preview || S.cur !== n) return;
      if (e.target.closest('a, input, button, label, select, .nt-file, .nt-budget, img')) return;
      if (!window.getSelection().isCollapsed) return; // selecting text to copy
      if (read.querySelector('.nt-budget') && !e.target.closest('p, h2, h3, h4, h5, li, td, th, pre, blockquote')) return;
      const at = (read.scrollTop + e.clientY - read.getBoundingClientRect().top) / Math.max(1, read.scrollHeight);
      S.preview = false; renderAll();
      const t = $('#nt-body'); if (!t) return;
      const lines = t.value.split('\n'), k = Math.min(lines.length, Math.max(1, Math.ceil(at * lines.length)));
      const pos = lines.slice(0, k).join('\n').length;
      t.focus(); t.setSelectionRange(pos, pos);
      t.scrollTop = Math.max(0, at * t.scrollHeight - t.clientHeight / 2);
    });
    read.addEventListener('click', (e) => {
      const a = e.target.closest('a');
      if (a?.dataset.ext) { e.preventDefault(); call('scOpen', a.getAttribute('href')).catch(() => {}); }
      const f = e.target.closest('[data-fact]');
      if (!f) return;
      const card = f.closest('.nt-file');
      const name = card.dataset.name.replace(/^Open the section PDF$/, `${S.cur.title || 'section'}`);
      if (f.dataset.fact === 'open') { toast('OPENING A TEMPORARY COPY · DELETED WHEN THE JOURNAL LOCKS OR HYPERSPACE CLOSES'); call('notesOpenBlob', card.dataset.blob, name).catch((er) => toast(`COULDN'T OPEN IT: ${er.message}`, true)); }
      else call('notesSaveBlob', card.dataset.blob, name);
    });
    read.addEventListener('change', (e) => { // tick a to-do in the finished view: the text on the left follows
      const cb = e.target.closest('input[data-line]');
      if (!cb || !ta) return;
      const lines = ta.value.split('\n'), k = +cb.dataset.line;
      if (lines[k] === undefined) return;
      lines[k] = lines[k].replace(/\[[ xX]\]/, cb.checked ? '[x]' : '[ ]');
      ta.value = lines.join('\n'); S.cur.body = ta.value; changed();
    });
    // budget block (notes-budget.js): every edit rewrites the block's lines in the page text, then the view redraws
    // swap in the new figures around the boxes without replacing the boxes; false = the shape changed, redraw it all
    const patchBudget = (blk, html) => {
      const tmp = document.createElement('div'); tmp.innerHTML = html;
      const all = [...read.querySelectorAll('.nt-budget')], news = [...tmp.querySelectorAll('.nt-budget')], fresh = news[all.indexOf(blk)];
      if (!fresh) return false;
      const key = (el) => [...el.querySelectorAll('[data-bf]')].map((i) => `${i.dataset.bpath}:${i.dataset.bf}`).join('|');
      if (key(blk) !== key(fresh)) return false;
      all.forEach((el, i) => { if (news[i]) { el.dataset.bstart = news[i].dataset.bstart; el.dataset.bend = news[i].dataset.bend; } });
      const to = fresh.querySelectorAll('[data-bf]');
      blk.querySelectorAll('[data-bf]').forEach((i, k) => { if (i.type === 'checkbox') i.checked = to[k].hasAttribute('checked'); else if (i !== document.activeElement) i.value = to[k].getAttribute('value') || ''; });
      const swap = (sel, fn) => { const a = blk.querySelectorAll(sel), b = fresh.querySelectorAll(sel); a.forEach((el, k) => b[k] && fn(el, b[k])); };
      swap('.bg-stats, .bg-sum, .bg-top > .bg-bar', (a, b) => { a.innerHTML = b.innerHTML; });
      swap('.bg-group, .bg-item', (a, b) => { a.className = b.className; });
      blk.querySelectorAll('.bg-warn').forEach((w) => w.remove());
      fresh.querySelectorAll('.bg-warn').forEach((w) => blk.querySelector('.bg-top').insertBefore(w, blk.querySelector('.bg-key')));
      return true;
    };
    const budgetEdit = (blk, edit) => {
      if (!ta || !window.hsBudget) return;
      const lines = ta.value.split('\n'), s = +blk.dataset.bstart, e = +blk.dataset.bend;
      if (S.cur !== n) return toast('CLICK INTO THIS PAGE FIRST, THEN EDIT ITS BUDGET'); // split panes: only ever write to the page this view belongs to
      if (!/^```budget/i.test(lines[s] || '') || !/^```/.test(lines[e] || '')) return;
      const res = window.hsBudget.apply(lines.slice(s + 1, e), edit);
      const was = document.activeElement, keep = res.focus != null ? { p: res.focus, f: 'name' } : (was?.dataset?.bf ? { p: was.dataset.bpath, f: was.dataset.bf } : null);
      lines.splice(s + 1, Math.max(0, e - s - 1), ...res.lines);
      ta.value = lines.join('\n'); S.cur.body = ta.value; changed(); clearTimeout(prevT); // redraw now, not again in 150 ms (that would drop the cursor)
      const top = read.scrollTop;
      if (edit.op === 'set' && patchBudget(blk, md(ta.value))) return;
      renderPreview(); read.scrollTop = top;
      if (keep) { const el = read.querySelector(`.nt-budget[data-bstart="${s}"] [data-bpath="${keep.p}"][data-bf="${keep.f}"]`); if (el) { el.focus(); if (res.focus != null && el.select) el.select(); } }
    };
    read.addEventListener('change', (e) => {
      const f = e.target.closest('.nt-budget [data-bf]');
      if (!f) return;
      budgetEdit(f.closest('.nt-budget'), { op: 'set', path: f.dataset.bpath, field: f.dataset.bf, value: f.type === 'checkbox' ? f.checked : f.value });
    });
    read.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.closest('.nt-budget input')) { e.preventDefault(); e.target.blur(); } });
    read.addEventListener('click', (e) => {
      const b = e.target.closest('.nt-budget [data-bop]');
      if (!b) return;
      if (b.dataset.bop === 'del' && !b.classList.contains('sure')) { // press twice to remove
        b.classList.add('sure'); b.textContent = 'SURE?'; setTimeout(() => { if (b.isConnected) { b.classList.remove('sure'); b.textContent = '✕'; } }, 3000);
        return;
      }
      const s = b.closest('.nt-budget').dataset.bstart, op = { op: b.dataset.bop, path: b.dataset.bpath };
      const act = document.activeElement; // a field still being typed in: save it first (the button press kept the focus there)
      if (act?.closest?.('.nt-budget [data-bf]') && act.type !== 'checkbox') budgetEdit(act.closest('.nt-budget'), { op: 'set', path: act.dataset.bpath, field: act.dataset.bf, value: act.value });
      const blk = read.querySelector(`.nt-budget[data-bstart="${s}"]`);
      if (blk) budgetEdit(blk, op);
    });
    read.addEventListener('mousedown', (e) => { if (e.target.closest('.nt-budget [data-bop]')) e.preventDefault(); });
    $('#nt-title')?.addEventListener('input', (e) => { S.cur.title = e.target.value; showPath(); renderTabs(); changed(); });
    $('#nt-title')?.addEventListener('change', () => {
      const t = S.cur?.title, other = t && !GENERIC.has(plainName(t)) && S.list.find((x) => x.id !== S.cur.id && comparable(x) && nameKey(x.title) === nameKey(t));
      if (other) toast(`ANOTHER PAGE IS ALREADY CALLED THAT (IN ${placeOf(other).toUpperCase()})`, true);
    });
    // Tab (or Enter) in the title jumps straight into the page text
    $('#nt-title')?.addEventListener('keydown', (e) => { if ((e.key === 'Tab' && !e.shiftKey) || e.key === 'Enter') { e.preventDefault(); const t = $('#nt-body'); if (t) { t.focus(); t.setSelectionRange(0, 0); } } });
    ta?.addEventListener('input', () => { S.cur.body = ta.value; changed(); });
    ta?.addEventListener('paste', async (e) => {
      const files = [...(e.clipboardData?.files || [])];
      if (files.length) { e.preventDefault(); await addFiles(files); }
    });
    ta?.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); flush().then(() => toast('SAVED')); return; }
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && ['b', 'i', 'u'].includes(e.key.toLowerCase())) { e.preventDefault(); format(e.key.toLowerCase()); return; }
      if (e.key === 'Tab') { e.preventDefault(); document.execCommand('insertText', false, '  '); return; }
      if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.isComposing) return;
      // pressing Enter inside a list carries on the list ("- ", "1. ", "- [ ] "); on an empty item it ends the list
      const at = ta.selectionStart, start = ta.value.lastIndexOf('\n', at - 1) + 1, line = ta.value.slice(start, at);
      const m = /^(\s*)([-*]|\d+\.)\s(\[[ xX]\]\s)?/.exec(line);
      if (!m || ta.selectionEnd !== at) return;
      e.preventDefault();
      if (line.length === m[0].length) { ta.setSelectionRange(start, at); document.execCommand('delete'); return; }
      const mark = /\d/.test(m[2]) ? `${parseInt(m[2], 10) + 1}.` : m[2];
      document.execCommand('insertText', false, `\n${m[1]}${mark} ${m[3] ? '[ ] ' : ''}`);
    });
    $$('[data-f]', ed).forEach((b) => b.addEventListener('click', () => format(b.dataset.f)));
    $$('[data-sel]', ed).forEach((x) => x.addEventListener('change', () => { if (x.value) format(x.dataset.sel === 's' ? 'size' : 'f', x.value); x.value = ''; }));
    $$('[data-col]', ed).forEach((x) => x.addEventListener('change', () => format(x.dataset.col, x.value)));
    // right-click inside the page: edit commands plus the common formatting
    ta?.addEventListener('contextmenu', (e) => {
      const has = ta.selectionStart !== ta.selectionEnd;
      hsMenu(e, [
        { label: 'Undo', run: () => format('undo') }, { label: 'Redo', run: () => format('redo') }, '-',
        { label: 'Cut', off: !has, run: () => { ta.focus(); document.execCommand('cut'); } },
        { label: 'Copy', off: !has, run: () => { ta.focus(); document.execCommand('copy'); } },
        { label: 'Paste', run: async () => { try { ta.focus(); document.execCommand('insertText', false, await navigator.clipboard.readText()); } catch {} } },
        { label: 'Select all', run: () => { ta.focus(); ta.select(); } }, '-',
        { label: 'Bold', run: () => format('b') }, { label: 'Italic', run: () => format('i') }, { label: 'Underline', run: () => format('u') },
        { label: 'Heading', run: () => format('h2') }, { label: 'Bulleted list', run: () => format('li') }, { label: 'To-do', run: () => format('box') },
        { label: 'Make a link', run: () => format('link') }, { label: 'Clear formatting', off: !has, run: () => format('clear') }, '-',
        { label: 'Add a picture…', run: () => format('pic') }, { label: 'Attach a file…', run: () => $('#nt-files').click() },
      ]);
    });
    $('#nt-prev')?.addEventListener('click', () => { S.preview = !S.preview; const keep = $('#nt-body')?.selectionStart; renderAll(); const t = $('#nt-body'); if (t) { t.focus(); if (keep != null) t.setSelectionRange(keep, keep); } });
    $('#nt-file').addEventListener('change', (e) => { if (e.target.files[0]) addPicture(e.target.files[0]); e.target.value = ''; });
    $('#nt-files').addEventListener('change', async (e) => { await addFiles([...e.target.files]); e.target.value = ''; });
    $('#nt-attach')?.addEventListener('click', () => $('#nt-files').click());
    $('#nt-del')?.addEventListener('click', () => trashPage(S.cur.id));
    $('#nt-restore')?.addEventListener('click', async () => { const id = S.cur.id; await call('notesRestore', id); toast('RESTORED'); clearNote(id); loadList(); });
    $('#nt-forever')?.addEventListener('click', async () => { if (!confirm('Delete this page forever? It also disappears from the SSD and server copies.')) return; const id = S.cur.id; clearNote(id); await call('notesDelete', id, true); loadList(); });
    $('#nt-hist')?.addEventListener('click', () => history(S.cur));
    $('#nt-move')?.addEventListener('click', () => move(S.cur));
  }
  // the Word-style rows above a page. Everything is plain text underneath (markdown plus a few {c:#hex|text}-style tags),
  // so pages stay small, searchable and encrypted like before.
  const FONT_OPTS = [['', 'FONT'], ['sans', 'Sans'], ['serif', 'Serif'], ['mono', 'Mono'], ['hand', 'Handwriting'], ['display', 'Display']];
  const SIZE_OPTS = [['', 'SIZE'], ['12', 'Small'], ['16', 'Medium'], ['20', 'Large'], ['28', 'Huge'], ['40', 'Giant']];
  function fmtBar(tool) {
    const sel = (k, o, t) => `<select data-sel="${k}" title="${t}">${o.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>`;
    return `
      <span class="nt-fmt">${tool('undo', '↶ UNDO', 'Undo the last change (Ctrl+Z)')}${tool('redo', '↷ REDO', 'Redo (Ctrl+Y)')}<button data-f="back" title="Go back to the page you were on before" ${S.hist.length ? '' : 'disabled'}>‹ BACK</button></span>
      <span class="nt-fmt">${sel('f', FONT_OPTS, 'Font for the selected text')}${sel('s', SIZE_OPTS, 'Text size for the selected text')}<label class="nt-col" title="Text colour (select text first)">A<input type="color" data-col="c" value="#00ff6e"></label><label class="nt-col hl" title="Highlight colour (select text first)">▮<input type="color" data-col="h" value="#ffc400"></label></span>
      <span class="nt-fmt">${tool('b', '<b>B</b>', 'Bold (Ctrl+B)')}${tool('i', '<i>I</i>', 'Italic (Ctrl+I)')}${tool('u', '<u>U</u>', 'Underline (Ctrl+U)')}${tool('s', '<s>S</s>', 'Strikethrough')}${tool('hl', '▮ MARK', 'Highlight')}${tool('code', '&lt;/&gt;', 'Code')}${tool('clear', '✕ CLEAR', 'Remove the formatting from the selected text')}</span>
      <span class="nt-fmt">${tool('h1', 'H1', 'Big heading')}${tool('h2', 'H2', 'Heading')}${tool('h3', 'H3', 'Small heading')}${tool('li', '• LIST', 'Bulleted list')}${tool('ol', '1. LIST', 'Numbered list')}${tool('box', '☐ TO-DO', 'To-do you can tick')}${tool('quote', '❝ QUOTE', 'Quote')}</span>
      <span class="nt-fmt">${tool('left', '⇤', 'Align left')}${tool('center', '↔', 'Centre')}${tool('right', '⇥', 'Align right')}${tool('outdent', '⇠ OUT', 'Less indent')}${tool('indent', 'IN ⇢', 'More indent')}</span>
      <span class="nt-fmt">${tool('link', '🔗 LINK', 'Make the selected text a link')}${tool('table', '▦ TABLE', 'Insert a table')}${tool('budget', '$ BUDGET', 'Insert a budget: a total, categories, sub-projects and items with bars. Edit it in VIEW.')}${tool('hr', '― LINE', 'Divider line')}${tool('date', '📅 DATE', 'Insert today\'s date and time')}${tool('pic', '🖼 PICTURE', 'Add a picture')}<button id="nt-attach" title="Attach any file: PDF, Word, audio… (or drag files onto the page)">📎 FILE</button></span>`;
  }
  // ◈ PROJECT: link a page to a vault project (the VAULT tab shows it on that project's page). The list comes from the
  // VAULT add-on; without it (friends' copies) the box simply isn't there.
  let PROJS = null;
  const loadProjs = () => (PROJS ? Promise.resolve(PROJS) : hs.call('vaultProjects').then((l) => (PROJS = Array.isArray(l) ? l : []), () => (PROJS = [])));
  function projSelect(n, gone) {
    if (gone || (PROJS && !PROJS.length && !n.project)) return '';
    const list = (PROJS || []).slice(); if (n.project && !list.includes(n.project)) list.unshift(n.project);
    return `<select class="nt-proj${n.project ? ' on' : ''}" id="nt-proj" style="margin-left:10px;background:transparent;color:inherit;border:1px solid currentColor;border-radius:6px;font:inherit;padding:0 4px;opacity:${n.project ? 1 : 0.55}" title="Link this page to a vault project (shows on that project's page in VAULT)"><option value="">◈ no project</option>${list.map((p) => `<option value="${esc(p)}" ${p === n.project ? 'selected' : ''}>◈ ${esc(p)}</option>`).join('')}</select>`;
  }
  function wireProj(ed, n) {
    // the first page opens before the project list arrives: redraw its box once it is there
    if (!PROJS) loadProjs().then(() => { const old = ed.querySelector('#nt-proj'); if (old && old.isConnected) { old.outerHTML = projSelect(n, !!n.deleted); wireProj(ed, n); } });
    const sel = ed.querySelector('#nt-proj');
    if (!sel) return;
    sel.addEventListener('change', () => { n.project = sel.value; sel.classList.toggle('on', !!sel.value); sel.style.opacity = sel.value ? 1 : 0.55; changed(); });
  }
  window.hsNotes = Object.assign(window.hsNotes || {}, { open: (id) => openNote(String(id || '')) });
  const showPath = () => { const n = S.cur, el = $('#nt-path'); if (n && el) el.textContent = [n.notebook || 'Notes', n.section, n.title || 'Untitled'].filter(Boolean).join(' › '); };
  let prevT;
  function renderPreview() {
    const read = $('#nt-read'), n = S.cur;
    if (!read || !n || !(S.preview || n.deleted)) return;
    read.innerHTML = md(n.body, { ro: !!n.deleted }) || '<p class="dim">This page is empty.</p>';
    fillBlobs(read);
  }
  async function goBack() {
    const id = S.hist.pop();
    if (!id) return;
    S.noHist = true; await openNote(id); S.noHist = false;
    if (!S.list.some((x) => x.id === id)) toast('THAT PAGE IS GONE', true);
  }
  function format(f, val) {
    const ta = $('#nt-body');
    if (f === 'back') return goBack();
    if (!ta) return;
    if (f === 'pic') return $('#nt-file').click();
    const sync = () => { S.cur.body = ta.value; changed(); };
    if (f === 'undo' || f === 'redo') { ta.focus(); document.execCommand(f); return; } // the textarea's own history; its input event does the saving
    // wrap the selected text (or a placeholder) and keep the inside selected so you can type over it
    const wrap = (pre, post, ph = 'text') => {
      const a = ta.selectionStart, b = ta.selectionEnd, sel = ta.value.slice(a, b) || ph;
      ta.focus(); ta.setSelectionRange(a, b);
      document.execCommand('insertText', false, pre + sel + post);
      ta.setSelectionRange(a + pre.length, a + pre.length + sel.length); sync();
    };
    // change every line the selection touches
    const lines = (fn) => {
      const a = ta.selectionStart, b = ta.selectionEnd, ls = ta.value.lastIndexOf('\n', a - 1) + 1;
      let le = ta.value.indexOf('\n', b); if (le < 0) le = ta.value.length;
      const out = ta.value.slice(ls, le).split('\n').map(fn).join('\n');
      ta.focus(); ta.setSelectionRange(ls, le); document.execCommand('insertText', false, out); ta.setSelectionRange(ls, ls + out.length); sync();
    };
    const put = (txt) => { ta.focus(); document.execCommand('insertText', false, txt); sync(); };
    const prefix = (re, pre) => (l) => (re.test(l) && l.startsWith(pre) ? l.replace(re, '') : pre + l.replace(re, ''));
    switch (f) {
      case 'b': return wrap('**', '**');
      case 'i': return wrap('*', '*');
      case 'u': return wrap('++', '++');
      case 's': return wrap('~~', '~~');
      case 'hl': return wrap('==', '==');
      case 'code': return /\n/.test(ta.value.slice(ta.selectionStart, ta.selectionEnd)) ? wrap('```\n', '\n```', 'code') : wrap('`', '`', 'code');
      case 'c': case 'h': case 's:': return wrap(`{${f}:${val}|`, '}');
      case 'f': case 'size': return wrap(`{${f === 'f' ? 'f' : 's'}:${val}|`, '}');
      case 'h': return lines((l) => '## ' + l.replace(/^#{1,4}\s*/, ''));
      case 'h1': return lines(prefix(/^#{1,4}\s*/, '# '));
      case 'h2': return lines(prefix(/^#{1,4}\s*/, '## '));
      case 'h3': return lines(prefix(/^#{1,4}\s*/, '### '));
      case 'li': return lines(prefix(/^\s*([-*]|\d+\.)\s(\[[ xX]\]\s)?/, '- '));
      case 'box': return lines(prefix(/^\s*([-*]|\d+\.)\s(\[[ xX]\]\s)?/, '- [ ] '));
      case 'ol': { let k = 0; return lines((l) => `${++k}. ${l.replace(/^\s*([-*]|\d+\.)\s(\[[ xX]\]\s)?/, '')}`); }
      case 'quote': return lines(prefix(/^>\s?/, '> '));
      case 'indent': return lines((l) => `  ${l}`);
      case 'outdent': return lines((l) => l.replace(/^ {1,2}/, ''));
      case 'left': case 'center': case 'right': return lines((l) => { if (!l.trim()) return l; const inner = l.replace(/^\{a:(left|center|right)\|(.*)\}$/, '$2'); return f === 'left' ? inner : `{a:${f}|${inner}}`; });
      case 'link': return wrap('[', '](https://)', 'link text');
      case 'table': return put('\n| Column 1 | Column 2 | Column 3 |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |\n');
      case 'budget': { // starter block (notes-budget.js), then straight to VIEW where it is edited with boxes and buttons
        put('\n```budget\ntotal 1000\n- First category | 500\n  - [ ] Something to buy | 50\n```\n');
        if (!S.preview) { S.preview = true; renderAll(); }
        return;
      }
      case 'hr': return put('\n---\n');
      case 'date': return put(new Date().toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }));
      case 'clear': {
        const a = ta.selectionStart, b = ta.selectionEnd;
        if (a === b) return toast('SELECT SOME TEXT FIRST');
        const out = ta.value.slice(a, b).replace(/\{[cshfa]:[^|{}]{1,20}\|([^{}]*)\}/g, '$1').replace(/\*\*|~~|\+\+|==|`/g, '').replace(/(^|[^*])\*([^*\n]+)\*/g, '$1$2');
        ta.focus(); document.execCommand('insertText', false, out); ta.setSelectionRange(a, a + out.length); return sync();
      }
    }
  }
  async function addPicture(file) {
    const cur = S.cur;
    if (!cur) return;
    const url = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(file); });
    const bid = await call('notesPicture', url, !!cur.journal);
    S.blobs.set(bid, Promise.resolve(url));
    insertTag(cur, `![picture](hs-blob:${bid})`, bid);
    toast('PICTURE ADDED · ENCRYPTED');
  }
  // any files: pictures show on the page, everything else becomes a card with OPEN / SAVE A COPY
  async function addFiles(files) {
    const cur = S.cur;
    if (!cur || cur.deleted) return;
    for (const f of files) {
      if (f.type.startsWith('image/') && f.size < 30e6) { await addPicture(f); continue; }
      try {
        toast(`ENCRYPTING ${(f.name || 'FILE').toUpperCase()}…`);
        const bid = await call('notesAttach', f.name || 'file', await f.arrayBuffer(), !!cur.journal);
        insertTag(cur, `[${(f.name || 'file').replace(/[[\]]/g, '')}](hs-blob:${bid})`, bid);
        toast(`ADDED ${f.name.toUpperCase()} · ENCRYPTED`);
      } catch (e) { toast(`COULDN'T ADD ${String(f.name).toUpperCase()}: ${e.message.replace(/^Error invoking remote method 'api': (Error: )?/, '')}`, true); }
    }
  }
  // at the cursor (or the end, if the page isn't the one on screen any more)
  function insertTag(cur, tag, bid) {
    const ta = S.cur === cur ? $('#nt-body') : null;
    if (ta) { const at = ta.selectionStart ?? ta.value.length; ta.value = `${ta.value.slice(0, at)}\n${tag}\n${ta.value.slice(at)}`; cur.body = ta.value; }
    else cur.body = `${(cur.body || '').trimEnd()}\n\n${tag}\n`;
    cur.blobs = [...(cur.blobs || []), bid];
    if (S.cur === cur) { changed(); renderPreview(); }
    else call('notesSave', { id: cur.id, title: cur.title, body: cur.body, blobs: cur.blobs, notebook: cur.notebook, section: cur.section, journal: cur.journal }).then(loadList).catch(() => {});
  }

  // ---- saving: every change is saved within a second, one save at a time, in order ----
  let saveT, saving = Promise.resolve();
  function changed() {
    S.dirty = true; if ($('#nt-saved')) $('#nt-saved').textContent = 'saving…';
    clearTimeout(saveT); saveT = setTimeout(flush, 800);
    clearTimeout(prevT); prevT = setTimeout(renderPreview, 150);
  }
  function flush() {
    clearTimeout(saveT); clearTimeout(retryT);
    saving = saving.then(doSave, doSave);
    return saving;
  }
  async function doSave() {
    tried.clear();
    for (let i = 0; i < PANES.length; i++) await savePane(i);
    // text that failed to save earlier is sent again, even when its page is no longer open
    for (const id of [...PEND.keys()]) { const e = PEND.get(id); if (e && !tried.has(id)) await sendSnap(e.snap, false); }
  }
  async function savePane(i) {
    const P = PANES[i], n = P.cur;
    if (!P.dirty || !n) return;
    P.dirty = false;
    const lab = () => paneEl(i)?.querySelector('#nt-saved');
    const snap = { id: n.id, title: n.title, body: n.body, blobs: n.blobs, notebook: n.notebook, section: n.section, journal: n.journal, jm: n.jm };
    if (typeof n.project === 'string') snap.project = n.project; // linked vault project ('' = none); left out, the saved one stays
    const saved = await sendSnap(snap, true);
    if (!saved) { if (P.cur === n) P.dirty = true; return; } // not saved: kept in PEND and sent again, whichever page is open
    // take over only what the vault decides; the text on screen stays as it is (you may have typed more while it saved)
    Object.assign(n, { id: saved.id, created: saved.created, updated: saved.updated, journal: !!saved.journal });
    if (P.cur === n && lab()) lab().textContent = P.dirty ? 'saving\u2026' : 'saved \u2713 encrypted';
    try { if (Date.now() - (S.lastSavedFx || 0) > 20000) { S.lastSavedFx = Date.now(); twr({ do: 'react', name: 'saved' }); } } catch {} // at most once per 20 s
    listSaved(saved, snap);
  }
  function listSaved(saved, snap) {
    const meta = metaOf({ ...saved, title: snap.title, body: snap.body, blobs: snap.blobs });
    const k = S.list.findIndex((x) => x.id === saved.id);
    if (k >= 0) S.list[k] = meta; else S.list.push(meta);
    renderList(); renderTabs();
  }

  // ---- text the vault would not take: kept (newest per page) and sent again until a save is confirmed ----
  // PEND: page id -> { snap, seq, t }. seq grows with every edit snapshot, so an old copy can never clear or replace newer text.
  // Only EVERYDAY pages are also copied to localStorage (so a reload cannot lose them). Journal content never leaves memory:
  // a page counts as journal if it is marked journal / bullet-journal, sits in a remembered journal place, has journal / diary /
  // password in its notebook or section name, or has a date-like title (the vault locks those). When unsure, it stays in memory only.
  const PEND = new Map(), tried = new Set(), DRAFT_K = 'hs-notes-unsaved';
  let editSeq = 0, retryT, restored = false;
  const MON = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?';
  const DATEY = new RegExp('\\d{1,4}[-./]\\d{1,2}[-./]\\d{1,4}|\\b' + MON + '\\s+\\d|\\d(?:st|nd|rd|th)?\\s+(?:of\\s+)?' + MON, 'i');
  const everyday = (s) => !s.journal && !s.jm && !isLockPlace(s.notebook || 'Notes', s.section || '')
    && !/journal|diary|passw/i.test(`${s.notebook || ''} ${s.section || ''}`) && !DATEY.test(s.title || '');
  const drafts = {
    get() { try { const o = JSON.parse(localStorage.getItem(DRAFT_K) || '{}'); return o && typeof o === 'object' ? o : {}; } catch { return {}; } },
    set(o) { try { if (Object.keys(o).length) localStorage.setItem(DRAFT_K, JSON.stringify(o)); else localStorage.removeItem(DRAFT_K); } catch {} },
  };
  // the "NOT SAVED · RETRYING" text replaces the page's saved label (#nt-saved) while anything is pending
  const unsavedCss = document.createElement('style');
  unsavedCss.textContent = '#view-notes.nt-unsaved .nt-saved{font-size:0}#view-notes.nt-unsaved .nt-saved::after{content:"NOT SAVED \\00b7  RETRYING";font-size:11px;font-weight:700;letter-spacing:.06em;color:var(--bad,#ff5a5a)}';
  document.head.appendChild(unsavedCss);
  const paintPending = () => root.classList.toggle('nt-unsaved', PEND.size > 0);
  function clearPending(id, quiet) {
    if (!PEND.delete(id)) return;
    const d = drafts.get(); if (id in d) { delete d[id]; drafts.set(d); }
    paintPending();
    if (!PEND.size && !quiet) toast('UNSAVED TEXT IS NOW SAVED \u2713');
  }
  // one save attempt. fresh = a new snapshot of what is on screen; otherwise the pending copy is sent again. Returns what the vault says, or null.
  async function sendSnap(snap, fresh) {
    const mine = fresh ? { snap, seq: ++editSeq, t: new Date().toISOString() } : PEND.get(snap.id);
    if (!mine) return null;
    tried.add(snap.id);
    const done = () => { const now = PEND.get(snap.id); if (now && now.seq <= mine.seq) clearPending(snap.id); }; // never clear a newer copy
    let saved, out = mine.snap;
    try {
      if (!fresh) {
        // another path (a move, another window) may have saved this page since: an older copy must never go over it
        const on = await call('notesGet', snap.id).catch(() => undefined);
        if (on && !on.deleted && on.body === out.body && on.title === out.title) { done(); return on; } // it is stored already
        if (on === null || (on && (on.deleted || String(on.updated) > String(mine.t)))) { out = { ...out, title: `${out.title || 'Untitled'} (recovered)` }; delete out.id; } // keep it as its own page
      }
      saved = await call('notesSave', out);
    } catch (e) {
      const first = !PEND.size;
      PEND.set(snap.id, mine);
      if (everyday(mine.snap)) { const d = drafts.get(); d[snap.id] = { snap: mine.snap, t: mine.t }; drafts.set(d); }
      paintPending();
      clearTimeout(retryT); retryT = setTimeout(flush, 5000);
      if (first) toast(`NOT SAVED YET: ${String(e.message).replace(/^Error invoking remote method 'api': (Error: )?/, '')} · TRYING AGAIN`, true);
      return null;
    }
    done();
    if (!fresh && saved) { // a retry for a page that is not being saved from the screen: update the list and any open copy
      for (const P of PANES) if (P.cur?.id === saved.id) Object.assign(P.cur, { created: saved.created, updated: saved.updated });
      listSaved(saved, out);
    }
    return saved;
  }
  // after a reload: send back whatever was typed but never saved (everyday pages only). sendSnap checks each one against the vault first.
  async function restoreDrafts() {
    if (restored) return; restored = true;
    const d = drafts.get(); let any = false;
    for (const id of Object.keys(d)) {
      const { snap, t } = d[id] || {};
      if (!snap || !snap.id || !everyday(snap)) { delete d[id]; continue; } // looks like journal or is unreadable: dropped, never resent
      if (!PEND.has(id)) { PEND.set(id, { snap, seq: ++editSeq, t }); any = true; }
    }
    drafts.set(d);
    if (!any) return;
    paintPending();
    // the open panes come back before this runs: show the recovered text in them, so typing on carries on from it
    let shown = false;
    for (const P of PANES) if (P.cur && PEND.has(P.cur.id)) { ov(P.cur); shown = true; }
    if (shown) renderAll();
    toast('FOUND TEXT THAT WAS NOT SAVED BEFORE THE RELOAD · SAVING IT NOW');
    await flush(); loadList();
  }
  // opened from the vault: if newer text for this page is still waiting to be saved, show that
  const ov = (n) => { const e = n && PEND.get(n.id); if (e) Object.assign(n, { title: e.snap.title, body: e.snap.body, blobs: e.snap.blobs }); return n; };
  // a new page opens ready to type: in the title, or in the text for the first page of a new notebook / section
  async function newNote(o = {}) {
    if (S.sec === 'cal') await setSec('notebook');
    if ((S.book === 'journal' || S.sec === 'vault') && !o.title) return newJournal();
    await flush(); await dropIfEmpty();
    const book = S.sec === 'why' ? WHY : !['all', 'journal', 'trash'].includes(S.book) ? S.book : 'Notes';
    if (S.sec === 'why') S.book = WHY;
    S.q = ''; S.hits = null; S.filter = 'all'; if ($('#nt-q')) $('#nt-q').value = ''; if ($('#nt-filter')) $('#nt-filter').value = 'all';
    const n = await call('notesSave', { title: o.title || '', body: o.body || '', notebook: book, section: S.section || '' }).catch((e) => { toast(`COULDN'T START A PAGE: ${String(e.message).replace(/^Error invoking remote method 'api': (Error: )?/, '')}`, true); return null; });
    if (!n) return;
    S.cur = n; S.dirty = false; S.fresh = n.id; S.tok++; S.shelf = false;
    if (!S.list.some((x) => x.id === n.id)) S.list.push(metaOf(n));
    renderBooks(); renderList(); renderEditor();
    if (o.start === 'body' || o.title) $('#nt-body')?.focus(); else focusTitle();
  }
  async function newJournal(date) {
    await flush(); await dropIfEmpty();
    if (S.sec !== 'vault') { S.sec = 'vault'; pref.set({ sec: 'vault' }); applySec(); }
    if (!S.state.unlocked) { S.book = 'journal'; S.section = null; renderBooks(); renderList(); return journalPrompt(newJournal); }
    const d = date instanceof Date ? date : new Date();
    // a journal entry goes in a locked section called Journal, inside the notebook you're in (or Notes)
    const book = !['all', 'journal', 'trash'].includes(S.book) ? S.book : 'Notes';
    S.q = ''; S.hits = null;
    const n = await call('notesSave', { title: d.toLocaleDateString([], { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }), body: '', notebook: book, section: 'Journal', journal: true });
    S.cur = n; S.dirty = false; S.book = book; S.section = 'Journal'; S.tok++;
    if (!S.list.some((x) => x.id === n.id)) S.list.push(metaOf(n));
    renderBooks(); renderList(); renderEditor(); $('#nt-body')?.focus();
  }
  function move(n) {
    const books = [...new Set(S.list.filter((x) => !x.deleted).map((x) => x.notebook || 'Notes'))].sort();
    modal(`<h3>Move "${esc(n.title || 'Untitled')}"</h3>
      <label>Notebook</label><input id="mv-b" list="mv-books" value="${esc(n.notebook || '')}"><datalist id="mv-books">${books.map((b) => `<option value="${esc(b)}">`).join('')}</datalist>
      <label>Section</label><input id="mv-s" value="${esc(n.section || '')}">
      <label class="nt-tick"><input type="checkbox" id="mv-j" ${n.journal ? 'checked' : ''} ${S.state.unlocked ? '' : 'disabled'}> journal entry (password protected)${S.state.unlocked ? '' : ' · unlock the journal to change this'}</label>
      <button class="nt-go" id="mv-go">MOVE</button>`, (box) => {
      box.querySelector('#mv-go').addEventListener('click', async () => {
        Object.assign(S.cur, { notebook: box.querySelector('#mv-b').value.trim() || 'Notes', section: box.querySelector('#mv-s').value.trim(), journal: box.querySelector('#mv-j').checked, jm: box.querySelector('#mv-j').checked });
        S.dirty = true; await flush(); closeModal(); renderBooks(); renderEditor();
      });
    });
  }
  async function history(n) {
    await flush();
    const h = await call('notesHistory', n.id);
    modal(`<h3>Earlier versions</h3><p class="dim">A version is kept every time a page is edited after a 10-minute break (the last 20), and whenever another copy had a newer one.</p>
      <div class="nt-hist">${h.length ? h.map((v) => `<button data-at="${v.at}">${new Date(v.at).toLocaleString()}</button>`).join('') : '<p class="dim">No earlier versions yet.</p>'}</div><div id="nt-hv"></div>`, (box) => {
      box.querySelectorAll('[data-at]').forEach((b) => b.addEventListener('click', async () => {
        const v = await call('notesVersion', n.id, +b.dataset.at);
        box.querySelector('#nt-hv').innerHTML = `<div class="nt-read small">${md(v.body, { ro: true })}</div><button class="nt-go" id="nt-hr">RESTORE THIS VERSION</button>`;
        fillBlobs(box.querySelector('#nt-hv'));
        box.querySelector('#nt-hr').addEventListener('click', async () => { Object.assign(S.cur, { title: v.title, body: v.body, blobs: v.blobs }); S.dirty = true; await flush(); closeModal(); renderEditor(); toast('VERSION RESTORED'); });
      }));
    });
  }

  // ---------------- import, copies, vault settings ----------------
  async function importOneNote() {
    const guess = await call('notesExportFolderGuess').catch(() => null);
    modal(`<h3>Bring your OneNote in</h3>
      <p class="dim">Every page is encrypted the moment it's imported. Running an import again only adds what's new.</p>
      <button class="nt-go" id="im-folder">FROM EXPORTED FILES${guess ? ' (Documents\OneNote Notes found)' : ''}</button>
      <p class="dim">Folders of notebooks with a .txt file per page, its pictures beside it, and a PDF per section.</p>
      <button class="nt-go ghost" id="im-app">FROM THE ONENOTE APP</button>
      <p class="dim">Reads straight out of OneNote for Windows, if it's still installed.</p>`, (box) => {
      box.querySelector('#im-folder').addEventListener('click', () => run(() => call('notesImportFolder', guess)));
      box.querySelector('#im-app').addEventListener('click', () => run(() => call('notesImport')));
    });
    async function run(fn) {
      closeModal();
      $('#nt-imp').classList.remove('hidden');
      $('#nt-imp').innerHTML = '<b>IMPORTING…</b> getting started';
      try { const r = await fn(); if (r) toast(`IMPORT DONE · ${r.added} PAGES ADDED`); else $('#nt-imp').classList.add('hidden'); }
      catch (e) { toast(`IMPORT FAILED: ${e.message}`, true); }
      loadList();
    }
  }
  hs.on('notes-import', (s) => {
    const el = $('#nt-imp');
    if (!el) return;
    el.classList.remove('hidden');
    const pct = s.total ? Math.round((s.done / s.total) * 100) : 0;
    el.innerHTML = s.finished
      ? `<b>✓ ONENOTE IMPORTED</b> ${s.added} new pages${s.updated ? `, ${s.updated} updated` : ''}, ${s.skipped} already here${s.kept ? `, ${s.kept} kept because you edited them here` : ''}, ${s.pictures} pictures${s.pdfs ? `, ${s.pdfs} section PDFs` : ''}${s.errors ? `, <span class="bad">${s.errors} couldn't be read</span>` : ''}. Every page is encrypted. <button class="act" id="nt-imp-x">OK</button>`
      : `<b>IMPORTING FROM ONENOTE…</b> ${s.done} / ${s.total} pages · ${s.pictures} pictures <div class="nt-bar"><i style="width:${pct}%"></i></div>`;
    $('#nt-imp-x')?.addEventListener('click', () => el.classList.add('hidden'));
    if (s.done % 25 === 0 || s.finished) loadList();
  });

  function copies() {
    const s = S.state, el = $('#nt-copies');
    if (!el || !s) return;
    el.innerHTML = `<span class="ok">LAPTOP ✓</span>` + s.mirrors.map((m) => {
      const name = /^[A-Z]:\\/i.test(m.dir) ? m.dir.slice(0, 2) : m.dir.startsWith('\\\\') ? 'SERVER' : m.dir;
      return `<span class="${m.ok && m.here ? 'ok' : 'warn'}" title="${esc(m.dir)}">${esc(name)} ${m.ok && m.here ? `✓ ${ago(m.at)}` : m.running ? '…' : m.here ? '⚠' : '· not plugged in'}</span>`;
    }).join('') + (s.mirrors.length ? '' : '<span class="warn">only 1 copy: add the SSD in ⚙ VAULT</span>');
  }

  async function vaultSettings() {
    const s = await call('notesState');
    const drives = await call('notesDrives');
    modal(`<h3>Vault settings</h3>
      <label>Copies (besides this laptop)</label>
      <div class="nt-mir">${s.mirrors.map((m, k) => `<div><span>${esc(m.dir)}</span><em>${m.here ? (m.ok ? `synced ${ago(m.at)}` : m.error || '') : 'not reachable'}</em><button data-rm="${k}">✕</button></div>`).join('') || '<p class="dim">None yet.</p>'}</div>
      <div class="nt-row">${drives.filter((d) => !s.mirrors.some((m) => m.dir.toLowerCase() === d.suggest.toLowerCase())).map((d) => `<button class="act" data-add="${esc(d.suggest)}">+ ${esc(d.root)} ${esc(d.label)}</button>`).join('')}<button class="act" id="vs-pick">+ CHOOSE A FOLDER (SERVER…)</button><button class="act" id="vs-sync">SYNC NOW</button></div>
      <p class="dim">Home server later: share a folder on it, then add it here as \\\\servername\\share\\HYPERSPACE Notes (or map it to a drive letter).</p>
      <label>Lock automatically after</label><div class="nt-row"><input type="number" id="vs-min" min="0" max="240" value="${s.autoLockMin}" style="width:80px"> minutes without use (0 = only when Windows locks or sleeps)</div>
      <label>Spell check</label><label class="nt-tick"><input type="checkbox" id="vs-spell" ${window.hsSpell?.enabled() === false ? '' : 'checked'}> underline misspelled words in notes and offer corrections when you right-click them</label>
      <label>Change master password</label><input type="password" id="vs-old" placeholder="current password (or recovery key)"><input type="password" id="vs-new" placeholder="new password (10+ characters)"><input type="password" id="vs-new2" placeholder="new password again">
      <button class="nt-go" id="vs-pw">CHANGE PASSWORD</button>
      <label>Recovery key</label><p class="dim">The other way in if you forget your password. Lost it, or never saw one? Make a new one. It replaces the old key, but old backup copies of the vault may still open with the old one.</p>
      <input type="password" id="vs-rpw" placeholder="current password" autocomplete="current-password">
      <button class="nt-go" id="vs-rec">MAKE A NEW RECOVERY KEY</button>
      <p class="dim">The main copy lives in ${esc(s.dir)}.</p>`, (box) => {
      box.querySelector('#vs-rec').addEventListener('click', async (e) => {
        const b = e.target, pw = box.querySelector('#vs-rpw').value;
        if (!pw) return toast('TYPE YOUR CURRENT PASSWORD FIRST', true);
        b.disabled = true;
        try { newKeyBox((await call('notesNewRecovery', pw)).recovery); } catch (er) { toast(er.message.toUpperCase(), true); b.disabled = false; }
      });
      const setM = async (list) => { await call('notesMirrors', list); closeModal(); vaultSettings(); };
      box.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => setM(s.mirrors.filter((_, k) => k !== +b.dataset.rm).map((m) => m.dir))));
      box.querySelectorAll('[data-add]').forEach((b) => b.addEventListener('click', () => setM([...s.mirrors.map((m) => m.dir), b.dataset.add])));
      box.querySelector('#vs-pick').addEventListener('click', async () => { const d = await call('routerPickFolder', 'Choose a folder for a copy of your notes'); if (d) setM([...s.mirrors.map((m) => m.dir), d.endsWith('HYPERSPACE Notes') ? d : `${d.replace(/[\\/]$/, '')}\\HYPERSPACE Notes`]); });
      box.querySelector('#vs-sync').addEventListener('click', async () => { toast('SYNCING COPIES…'); await call('notesSyncNow'); closeModal(); vaultSettings(); });
      box.querySelector('#vs-spell').addEventListener('change', (e) => window.hsSpell?.set(e.target.checked));
      box.querySelector('#vs-min').addEventListener('change', (e) => call('notesAutoLock', +e.target.value));
      box.querySelector('#vs-pw').addEventListener('click', async () => {
        const o = box.querySelector('#vs-old').value, a = box.querySelector('#vs-new').value, b = box.querySelector('#vs-new2').value;
        if (a.length < 10) return toast('USE AT LEAST 10 CHARACTERS', true);
        if (a !== b) return toast("THE NEW PASSWORDS DON'T MATCH", true);
        try { await call('notesPassword', o, a); toast('PASSWORD CHANGED · THE COPIES UPDATE ON THEIR NEXT SYNC'); closeModal(); } catch (e) { toast(e.message.toUpperCase(), true); }
      });
    });
  }

  // the new key, shown once (closed by accident = make another one)
  function newKeyBox(key) {
    modal(`<h3>Your new recovery key</h3>
      <p><b>Write it on paper</b> and keep it somewhere safe, away from this laptop. It is not shown again. It replaces your old key, but keep the old one private too: old backup copies may still open with it.</p>
      <div class="nt-recovery">${esc(key)}</div>
      <label class="nt-tick"><input type="checkbox" id="rk-saved"> I've written it down somewhere safe</label>
      <button class="nt-go" id="rk-done" disabled>DONE</button>`, (box) => {
      box.querySelector('#rk-saved').addEventListener('change', (e) => { box.querySelector('#rk-done').disabled = !e.target.checked; });
      box.querySelector('#rk-done').addEventListener('click', closeModal);
    });
  }

  // ---------------- journal calendar ----------------
  const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  function parseJDate(title) {
    let t = String(title || '').trim().replace(/\s+/g, ' ').replace(/^(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,?\s+/i, '');
    t = t.replace(/[,\s]+(?:at\s+)?\d{1,2}[:.]\d{2}(?::\d{2})?\s*(?:am|pm)?$/i, '').replace(/[T\s]\d{1,2}:\d{2}(?::\d{2})?(?:\.\d+)?Z?$/i, '');
    let m = t.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})$/);
    if (m) return new Date(+m[1], m[2] - 1, +m[3]);
    m = t.match(/^(\d{1,2})[-./](\d{1,2})[-./](\d{4}|\d{2})$/);
    if (m) { const y = +m[3] < 100 ? 2000 + +m[3] : +m[3], a = +m[1], b = +m[2]; return a > 12 ? new Date(y, b - 1, a) : new Date(y, a - 1, b); }
    // month names spelled out: "Nov 3 2026", "November 3rd, 2026", "3 Nov 2026", "3rd of November, 2026"
    const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'], mon = (w) => MON.indexOf(w.slice(0, 3).toLowerCase());
    m = t.match(/^([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/i);
    if (m && mon(m[1]) >= 0) return new Date(+m[3], mon(m[1]), +m[2]);
    m = t.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([a-z]{3,9})\.?,?\s+(\d{4})$/i);
    if (m && mon(m[2]) >= 0) return new Date(+m[3], mon(m[2]), +m[1]);
    const d = new Date(t.replace(/(\d)(?:st|nd|rd|th)\b/i, '$1').replace(/\bof\b/i, ''));
    return isNaN(d) ? null : new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }
  // ‹ OLDER / NEWER › in the JOURNAL bar: step through the dated entries in date order (dir 1 = older, -1 = newer)
  function stepEntry(dir) {
    if (!S.state?.unlocked) return journalPrompt();
    const l = S.list.filter((n) => inVault(n) && !n.deleted && !isSectionPdf(n) && entryTime(n) !== null).sort((a, b) => byEntryDate(a, b, -1));
    if (!l.length) return toast('NO DATED ENTRIES YET');
    const i = l.findIndex((n) => n.id === S.cur?.id), j = i < 0 ? 0 : i + dir;
    if (j < 0 || j >= l.length) return toast(dir > 0 ? 'THIS IS YOUR OLDEST ENTRY' : 'THIS IS YOUR NEWEST ENTRY');
    openNote(l[j].id);
  }
  window.__hsJournalOrder = () => visible().map((n) => n.title); // test hook: the titles in the order the list shows them
  function journalDays() {
    const days = new Map();
    for (const n of S.list) { if (!inVault(n) || n.deleted) continue; const d = parseJDate(n.title); if (d && d.getFullYear() > 1970 && !days.has(ymd(d))) days.set(ymd(d), n.id); }
    return days;
  }
  function streaks(days) {
    const day = new Date(); day.setHours(0, 0, 0, 0);
    let cur = 0; const c = new Date(day);
    if (!days.has(ymd(c))) c.setDate(c.getDate() - 1);
    while (days.has(ymd(c))) { cur++; c.setDate(c.getDate() - 1); }
    const keys = [...days.keys()].sort(); let best = 0, run = 0, prev = null;
    for (const k of keys) { const d = new Date(k + 'T00:00:00'); run = prev && Math.round((d - prev) / 864e5) === 1 ? run + 1 : 1; best = Math.max(best, run); prev = d; }
    return { cur, best };
  }
  // what CALENDAR (notes-cal.js) may see of the notes: which days have a journal entry (only while the journal is
  // unlocked), opening pages, and making a page for an event. The calendar file never holds any of it.
  window.hsNotesBridge = {
    ready: () => !!root.querySelector('.nt-app'),
    unlocked: () => !!S.state?.unlocked,
    days: () => (S.state?.unlocked ? journalDays() : new Map()),
    streaks: () => { const d = S.state?.unlocked ? journalDays() : new Map(); return { ...streaks(d), all: d.size }; },
    async openDay(day) { if (!S.state?.unlocked) return; const id = journalDays().get(day); if (id) { await setSec('vault'); openNote(id); } else newJournal(new Date(`${day}T00:00:00`)); },
    async unlock() { await setSec('vault'); journalPrompt(() => { setSec('cal'); }); },
    show: () => setSec('cal'),
    has: (id) => S.list.some((n) => n.id === id && !n.deleted),
    open: (id) => openNote(id),
    async make({ title, body }) {
      const n = await call('notesSave', { title, body, notebook: 'Notes', section: '' });
      if (n && !S.list.some((x) => x.id === n.id)) S.list.push(metaOf(n));
      return n ? n.id : null;
    },
  };

  // ---------------- note templates ----------------
  const TPL_KEY = 'hs-notes-templates';
  const userTpls = () => { try { const a = JSON.parse(localStorage.getItem(TPL_KEY) || '[]'); return Array.isArray(a) ? a.filter((t) => t && t.name) : []; } catch { return []; } };
  const setTpls = (a) => { try { localStorage.setItem(TPL_KEY, JSON.stringify(a)); } catch {} };
  const longDate = () => new Date().toLocaleDateString([], { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  const BUILTIN_TPLS = [
    { name: 'Daily page', body: '# {{date}}\n\n## Top 3 today\n- [ ] \n- [ ] \n- [ ] \n\n## Schedule\n| Time | What |\n| --- | --- |\n|  |  |\n|  |  |\n\n## Notes\n\n\n## Done / gratitude\n' },
    { name: 'DJ set plan', body: '# DJ set plan · {{date}}\n\n**Event:** \n**Venue:** \n**Set time:** \n**Length:** \n\n## Vibe / arc\n\n\n## Tracklist\n| # | Track | Artist | Key | BPM | Notes |\n| --- | --- | --- | --- | --- | --- |\n| 1 |  |  |  |  |  |\n| 2 |  |  |  |  |  |\n| 3 |  |  |  |  |  |\n\n## Must-play\n- [ ] \n\n## After the set\n' },
    { name: 'Gig checklist', body: '# Gig checklist · {{date}}\n\n## Before leaving\n- [ ] USB sticks / crate exported\n- [ ] Laptop + charger\n- [ ] Headphones + spare cable\n- [ ] Controller + power\n- [ ] Visuals loaded\n\n## At the venue\n- [ ] Soundcheck\n- [ ] Levels and booth monitor\n- [ ] Settle the fee\n\n## After\n- [ ] Pack everything\n- [ ] Post the clip\n' },
    { name: 'Meeting notes', body: '# Meeting · {{date}}\n\n**With:** \n**About:** \n\n## Agenda\n- \n\n## Notes\n\n\n## Decisions\n- \n\n## Action items\n- [ ] \n- [ ] \n' },
    { name: 'Track ideas', body: '# Track ideas · {{date}}\n\n## Spark\n\n\n## Details\n| Working title | BPM | Key | Mood |\n| --- | --- | --- | --- |\n|  |  |  |  |\n\n## Elements to try\n- \n\n## To do\n- [ ] Sketch the drop\n- [ ] Bass\n- [ ] Arrangement\n- [ ] Bounce a demo\n' },
    { name: 'Packing list', body: '# Packing list · {{date}}\n\n**Trip:** \n\n## Essentials\n- [ ] Phone + charger\n- [ ] Wallet / ID\n- [ ] Keys\n\n## Clothes\n- [ ] \n\n## Tech / gear\n- [ ] \n\n## Last minute\n- [ ] \n' },
  ];
  async function fromTemplate(t) {
    closeModal();
    const body = String(t.body || '').replace(/\{\{date\}\}/g, longDate());
    await newNote({ title: t.name === 'Daily page' ? longDate() : t.name, body, start: 'body' });
  }
  function templatePicker() {
    const mine = userTpls();
    modal(`<h3>NEW FROM TEMPLATE</h3>
      <div class="nt-bhead">BUILT-IN</div><div class="tpl-grid">${BUILTIN_TPLS.map((t, i) => `<button data-b="${i}">${esc(t.name)}</button>`).join('')}</div>
      <div class="nt-bhead">YOURS</div>${mine.length ? `<div class="tpl-grid">${mine.map((t, i) => `<button data-u="${i}">★ ${esc(t.name)}</button>`).join('')}</div><p class="dim">Right-click one of yours to delete it.</p>` : '<p class="dim">None yet. Right-click a page in the list and choose “Save as template…”.</p>'}`, (box) => {
      box.querySelectorAll('[data-b]').forEach((b) => b.addEventListener('click', () => fromTemplate(BUILTIN_TPLS[+b.dataset.b])));
      box.querySelectorAll('[data-u]').forEach((b) => {
        b.addEventListener('click', () => fromTemplate(mine[+b.dataset.u]));
        b.addEventListener('contextmenu', (e) => { e.preventDefault(); hsMenu(e, [{ label: 'Delete template', danger: true, run: () => { const a = userTpls(); a.splice(+b.dataset.u, 1); setTpls(a); toast('TEMPLATE DELETED'); templatePicker(); } }], mine[+b.dataset.u].name); });
      });
    });
  }
  function saveTemplate(n) {
    modal(`<h3>SAVE AS TEMPLATE</h3><label>Template name</label><input id="tp-n" value="${esc(n.title || '')}" maxlength="60"><button class="nt-go" id="tp-go">SAVE TEMPLATE</button>`, (box) => {
      const inp = box.querySelector('#tp-n'); inp.focus(); inp.select();
      const go = () => {
        const name = inp.value.trim(); if (!name) return;
        const a = userTpls().filter((t) => t.name !== name); a.push({ name, body: String(n.body || '') }); setTpls(a);
        closeModal(); toast(`TEMPLATE SAVED · ${name.toUpperCase()}`);
      };
      box.querySelector('#tp-go').addEventListener('click', go);
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    });
  }

  function modal(html, wire) {
    closeModal();
    const m = document.createElement('div');
    m.className = 'nt-modal'; m.id = 'nt-modal';
    m.innerHTML = `<div class="nt-mbox panel"><button class="nt-x" id="nt-mx">✕</button>${html}</div>`;
    document.body.appendChild(m);
    m.addEventListener('click', (e) => { if (e.target === m || e.target.id === 'nt-mx') closeModal(); });
    wire(m);
  }
  function closeModal() { $('#nt-modal')?.remove(); }

  hs.on('notes-state', async (s) => {
    const was = S.state?.unlocked, count = S.state?.count;
    S.state = s;
    if (S.setup) return;
    if (!s.open) { PANES.forEach((p) => { p.cur = null; p.dirty = false; }); S.list = []; S.blobs.clear(); closeModal(); if (s.exists) lockScreen(); return; }
    if (!root.querySelector('.nt-app')) { refresh(); return; } // opened from somewhere else: show the notes
    copies(); lockButton();
    if (was && !s.unlocked) { // the journal just locked: hide its pages
      if (PANES.some((p) => p.cur?.journal)) { PANES.forEach((p) => { if (p.cur?.journal) { p.cur = null; p.dirty = false; } }); renderAll(); }
      S.blobs.clear(); closeModal(); await loadList();
      if (S.sec === 'vault') journalPrompt();
      if (s.why && s.why !== 'locked') toast(`JOURNAL LOCKED · ${s.why.toUpperCase()}`);
    } else if (!was && s.unlocked) await loadList();
    else if (count !== undefined && s.count !== count && !S.adding) await loadList(); // pages arrived from another copy
  });
  // a page saved from the phone link (phone, tablet, another computer's browser): reload it here, so this laptop
  // never writes its older copy back over it. If you're typing in it here right now, your typing wins.
  hs.on('notes-remote-edit', async (m) => {
    if (!S.state?.open || !root.querySelector('.nt-app')) return;
    await loadList().catch(() => {});
    let redraw = false;
    for (const P of PANES) {
      if (!m?.id || P.cur?.id !== m.id) continue;
      if (P.dirty) { toast('THIS PAGE WAS ALSO EDITED ON ANOTHER DEVICE · YOUR TYPING HERE WINS', true); continue; }
      const n = await call('notesGet', m.id).catch(() => null);
      if (n && !n.deleted && P.cur?.id === m.id && !P.dirty) { P.cur = n; redraw = true; }
    }
    if (redraw) renderAll();
  });
  hs.on('config', () => window.drawAccentRow?.($('#nt-acc')));
  HS.viewListeners.push((v) => { if (v === 'notes' && !root.querySelector('.nt-app, .nt-card')) refresh(); if (v !== 'notes') flush(); });
  window.addEventListener('beforeunload', () => { flush(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
  refresh();
})($);
