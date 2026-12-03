// SEARCH INSIDE FILES, the reading part (2026-12-01, phone "laptop power" round 2). Runs as its OWN PROCESS (an
// Electron utility process in the app, a plain child process in tests; src/phone-content.js starts it with a memory
// cap, kills it if it grows past 400 MB or a file takes over 30 s, and stops it when idle), so a strange file can
// never freeze, crash or reach into the app: it is handed one file at a time and sends back its plain text.
//   .txt .md .csv   the first 2 MB, as text (UTF-8, or UTF-16 when the file says so)
//   .docx           word/document.xml out of the zip (Node's own zlib, no library), the tags stripped
//   .pdf            the text layer only, with pdf.js by Mozilla (src/vendor/pdfjs, Apache-2.0); scans have none
// Every file here came from the laptop's FILES folders, and Downloads can be filled from the phone, so each reader
// has hard limits on size, pages and unpacked size.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { pathToFileURL } = require('url');

const TEXT_MAX = 200000; // characters kept per file
const RAW_MAX = 2 * 1024 * 1024; // the most of a plain text file read
const XML_MAX = 8 * 1024 * 1024; // the most a .docx's text part may unpack to
const PDF_PAGES = 400;

const tidy = (s) => String(s).replace(/\u0000/g, '').replace(/[ \t\f\v ]+/g, ' ').replace(/ *\n[\s]*\n+/g, '\n\n').trim().slice(0, TEXT_MAX);

function readText(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(Math.min(RAW_MAX, fs.fstatSync(fd).size));
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    const b = buf.subarray(0, n);
    if (b[0] === 0xff && b[1] === 0xfe) return tidy(b.subarray(2).toString('utf16le'));
    if (b[0] === 0xfe && b[1] === 0xff) { const s = Buffer.from(b.subarray(2)); s.swap16?.(); return tidy(s.toString('utf16le')); }
    // (a file full of zero bytes is not text: skipped)
    let zeros = 0; for (let i = 0; i < Math.min(b.length, 4096); i++) if (!b[i]) zeros++;
    if (zeros > 64) return '';
    return tidy(b.toString('utf8').replace(/^﻿/, ''));
  } finally { fs.closeSync(fd); }
}

// ---- .docx: a zip; read its table of contents from the end, take word/document.xml ----
function zipEntry(buf, want) {
  // the "end of central directory" record is in the last 64 KB
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('not a zip');
  const count = buf.readUInt16LE(eocd + 10), cdOff = buf.readUInt32LE(eocd + 16);
  let p = cdOff;
  for (let n = 0; n < count && p + 46 <= buf.length; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), usize = buf.readUInt32LE(p + 24);
    const nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nl);
    p += 46 + nl + xl + cl;
    if (name !== want) continue;
    if (usize > XML_MAX) throw new Error('too big');
    if (local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50) throw new Error('damaged');
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + csize);
    if (method === 0) return data;
    if (method === 8) return zlib.inflateRawSync(data, { maxOutputLength: XML_MAX });
    throw new Error('unknown packing');
  }
  return null;
}
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function readDocx(file) {
  if (fs.statSync(file).size > 40 * 1024 * 1024) return '';
  const xml = zipEntry(fs.readFileSync(file), 'word/document.xml');
  if (!xml) return '';
  // the tags out, in one pass (a regex here could be made to take forever by a file full of "<" with no ">")
  const x = xml.toString('utf8');
  let plain = '';
  for (let i = 0; i < x.length;) {
    const lt = x.indexOf('<', i);
    if (lt < 0) { plain += x.slice(i); break; }
    plain += x.slice(i, lt);
    const gt = x.indexOf('>', lt);
    if (gt < 0) break; // (an unclosed tag: the rest is dropped)
    const tag = x.slice(lt + 1, Math.min(gt, lt + 12));
    if (tag.startsWith('/w:p')) plain += '\n'; else if (/^w:(tab|br|cr)\b/.test(tag)) plain += ' ';
    i = gt + 1;
  }
  const s = plain
    .replace(/&(amp|lt|gt|quot|apos);|&#(\d+);|&#x([0-9a-f]+);/gi, (m, n, d, h) => (n ? ENT[n.toLowerCase()] : String.fromCodePoint(Math.min(0x10ffff, d ? +d : parseInt(h, 16)))));
  return tidy(s);
}

// ---- .pdf: pdf.js (Mozilla), text only; nothing in the file may run (no eval, no fonts loaded, no scripts) ----
let pdfjs = null;
async function lib() {
  if (pdfjs) return pdfjs;
  const dir = path.join(__dirname, 'vendor', 'pdfjs');
  // (pdf.js says it can't draw pages without a canvas library: true, and not needed for text, so that is kept quiet)
  const quiet = console.log, quietW = console.warn;
  console.log = console.warn = () => {};
  try { pdfjs = await import(pathToFileURL(path.join(dir, 'pdf.min.mjs')).href); } finally { console.log = quiet; console.warn = quietW; }
  pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(path.join(dir, 'pdf.worker.min.mjs')).href;
  return pdfjs;
}
async function readPdf(file) {
  if (fs.statSync(file).size > 60 * 1024 * 1024) return '';
  const { getDocument } = await lib();
  const task = getDocument({ data: new Uint8Array(fs.readFileSync(file)), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, enableXfa: false, stopAtErrors: false, verbosity: 0, disableAutoFetch: true, disableStream: true });
  const doc = await task.promise;
  try {
    let out = '';
    const pages = Math.min(doc.numPages, PDF_PAGES);
    for (let i = 1; i <= pages && out.length < TEXT_MAX; i++) {
      const page = await doc.getPage(i);
      const tc = await page.getTextContent();
      let line = '';
      for (const it of tc.items) { line += it.str || ''; if (it.hasEOL) line += '\n'; else if (it.str && !/\s$/.test(it.str)) line += ' '; }
      out += line + '\n\n';
      page.cleanup();
    }
    return tidy(out);
  } finally { await Promise.resolve(task.destroy?.()).catch(() => {}); }
}

// talking to phone-content.js: Electron's utility process (process.parentPort) or a plain child process (process.send)
const port = process.parentPort;
const reply = (m) => (port ? port.postMessage(m) : process.send(m));
async function handle({ id, file, ext } = {}) {
  try {
    const text = ext === '.pdf' ? await readPdf(file) : ext === '.docx' ? readDocx(file) : readText(file);
    reply({ id, text });
  } catch (e) { reply({ id, error: String(e?.message || e).slice(0, 200) }); }
}
if (port) port.on('message', (e) => handle(e.data));
else process.on('message', handle);
process.on('disconnect', () => process.exit(0)); // (the app went away: so does the reader)
