// NOTES over the phone link (phone, tablet, another computer's browser): list, read, EDIT, new pages, quick add.
// Everyday notes only: never the journal, dated entries or private (diary / password) sections.
// Kept apart from main.js so it can be tested against a real vault without starting Electron.
module.exports = function phoneNotes({ notes, isPrivate, isDateTitle, notesState, broadcast }) {
  // phone calls never count as laptop activity: they must not keep the journal's auto-lock from running
  const NT = { touch: false };
  const PIC_RE = /!\[[^\]]*\]\(hs-blob:[^)]*\)/g;
  function phoneNoteOk(id) {
    const n = notes.get(String(id), NT), l = n && notes.list(NT).find((x) => x.id === n.id);
    if (!n || !l || n.deleted || n.journal || l.dated || isPrivate(n.notebook, n.section)) throw new Error('not available from the phone');
    return n;
  }
  // everyday notes normally open by themselves at start; if they didn't (the key copy wasn't readable yet), try
  // again when the phone asks, so the phone doesn't need someone at the laptop
  const open = async () => notes.isOpen || (await notes.openNotes().catch(() => false));
  return {
    phoneNotes: async (all) => { // all === true: don't stop at the newest 400 (searches on this laptop)
      if (!(await open())) return { locked: true, exists: notesState().exists };
      const ok = (n) => !n.deleted && !n.journal && !n.dated && !isPrivate(n.notebook, n.section);
      return { notes: notes.list(NT).filter(ok).sort((a, b) => String(b.updated).localeCompare(String(a.updated))).slice(0, all === true ? undefined : 400).map(({ id, title, notebook, section, updated, preview }) => ({ id, title, notebook, section, updated, preview })) };
    },
    // THE PHONE KEEPS EVERYTHING: every everyday note, in full, so the phone can read, search and edit them with the
    // laptop off. The phone asks for what changed since its last look (cursor "updated|id"), up to 120 pages a time
    // (more: ask again), and gets every id that still exists, so pages deleted here (or moved into a private section)
    // go from the phone too. Pictures stay on the laptop: the text shows [picture 1]… like the editor.
    phoneNotesSync: async (cursor) => {
      if (!(await open())) return { locked: true, exists: notesState().exists };
      const ok = (n) => !n.deleted && !n.journal && !n.dated && !isPrivate(n.notebook, n.section);
      const all = notes.list(NT).filter(ok);
      const [cu = '', ci = ''] = String(cursor || '').split('|');
      const key = (n) => [String(n.updated || ''), String(n.id)];
      const after = (n) => { const [u, i] = key(n); return u > cu || (u === cu && i > ci); };
      const cmp = (a, b) => { const [ua, ia] = key(a), [ub, ib] = key(b); return ua < ub ? -1 : ua > ub ? 1 : ia < ib ? -1 : ia > ib ? 1 : 0; };
      const changed = all.filter(after).sort(cmp);
      const batch = changed.slice(0, 120);
      const pages = batch.map((l) => {
        const n = notes.get(l.id, NT) || l;
        let i = 0;
        const body = String(n.body || '').replace(PIC_RE, () => `[picture ${++i}]`);
        // (a page over 500,000 characters comes over cut, marked: readable on the phone, edited on the laptop)
        return { id: l.id, title: n.title, notebook: n.notebook, section: n.section, updated: l.updated, body: body.slice(0, 500000), cut: body.length > 500000 };
      });
      const last = batch[batch.length - 1];
      return { notes: pages, ids: all.map((n) => n.id), more: changed.length > batch.length, cursor: last ? key(last).join('|') : String(cursor || '') };
    },
    phoneNote: async (id) => {
      if (!(await open())) return { locked: true };
      const n = phoneNoteOk(id);
      // pictures show as [picture 1], [picture 2]…; saving puts each one back where its tag is (a deleted tag drops it)
      let i = 0;
      return { id: n.id, title: n.title, notebook: n.notebook, section: n.section, updated: n.updated, body: String(n.body || '').replace(PIC_RE, () => `[picture ${++i}]`) };
    },
    // EDIT from the phone (or any browser on the phone link): same pages as above. Refuses if the page changed
    // somewhere else since it was opened (base = the 'updated' the editor started from), unless force is set.
    phoneNoteSave: async (id, patch) => {
      if (!(await open())) return { locked: true };
      const n = phoneNoteOk(id), p = patch || {};
      if (p.base && n.updated !== p.base && !p.force) return { conflict: true, updated: n.updated };
      const pics = String(n.body || '').match(PIC_RE) || [];
      const body = String(p.body ?? n.body ?? '').slice(0, 500000).replace(/\[picture (\d+)\]/g, (m, k) => pics[k - 1] || m);
      const title = p.title == null ? n.title : String(p.title).replace(/\s+/g, ' ').trim().slice(0, 200);
      if (isDateTitle(title)) throw new Error('a date as the title would lock it as a journal page');
      const r = await notes.save({ ...n, title, body }, NT);
      broadcast('notes-remote-edit', { id: n.id });
      return { ok: true, id: n.id, updated: r.updated };
    },
    phoneNoteNew: async (title, body) => {
      if (!(await open())) return { locked: true };
      const t = String(title || '').replace(/\s+/g, ' ').trim().slice(0, 200) || 'New page';
      if (isDateTitle(t)) throw new Error('a date as the title would lock it as a journal page');
      const r = await notes.save({ title: t, notebook: 'Notes', section: '', body: String(body || '').slice(0, 500000) }, NT);
      broadcast('notes-remote-edit', { id: r.id });
      return { ok: true, id: r.id, updated: r.updated };
    },
    // (at: when it was typed, for a note the phone kept while the laptop was away; within the last 30 days)
    phoneNoteAdd: async (text, at) => { // a dated line on the "Phone notes" page in Notes
      const t = String(text || '').trim().slice(0, 5000);
      if (!t) throw new Error('empty note');
      if (!(await open())) return { locked: true };
      const t0 = Date.parse(at || ''), stamp = t0 && t0 <= Date.now() + 60e3 && Date.now() - t0 < 30 * 864e5 ? new Date(t0) : new Date();
      const page = notes.list(NT).filter((n) => !n.deleted && !n.journal && n.title === 'Phone notes' && (n.notebook || 'Notes') === 'Notes' && !n.dated && !isPrivate(n.notebook, n.section)).sort((a, b) => String(b.updated).localeCompare(String(a.updated)))[0];
      const line = `**${stamp.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}** ${t}`;
      if (page) { const full = notes.get(page.id, NT); await notes.save({ ...full, body: `${String(full.body || '').replace(/\s+$/, '')}\n\n${line}\n` }, NT); broadcast('notes-remote-edit', { id: page.id }); return { ok: true, id: page.id }; }
      const r = await notes.save({ title: 'Phone notes', notebook: 'Notes', section: '', body: `${line}\n` }, NT);
      broadcast('notes-remote-edit', { id: r && r.id });
      return { ok: true, id: r && r.id };
    },
  };
};
