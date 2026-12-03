// Live playback for videos Chromium cannot show (DXV, HAP, ProRes...): ffmpeg unpacks the file in real time into small
// JPEG frames that are sent to the VJ window, so the tile plays at once while the proper converted copy is still being made.
const { spawn, execFile } = require('child_process');
const conv = require('./convert.js');
const runs = new Map(); // id -> ffmpeg process

function colourSpace(file) {
  return new Promise((res) => execFile(conv.findTool('ffprobe'), ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=color_space', '-of', 'csv=p=0', file],
    { windowsHide: true, timeout: 15000 }, (err, out) => res(err ? '' : String(out).trim())));
}

async function start(id, file, opts, send) {
  stop(id);
  id = String(id).slice(0, 80);
  const h = Math.min(1080, Math.max(144, (opts && opts.height) | 0 || 540));
  const fps = Math.min(60, Math.max(10, (opts && opts.fps) | 0 || 30));
  const seek = Math.max(0, +(opts && opts.seek) || 0);
  runs.set(id, null); // reserved while probing, so a stop() in the meantime wins
  const cs = await colourSpace(file);
  if (!runs.has(id)) return { ok: false, error: 'stopped' };
  const vf = cs === 'ycgco' ? conv.YCGCO + 'scale=-2:' + h + ':in_range=pc:out_range=pc' + conv.YCGCO_RGB + ',fps=' + fps : 'fps=' + fps + ',scale=-2:' + h;
  const args = ['-v', 'error', '-nostdin', '-re', '-stream_loop', '-1', ...(seek ? ['-ss', String(seek)] : []), '-i', file, '-an',
    '-vf', vf, '-pix_fmt', 'yuvj420p', '-c:v', 'mjpeg', '-q:v', '4', '-f', 'image2pipe', 'pipe:1'];
  const p = spawn(conv.findTool('ffmpeg'), args, { windowsHide: true });
  runs.set(id, p);
  let buf = Buffer.alloc(0), err = '';
  p.stdout.on('data', (d) => {
    buf = buf.length ? Buffer.concat([buf, d]) : d;
    for (;;) { // one JPEG ends at the FF D9 marker (it never appears inside the picture data)
      const end = buf.indexOf(Buffer.from([0xff, 0xd9]));
      if (end < 0) break;
      const frame = buf.subarray(0, end + 2); buf = buf.subarray(end + 2);
      if (!send(id, frame)) { stop(id); return; }
    }
    if (buf.length > 8 * 1048576) buf = Buffer.alloc(0); // never grow without end on a broken stream
  });
  p.stderr.on('data', (d) => { err = (err + d).slice(-400); });
  p.on('close', () => { if (runs.get(id) === p) runs.delete(id); });
  p.on('error', () => { if (runs.get(id) === p) runs.delete(id); });
  return { ok: true };
}
function stop(id) {
  id = String(id).slice(0, 80);
  const p = runs.get(id); runs.delete(id);
  if (p) { try { p.kill(); } catch (e) {} }
  return true;
}
function stopAll() { for (const id of [...runs.keys()]) stop(id); }
module.exports = { start, stop, stopAll, running: () => runs.size };
