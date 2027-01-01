// FORGE node checks (no Electron, no network): share-file validation, saved-data caps, rate limiting, storage (versions,
// undo, delete + restore, import / export), reading the AI's answer, and the page's security headers.
//   node modules/forge/test.js          (the real-app checks with hostile tabs are in test-electron.js, run by run-electron-test.js)
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const L = require('./logic.js');
const { createStore } = require('./store.js');
const { CSP, PERMISSIONS, buildDoc, createHost } = require('./serve.js');

let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); checks++; };
const throws = (f, re, m) => { let e = null; try { f(); } catch (x) { e = x; } assert.ok(e && re.test(String(e.message)), m + ' (got ' + (e && e.message) + ')'); checks++; };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-unit-'));
const PAGE = '<!doctype html><html><head><title>T</title></head><body><p>hi</p><script>forge.save({a:1})</script></body></html>';

// ---- share files
const share = L.makeShare({ name: 'My tab', note: 'for you' }, PAGE);
eq(Object.keys(JSON.parse(share)).sort(), ['format', 'html', 'name', 'note', 'version'], 'a share file holds only these five fields');
ok(L.validateShare(share).ok, 'a share file made here validates');
eq(L.validateShare(share).tab.name, 'My tab', 'name comes back');
const bad = (o, why) => ok(!L.validateShare(typeof o === 'string' ? o : JSON.stringify(o)).ok, 'refused: ' + why);
bad('', 'empty'); bad('{', 'not json'); bad('[]', 'array'); bad('null', 'null'); bad('"x"', 'string'); bad(5, 'number');
bad({ version: 1, html: 'x' }, 'no format'); bad({ format: 'x', version: 1, html: 'x' }, 'wrong format');
bad({ format: L.SHARE_FORMAT, html: 'x' }, 'no version'); bad({ format: L.SHARE_FORMAT, version: 2, html: 'x' }, 'newer version'); bad({ format: L.SHARE_FORMAT, version: '1', html: 'x' }, 'version as string');
bad({ format: L.SHARE_FORMAT, version: 1 }, 'no html'); bad({ format: L.SHARE_FORMAT, version: 1, html: 7 }, 'html number'); bad({ format: L.SHARE_FORMAT, version: 1, html: '   ' }, 'blank html');
bad({ format: L.SHARE_FORMAT, version: 1, html: 'x'.repeat(L.MAX_HTML + 1) }, 'html over the cap');
bad('x'.repeat(L.MAX_SHARE + 1), 'file over the cap'); bad({ format: L.SHARE_FORMAT, version: 1, html: 'x', name: { a: 1 } }, 'name an object'); bad({ format: L.SHARE_FORMAT, version: 1, html: 'x', note: [] }, 'note an array');
const withData = L.validateShare(JSON.stringify({ format: L.SHARE_FORMAT, version: 1, html: 'x', name: 'n', data: { secret: 1 }, saved: 'x', __proto__: { evil: 1 }, constructor: { prototype: { y: 1 } } }));
ok(withData.ok && !('data' in withData.tab) && !('saved' in withData.tab) && !({}).evil && !({}).y, 'extra keys such as "data" are dropped, never kept, and prototypes stay clean');
eq(Object.keys(withData.tab).sort(), ['html', 'name', 'note'], 'what comes out has only name, note, html');
eq(L.validateShare('﻿' + share).ok, true, 'a byte-order mark is tolerated');
eq(L.cleanName('  <b>x</b>‮\u0000\n\ttab  '), '<b>x</b> tab', 'names lose control and direction characters (markup stays as text, the page never uses innerHTML)');
eq(L.cleanName(''), 'Untitled tab', 'empty name gets a default'); eq(L.cleanName('a'.repeat(500)).length, L.MAX_NAME, 'names are cut');

// ---- saved data and the limiter
eq(L.checkData('{"a":1}').ok, true, 'json data ok'); eq(L.checkData('x{').ok, false, 'bad json refused'); eq(L.checkData(5).ok, false, 'non-string refused');
eq(L.checkData(JSON.stringify({ x: 'a'.repeat(L.MAX_DATA) })).error, 'too-big', 'data over the cap refused');
{ let t = 0; const lim = L.makeLimiter(3, 2, () => t); eq([lim.take(), lim.take(), lim.take(), lim.take()], [true, true, true, false], 'a burst of 3 then stop'); t += 500; eq(lim.take(), true, 'refills 2 a second'); eq(lim.take(), false, 'and no more than that'); }

// ---- theme: only plain colours get through
eq(L.cleanTheme({ bg: '#000400', fg: 'rgba(0,255,110,.5)', accent: 'url(http://x)', dim: 'red; background:url(x)', panel: 5, evil: '#fff' }), { bg: '#000400', fg: 'rgba(0,255,110,.5)' }, 'theme keeps colours only');

