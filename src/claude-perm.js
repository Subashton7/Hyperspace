// ALLOW / DENY bridge for the CLAUDE tab's CLAUDE CODE engine (src/claude.js).
// A headless `claude -p` run cannot show a permission prompt, so each run gets a PermissionRequest HTTP hook (passed with
// `--settings <temp file>`, never in ~/.claude/settings.json). Claude Code POSTs the request here; HYPERSPACE shows an
// ALLOW card in the CLAUDE tab and only answers after a click. Docs: code.claude.com/docs/en/hooks (PermissionRequest,
// "type": "http") and /headless ("denied unless something approves it, such as a PermissionRequest hook").
// Safety:
//  - listens on 127.0.0.1 only; every run has its own random id + token (constant-time check), deleted when the run ends
//  - the endpoint can only ASK. Approving needs a click in HYPERSPACE's own window (IPC from our page), never a request
//  - no click within WAIT_MS, STOP, the run ending or HYPERSPACE closing = deny. Nothing is ever allowed by itself
//  - PreToolUse hooks (the user's own safety hooks) run before this and their deny wins: we only see what is left
'use strict';
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const WAIT_MS = 10 * 60e3;   // 10 minutes, then deny
const HOOK_TIMEOUT_S = 660;  // the hook's own timeout is a bit longer, so our deny always arrives first
const MAX_BODY = 512 * 1024;
const clip = (s, n) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n) + `… (+${s.length - n} chars)` : s; };

// plain words for the card: what Claude wants to do, plus a preview (command, path, diff)
function describe(tool, input) {
  const i = input && typeof input === 'object' ? input : {};
  const f = i.file_path || i.notebook_path || i.path || '';
  switch (tool) {
    case 'Bash': case 'PowerShell': return { what: 'Run a command' + (i.description ? ': ' + clip(i.description, 160) : ''), pre: String(i.command || '') };
    case 'Write': return { what: 'Create or overwrite a file: ' + f, pre: clip(i.content, 3000) };
    case 'Edit': return { what: 'Edit a file: ' + f, pre: diff(i.old_string, i.new_string) + (i.replace_all ? '\n(every place it appears)' : '') };
    case 'MultiEdit': return { what: 'Make several edits in: ' + f, pre: (Array.isArray(i.edits) ? i.edits : []).slice(0, 8).map((e) => diff(e && e.old_string, e && e.new_string)).join('\n·····\n') };
    case 'NotebookEdit': return { what: 'Edit a notebook: ' + f, pre: clip(i.new_source, 3000) };
    case 'WebFetch': return { what: 'Open a web page: ' + clip(i.url, 300), pre: clip(i.prompt, 600) };
    case 'WebSearch': return { what: 'Search the web', pre: clip(i.query, 600) };
    case 'Read': case 'Glob': case 'Grep': case 'LS': return { what: `Look at files (${tool}) outside the project: ` + clip(f || i.pattern || '', 300), pre: '' };
    default: return { what: 'Use the tool ' + clip(tool, 80), pre: clip(JSON.stringify(i, null, 1), 3000) };
  }
}
function diff(a, b) {
  const minus = String(a ?? '').split('\n').slice(0, 40).map((l) => '- ' + l).join('\n');
  const plus = String(b ?? '').split('\n').slice(0, 40).map((l) => '+ ' + l).join('\n');
  return clip(minus + '\n' + plus, 3000);
}
// what "allow for this chat" remembers: commands and web addresses by their exact text, so a different one asks again
function permKey(tool, input) {
  const i = input && typeof input === 'object' ? input : {};
  if (tool === 'Bash' || tool === 'PowerShell' || i.command) return tool + ' | ' + String(i.command || ''); // (any tool that runs a command)
  if (tool === 'WebFetch') return tool + ' | ' + String(i.url || '');
  return tool;
}
const answer = (behavior, message) => ({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: behavior === 'allow' ? { behavior: 'allow' } : { behavior: 'deny', message: message || 'The user did not allow this in HYPERSPACE.' } } });

