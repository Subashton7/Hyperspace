// Builds HyperCore.exe (the C# helper) for each processor type the installers ship for:
//   node scripts/build-core.js            -> x64 (also copied to core/dist/HyperCore.exe for `npm start`)
//   node scripts/build-core.js x64 arm64  -> both, into core/dist/x64 and core/dist/arm64
// Needs the .NET 8 SDK (dotnet on PATH, or the per-user install in %LOCALAPPDATA%\Microsoft\dotnet).
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { unpacked } = require('./bundle-files');

const root = path.join(__dirname, '..');
const arches = process.argv.slice(2).length ? process.argv.slice(2) : ['x64'];
const local = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'dotnet', 'dotnet.exe');
const dotnet = fs.existsSync(local) ? local : 'dotnet';

for (const arch of arches) {
  if (!['x64', 'arm64'].includes(arch)) { console.error(`unknown processor type: ${arch}`); process.exit(1); }
  const out = path.join(root, 'core', 'dist', arch);
  console.log(`HyperCore for ${arch} -> ${path.relative(root, out)}`);
  const r = spawnSync(dotnet, ['publish', 'core', '-c', 'Release', '-r', `win-${arch}`, '--self-contained', 'true',
    // never IncludeNativeLibrariesForSelfExtract: it unpacks into the user's Temp folder, also as admin (core/RbSql.cs)
    '-p:PublishSingleFile=true', '-p:IncludeNativeLibrariesForSelfExtract=false',
    // HS_NO_R2R=1 skips the ReadyToRun speed-up: crossgen2 kept crashing (access violation) on 2026-11-20 when memory was tight
    `-p:PublishReadyToRun=${process.env.HS_NO_R2R ? 'false' : 'true'}`, '-o', out], { cwd: root, stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status || 1);
  const bad = unpacked(path.join(out, 'HyperCore.exe'));
  if (bad.length) { console.error(`STOP: this HyperCore.exe would unpack ${bad.join(', ')} into the user's Temp folder, where any program can swap them before it runs as admin. See core/RbSql.cs.`); process.exit(1); }
  if (arch === 'x64') fs.copyFileSync(path.join(out, 'HyperCore.exe'), path.join(root, 'core', 'dist', 'HyperCore.exe'));
}