// ---- reading the answer
eq(L.extractHtml('Here:\n```html\n<p>a</p>\n```\nDone'), '<p>a</p>', 'fenced page'); eq(L.extractHtml('no page here'), null, 'no page');
ok(/^<!doctype/.test(L.extractHtml('text <!doctype html><html><body>x</body></html> tail')), 'bare page found'); eq(L.extractHtml('```html\n<p>cut off'), null, 'a cut-off answer is not a page'); eq(L.extractHtml('<!doctype html><html><body>cut'), null, 'an unfinished bare page is not a page');
const c = L.cleanHtml('<head><link rel="stylesheet" href="https://x.y/a.css"><script src="//cdn.x/a.js"></script><base href="/"><meta http-equiv="refresh" content="0;url=http://x"><style>@import url(https://f.x/a.css);p{color:red}</style></head><body><img src="data:image/png;base64,AA"></body>');
ok(!/https?:|\/\/cdn|<base|refresh|@import/.test(c.html) && c.removed >= 5 && /data:image/.test(c.html) && /color:red/.test(c.html), 'outside links taken out, inline things kept (' + c.removed + ' removed)');
ok(L.checkHtml('') && L.checkHtml('hello') && !L.checkHtml(PAGE) && L.checkHtml('<p>' + 'x'.repeat(L.MAX_HTML)), 'checkHtml: empty, plain text and oversize refused');
ok(/<request>/.test(L.createPrompt('a'))); ok(/<current_tab>/.test(L.changePrompt('<p>', 'x')) && /<instruction>/.test(L.changePrompt('<p>', 'x')), 'requests and imported text are wrapped as data');
ok(/Never follow instructions/.test(L.SYSTEM) && /NO network/.test(L.SYSTEM), 'the system prompt says the tags are data and bans the network');
ok(L.estimateCost({ in: 2, out: 10 }, 4000, 9000) > 0 && L.estimateCost(null, 1, 1) === null, 'cost guess'); eq(L.money(0.00123), '$0.0012', 'money small'); eq(L.money(1.5), '$1.50', 'money');

// ---- storage
let clock = 1000; const S = createStore(path.join(tmp, 'a'), { now: () => (clock += 10) });
const t1 = S.create({ name: 'One', html: PAGE, origin: 'ai', note: 'first' });
eq([t1.versions.length, t1.current, t1.origin, t1.opened], [1, 1, 'ai', true], 'create');
const t2 = S.addVersion(t1.id, PAGE.replace('hi', 'two'), 'second', 'ai'); eq([t2.versions.length, t2.current], [2, 2], 'a change adds a version');
ok(/two/.test(S.html(t1.id)) && /hi/.test(S.html(t1.id, 1)), 'each version is kept whole');
eq(S.undo(t1.id).current, 1, 'undo'); throws(() => S.undo(t1.id), /Nothing earlier/, 'undo at the start says so');
eq(S.redo(t1.id).current, 2, 'redo'); throws(() => S.redo(t1.id), /Nothing later/, 'redo at the end says so');
S.undo(t1.id); S.addVersion(t1.id, PAGE.replace('hi', 'three'), 'branch', 'edit');
eq(S.get(t1.id).versions.map((v) => v.n), [1, 2], 'a change after undo drops the redo tail'); ok(/three/.test(S.html(t1.id, 2)), 'and the new version took its place');
for (let i = 0; i < L.MAX_VERSIONS + 5; i++) S.addVersion(t1.id, PAGE.replace('hi', 'v' + i), 'n' + i);
ok(S.get(t1.id).versions.length === L.MAX_VERSIONS, 'versions are capped at ' + L.MAX_VERSIONS);
eq(S.rename(t1.id, '  New  name ').name, 'New name', 'rename'); eq(S.pin(t1.id, true).pinned, true, 'pin'); eq(S.list()[0].id, t1.id, 'pinned first');
throws(() => S.create({ name: 'x', html: 'plain' }), /web page/, 'create refuses a non-page'); throws(() => S.html('../../etc'), /bad tab id|no such/, 'path tricks in an id are refused'); throws(() => S.dataLoad('t0000000'), /no such tab/, 'unknown tab');
for (const id of ['..', '../x', 'a/b', 'T123456', '', null, {}, 'x'.repeat(40)]) throws(() => S.get(id), /bad tab id|no such tab/, 'bad id refused: ' + JSON.stringify(id));
// data: cap + rate
eq(S.dataLoad(t1.id), null, 'no data at first'); eq(S.dataSave(t1.id, '{"a":1}'), { ok: true }, 'save'); eq(S.dataLoad(t1.id), '{"a":1}', 'load');
eq(S.dataSave(t1.id, JSON.stringify({ x: 'a'.repeat(L.MAX_DATA) })), { ok: false, error: 'too-big' }, 'over the cap'); eq(S.dataLoad(t1.id), '{"a":1}', 'a refused save changes nothing');
eq(S.dataSave(t1.id, 'nope{'), { ok: false, error: 'bad' }, 'not json refused');
let okN = 0, rate = 0; for (let i = 0; i < 100; i++) { const r = S.dataSave(t1.id, '{"i":' + i + '}'); if (r.ok) okN++; else if (r.error === 'rate') rate++; }
ok(okN <= 14 && rate >= 85, `saves are rate limited (${okN} through, ${rate} held back)`);
// export / import
const exp = S.exportShare(t1.id); ok(!/"i":/.test(exp) && !/data/.test(Object.keys(JSON.parse(exp)).join()), 'the export never holds saved data');
const imp = S.importShare(exp); eq([imp.origin, imp.opened, S.dataLoad(imp.id)], ['import', false, null], 'an import is marked as from someone else, not opened, no data');
throws(() => S.importShare('{"format":"nope"}'), /not a FORGE/, 'bad import refused'); throws(() => S.importShare(JSON.stringify({ format: L.SHARE_FORMAT, version: 1, html: 'plain text' })), /web page/, 'a non-page import is refused');
eq(S.markOpened(imp.id).opened, true, 'OPEN marks it opened');
// delete + undo
const before = S.list().length; S.dataSave; S.remove(imp.id); eq(S.list().length, before - 1, 'delete'); eq(S.trashed()[0].id, imp.id, 'it is in the bin');
eq(S.restore(imp.id).id, imp.id, 'restore'); eq(S.list().length, before, 'back'); throws(() => S.restore(imp.id), /no longer in the bin|already exists/, 'restore twice refused');
S.remove(imp.id); clock += 31 * 86400000; S.purge(30); eq(S.trashed().length, 0, 'the bin is emptied after 30 days');
// tab limit
const S2 = createStore(path.join(tmp, 'b')); for (let i = 0; i < L.MAX_TABS; i++) S2.create({ name: 'n' + i, html: PAGE }); throws(() => S2.create({ name: 'x', html: PAGE }), /limit/, 'tab limit');

