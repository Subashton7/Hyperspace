// Runs on every build (electron-builder "afterPack"), on the packed app before it becomes an installer.
// Linux: GitHub's build machine unpacks Electron with files anyone may change (rw-rw-rw-), and the .deb kept that, so any program
// on the computer could swap HYPERSPACE for something else. Only the owner (root, once installed) may write.
// The finished .deb is checked again in .github/workflows/build.yml.
'use strict';
const fs = require('fs'), path = require('path');

function ownerWritesOnly(dir) {
  let fixed = 0;
  const walk = (p) => {
    const s = fs.lstatSync(p);
    if (s.isSymbolicLink()) return; // (a link has no rights of its own)
    if (s.mode & 0o022) { fs.chmodSync(p, s.mode & 0o7755); fixed++; }
    if (s.isDirectory()) for (const n of fs.readdirSync(p)) walk(path.join(p, n));
  };
  walk(dir);
  return fixed;
}
exports.default = async (ctx) => {
  if (ctx.electronPlatformName === 'linux') console.log(`after-pack: ${ownerWritesOnly(ctx.appOutDir)} files were writable by everyone, now only by their owner`);
};
exports.ownerWritesOnly = ownerWritesOnly;
