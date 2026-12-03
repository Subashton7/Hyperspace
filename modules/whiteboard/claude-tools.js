// WHITEBOARD: tools for the CLAUDE tab agent (API engine), so Claude can draw on boards from the chat.
//   app_whiteboard_read  (read-only)  the boards, and the cards on one board (id, kind, text, tag), to plan a change
//   app_whiteboard_draw  (ALLOW card) a layout on a new board, the open board, or a named one; "replace" swaps just those
//                    cards (a region change: kept ids keep their arrows). Ctrl+Z on the board undoes it.
// Loads after renderer/claude-tools.js (Core module loader: "claudeTools"; add-on loader: the "js" list). Does nothing
// without the CLAUDE tab, in LITE, on the phone or in the web demo. Drawing goes through window.hsWhiteboard.open(),
// which never touches the board's ASK box, saved layout mode or selection.
(() => {
  if (typeof hs === 'undefined' || hs.remote || (window.hs && hs.liteBoot)) return;
  const T = window.hsClaudeTools; if (!T || !T.add || window.__wbClaudeTools) return;
  window.__wbClaudeTools = true;
  const K = T.KIT;
  const WB = () => { if (!window.hsWhiteboard) throw new Error('The WHITEBOARD page is not loaded.'); return window.hsWhiteboard; };
  const s = (d, extra) => ({ type: 'string', description: d, ...(extra || {}) });
  const NODE = { type: 'object', additionalProperties: false, required: ['id', 'text', 'owner', 'date', 'group', 'kind', 'color'], properties: {
    id: s('Short id, unique in this layout (n1, n2...). To keep a card you are replacing, reuse its id from app_whiteboard_read.'),
    text: s('Card text, short (max ~12 words)'),
    owner: s('Who does it, or empty'), date: s('Short date like "Dec 3", or empty'), group: s('Group name for the groups layout, or empty'),
    kind: s('"decision" for a yes/no question (drawn as a diamond), "start", or empty'),
    color: s('Empty, or one of #00FF88 #3FF2FF #FF2E9A #9B4DFF #FFDC3C #BEFFD7') } };
  const EDGE = { type: 'object', additionalProperties: false, required: ['from', 'to', 'label'], properties: { from: s('id of the first card'), to: s('id of the next card'), label: s('Short label, or empty') } };
  const DEFS = [
    { name: 'app_whiteboard_read', ok: false,
      description: 'Look at the user\'s WHITEBOARD boards: their names, and the cards on one board (id, kind, text, date/owner tag) plus its arrows. Use before changing part of a board, or to answer questions about a board.',
      input_schema: K.obj({ board: s('"current" for the open board, or a board name') }) },
    { name: 'app_whiteboard_draw', ok: true,
      description: 'Draw on the user\'s WHITEBOARD (a tab in HYPERSPACE): lay ideas out as a flow (steps with arrows), a timeline (dates across, one lane per owner), groups (labelled frames) or a mind map (title in the centre). '
        + 'You give the structure; HYPERSPACE does the positions. Use board "new" for a fresh board (give it a name), "current" to add to the open board, or a board name. '
        + 'To change only part of a board, call app_whiteboard_read first and pass those card ids in "replace". Tell the user to open the WHITEBOARD tab to see it.',
      input_schema: K.obj({
        board: s('"new", "current", or the name of an existing board'),
        name: s('Name for a new board (empty to number it)'),
        layout: s('Layout', { enum: ['flow', 'timeline', 'groups', 'mindmap'] }),
        title: s('Short title shown above the layout (the centre of a mind map), or empty'),
        nodes: { type: 'array', description: 'The cards, max 60', items: NODE },
        edges: { type: 'array', description: 'Arrows between cards (flow: the order and branches). Empty for timeline/groups/mindmap.', items: EDGE },
        replace: { type: 'array', description: 'Ids of cards on that board to replace with these (a region change). Empty to add.', items: s('card id') },
      }) },
  ];
  const short = (v, n) => { v = String(v ?? ''); return v.length > n ? v.slice(0, n - 1) + '…' : v; };
  function read(input) {
    const wb = WB(), all = wb.boards();
    const want = String(input.board || 'current');
    const cur = all.find((b) => b.current);
    if (want !== 'current' && (!cur || cur.name.toLowerCase() !== want.toLowerCase())) {
      if (!all.some((b) => b.name.toLowerCase() === want.toLowerCase())) throw new Error(`No board called "${want}". Boards: ${all.map((b) => b.name).join(', ')}`);
      return K.J({ boards: all.map((b) => b.name), note: `"${want}" is not the open board. Draw on it by name, or ask the user to open it to read its cards.` });
    }
    const items = wb.board.items;
    const cards = items.filter((i) => i.type !== 'arrow' && i.type !== 'ink').slice(0, 200)
      .map((i) => ({ id: i.id, kind: i.type, text: i.type === 'image' ? '[picture] ' + K.scrub(short(i.name, 80)) : K.scrub(short(i.text, 160)), tag: i.tag || undefined }));
    const arrows = items.filter((i) => i.type === 'arrow' && i.from && i.to).slice(0, 300).map((i) => [i.from, i.to, i.text || '']);
    return K.J({ boards: all.map((b) => b.name), open: cur && cur.name, cards, arrows, drawings: items.filter((i) => i.type === 'ink').length });
  }
  function draw(input) {
    const nodes = (Array.isArray(input.nodes) ? input.nodes : []).slice(0, 60);
    if (!nodes.length) throw new Error('Give at least one card in "nodes".');
    const r = WB().open({ board: input.board || 'new', name: input.name, replace: input.replace,
      plan: { layout: input.layout, title: input.title, nodes, edges: Array.isArray(input.edges) ? input.edges : [] } });
    return { text: `Drew ${r.cards} card${r.cards === 1 ? '' : 's'} as ${String(r.layout || '').toUpperCase()} on the board "${r.board}" (${r.items} items). The user sees it in the WHITEBOARD tab; Ctrl+Z there undoes it.`,
      card: { kind: 'stats', title: 'WHITEBOARD · ' + short(r.board, 40), items: [{ label: 'CARDS', value: String(r.cards) }, { label: 'LAYOUT', value: String(r.layout || '').toUpperCase() }, { label: 'ITEMS', value: String(r.items) }] } };
  }
  T.add({
    defs: DEFS,
    run: async (name, input) => (name === 'app_whiteboard_read' ? read(input || {}) : draw(input || {})),
    describe: (name, i) => {
      if (name !== 'app_whiteboard_draw') return 'Look at the whiteboard';
      const n = Array.isArray(i.nodes) ? i.nodes.length : 0, where = i.board === 'new' || !i.board ? `a new board${i.name ? ` "${short(i.name, 40)}"` : ''}` : i.board === 'current' ? 'the open board' : `the board "${short(i.board, 40)}"`;
      return `Draw ${n} card${n === 1 ? '' : 's'} as ${String(i.layout || 'flow').toUpperCase()} on ${where}${Array.isArray(i.replace) && i.replace.length ? `, replacing ${i.replace.length} card${i.replace.length === 1 ? '' : 's'}` : ''}`;
    },
    preview: (name, i) => (name === 'app_whiteboard_draw' ? [i.title ? '# ' + i.title : ''].concat((i.nodes || []).slice(0, 20).map((n) => `- ${n.text}${n.date ? ' · ' + n.date : ''}${n.owner ? ' · @' + n.owner : ''}`)).filter(Boolean).join('\n') : ''),
  });
})();
