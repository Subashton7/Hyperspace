// Public builds only (called by scripts/after-pack.js): opens the packed app and stops the build when anything from a private
// folder is inside, or when it is not marked as a public build.   By hand: node scripts/check-public-build.js <folder with app.asar>
'use strict';
const fs = require('fs'), path = require('path');
const PRIVATE = /^[\\/]?(personal|_to-install|notes-inbox|modules[\\/]_[^\\/]+)([\\/]|$)/i;

async function check(dir) {
  const find = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? find(path.join(d, e.name)) : e.name === 'app.asar' ? [path.join(d, e.name)] : []));
  const found = find(dir);
  if (found.length !== 1) throw new Error(`PUBLIC BUILD CHECK: expected one app.asar in ${dir}, found ${found.length}`);
  const asar = await import('@electron/asar');
  const names = asar.listPackage(found[0], { isPack: false });
  const bad = names.filter((n) => PRIVATE.test(n));
  if (bad.length) throw new Error(`PUBLIC BUILD CHECK: ${bad.length} private files in the package, for example ${bad.slice(0, 3).join(', ')}`);
  if (JSON.parse(asar.extractFile(found[0], 'package.json').toString()).publicBuild !== true) throw new Error('PUBLIC BUILD CHECK: this is not a public copy (package.json has no publicBuild)');
  return names.length;
}
exports.default = async (ctx) => { console.log(`public build check: ${await check(ctx.appOutDir)} files, nothing private`); };
exports.check = check;
if (require.main === module) check(path.resolve(process.argv[2] || '.')).then((n) => console.log(`${n} files, nothing private`), (e) => { console.error(e.message); process.exit(1); });
