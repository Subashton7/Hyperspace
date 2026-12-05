// Start at sign-in on Linux: Electron's setLoginItemSettings does nothing there, so HYPERSPACE writes the standard
// XDG autostart file (~/.config/autostart/<name>.desktop) that KDE Plasma reads at login. Same calls as Windows:
//   set({ openAtLogin, path, args, name })  and  get({ name }) -> { openAtLogin }
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = () => path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'autostart');
const file = (name) => path.join(dir(), String(name || 'HYPERSPACE').toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.desktop');
// a value in an Exec line: quoted when it has a space or a special character (XDG desktop-entry rules)
const q = (s) => (/^[\w@%+=:,./-]+$/.test(s) ? s : `"${String(s).replace(/(["`$\\])/g, '\\$1')}"`);

function set({ openAtLogin, path: exe = process.execPath, args = [], name = 'HYPERSPACE' } = {}) {
  const f = file(name);
  if (!openAtLogin) { try { fs.unlinkSync(f); } catch {} return; }
  // an AppImage runs from a temporary mount: start the AppImage file itself, not the path inside it
  const bin = process.env.APPIMAGE || exe;
  fs.mkdirSync(dir(), { recursive: true });
  fs.writeFileSync(f, ['[Desktop Entry]', 'Type=Application', `Name=${name}`, `Exec=${[bin, '--ozone-platform=x11', ...args].map(q).join(' ')}`,
    'X-GNOME-Autostart-enabled=true', 'X-KDE-autostart-after=panel', 'NoDisplay=true', ''].join('\n'));
}

function get({ name = 'HYPERSPACE' } = {}) { return { openAtLogin: fs.existsSync(file(name)) }; }

module.exports = { set, get };
