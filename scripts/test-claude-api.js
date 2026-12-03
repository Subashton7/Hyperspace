// Unit check for src/claude-api.js with the fake client: no network, no Electron, throwaway data folder.
// Run: node scripts/test-claude-api.js
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const Fake = require('./fake-claude-api');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-capi-'));
const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-capi-proj-'));
fs.writeFileSync(path.join(proj, 'package.json'), '{"name":"demo"}\n');
fs.writeFileSync(path.join(proj, 'config.h'), '#define WIFI_PASS "x"\n');
const local = {}, events = [];
const safeStorage = { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from('ENC:' + Buffer.from(s).toString('base64')), decryptString: (b) => Buffer.from(String(b).slice(4), 'base64').toString() };
let made = 0;
const eng = require('../src/claude-api').attach({ local, dataDir: dir, broadcast: (ch, e) => events.push(e), safeStorage, dialog: null, getWin: () => null,
  getProjects: () => [{ id: 'p1', name: 'DEMO', path: proj }], makeClient: (k) => { made++; return new Fake({ apiKey: k }); } });
const until = async (pred, ms = 5000) => { const t = Date.now(); while (!pred()) { if (Date.now() - t > ms) throw new Error('timeout'); await new Promise((r) => setTimeout(r, 20)); } };
(async () => {
  assert.strictEqual(local.claudeApiState().hasKey, false);
  assert.throws(() => local.claudeApiSetKey(null, 'hello'), /does not look like/);
  const KEY = 'sk-ant-api03-' + 'a'.repeat(40);
  const st = local.claudeApiSetKey(null, KEY);
  assert.strictEqual(st.hasKey, true);
  assert.ok(!JSON.stringify(st).includes(KEY), 'state must never include the key');
  assert.ok(!fs.readFileSync(path.join(dir, 'claude-api-key.bin'), 'utf8').includes(KEY), 'key must be encrypted on disk');
  const t = await local.claudeApiTest(); assert.ok(t.ok && t.models.length === 3, 'test lists priced models');
  // plain chat
  let r = await local.claudeApiSend(null, { key: 'c1', text: 'hello', scope: 'general', model: 'claude-haiku-5-5', effort: 'low' });
  assert.ok(r.ok);
  await until(() => events.some((e) => e.key === 'c1' && e.t === 'result'));
  const text = events.filter((e) => e.key === 'c1' && e.t === 'text').map((e) => e.delta).join('');
  assert.match(text, /Hello from the fake API\. model=claude-haiku-5-5 effort=low tools=none/);
  assert.ok(events.some((e) => e.key === 'c1' && e.t === 'think'));
  const res = events.find((e) => e.key === 'c1' && e.t === 'result');
  assert.ok(res.cost > 0 && res.tokIn === 1500 && res.tokOut === 200, 'cost and tokens counted');
  // sonnet with web tools on
  events.length = 0;
  await local.claudeApiSend(null, { key: 'c2', text: 'hi', scope: 'general', model: 'claude-sonnet-5-5' });
  await until(() => events.some((e) => e.key === 'c2' && e.t === 'result'));
  assert.match(events.filter((e) => e.t === 'text').map((e) => e.delta).join(''), /tools=web_search,web_fetch/);
  // project chat: read_file tool runs on the project folder
  events.length = 0;
  await local.claudeApiSend(null, { key: 'c3', text: 'read the package file', scope: 'p1', model: 'claude-sonnet-5-5' });
  await until(() => events.some((e) => e.key === 'c3' && e.t === 'result'));
  const tr = events.find((e) => e.t === 'toolres'); assert.ok(tr && !tr.err && /"name":"demo"/.test(tr.text), 'read_file worked');
  assert.match(events.filter((e) => e.t === 'text').map((e) => e.delta).join(''), /I read the file/);
  // tool guards
  assert.throws(() => eng._t.runTool(proj, 'read_file', { path: 'config.h', start_line: 1 }), /passwords or keys/);
  assert.throws(() => eng._t.runTool(proj, 'read_file', { path: '../../Windows/win.ini', start_line: 1 }), /outside|Not found/);
  // stop
  events.length = 0;
  await local.claudeApiSend(null, { key: 'c4', text: 'slow please', scope: 'general', model: 'claude-haiku-5-5' });
  await new Promise((r) => setTimeout(r, 500));
  assert.ok(local.claudeApiStop(null, 'c4'));
  await until(() => events.some((e) => e.key === 'c4' && e.t === 'exit' && e.stopped));
  // bad key -> plain words
  events.length = 0;
  await local.claudeApiSend(null, { key: 'c5', text: 'badkey', scope: 'general', model: 'claude-haiku-5-5' });
  await until(() => events.some((e) => e.key === 'c5' && e.t === 'err'));
  assert.match(events.find((e) => e.t === 'err').text, /not accepted/);
  // attachments must come from the picker
  r = await local.claudeApiSend(null, { key: 'c6', text: 'look', scope: 'general', attachments: [{ path: path.join(proj, 'package.json') }] });
  await until(() => events.some((e) => e.key === 'c6' && e.t === 'err'));
  assert.match(events.find((e) => e.key === 'c6' && e.t === 'err').text, /ATTACH button/);
  // pasted image goes in as an image block
  events.length = 0;
  await local.claudeApiSend(null, { key: 'c7', text: 'what is this', scope: 'general', model: 'claude-haiku-5-5', attachments: [{ kind: 'paste', media_type: 'image/png', data: 'iVBORw0KGgo=' }] });
  await until(() => events.some((e) => e.key === 'c7' && e.t === 'result'));
  assert.match(events.filter((e) => e.t === 'text').map((e) => e.delta).join(''), /images=1/);
  // HYPERSPACE tools: the engine asks the page, waits, and passes the page's answer back to Claude
  events.length = 0;
  const appTools = [{ name: 'todo_add', description: 'add a task', input_schema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false } },
    { name: 'evil_tool', description: 'x', input_schema: { type: 'object', properties: {} } }];
  await local.claudeApiSend(null, { key: 'c9', text: 'add to my todo please', scope: 'general', model: 'claude-haiku-5-5', appTools });
  await until(() => events.some((e) => e.key === 'c9' && e.t === 'apptool'));
  const at = events.find((e) => e.t === 'apptool');
  assert.strictEqual(at.name, 'todo_add'); assert.strictEqual(at.input.text, 'buy SD cards');
  assert.ok(local.claudeApiToolResult(null, 'c9', at.id, { text: 'Added "buy SD cards".' }));
  await until(() => events.some((e) => e.key === 'c9' && e.t === 'result'));
  assert.match(events.filter((e) => e.key === 'c9' && e.t === 'text').map((e) => e.delta).join(''), /Tool result: Added "buy SD cards"/);
  // a tool name outside notes_/todo_/app_ is dropped; stop while waiting for ALLOW ends cleanly
  events.length = 0;
  await local.claudeApiSend(null, { key: 'c10', text: 'todo again', scope: 'general', model: 'claude-haiku-5-5', appTools });
  await until(() => events.some((e) => e.key === 'c10' && e.t === 'apptool'));
  local.claudeApiStop(null, 'c10');
  await until(() => events.some((e) => e.key === 'c10' && e.t === 'exit' && e.stopped));
  // budget
  local.claudeApiSaveSettings(null, { budget: 1 });
  const m = JSON.parse(fs.readFileSync(path.join(dir, 'claude-api-usage.json'), 'utf8'));
  m.months[new Date().toISOString().slice(0, 7)].usd = 5; fs.writeFileSync(path.join(dir, 'claude-api-usage.json'), JSON.stringify(m));
  // usage is cached in memory: re-attach a fresh engine to read the file
  const local2 = {};
  require('../src/claude-api').attach({ local: local2, dataDir: dir, broadcast: () => {}, safeStorage, getProjects: () => [], makeClient: (k) => new Fake({ apiKey: k }) });
  r = await local2.claudeApiSend(null, { key: 'c8', text: 'hi', scope: 'general' });
  assert.ok(!r.ok && /budget/.test(r.error), 'budget blocks sending');
  // chats save/load
  local.claudeApiChatSave(null, 'general', { id: 'c1', title: 'hello', msgs: [{ role: 'user', text: 'hello' }] });
  assert.strictEqual(local.claudeApiChats(null, 'general').length, 1);
  // remove key
  assert.strictEqual(local.claudeApiRemoveKey().hasKey, false);
  // nothing on disk holds the raw key
  for (const n of fs.readdirSync(dir)) assert.ok(!fs.readFileSync(path.join(dir, n), 'utf8').includes(KEY), n + ' must not hold the key');
  console.log('claude-api: all checks passed');
  fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(proj, { recursive: true, force: true });
})().catch((e) => { console.error('FAILED:', e); process.exit(1); });