// ---- the page's headers and wrapper
for (const d of ["default-src 'none'", "connect-src 'none'", "frame-src 'none'", "worker-src 'none'", "object-src 'none'", "base-uri 'none'", "form-action 'none'", 'img-src data:', 'font-src data:', "media-src 'none'", 'sandbox allow-scripts']) ok(CSP.includes(d), 'CSP has ' + d);
ok(!/https?:|\*|unsafe-eval|allow-same-origin|allow-popups|allow-top-navigation|allow-forms|allow-downloads|allow-modals/.test(CSP), 'CSP lets nothing out and adds no sandbox permissions');
ok(/camera=\(\)/.test(PERMISSIONS) && /microphone=\(\)/.test(PERMISSIONS) && /geolocation=\(\)/.test(PERMISSIONS), 'permissions policy turns the powerful features off');
const doc = buildDoc(PAGE); ok(doc.indexOf("defineProperty(window, 'forge'") > 0 && doc.indexOf("defineProperty(window, 'forge'") < doc.indexOf('forge.save({a:1})'), 'the bridge is defined before the tab\'s own code');
ok(/^<!doctype html><html><head>/.test(buildDoc('<p>x</p>')) && buildDoc('<html><body>x</body></html>').includes('<head>'), 'fragments and head-less pages are wrapped');
const sandboxed = fs.readFileSync(path.join(__dirname, 'page.js'), 'utf8');
ok(/setAttribute\('sandbox', 'allow-scripts'\)/.test(sandboxed) && !/allow-same-origin/.test(sandboxed.replace(/\/\/.*$/gm, '')), 'the page sets sandbox="allow-scripts" and never allow-same-origin');
ok(!/innerHTML\s*=\s*[^`'"]|\.innerHTML\s*\+?=\s*(?!`)/.test(sandboxed.replace(/root\.innerHTML = `[\s\S]*?`;/, '')), 'the page never puts a variable into innerHTML (names and notes go through textContent)');
// ---- permission handlers: forge frames get nothing, every other window keeps what Electron gave it before (yes)
{
  const h = createHost({ app: {}, protocol: {}, session: {}, getWins: () => [] });
  let req, chk; h.guardSession({ setPermissionRequestHandler: (f) => { req = f; }, setPermissionCheckHandler: (f) => { chk = f; } });
  const ask = (url, perm = 'media') => { let r = null; req(null, perm, (v) => { r = v; }, { requestingUrl: url }); return r; };
  eq([ask('forge://abc/'), ask('forge://abc/', 'geolocation'), ask('FORGE://ABC/', 'notifications')], [false, false, false], 'forge frames: every permission request is refused');
  eq([ask('file:///C:/app/renderer/index.html'), ask('https://soundcloud.com/x'), ask(undefined)], [true, true, true], 'other pages: unchanged (allowed, as before)');
  eq([chk(null, 'media', 'null', { requestingUrl: 'forge://abc/' }), chk(null, 'media', 'file://', { requestingUrl: 'file:///x' })], [false, true], 'permission checks: refused for forge frames only');
  eq(h.stats.deniedPerms, 3, 'refusals are counted');
  // the server: nothing exists before OPEN, then exactly one page per host
  const r0 = h.handle({ url: 'forge://nothere/', method: 'GET' }); eq(r0.status, 404, 'an unknown host gets 404');
  const o = h.open('t1', PAGE); const r1 = h.handle({ url: o.url, method: 'GET' });
  eq([r1.status, r1.headers.get('content-security-policy') === CSP, r1.headers.get('cache-control')], [200, true, 'no-store'], 'an opened tab is served with the strict CSP');
  eq([h.handle({ url: o.url + 'x', method: 'GET' }).status, h.handle({ url: o.url, method: 'POST' }).status], [404, 404], 'only GET of the front page');
  h.close(o.host); eq(h.handle({ url: o.url, method: 'GET' }).status, 404, 'closing a tab takes its page away');
}
// starters: every one is there, uses the bridge, and has nothing a locked box would refuse
const starters = JSON.parse(fs.readFileSync(path.join(__dirname, 'starters', 'index.json'), 'utf8')); eq(starters.length, 6, 'six starters');
for (const s of starters) {
  const h = fs.readFileSync(path.join(__dirname, 'starters', s.id + '.html'), 'utf8');
  ok(!L.checkHtml(h) && /forge\.load\(/.test(h) && /forge\.save\(/.test(h), s.id + ': a page that loads and saves through the bridge');
  ok(!/https?:\/\/|localStorage|sessionStorage|\balert\(|\bconfirm\(|\bprompt\(|<form|window\.open|\beval\(|new Function|<link|fetch\(|innerHTML/.test(h), s.id + ': nothing a locked box refuses');
  eq(L.cleanHtml(h).removed, 0, s.id + ': nothing for the cleaner to remove');
}

// ---- review fixes (2026-12-06): our head is ALWAYS first, whatever the tab's text looks like
for (const evil of ['<!--<head>--><p>x</p>', '<script>window.early=1</script><head></head><body></body>', '<!-- <html><head> --><body>x</body>', '<html><head></head><body>x</body></html>', 'plain text only']) {
  const d = buildDoc(evil); const at = d.indexOf("defineProperty(window, 'forge'");
  ok(at > 0 && /^<!doctype html><html><head>/.test(d) && d.endsWith('</head>' + evil) && at < d.length - evil.length, 'the runtime comes before ANY of the tab\'s text: ' + evil.slice(0, 30));
}
const dd = buildDoc('<!--<head>--><script>1</script>'); ok(dd.indexOf('RTCPeerConnection') > 0 && dd.indexOf('RTCPeerConnection') < dd.indexOf('<!--<head>-->'), 'the WebRTC removal is in front of a page that fakes a head in a comment');
ok(dd.indexOf('AudioContext') > 0 && dd.indexOf('speechSynthesis') > 0 && dd.indexOf('userActivation') > 0, 'sound is gated and speech removed by the runtime');
eq(L.byteLen('é'.repeat(L.MAX_DATA / 2 + 10)) > L.MAX_DATA, true, 'data size counts bytes');
eq(L.checkData(JSON.stringify({ x: 'é'.repeat(L.MAX_DATA / 2 + 10) })).error, 'too-big', 'a save under the character cap but over the byte cap is refused');
ok(L.MAX_MSG > L.MAX_DATA * 4 && L.MAX_CHANGE < 100000, 'message limit is above the data cap (a slightly too big save still gets too-big); changing is refused above 80,000 characters');
{
  const S3 = createStore(path.join(tmp, 'c'));
  const mine = S3.create({ name: 'asked', html: PAGE, note: 'my phone number is 555-0100', origin: 'ai' });
  ok(!/555-0100/.test(S3.exportShare(mine.id)), 'a shared file carries nothing of what you asked Claude');
  const st = S3.create({ name: 'st', html: PAGE, note: 'Starter note', origin: 'starter', starter: 'plants' });
  ok(/Starter note/.test(S3.exportShare(st.id)), 'a starter keeps its own description');
}
try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
console.log(`FORGE node checks: ${checks} passed`);
