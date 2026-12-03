// OPERATIONS extras: memory details (committed / cached), CPU facts, network connection and ping.
// Everything is cached so several windows asking at once cost one read. Nothing leaves the PC except the
// optional ping, which is just a timed TCP handshake with 1.1.1.1 (no data sent, no child process).
const os = require('os');
const net = require('net');
const { execFile } = require('child_process');

function cached(ttl, fn) {
  let t = 0, v, p = null;
  return () => {
    if (v !== undefined && Date.now() - t < ttl) return Promise.resolve(v);
    if (!p) p = Promise.resolve().then(fn).then((r) => { v = r; t = Date.now(); return r; }).finally(() => { p = null; });
    return p;
  };
}

function attach({ hw }) {
  // committed / cached memory: one CIM read in the long-lived PowerShell helper, at most every 8 s
  const memX = cached(8000, async () => {
    const r = await hw.helper('mem');
    return r && r.ok ? { committed: r.committed, commitLimit: r.commitLimit, cached: r.cached, pagedPool: r.pagedPool, nonPagedPool: r.nonPagedPool } : null;
  });

  // real (physical) core count: os.cpus() only lists threads, so ask WMI once (guarded, see sysfacts.js)
  let physical = null;
  const cpuFacts = async () => {
    const c = os.cpus();
    if (physical == null) physical = (await require('./sysfacts').physicalCores()) || null; // one guarded query, kept on disk
    return { model: (c[0]?.model || '').trim(), baseMhz: c[0]?.speed || 0, threads: c.length, cores: physical || null, uptime: os.uptime() };
  };

  // Wi-Fi name and signal from netsh (about 50 ms, every 10 s at most); Ethernet / IP from os.networkInterfaces
  const wlan = cached(10000, () => new Promise((resolve) => {
    execFile('netsh', ['wlan', 'show', 'interfaces'], { windowsHide: true, timeout: 4000 }, (err, out) => {
      if (err || !out) return resolve(null);
      const get = (k) => { const m = out.match(new RegExp(`^\\s*${k}\\s*:\\s*(.+)$`, 'mi')); return m ? m[1].trim() : ''; };
      const state = get('State');
      if (!/^connected/i.test(state)) return resolve({ connected: false });
      resolve({
        connected: true, name: get('Name'), ssid: get('SSID'), signal: parseInt(get('Signal'), 10) || null,
        band: get('Band'), rx: parseFloat(get('Receive rate \\(Mbps\\)')) || null, tx: parseFloat(get('Transmit rate \\(Mbps\\)')) || null,
      });
    });
  }));

  const ping = cached(9500, () => new Promise((resolve) => {
    const t0 = process.hrtime.bigint();
    const s = net.connect({ host: '1.1.1.1', port: 443, timeout: 2500 });
    const done = (ms) => { s.destroy(); resolve(ms); };
    s.on('connect', () => done(Math.round(Number(process.hrtime.bigint() - t0) / 1e6)));
    s.on('timeout', () => done(null));
    s.on('error', () => done(null));
  }));

  function addresses() {
    const out = [];
    for (const [name, list] of Object.entries(os.networkInterfaces())) {
      for (const a of list || []) {
        if (a.internal || a.family !== 'IPv4' || a.address.startsWith('169.254.')) continue;
        // virtual adapters (VPN, Hyper-V, WSL, VirtualBox) are listed after the real ones
        const virt = /vethernet|virtual|vmware|vbox|hyper-v|wsl|loopback|bluetooth|tailscale|zerotier|wireguard|tap|tun/i.test(name);
        out.push({ name, ip: a.address, virt });
      }
    }
    return out.sort((a, b) => a.virt - b.virt);
  }

  async function netInfo(opts = {}) {
    const [w, ms] = await Promise.all([wlan().catch(() => null), opts.ping === false ? null : ping().catch(() => null)]);
    const addrs = addresses();
    let type = 'none', label = 'Not connected', ip = '';
    const wifiAddr = w?.connected && addrs.find((a) => a.name === w.name);
    const eth = addrs.find((a) => !a.virt && /ethernet|lan/i.test(a.name));
    if (eth && !wifiAddr) { type = 'ethernet'; label = 'Ethernet (cable)'; ip = eth.ip; }
    else if (w?.connected) { type = 'wifi'; label = 'Wi-Fi'; ip = (wifiAddr || addrs[0] || {}).ip || ''; }
    else if (addrs[0]) { type = addrs[0].virt ? 'other' : 'ethernet'; label = addrs[0].virt ? addrs[0].name : 'Ethernet (cable)'; ip = addrs[0].ip; }
    return {
      type, label, ip,
      ssid: type === 'wifi' ? w.ssid : '', signal: type === 'wifi' ? w.signal : null, band: type === 'wifi' ? w.band : '',
      linkMbps: type === 'wifi' ? w.rx : null,
      ping: ms, others: addrs.filter((a) => a.ip !== ip).slice(0, 3).map((a) => `${a.name} ${a.ip}`),
    };
  }

  return {
    opsMem: () => memX().catch(() => null),
    opsCpu: () => cpuFacts(),
    opsNet: (opts) => netInfo(opts || {}),
  };
}

module.exports = { attach };
