// Starts the real HYPERSPACE (this checkout) hidden, with the fake Claude API, a throwaway profile and test-electron.js as
// its harness. Never shows a window, never makes a sound, never uses the real profile or key. Uses another checkout's
// node_modules through NODE_PATH when this one has none (set HS_NODE_MODULES to choose).
//   node modules/forge/run-electron-test.js
'use strict';
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const root = path.join(__dirname, '..', '..');
const nm = process.env.HS_NODE_MODULES || (fs.existsSync(path.join(root, 'node_modules')) ? path.join(root, 'node_modules') : 'C:/dev/hyperspace-build-1205/node_modules');
const electron = require(path.join(nm, 'electron'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-run-'));
const env = { ...process.env, QUIET: '1', NODE_PATH: nm, HS_SNAPSHOT_DELAY: '2400000', HS_SNAPSHOT: path.join(tmp, 'snap.png'), HS_USERDATA: path.join(tmp, 'profile'), HS_ADDONS_ONLY: 'none',
  HS_HARNESS: path.join(__dirname, 'test-electron.js'), HS_CLAUDE_API_FAKE: path.join(root, 'scripts', 'fake-claude-api.js'), HS_FORGE_OUT: process.env.HS_FORGE_OUT || path.join(os.tmpdir(), 'forge-test-out') };
const r = spawnSync(electron, ['.'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', timeout: 2500000 });
fs.mkdirSync(env.HS_FORGE_OUT, { recursive: true });
fs.writeFileSync(path.join(env.HS_FORGE_OUT, 'run.log'), String(r.stdout || '') + '\n---stderr---\n' + String(r.stderr || '') + '\nstatus ' + r.status + ' ' + r.error);
const lines = String(r.stdout || '').split('\n').filter((l) => /^FAIL|^FORGE ELECTRON|^Error|^    at /.test(l));
console.log(lines.join('\n'));
console.log('output folder:', env.HS_FORGE_OUT);
try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }); } catch {}
process.exit(r.status === 0 ? 0 : 1);
