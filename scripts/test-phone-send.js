// SEND TO PHONE + other laptops, off-screen: the real phone-link server on 127.0.0.1 with a scratch outbox.
// node scripts/test-phone-send.js   (no Electron, nothing on screen, cleans up after itself)
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { Remote } = require('../src/remote');
const phoneSend = require('../src/phone-send');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-send-'));
const src = path.join(tmp, 'set list ✦.txt');
fs.writeFileSync(src, 'track 1\ntrack 2\n');
fs.writeFileSync(path.join(tmp, 'big.bin'), Buffer.alloc(300000, 5));
const KEY = 'k'.repeat(32);
const send = phoneSend({ dir: path.join(tmp, 'outbox') });
const remote = new Remote({ root: path.join(__dirname, '..'), api: { ...send.api }, trustFile: path.join(tmp, 'trusted.json') });
remote.send = send;


let fails = 0, n = 0;
const ok = (name, cond, extra = '') => { n++; if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '  ' + extra}`); };
function req(port, method, p, { headers = {}, body } = {}) {
  return new Promise((res, rej) => {
    const r = http.request({ host: '127.0.0.1', port, method, path: p, headers }, (s) => { const b = []; s.on('data', (c) => b.push(c)); s.on('end', () => res({ status: s.statusCode, headers: s.headers, body: Buffer.concat(b) })); });
    r.on('error', rej); if (body) r.write(body); r.end();
  });
}
const call = async (port, key, name, ...args) => JSON.parse((await req(port, 'POST', '/api/call', { headers: { 'X-HS-Key': key, 'Content-Type': 'application/json' }, body: JSON.stringify({ name, args }) })).body);

(async () => {
  const port = 20000 + Math.floor(Math.random() * 20000);
  await remote.start(port, KEY, '127.0.0.1');
  remote.tailHost = 'laptopb.tail1234.ts.net'; // (start() clears it; set as if Tailscale's certificate were in)
  try {
    const added = await send.add([src, path.join(tmp, 'big.bin')]);
    ok('two files added to the outbox', added.length === 2 && added[0].name === 'set list ✦.txt', JSON.stringify(added));
    let folder = false; try { await send.add([tmp]); } catch { folder = true; }
    ok('a folder is refused', folder);
    const l = await call(port, KEY, 'sendList');
    ok('phone sees both waiting', l.ok && l.data.items.length === 2 && !!l.data.laptop, JSON.stringify(l));
    const id = added[0].id;
    const g = await req(port, 'GET', `/send/${id}`, { headers: { 'X-HS-Key': KEY } });
    ok('file comes over byte for byte', g.status === 200 && g.body.toString() === 'track 1\ntrack 2\n', g.status);
    ok('name rides in a header', decodeURIComponent(g.headers['x-hs-name'] || '') === 'set list ✦.txt');
    ok('no key: refused', (await req(port, 'GET', `/send/${id}`)).status === 401);
    ok('wrong key: refused', (await req(port, 'GET', `/send/${id}`, { headers: { 'X-HS-Key': 'x'.repeat(32) } })).status === 401);
    ok('made-up id: 404', (await req(port, 'GET', `/send/${'a'.repeat(24)}`, { headers: { 'X-HS-Key': KEY } })).status === 404);
    ok('odd id: not served', (await req(port, 'GET', '/send/..%2Findex.json', { headers: { 'X-HS-Key': KEY } })).status !== 200);
    await call(port, KEY, 'sendGot', id);
    const l2 = await call(port, KEY, 'sendList');
    ok('"got it" takes it off the waiting list', l2.data.items.length === 1 && l2.data.items[0].id === added[1].id);
    ok('laptop list still shows it as delivered', send.list().some((x) => x.id === id && x.got));
    send.remove(added[1].id);
    ok('remove deletes the copy', !fs.existsSync(path.join(tmp, 'outbox', added[1].id)));

    // pairing code
    const pc = remote.pairCode();
    ok('code looks like XXXX-XXXX', /^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(pc.code), pc.code);
    ok('laptop name from Tailscale', pc.name === 'laptopb');
    const bad = await req(port, 'POST', '/api/pair-code', { headers: { 'X-HS-Code': 'AAAA-AAAA' } });
    ok('wrong code refused', bad.status === 401);
    const good = JSON.parse((await req(port, 'POST', '/api/pair-code', { headers: { 'X-HS-Code': pc.code.toLowerCase() } })).body);
    ok('right code gives a token', good.ok && typeof good.token === 'string' && good.token.length >= 40, JSON.stringify(good));
    ok('token works for calls', (await call(port, good.token, 'sendList')).ok);
    ok('token fetches files', (await req(port, 'GET', `/send/${id}`, { headers: { 'X-HS-Key': good.token } })).status === 200);
    ok('code works only once', (await req(port, 'POST', '/api/pair-code', { headers: { 'X-HS-Code': pc.code } })).status === 401);
    const pc2 = remote.pairCode(); remote.pairCodeNow.until = Date.now() - 1;
    ok('old code refused', (await req(port, 'POST', '/api/pair-code', { headers: { 'X-HS-Code': pc2.code } })).status === 401);
    remote.forgetPhone(good.token && JSON.parse(fs.readFileSync(path.join(tmp, 'trusted.json'), 'utf8')).find(() => true)?.id);
    ok('forgotten phone: token stops working', !(await call(port, good.token, 'sendList')).ok);

    // other laptops' pages
    const pre = await req(port, 'OPTIONS', '/api/call', { headers: { Origin: 'https://homepc.tail1234.ts.net:7778', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'x-hs-key,content-type' } });
    ok('same-tailnet laptop page: preflight allowed', pre.status === 204 && pre.headers['access-control-allow-origin'] === 'https://homepc.tail1234.ts.net:7778' && /X-HS-Key/.test(pre.headers['access-control-allow-headers'] || ''));
    const cl = await req(port, 'POST', '/api/call', { headers: { Origin: 'https://homepc.tail1234.ts.net:7778', 'X-HS-Key': KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'sendList', args: [] }) });
    ok('same-tailnet call answered with CORS', cl.status === 200 && cl.headers['access-control-allow-origin'] === 'https://homepc.tail1234.ts.net:7778');
    for (const o of ['https://evil.com', 'https://homepc.tail9999.ts.net', 'http://homepc.tail1234.ts.net', 'https://a.b.tail1234.ts.net', 'null', 'http://100.100.1.1:7777', 'http://homepc:7777']) {
      const r = await req(port, 'OPTIONS', '/api/call', { headers: { Origin: o, 'Access-Control-Request-Method': 'POST' } });
      ok(`not allowed: ${o}`, !r.headers['access-control-allow-origin'], JSON.stringify(r.headers));
    }
  } finally {
    remote.stop?.();
    fs.rmSync(tmp, { recursive: true, force: true });
    console.log(`\n${n - fails}/${n} passed`);
    process.exit(fails ? 1 : 0);
  }
})().catch((e) => { console.error(e); process.exit(1); });
