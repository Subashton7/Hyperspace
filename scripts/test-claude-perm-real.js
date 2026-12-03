// Usage: node scripts/test-claude-perm-real.js <claude.exe>   (unset CLAUDECODE first when run from inside Claude Code)
// Real `claude -p` + the HYPERSPACE PermissionRequest bridge, with a local pretend model (no account, no billing).
const http = require('http'), fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const { createPermBridge } = require(path.join(__dirname, '..', 'src', 'claude-perm.js'));
const S = fs.mkdtempSync(path.join(require('os').tmpdir(), 'hs-perm-real-')), bin = process.argv[2];
if (!bin) { console.log('usage: node scripts/test-claude-perm-real.js <path to claude.exe>'); process.exit(1); }
let choice = 'deny'; const seen = [];
const bridge = createPermBridge({ tmpDir: path.join(S, 'perm'), onAsk: (key, r) => { seen.push({ tool: r.tool, what: r.what, pre: r.pre }); setTimeout(() => bridge.decide(key, r.id, choice), 300); }, onGone: () => {} });
const model = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
    let j = {}; try { j = JSON.parse(b); } catch {}
    const msgs = j.messages || [], last = msgs[msgs.length - 1] || {};
    const hasResult = Array.isArray(last.content) && last.content.some((c) => c.type === 'tool_result');
    const useTool = Array.isArray(j.tools) && j.tools.some((t) => t.name === 'Bash') && !hasResult;
    const input = { command: 'echo ran > proof.txt', description: 'Write proof file' };
    const content = useTool ? [{ type: 'tool_use', id: 'toolu_01' + Date.now(), name: 'Bash', input }] : [{ type: 'text', text: 'done' }];
    const msg = { id: 'msg_' + Date.now(), type: 'message', role: 'assistant', model: j.model || 'x', content, stop_reason: useTool ? 'tool_use' : 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } };
    if (!j.stream) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(msg)); }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const ev = (t, d) => res.write(`event: ${t}\ndata: ${JSON.stringify({ type: t, ...d })}\n\n`);
    ev('message_start', { message: { ...msg, content: [], stop_reason: null } });
    if (useTool) { ev('content_block_start', { index: 0, content_block: { ...content[0], input: {} } }); ev('content_block_delta', { index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } }); }
    else { ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }); ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: 'done' } }); }
    ev('content_block_stop', { index: 0 }); ev('message_delta', { delta: { stop_reason: msg.stop_reason, stop_sequence: null }, usage: { output_tokens: 1 } }); ev('message_stop', {}); res.end();
  });
});
model.listen(0, '127.0.0.1', async () => {
  const port = model.address().port, proj = path.join(S, 'proj'), cfg = path.join(S, 'cfg');
  fs.mkdirSync(proj, { recursive: true }); fs.mkdirSync(cfg, { recursive: true });
  const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, USERPROFILE: process.env.USERPROFILE, APPDATA: process.env.APPDATA, LOCALAPPDATA: process.env.LOCALAPPDATA, TEMP: process.env.TEMP, TMP: process.env.TMP, ComSpec: process.env.ComSpec,
    CLAUDE_CONFIG_DIR: cfg, ANTHROPIC_BASE_URL: 'http://127.0.0.1:' + port, ANTHROPIC_API_KEY: 'sk-ant-not-a-real-key-local-test', DISABLE_TELEMETRY: '1', DISABLE_AUTOUPDATER: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' };
  for (const c of ['deny', 'allow']) {
    choice = c; try { fs.unlinkSync(path.join(proj, 'proof.txt')); } catch {}
    const pr = await bridge.open('k' + c);
    const out = await new Promise((done) => {
      const ch = spawn(bin, ['-p', '--output-format', 'stream-json', '--verbose', '--permission-mode', 'default', '--settings', pr.file, 'make the proof file'], { cwd: proj, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      let o = '', e = ''; ch.stdout.on('data', (d) => (o += d)); ch.stderr.on('data', (d) => (e += d));
      const t = setTimeout(() => ch.kill(), 90000); ch.on('close', (code) => { clearTimeout(t); done({ code, o, e }); });
    });
    bridge.close(pr.runId);
    const results = out.o.split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
    const tr = results.filter((r) => r.type === 'user').flatMap((r) => r.message.content).filter((x) => x.type === 'tool_result').map((x) => ({ err: x.is_error, text: String(typeof x.content === 'string' ? x.content : JSON.stringify(x.content)).slice(0, 160) }));
    console.log(JSON.stringify({ choice: c, exit: out.code, cardsAsked: seen.splice(0), toolResults: tr, proofFileExists: fs.existsSync(path.join(proj, 'proof.txt')), stderr: out.e.slice(-300) }, null, 1));
  }
  bridge.stopAll(); model.close(); process.exit(0);
});
