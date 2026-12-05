// HARDWARE → PORTS on Linux: the same tree src/usb.js builds from HyperCore's --usb-tree, read straight from
// /sys/bus/usb/devices (no helper, no root). Linux marks each root-hub port "hotplug" (a socket you can see),
// "hardwired" (built in: webcam, Bluetooth, card reader) or "not used", and links a USB 3 port to its USB 2 twin
// ("peer"), so a socket's two halves merge back into one like on Windows. USB-C sockets carry a "connector" link.
'use strict';
const fs = require('fs');
const path = require('path');

const SYS = '/sys/bus/usb/devices';
const rd = (f) => { try { return fs.readFileSync(f, 'utf8').trim(); } catch { return ''; } };
const real = (f) => { try { return fs.realpathSync(f); } catch { return ''; } };
const ls = (d) => { try { return fs.readdirSync(d); } catch { return []; } };
const speedText = (mbps) => (!mbps ? '' : mbps >= 1000 ? `${mbps / 1000} Gbps` : `${mbps} Mbps`);
const gen = (mbps) => (mbps >= 20000 ? 'USB 3.2 2x2' : mbps >= 10000 ? 'USB 3.2 Gen 2' : mbps >= 5000 ? 'USB 3' : mbps >= 480 ? 'USB 2' : mbps ? 'USB 1' : '');

// drives and network links that hang off a device (for the live read/write and rx/tx speeds)
function extras(devPath) {
  const drives = [], nets = [];
  for (const b of ls('/sys/block')) {
    if (!real(`/sys/block/${b}/device`).startsWith(devPath + '/')) continue;
    const st = rd(`/sys/block/${b}/stat`).split(/\s+/).map(Number);
    drives.push({ letter: '/dev/' + b, label: rd(`/sys/block/${b}/device/model`) || b, size: (+rd(`/sys/block/${b}/size`) || 0) * 512, read: (st[2] || 0) * 512, written: (st[6] || 0) * 512 });
  }
  for (const n of ls('/sys/class/net')) {
    if (!real(`/sys/class/net/${n}/device`).startsWith(devPath + '/')) continue;
    nets.push({ name: n, rx: +rd(`/sys/class/net/${n}/statistics/rx_bytes`) || 0, tx: +rd(`/sys/class/net/${n}/statistics/tx_bytes`) || 0 });
  }
  return { drives, nets };
}

function device(name) {
  const d = path.join(SYS, name);
  const vid = rd(`${d}/idVendor`), pid = rd(`${d}/idProduct`);
  if (!vid) return null;
  const isHub = rd(`${d}/bDeviceClass`) === '09';
  const attrs = parseInt(rd(`${d}/bmAttributes`) || '0', 16);
  const product = rd(`${d}/product`), maker = rd(`${d}/manufacturer`);
  const mbps = +rd(`${d}/speed`) || 0;
  const dev = {
    id: `${vid}:${pid}${rd(`${d}/serial`) ? '\\' + rd(`${d}/serial`) : ''}`, vid: vid.toUpperCase(), pid: pid.toUpperCase(),
    name: product || (isHub ? 'USB hub' : `USB device ${vid}:${pid}`), product, maker,
    isHub, selfPowered: !!(attrs & 0x40), maxMa: parseInt(rd(`${d}/bMaxPower`), 10) || 0, speed: speedText(mbps), gen: gen(mbps),
    ...extras(real(d)),
  };
  if (isHub) dev.hub = hubPorts(name, !dev.selfPowered);
  return dev;
}

// ports of a hub device (name like "1-2"), in the same shape HyperCore gives
function hubPorts(name, busPowered) {
  const n = +rd(`${SYS}/${name}/maxchild`) || 0;
  const ports = [];
  for (let i = 1; i <= n; i++) {
    const child = `${name}.${i}`;
    const dev = fs.existsSync(path.join(SYS, child)) ? device(child) : null;
    ports.push({ port: i, connected: !!dev, speed: dev?.speed || '', gen: dev?.gen || '', device: dev });
  }
  return { ports, busPowered };
}

// root-hub ports, one entry per port with where it leads and its twin
function rootPorts() {
  const out = [];
  for (const bus of ls(SYS).filter((x) => /^usb\d+$/.test(x))) {
    const b = bus.slice(3);
    const intf = path.join(SYS, bus, `${b}-0:1.0`);
    for (const pd of ls(intf).filter((x) => /^usb\d+-port\d+$/.test(x))) {
      const port = +pd.split('port')[1];
      const full = path.join(intf, pd);
      const kind = rd(`${full}/connect_type`); // hotplug | hardwired | not used | unknown
      const childName = `${b}-${port}`;
      const dev = fs.existsSync(path.join(SYS, childName)) ? device(childName) : null;
      out.push({ key: real(full), peer: real(`${full}/peer`) || null, typeC: fs.existsSync(`${full}/connector`), user: kind === 'hotplug' || kind === 'unknown' || kind === '', unused: kind === 'not used',
        port, connected: !!dev, speed: dev?.speed || '', gen: dev?.gen || '', device: dev });
    }
  }
  return out;
}

function tree(mergeDev, total, SUPPLY) {
  const ports = rootPorts();
  const byKey = new Map(ports.map((p) => [p.key, p]));
  const seen = new Set(), sockets = [], builtin = [];
  let nA = 0;
  for (const p of ports) {
    if (seen.has(p.key) || p.unused) continue;
    seen.add(p.key);
    const mate = p.peer && byKey.get(p.peer);
    if (mate) seen.add(mate.key);
    if (!p.user && !(mate && mate.user)) { if (p.connected || mate?.connected) builtin.push(mergeDev(p, mate)); continue; }
    const typeC = p.typeC || !!mate?.typeC;
    const usb3 = typeC || !!mate;
    const kind = typeC ? 'USB-C' : usb3 ? 'USB-A 3' : 'USB-A 2';
    const dev = mergeDev(p, mate);
    sockets.push({ id: `${kind}-${typeC ? 'c' + p.port : ++nA}`, kind, label: typeC ? 'USB-C' : `USB-A ${nA}`, supplyMa: SUPPLY[kind], device: dev, usedMa: total(dev) });
  }
  sockets.sort((a, b) => (a.kind === 'USB-C' ? -1 : b.kind === 'USB-C' ? 1 : a.label.localeCompare(b.label)));
  return { ok: true, at: Date.now(), volts: 5, sockets, builtin: builtin.filter(Boolean), power: null, linux: true };
}

module.exports = { tree, rootPorts };