function createPermBridge({ onAsk, onGone, tmpDir, wait = WAIT_MS }) {
  const runs = new Map();    // runId -> { token, key, file }
  const pending = new Map(); // reqId -> { key, finish }
  const always = new Map();  // chat key -> Set of keys (permKey: tool, or tool + exact command) the user allowed FOR THIS CHAT (memory only, never saved)
  let server = null, port = 0;

  const send = (res, code, obj) => { if (!res.headersSent) { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); } };
  const sameTok = (a, b) => { a = Buffer.from(String(a || '')); b = Buffer.from(String(b || '')); return a.length === b.length && a.length > 0 && crypto.timingSafeEqual(a, b); };

  async function handle(req, res) {
    const m = /^\/perm\/([a-f0-9]{16})$/.exec(req.url || '');
    if (req.method !== 'POST' || !m) return send(res, 404, {});
    const run = runs.get(m[1]);
    if (!run || !sameTok(req.headers['x-hs-token'], run.token)) return send(res, 401, {});
    let body = '';
    for await (const c of req) { body += c; if (body.length > MAX_BODY) return send(res, 200, answer('deny', 'Request too large.')); }
    let j; try { j = JSON.parse(body); } catch { return send(res, 200, answer('deny', 'Bad request.')); }
    if (j.hook_event_name && j.hook_event_name !== 'PermissionRequest') return send(res, 200, {});
    const tool = String(j.tool_name || '').slice(0, 120);
    if (!tool) return send(res, 200, answer('deny', 'No tool named.'));
    // questions and plan approvals can't be answered with ALLOW; the chat shows Claude's text instead
    if (tool === 'AskUserQuestion') return send(res, 200, answer('deny', 'HYPERSPACE cannot show multiple-choice questions. Ask the question in plain text in your reply instead, then stop and wait.'));
    const pk = permKey(tool, j.tool_input);
    if (always.get(run.key)?.has(pk)) return send(res, 200, answer('allow'));
    const id = crypto.randomBytes(8).toString('hex');
    const d = describe(tool, j.tool_input);
    let done = false;
    const finish = (behavior, msg, why) => {
      if (done) return; done = true;
      clearTimeout(timer); pending.delete(id);
      send(res, 200, answer(behavior, msg));
      if (why) onGone(run.key, id, why);
    };
    const timer = setTimeout(() => finish('deny', 'No answer in HYPERSPACE within 10 minutes, so it was not allowed.', 'timeout'), wait);
    pending.set(id, { key: run.key, tool, pk, finish });
    res.on('close', () => { if (!done) { done = true; clearTimeout(timer); pending.delete(id); onGone(run.key, id, 'gone'); } }); // Claude stopped waiting
    onAsk(run.key, { id, tool, what: d.what, pre: d.pre, until: Date.now() + wait });
  }

  async function ensure() {
    if (server) return port;
    server = http.createServer((req, res) => { handle(req, res).catch(() => send(res, 500, {})); });
    server.requestTimeout = 0; server.headersTimeout = 10e3; server.keepAliveTimeout = 1000;
    await new Promise((ok, bad) => { server.once('error', bad); server.listen(0, '127.0.0.1', ok); });
    port = server.address().port;
    return port;
  }

  return {
    // a temp settings file for one run: only the PermissionRequest hook. Returns { runId, file }
    async open(key) {
      await ensure();
      const runId = crypto.randomBytes(8).toString('hex'), token = crypto.randomBytes(24).toString('hex');
      fs.mkdirSync(tmpDir, { recursive: true });
      const file = path.join(tmpDir, `hs-perm-${runId}.json`);
      const settings = { hooks: { PermissionRequest: [{ matcher: '*', hooks: [{ type: 'http', url: `http://127.0.0.1:${port}/perm/${runId}`, headers: { 'X-HS-Token': token }, timeout: HOOK_TIMEOUT_S }] }] } };
      fs.writeFileSync(file, JSON.stringify(settings), { mode: 0o600 });
      runs.set(runId, { token, key, file });
      return { runId, file };
    },
    // the run ended (or was stopped): deny whatever it is still waiting on, forget its token, delete the file
    close(runId, why = 'stopped') {
      const r = runs.get(runId); if (!r) return;
      runs.delete(runId);
      try { fs.unlinkSync(r.file); } catch {}
      for (const [id, p] of [...pending]) if (p.key === r.key) p.finish('deny', 'Stopped in HYPERSPACE.', why);
    },
    // a click in the CLAUDE tab (IPC from our own page only). choice: allow | chat | deny
    decide(key, id, choice) {
      const p = pending.get(String(id));
      if (!p || p.key !== key) return { ok: false, error: 'That request is gone (answered, timed out or stopped).' };
      if (choice === 'chat') { if (!always.has(key)) always.set(key, new Set()); always.get(key).add(p.pk); }
      p.finish(choice === 'allow' || choice === 'chat' ? 'allow' : 'deny', choice === 'deny' ? 'The user pressed DENY in HYPERSPACE.' : '');
      return { ok: true };
    },
    forgetChat(key) { always.delete(key); },
    allowedFor: (key) => [...new Set([...(always.get(key) || [])].map((k) => k.split(' | ')[0]))],
    stopAll() {
      for (const id of [...runs.keys()]) this.close(id, 'quit');
      if (server) { try { server.close(); server.closeAllConnections?.(); } catch {} server = null; }
    },
  };
}

module.exports = { createPermBridge, describe, permKey, answer, WAIT_MS };
