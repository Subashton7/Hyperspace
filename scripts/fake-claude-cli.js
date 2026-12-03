// Fake Claude Code CLI for off-screen CLAUDE tab tests (HS_CLAUDE_BIN=scripts/fake-claude-cli.js). Never calls a model.
// Speaks the stream-json protocol; for messages with "write" or "run" it asks for permission exactly like Claude Code does
// with a PermissionRequest HTTP hook from --settings, and only "does" the action (writes a marker file) when the answer is allow.
'use strict';
const fs = require('fs'), path = require('path'), http = require('http');
const args = process.argv.slice(2), arg = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : ''; };
if (args[0] === 'auth') { console.log(JSON.stringify({ loggedIn: true, authMethod: 'fake' })); process.exit(0); }
if (args[0] === '--version') { console.log('9.9.9 (Claude Code)'); process.exit(0); }
const session = arg('--resume') || 'sess-' + Math.random().toString(36).slice(2, 10);
const out = (o) => process.stdout.write(JSON.stringify(o) + '\n');
if (process.env.HS_FAKE_BILLING_OUT) try { fs.writeFileSync(process.env.HS_FAKE_BILLING_OUT, process.env.ANTHROPIC_API_KEY ? 'key' : 'sub'); } catch {}
let hook = null;
try { hook = JSON.parse(fs.readFileSync(arg('--settings'), 'utf8')).hooks.PermissionRequest[0].hooks[0]; } catch {}
out({ type: 'system', subtype: 'init', session_id: session, model: 'fake', cwd: process.cwd(), permissionMode: arg('--permission-mode'), tools: ['Bash', 'Write'], billing: process.env.ANTHROPIC_API_KEY ? 'key:' + process.env.ANTHROPIC_API_KEY.slice(0, 6) : 'sub' });
function ask(tool_name, tool_input) {
  if (!hook) return Promise.resolve({ behavior: 'deny', message: 'no hook (headless default)' });
  return new Promise((res) => {
    const body = JSON.stringify({ hook_event_name: 'PermissionRequest', session_id: session, cwd: process.cwd(), permission_mode: arg('--permission-mode'), tool_name, tool_input });
    const u = new URL(hook.url);
    const rq = http.request({ host: u.hostname, port: u.port, path: u.pathname, method: 'POST', headers: { 'content-type': 'application/json', ...hook.headers } }, (r) => {
      let b = ''; r.on('data', (c) => (b += c)); r.on('end', () => { try { res(JSON.parse(b).hookSpecificOutput.decision); } catch { res({ behavior: 'deny', message: 'bad hook answer ' + r.statusCode }); } });
    });
    rq.on('error', (e) => res({ behavior: 'deny', message: 'hook failed ' + e.message })); rq.end(body);
  });
}
const result = (text) => out({ type: 'result', subtype: 'success', session_id: session, result: text, total_cost_usd: 0.001, duration_ms: 5, num_turns: 1, usage: { input_tokens: 1, output_tokens: 1 } });
let buf = '';
process.stdin.on('data', async (d) => {
  buf += d; let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i); buf = buf.slice(i + 1);
    let m; try { m = JSON.parse(line); } catch { continue; }
    const text = m.message.content.map((b) => b.text).join('');
    if (/slow/.test(text)) { setTimeout(() => result('slow done'), 30000); continue; }
    const tool = /write/.test(text) ? ['Write', { file_path: path.join(process.cwd(), 'perm-marker.txt'), content: 'written after ALLOW' }] : /run/.test(text) ? ['Bash', { command: 'echo hi > perm-marker.txt', description: 'Say hi' }] : null;
    if (!tool) { out({ type: 'assistant', message: { id: 'm' + Date.now(), content: [{ type: 'text', text: `fake reply resume=${arg('--resume') || 'none'}` }] } }); result('ok'); continue; }
    const id = 'tu' + Date.now();
    out({ type: 'assistant', message: { id: 'm' + Date.now(), content: [{ type: 'tool_use', id, name: tool[0], input: tool[1] }] } });
    const dec = await ask(tool[0], tool[1]);
    if (dec.behavior === 'allow') fs.writeFileSync(path.join(process.cwd(), 'perm-marker.txt'), tool[0] + ' ran');
    out({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: dec.behavior !== 'allow', content: dec.behavior === 'allow' ? 'done' : 'denied: ' + (dec.message || '') }] } });
    result(dec.behavior);
  }
});
