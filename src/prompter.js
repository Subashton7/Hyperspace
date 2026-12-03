// CLAUDE tab > PROMPTER: shows and edits the `prompter` Claude Code skill set-up on this PC.
//  ON/OFF   = the "## Prompt Rewriting" section in ~/.claude/CLAUDE.md (OFF cuts it out and keeps a copy to put back).
//  NAMES    = the voice-typing name list in ~/.claude/skills/prompter/SKILL.md (rule 2 of its "## ... workflow rules" section).
//  DELAY + ALWAYS-WAIT = read from rules 3 and 4 of the same section (shown, not edited).
//  LOG      = a corrections log in your own notes (read-only, newest first): the path comes from main.js (personal/owner.json
//             prompterLog, relative to the home folder); none set = no log.
// Every write checks the file has not changed since the page read it (stamp), and keeps a .bak in userData first.
// Dev tests point it at a throwaway folder: HS_PROMPTER_HOME (stands in for the home folder).
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

module.exports.attach = ({ local, dataDir, logRel = '', section = '' }) => {
  const home = process.env.HS_PROMPTER_HOME || os.homedir();
  const P = {
    claudeMd: path.join(home, '.claude', 'CLAUDE.md'),
    skill: path.join(home, '.claude', 'skills', 'prompter', 'SKILL.md'),
    log: logRel ? path.resolve(home, logRel) : '',
  };
  const keep = path.join(dataDir, 'prompter-section.md'); // the cut-out ON section, to put back
  const bakDir = path.join(dataDir, 'prompter-backups');
  const HEAD = /^## Prompt Rewriting\b.*$/m;
  // the section put back when there is no saved copy: the owner's own text in the private build (personal/owner.json), else this one
  const DEFAULT_SECTION = section || '## Prompt Rewriting (all threads)\nBefore acting on a prompt, judge whether the user would clearly benefit from a fix, rewrite or question; most prompts need none, so just run them. Load the `prompter` skill and follow its workflow rules. Skip prompter\'s mode menu and its "no rewrite needed" notices.\n';

  const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };
  const stamp = (t) => (t == null ? '' : crypto.createHash('sha1').update(t).digest('hex').slice(0, 12));
  const eol = (t) => (/\r\n/.test(t) ? '\r\n' : '\n');
  function backup(f, text) {
    try { fs.mkdirSync(bakDir, { recursive: true }); fs.writeFileSync(path.join(bakDir, path.basename(path.dirname(f)) + '-' + path.basename(f) + '.bak'), text); } catch {}
  }
  function write(f, text) { const tmp = f + '.hs-tmp'; fs.writeFileSync(tmp, text); fs.renameSync(tmp, f); }
  function guard(f, want) {
    const now = read(f);
    if (now == null) throw new Error('Could not find ' + f);
    if (want && stamp(now) !== want) throw new Error('CHANGED: this file was changed somewhere else since the page loaded it. Your edits are still in the boxes. Press RELOAD to see the new version (it asks first).');
    return now;
  }

  // "## Prompt Rewriting" up to the next "## " heading (or the end)
  function sectionRange(t) {
    const m = HEAD.exec(t); if (!m) return null;
    const start = m.index, rest = t.slice(start + m[0].length);
    const n = /^## /m.exec(rest);
    return { start, end: n ? start + m[0].length + n.index : t.length };
  }
  // rule 2's "- Project and name spellings: A ("a1", "a2"), B ("b"), C, D." line
  const NAMES_RE = /^- Project and name spellings: (.*)$/m;
  function parseNames(line) {
    const out = []; let s = line.replace(/\.\s*$/, ''), i = 0;
    while (i < s.length) {
      while (s[i] === ',' || s[i] === ' ') i++;
      if (i >= s.length) break;
      let j = i; while (j < s.length && s[j] !== ',' && s[j] !== '(') j++;
      const name = s.slice(i, j).trim(); let heard = [];
      if (s[j] === '(') { const k = s.indexOf(')', j); const inner = s.slice(j + 1, k < 0 ? s.length : k); heard = [...inner.matchAll(/"([^"]*)"/g)].map((x) => x[1]).filter(Boolean); j = k < 0 ? s.length : k + 1; }
      if (name) out.push({ name, heard });
      i = j;
    }
    return out;
  }
  const clean = (x) => String(x || '').replace(/["()\r\n,]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  function namesLine(list) {
    return list.map((n) => { const nm = clean(n.name), hd = (n.heard || []).map(clean).filter(Boolean); return hd.length ? `${nm} (${hd.map((x) => `"${x}"`).join(', ')})` : nm; }).filter((x) => x && !/^\(/.test(x)).join(', ') + '.';
  }
  function workflow(t) { // the "## <name>'s workflow rules" part of SKILL.md
    const m = /^## .*workflow rules.*$/mi.exec(t || ''); if (!m) return '';
    const rest = t.slice(m.index + m[0].length), n = /^## /m.exec(rest);
    return n ? rest.slice(0, n.index) : rest;
  }
  function delayOf(w) {
    const m = /^### 3\..*\((about [^)]+)\)/m.exec(w) || /auto-sen\w*[^\n]*?(~\s*\d+\s*min\w*)/i.exec(w);
    const c = /pinned to the local minute (\d+) minutes? from now/.exec(w);
    return { text: m ? m[1].replace(/^about /, '~') : '', cronMin: c ? Number(c[1]) : null };
  }
  function waits(w) {
    const m = /^### 4\..*$/m.exec(w); if (!m) return [];
    const rest = w.slice(m.index + m[0].length), n = /^### /m.exec(rest), body = n ? rest.slice(0, n.index) : rest;
    return [...body.matchAll(/^- \*\*([^*]+?):?\*\*:?\s*(.*)$/gm)].map((x) => ({ title: x[1].replace(/:$/, ''), text: x[2].replace(/\*\*/g, '').replace(/`/g, '') }));
  }
  function logEntries(t) {
    if (!t) return [];
    const rows = t.split(/\r?\n/).filter((l) => /^- \d{4}-\d{2}-\d{2}\s*·/.test(l)).map((l, i) => {
      const parts = l.slice(2).split(/\s*·\s*/);
      const get = (p) => { const x = parts.find((s) => s.startsWith(p)); return x ? x.slice(p.length).trim().replace(/^"|"$/g, '') : ''; };
      return { i, date: parts[0], project: parts[1] || '', wrote: get('I wrote:'), wanted: get('he wanted:'), lesson: get('lesson:'), raw: l.slice(2) };
    });
    return rows.sort((a, b) => (a.date === b.date ? b.i - a.i : a.date < b.date ? 1 : -1)); // newest first; same day: last written first
  }

  local.prompterState = () => {
    const md = read(P.claudeMd), sk = read(P.skill), lg = read(P.log), w = workflow(sk);
    const nm = sk ? NAMES_RE.exec(w) : null;
    return {
      paths: P, hasClaudeMd: md != null, hasSkill: sk != null, hasLog: lg != null,
      on: md != null && !!sectionRange(md), mdStamp: stamp(md), skStamp: stamp(sk), canRestore: !!read(keep),
      hasRules: !!w, names: nm ? parseNames(nm[1]) : null,
      delay: delayOf(w), waits: waits(w), log: logEntries(lg),
    };
  };
  local.prompterSetOn = (_e, on, want) => {
    const t = guard(P.claudeMd, want), r = sectionRange(t);
    if (on && r) return local.prompterState();
    if (!on && !r) return local.prompterState();
    backup(P.claudeMd, t);
    if (!on) {
      fs.writeFileSync(keep, t.slice(r.start, r.end));
      let out = (t.slice(0, r.start).replace(/\s+$/, '') + eol(t) + eol(t) + t.slice(r.end).replace(/^\s+/, '')).replace(/\s+$/, '') + eol(t);
      write(P.claudeMd, out);
    } else {
      let sec = read(keep) || DEFAULT_SECTION; sec = sec.replace(/\r?\n/g, eol(t)).replace(/\s+$/, '') + eol(t);
      write(P.claudeMd, t.replace(/\s+$/, '') + eol(t) + eol(t) + sec);
    }
    return local.prompterState();
  };
  local.prompterSetNames = (_e, list, want) => {
    const t = guard(P.skill, want), w = workflow(t);
    if (!w || !NAMES_RE.test(w)) throw new Error('Could not find the voice-typing name line in the prompter skill, so nothing was changed.');
    if (!Array.isArray(list) || !list.some((n) => clean(n && n.name))) throw new Error('Keep at least one name.');
    const wStart = t.indexOf(w);
    const nw = w.replace(NAMES_RE, '- Project and name spellings: ' + namesLine(list.slice(0, 80)));
    backup(P.skill, t);
    write(P.skill, t.slice(0, wStart) + nw + t.slice(wStart + w.length));
    return local.prompterState();
  };
  return { paths: P, parseNames, namesLine, logEntries };
};
