// Phone-link network bits on Linux (NetworkManager + Tailscale). Windows keeps its own code in src/main.js.
'use strict';
const fs = require('fs');
const { execFile } = require('child_process');

const run = (cmd, args, timeout = 8000) => new Promise((res) => execFile(cmd, args, { timeout, maxBuffer: 4e6 }, (e, out = '', err = '') => res({ ok: !e, out: String(out), err: String(err) })));

// The Wi-Fi name the laptop is on, 'wired network', or null while it's still joining (same answers as netsh on Windows).
async function readNetwork() {
  const r = await run('nmcli', ['-t', '-f', 'TYPE,STATE,CONNECTION', 'device']);
  if (!r.ok) return 'wired network';
  const rows = r.out.trim().split('\n').map((l) => l.split(':'));
  if (rows.some(([t, s]) => t === 'wifi' && /connecting|need-auth|ip-config|ip-check|secondaries|prepare|config/.test(s))) return null;
  const wifi = rows.find(([t, s]) => t === 'wifi' && s === 'connected');
  if (wifi) {
    // the connection name is usually the Wi-Fi name; ask for the real SSID to be sure
    const s = await run('nmcli', ['-t', '-f', 'ACTIVE,SSID', 'device', 'wifi']);
    const act = s.out.split('\n').find((l) => l.startsWith('yes:'));
    return (act ? act.slice(4) : wifi.slice(2).join(':')).replace(/\\:/g, ':').trim() || 'wired network';
  }
  return 'wired network';
}

// tailscale on Linux lives on the PATH. `tailscale cert` needs either root or the user set as operator once:
//   sudo tailscale set --operator=$USER
const tailscaleExe = () => ['/usr/bin/tailscale', '/usr/local/bin/tailscale', '/snap/bin/tailscale'].find((p) => fs.existsSync(p)) || null;

// Kubuntu ships with its firewall (ufw) switched off, so nothing blocks the phone link. If it is on, the rule is:
//   sudo ufw allow in on tailscale0 to any port 7777:7778 proto tcp
async function firewall() {
  const r = await run('systemctl', ['is-active', 'ufw']);
  const on = r.out.trim() === 'active';
  return { profile: on ? 'ufw on' : 'no firewall', rule: !on, linux: true, hint: on ? 'sudo ufw allow in on tailscale0 to any port 7777:7778 proto tcp' : null };
}

module.exports = { readNetwork, tailscaleExe, firewall };
