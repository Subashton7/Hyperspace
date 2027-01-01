// VJ PLAYER (VJ module): copies the VJ Player from its own folder (C:\dev\vj-player, where it is developed and still runs
// on its own) into ./app, which is what HYPERSPACE loads and packs into the installer.
// Run after changing the VJ Player:  node modules/vj/vjplayer/sync.js  [source folder]
// Page files go to ./app (served to the VJ window); background helpers go to ./bg (never served).
// Left out on purpose: its own main.js / preload.js (this addon has its own, safer ones), edit mode + "send to Claude"
// (HYPERSPACE has its CLAUDE tab), test and ideas helpers, and everything in node_modules except three files.
const fs = require('fs');
const path = require('path');

const DRY = process.argv.includes('--dry-run'); // check only: write nothing
const SRC = path.resolve(process.argv.slice(2).find((a) => !a.startsWith('--')) || 'C:/dev/vj-player');
const DST = path.join(__dirname, 'app');
const BGDST = path.join(__dirname, 'bg');
const BGFILES = ['convert.js', 'npmain.js', 'dxvlive.js', 'recmain.js', 'vizanalyze.js', 'vizmain.js'];
// Files where HYPERSPACE carries a patch the standalone VJ Player does not have ("ONE ffmpeg", 2026-11-24).
// If the source file lacks the marker text, the HYPERSPACE copy is KEPT, a loud warning is printed and the script
// exits 2 at the end. Fix: port the patch into the VJ Player, then sync again. Also listed in ../MODULE.md.
const PATCHED = { 'convert.js': 'function useShared(', 'npmain.js': 'c.hasShared' };
const FILES = [
  'index.html', 'output.html', 'style.css', 'skin.css',
  'app.js', 'audio.js', 'launchpad.js', 'sprites.js', 'sources.js', 'folders.js', 'fx.js', 'generators.js', 'midilearn.js',
  'link.js', 'camera.js', 'crop.js', 'transport.js', 'nowplaying.js', 'skin.js', 'fpworker.js', 'milkworker.js', 'fireworks.js', 'live.js', 'mpcpads.js',
  'goop.js', 'cutout.js', 'segcam.js', 'patterns.js', 'picmodes.js', 'setfollow.js',
  'looks.js', 'motion.js', 'finder.js', 'record.js', 'tilegroups.js', 'vizlabel.js', 'visualizer.js',
  'node_modules/butterchurn/lib/butterchurn.min.js',
  'node_modules/butterchurn-presets/lib/butterchurnPresets.min.js',
  'node_modules/milkdrop-preset-converter/dist/milkdrop-preset-converter.min.js',
];
const DIRS = ['assets', 'fonts'];

if (!fs.existsSync(path.join(SRC, 'app.js'))) { console.error('No VJ Player found in ' + SRC); process.exit(1); }
// per background file: copy from the source, or keep ours when the source lacks the HYPERSPACE patch
const keep = {}; const lost = [];
for (const f of BGFILES) {
  const mine = path.join(BGDST, f);
  if (PATCHED[f] && fs.existsSync(mine) && !fs.readFileSync(path.join(SRC, f), 'utf8').includes(PATCHED[f])) {
    keep[f] = fs.readFileSync(mine); lost.push(f);
    console.error('\n*** WARNING: ' + f + ' in ' + SRC + ' has no "' + PATCHED[f] + '" (HYPERSPACE ONE-ffmpeg patch).\n*** KEPT the HYPERSPACE copy of bg/' + f + '. Port the patch into the VJ Player, then sync again.\n');
  }
}
const finish = () => { if (lost.length) { console.error('*** SYNC INCOMPLETE: kept HYPERSPACE copy of ' + lost.join(', ') + ' (exit 2)'); process.exit(2); } };
if (DRY) { console.log('dry run: nothing written'); finish(); process.exit(0); }
fs.rmSync(DST, { recursive: true, force: true }); fs.rmSync(BGDST, { recursive: true, force: true });
fs.mkdirSync(BGDST, { recursive: true });
for (const f of BGFILES) { if (keep[f]) fs.writeFileSync(path.join(BGDST, f), keep[f]); else fs.copyFileSync(path.join(SRC, f), path.join(BGDST, f)); }
let n = 0;
const copy = (rel) => { const to = path.join(DST, rel); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(path.join(SRC, rel), to); n++; };
FILES.forEach(copy);
for (const d of DIRS) for (const f of fs.readdirSync(path.join(SRC, d))) if (fs.statSync(path.join(SRC, d, f)).isFile()) copy(path.join(d, f));
// edit mode is not part of the HYPERSPACE build
const idx = path.join(DST, 'index.html');
fs.writeFileSync(idx, fs.readFileSync(idx, 'utf8').replace(/\s*<script src="editmode\.js"><\/script>/, ''));
fs.writeFileSync(path.join(DST, 'SYNCED.txt'), `Copied from ${SRC} on ${new Date().toISOString()} by sync.js. Do not edit here: edit the VJ Player and sync again.\n`);
console.log(`copied ${n} page files to ${DST} and ${BGFILES.length} background files to ${BGDST}`);
finish();
