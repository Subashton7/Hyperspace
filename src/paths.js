// Folder names written for Windows, turned into their Kubuntu twins (and left exactly as they are on Windows):
//   C:\dev\X                      -> ~/dev/X
//   %USERPROFILE%\Documents\X     -> ~/Documents/X
//   %USERPROFILE%\X               -> ~/X
// HS_WIN_ROOT (optional) points at the Windows drive mounted in Kubuntu; a folder that only exists there is used
// from there (e.g. /mnt/windows/Users/<name>/...), so add-ons still find files that haven't been copied over.
'use strict';
const os = require('os');
const path = require('path');
const fs = require('fs');

function fromWin(p) {
  if (process.platform === 'win32' || typeof p !== 'string' || !/^[A-Za-z]:[\\/]/.test(p)) return p;
  const parts = p.slice(3).split(/[\\/]+/).filter(Boolean);
  let mapped;
  if (/^dev$/i.test(parts[0])) mapped = path.join(os.homedir(), 'dev', ...parts.slice(1));
  else if (/^users$/i.test(parts[0]) && parts.length >= 2) mapped = path.join(os.homedir(), ...parts.slice(2));
  else mapped = path.join(os.homedir(), ...parts);
  const root = process.env.HS_WIN_ROOT;
  if (root && !fs.existsSync(mapped)) { const onWin = path.join(root, ...parts); if (fs.existsSync(onWin)) return onWin; }
  return mapped;
}

// the Node.js program's file name on this system
const NODE_EXE = process.platform === 'win32' ? 'node.exe' : 'node';

module.exports = { fromWin, NODE_EXE };
