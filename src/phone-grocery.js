// GROCERIES: the phone does everything itself; this only keeps a spare copy on the laptop, so a new phone (or the same
// phone at a new address) gets its list and what it learned back. No note titles in it (phone-grocery-brain.js forLaptop).
const fs = require('fs');
const MAX = 1024 * 1024;
module.exports = (file, saved = () => {}) => ({
  // (state) saves it; () gives the copy back, or null
  phoneGrocery(state) {
    if (state == null) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } }
    if (typeof state !== 'object' || state.v !== 1 || !Array.isArray(state.items)) throw new Error('not a grocery list');
    const t = JSON.stringify({ v: 1, items: state.items, known: state.known, pairs: state.pairs, style: state.style });
    if (t.length > MAX) throw new Error('the grocery list is too big');
    fs.writeFileSync(`${file}.tmp`, t); fs.renameSync(`${file}.tmp`, file); saved();
    return { ok: true };
  },
});
