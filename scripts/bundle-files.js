// Reads the list of files inside a .NET single-file .exe and says which ones it would unpack to disk when it starts.
// (layout: dotnet/runtime, src/native/corehost/bundle: a marker in the exe, the list's place in the 8 bytes before it)
const fs = require('fs');
const MARK = Buffer.from('8b1202b96a612038727b930214d7a03213f5b9e6efae3318ee3b2dce24b36aae', 'hex');
const IN_MEMORY = new Set([1, 3, 4]); // assembly, deps.json, runtimeconfig.json; everything else is unpacked

function list(exe) {
  const b = fs.readFileSync(exe);
  const at = b.indexOf(MARK);
  if (at < 8) throw new Error(`${exe} is not a .NET single-file program`);
  let p = Number(b.readBigInt64LE(at - 8));
  if (!p) throw new Error(`${exe} has no files inside`);
  const str = () => { let n = 0, s = 0, c; do { c = b[p++]; n |= (c & 127) << s; s += 7; } while (c & 128); p += n; return b.toString('utf8', p - n, p); };
  const major = b.readUInt32LE(p), count = b.readInt32LE(p + 8);
  if (major !== 6 && major !== 2) throw new Error(`unknown single-file version ${major}: check scripts/bundle-files.js`);
  p += 12; str(); p += 40; // bundle id; where deps.json and runtimeconfig.json are, flags
  const out = [];
  for (let i = 0; i < count; i++) { p += major >= 6 ? 24 : 16; const type = b[p++]; out.push({ type, name: str() }); }
  return out;
}
const unpacked = (exe) => list(exe).filter((f) => !IN_MEMORY.has(f.type)).map((f) => f.name);
module.exports = { list, unpacked };
if (require.main === module) console.log(process.argv[2], 'files:', list(process.argv[2]).length, 'unpacked at start:', unpacked(process.argv[2]));
