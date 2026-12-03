// CLAUDE tab agent tools: FILE ROUTER, USB, PHONE LINK and DECK shortcuts (game tools: modules/gaming/claude-tools.js) (see the "area modules" block in
// renderer/claude-tools.js). Read tools run at once; files_router_undo, files_router_run and deck_open
// wait for the user's ALLOW. Privacy: no file path that K.secretFile() flags, no phone pairing key, QR code, token,
// certificate or link URL ever leaves here (phone_status copies only whitelisted fields).
(() => {
  if (window.hs && hs.liteBoot) return; // LITE launch: this part stays off to save memory (see LOOKS LEVEL in src/main.js)
  if (typeof hs === 'undefined' || hs.remote || !window.hsClaudeTools) return;
  const T = window.hsClaudeTools, K = T.KIT;
  const s = (d, extra) => K.str(d, extra);

  // ---------- small helpers ----------
  const base = (p) => String(p || '').split(/[\\/]/).filter(Boolean).pop() || String(p || '');
  const dir = (p) => { const a = String(p || '').split(/[\\/]/); a.pop(); return a.join('\\'); };
  const safePath = (p) => (K.secretFile(p) ? '(hidden)' : K.scrub(p));
  const folderName = (p) => (K.secretFile(p) ? '(hidden)' : base(p));
  const when = (ms) => (ms ? new Date(ms).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
  const ago = (ms) => (ms ? K.ago(ms) : 'never');
  const hrs = (min) => { min = Math.round(Number(min) || 0); return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`; };
  const midnight = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };

  // caches so the (synchronous) ALLOW card can name things: filled by every read of that area
  let routerCache = null; const moveCache = new Map();
  async function routerGet() { routerCache = await K.call('routerGet'); for (const e of routerCache?.log || []) moveCache.set(e.id, e); return routerCache; }
  setTimeout(() => { routerGet().catch(() => {}); }, 4000); // cheap (in-memory): lets files_router_run's card list the rules

  // ---------- FILE ROUTER ----------
  async function routerStatus() {
    const r = await routerGet(), cfg = r.cfg || {}, log = r.log || [], t0 = midnight();
    const today = log.filter((e) => e.time >= t0 && !e.undone);
    const rules = (cfg.rules || []).map((x) => ({ name: x.name, on: !!x.enabled, types: (x.exts || []).join(' '), to: safePath(x.dest) }));
    let pipe = null; try { const p = await K.call('pipeGet'); pipe = { video_convert_on: !!p.enabled, converting_now: (p.queue || []).length }; } catch {}
    const info = { router_on: !!r.enabled, folders_watched: (cfg.watch || []).map(safePath), watching_now: r.watching || 0, moved_today: today.length,
      moves_remembered: log.length, note: 'The move list is kept only while HYPERSPACE is open.', rules, video_pipeline: pipe || undefined };
    const card = { kind: 'stats', title: 'FILE ROUTER', items: [
      { label: 'Router', value: r.enabled ? 'ON' : 'OFF', level: r.enabled ? 'ok' : 'warn', sub: r.enabled ? `watching ${r.watching || 0} folder${r.watching === 1 ? '' : 's'}` : 'turn on in FILE ROUTER' },
      { label: 'Moved today', value: String(today.length), sub: log.length ? `last: ${ago(log[0].time)}` : 'nothing yet' },
      { label: 'Watched folders', value: String((cfg.watch || []).length), sub: (cfg.watch || []).map(folderName).slice(0, 3).join(', ') },
      ...rules.map((x) => ({ label: x.name, value: x.on ? 'ON' : 'off', level: x.on ? 'ok' : undefined, sub: x.on ? `→ ${folderName(x.to)}` : undefined })),
      ...(pipe ? [{ label: 'Video convert', value: pipe.video_convert_on ? 'ON' : 'off', sub: pipe.converting_now ? `${pipe.converting_now} in the queue` : undefined }] : []),
    ] };
    return { text: K.J(info), card };
  }
  async function routerRecent(limit) {
    const r = await routerGet(), log = (r.log || []).slice(0, limit);
    const moves = log.map((e) => ({ id: e.id, file: K.secretFile(e.from) ? '(hidden)' : K.scrub(e.oldName), saved_as: K.secretFile(e.to) ? '(hidden)' : K.scrub(e.newName),
      from_folder: folderName(dir(e.from)), to_folder: folderName(dir(e.to)), rule: e.rule, when: when(e.time), undone: !!e.undone || undefined }));
    if (!moves.length) return { text: K.J({ moves: [], note: 'No files moved since HYPERSPACE started.' }), card: { kind: 'list', title: 'RECENT FILE MOVES', rows: [], note: 'Nothing moved yet since HYPERSPACE started.' } };
    const rows = moves.map((m) => ({ title: m.file, sub: `${m.from_folder} → ${m.to_folder} · ${m.when}`, badge: m.undone ? 'UNDONE' : m.rule,
      action: m.undone || m.file === '(hidden)' ? undefined : { label: 'UNDO', tool: 'files_router_undo', input: { id: m.id } } }));
    return { text: K.J({ moves }), card: { kind: 'list', title: 'RECENT FILE MOVES', rows } };
  }

  // ---------- USB ----------
  async function usbDevices() {
    let t; try { t = await K.call('usbTree'); } catch (x) { throw new Error(/HyperCore|ENOENT|spawn/i.test(String(x.message || x)) ? 'The USB ports cannot be read right now: the HYPERSPACE helper (HyperCore) is not running.' : 'The USB ports could not be read: ' + String(x.message || x).replace(/^.*Error:\s*/, '')); }
    let names = {}; try { names = (await K.call('portNames')) || {}; } catch {}
    const devs = [];
    const walk = (d, where) => {
      if (!d) return;
      devs.push({ socket: where, device: K.scrub(d.name || d.product || 'device'), maker: K.scrub(d.maker || '') || undefined, speed: d.speed || undefined, power_mA: d.maxMa || undefined, hub: d.isHub || undefined });
      (d.hub?.ports || []).forEach((p) => walk(p.device, `${where} → hub port ${p.port}`));
    };
    for (const sk of t.sockets || []) walk(sk.device, names[sk.id] ? `${sk.label} (${K.scrub(names[sk.id])})` : sk.label);
    const builtIn = (t.builtin || []).map((d) => K.scrub(d.name || 'device'));
    const empty = (t.sockets || []).filter((x) => !x.device).map((x) => x.label);
    const info = { plugged_in: devs, empty_sockets: empty, built_in_devices: builtIn, new_today: (t.newDevices || []).map((d) => K.scrub(d.name)) };
    return { text: K.J(info), card: { kind: 'table', title: 'PLUGGED IN NOW', cols: ['Socket', 'Device', 'Maker', 'Speed', 'Power'],
      rows: devs.map((d) => [d.socket, d.device, d.maker || '', d.speed || '', d.power_mA ? `${d.power_mA} mA` : '']),
      note: devs.length ? (empty.length ? `Empty: ${empty.join(', ')}` : undefined) : 'Nothing is plugged into the USB sockets.' } };
  }
  async function usbHistory(limit) {
    const list = ((await K.call('usbHistory')) || []).slice(0, limit);
    const rows = list.map((e) => ({ device: K.scrub(e.name), maker: K.scrub(e.maker || '') || undefined, plugged_in_now: !!e.on, last_seen: when(e.last), first_seen: when(e.first), times_plugged: e.count || 1, socket: e.sockLabel || undefined }));
    return { text: K.J({ devices: rows }), card: { kind: 'table', title: 'USB HISTORY', cols: ['Device', 'Now', 'Last seen', 'Times', 'Socket'],
      rows: rows.map((r) => [r.device, r.plugged_in_now ? 'PLUGGED IN' : 'out', r.last_seen, String(r.times_plugged), r.socket || '']),
      note: rows.length ? undefined : 'No USB history yet. It fills in once HARDWARE > PORTS has looked at the sockets.' } };
  }

  // ---------- PHONE LINK (whitelisted fields only) ----------
  async function phoneStatus() {
    const r = (await K.call('remoteInfo')) || {};
    let trusted = []; try { trusted = (await K.call('remoteTrusted')) || []; } catch {}
    const port = Number(r.port) || undefined;
    const addresses = (Array.isArray(r.urls) ? r.urls : []).map((u) => (u && /^[\d.]+$/.test(String(u.address)) ? `${u.address}:${port}` : null)).filter(Boolean);
    const phones = trusted.map((p) => ({ name: K.scrub(String(p.name || p.kind || 'phone')).slice(0, 60), kind: p.kind ? String(p.kind).slice(0, 30) : undefined, paired: when(Number(p.added)), last_seen: p.last ? ago(Number(p.last)) : 'never' }));
    const devices = (Array.isArray(r.devices) ? r.devices : []).map((d) => ({ kind: String(d.kind || 'device').slice(0, 30), last_seen: d.last ? ago(Number(d.last)) : 'never' }));
    const onTrusted = !!r.network && (r.trusted || []).includes(r.network);
    const info = { phone_link_on: !!r.enabled, running: !!r.running, paused_on_this_network: !!r.paused || undefined, on_a_trusted_network: onTrusted,
      connected_now: Number(r.clients) || 0, encrypted_link: !!r.encrypted, away_mode_ready: !!r.awayUrl, local_addresses: addresses,
      paired_phones: phones, recent_devices: devices, how_to_pair: 'PHONE LINK (top bar) shows the QR code to scan.' };
    const state = !r.enabled ? 'OFF' : r.running ? 'ON' : r.paused ? 'PAUSED' : 'STARTING';
    return { text: K.J(info), card: { kind: 'stats', title: 'PHONE LINK', items: [
      { label: 'Phone link', value: state, level: state === 'ON' ? 'ok' : 'warn', sub: r.paused ? 'paused: not a trusted network' : undefined },
      { label: 'Connected now', value: String(info.connected_now) },
      { label: 'Paired phones', value: String(phones.length), sub: phones.slice(0, 2).map((p) => p.name).join(', ') || undefined },
      { label: 'Address', value: addresses[0] || '—', sub: addresses.length > 1 ? `+${addresses.length - 1} more` : undefined },
      { label: 'Encrypted', value: r.encrypted ? 'YES' : 'no', level: r.encrypted ? 'ok' : undefined },
      { label: 'Away mode', value: r.awayUrl ? 'READY' : 'off', sub: r.awayUrl ? 'over Tailscale' : undefined },
      ...phones.slice(0, 6).map((p) => ({ label: p.name, value: p.last_seen, sub: p.kind })),
    ] } };
  }

  // ---------- DECK shortcuts ----------
  const customs = () => (Array.isArray(HS.config?.shortcuts?.custom) ? HS.config.shortcuts.custom : []).filter((c) => c && c.id);
  function kindOf(c) {
    if (!c.open) return 'keys';
    const o = String(c.open).trim();
    if (/^https?:\/\//i.test(o)) return 'website';
    if (/\.(exe|lnk|appref-ms|url|bat|cmd)$/i.test(o)) return 'app';
    if (/\.[a-z0-9]{1,6}$/i.test(base(o))) return 'file';
    return 'folder';
  }
  function whereOf(c) {
    const k = kindOf(c);
    if (k === 'keys') return `keys ${String(c.keys || '').slice(0, 40)}`;
    if (k === 'website') { try { return new URL(c.open).host; } catch { return 'website'; } }
    return safePath(c.open);
  }
  function deckShortcuts() {
    const list = customs().map((c) => ({ id: c.id, name: K.scrub(c.label || 'shortcut'), kind: kindOf(c), opens: whereOf(c) }));
    const note = list.length ? 'Only "app", "file", "folder" and "website" shortcuts can be opened from here (not key combos).' : 'No shortcuts of your own yet. DECK > shortcuts > + adds one.';
    return { text: K.J({ shortcuts: list, note }), card: { kind: 'list', title: 'MY SHORTCUTS', note: list.length ? undefined : note,
      rows: list.map((x) => ({ title: x.name, sub: x.opens, badge: x.kind.toUpperCase(), action: x.kind === 'keys' || x.opens === '(hidden)' ? undefined : { label: 'OPEN', tool: 'deck_open', input: { id: x.id } } })) } };
  }

  const ID = (d) => s(d);
  T.add({
    defs: [
      { name: 'files_router_status', ok: false, description: 'FILE ROUTER status: whether it is on, which folders it watches, its rules (file types → target folder) and how many files it moved today. Shows a stats card.', input_schema: K.obj({}) },
      { name: 'files_router_recent', ok: false, description: 'Recent files the FILE ROUTER moved (file name, from folder → to folder, when, move id), newest first. The card has an UNDO button per move. Only moves since HYPERSPACE last started.', input_schema: K.obj({ limit: K.int('How many moves', 1, 50) }) },
      { name: 'files_router_undo', ok: true, description: 'Undo one FILE ROUTER move by its id (from files_router_recent): puts the file back where it came from. Asks the user first.', input_schema: K.obj({ id: ID('The move id from files_router_recent') }) },
      { name: 'files_router_run', ok: true, description: 'Sort the files already sitting in the watched folders (Downloads) now, using the router rules. Asks the user first. Works even when the router is off.', input_schema: K.obj({}) },
      { name: 'usb_devices', ok: false, description: 'What is plugged into the laptop\'s USB sockets right now (socket, device, maker, speed, power), plus empty sockets and built-in devices. Shows a table.', input_schema: K.obj({}) },
      { name: 'usb_history', ok: false, description: 'USB devices seen before, most recent first: whether plugged in now, last and first seen, how many times plugged in, which socket. Shows a table.', input_schema: K.obj({ limit: K.int('How many devices', 1, 60) }) },
      { name: 'phone_status', ok: false, description: 'PHONE LINK (phone remote) status: on or off, phones connected now, paired phones with last seen, the laptop\'s local address, encrypted / away mode. Never includes pairing keys or links.', input_schema: K.obj({}) },
      { name: 'deck_shortcuts', ok: false, description: 'The user\'s own saved DECK shortcuts (id, name, kind: app | file | folder | website | keys, and what it opens). The card has an OPEN button for each one that opens something.', input_schema: K.obj({}) },
      { name: 'deck_open', ok: true, description: 'Open one saved DECK shortcut (app, file, folder or website) by its id from deck_shortcuts. Asks the user first. Key-combo shortcuts cannot be run this way.', input_schema: K.obj({ id: ID('The shortcut id from deck_shortcuts') }) },
    ],
    async run(name, input) {
      input = input || {};
      switch (name) {
        case 'files_router_status': return routerStatus();
        case 'files_router_recent': return routerRecent(K.clamp(input.limit, 1, 50, 20));
        case 'files_router_undo': {
          const id = String(input.id || '').trim(); if (!/^[a-z0-9]{4,24}$/i.test(id)) throw new Error('That is not a move id. Use one from files_router_recent.');
          const r = await routerGet(), e = (r.log || []).find((x) => x.id === id);
          if (!e) throw new Error('That move is not in the list any more (the list starts over when HYPERSPACE restarts).');
          if (e.undone) throw new Error('That move was already undone.');
          if (K.secretFile(e.from) || K.secretFile(e.to)) throw new Error('HYPERSPACE does not let Claude move that file. Undo it in FILE ROUTER.');
          await K.call('routerUndo', id); routerGet().catch(() => {});
          return `Put ${e.oldName} back in ${folderName(dir(e.from))}.`;
        }
        case 'files_router_run': {
          const done = (await K.call('routerRunNow')) || []; routerGet().catch(() => {});
          if (!done.length) return 'Nothing to sort: no files in the watched folders matched a rule.';
          const per = {}; for (const e of done) per[folderName(dir(e.to))] = (per[folderName(dir(e.to))] || 0) + 1;
          return { text: `Moved ${done.length} file${done.length > 1 ? 's' : ''}: ` + Object.entries(per).map(([f, n]) => `${n} → ${f}`).join(', ') + '. Each one can be undone (files_router_recent).',
            card: { kind: 'list', title: `SORTED ${done.length} FILE${done.length > 1 ? 'S' : ''}`, rows: done.slice(0, 60).map((e) => ({ title: K.secretFile(e.from) ? '(hidden)' : K.scrub(e.oldName), sub: `→ ${folderName(dir(e.to))}`, badge: e.rule, action: K.secretFile(e.from) ? undefined : { label: 'UNDO', tool: 'files_router_undo', input: { id: e.id } } })) } };
        }
        case 'usb_devices': return usbDevices();
        case 'usb_history': return usbHistory(K.clamp(input.limit, 1, 60, 25));
        case 'phone_status': return phoneStatus();
        case 'deck_shortcuts': return deckShortcuts();
        case 'deck_open': {
          const c = customs().find((x) => x.id === String(input.id || ''));
          if (!c) throw new Error('No saved shortcut with that id. Use an id from deck_shortcuts.');
          if (!c.open) throw new Error(`"${c.label}" is a key combo, not something to open. Press it on the DECK.`);
          if (K.secretFile(c.open)) throw new Error('HYPERSPACE does not let Claude open that file.');
          await K.call('openTarget', c.open);
          return `Opened "${c.label}".`;
        }
      }
      throw new Error('Unknown tool ' + name);
    },
    describe(name, i) {
      i = i || {};
      switch (name) {
        case 'files_router_undo': {
          const e = moveCache.get(String(i.id || ''));
          return e ? `Undo the move of "${K.secretFile(e.from) ? 'a hidden file' : e.oldName}": put it back in ${folderName(dir(e.from))}` : 'Undo one FILE ROUTER move (put the file back where it was)';
        }
        case 'files_router_run': {
          const w = routerCache?.cfg?.watch || [];
          return `Sort the files in ${w.length ? w.map(folderName).join(', ') : 'Downloads'} now: files that match a rule move to their folders (each can be undone)`;
        }
        case 'deck_open': {
          const c = customs().find((x) => x.id === String(i.id || ''));
          return c ? `Open your shortcut "${c.label}" (${kindOf(c)}: ${whereOf(c)})` : 'Open a saved DECK shortcut';
        }
      }
      return name;
    },
    preview(name) {
      if (name !== 'files_router_run') return '';
      const rules = (routerCache?.cfg?.rules || []).filter((r) => r.enabled);
      if (!rules.length) return routerCache ? 'No rules are switched on, so nothing will move.' : '';
      return 'Rules that will be used:\n' + rules.map((r) => `${r.name}: .${(r.exts || []).join(' .')} → ${folderName(r.dest)}`).join('\n') + '\nFiles that are still downloading are skipped. Nothing is overwritten.';
    },
  });
})();
