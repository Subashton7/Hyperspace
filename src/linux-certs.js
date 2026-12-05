// Phone-link certificates on Linux: what HyperCore.exe --make-certs does on Windows (core/PhoneCerts.cs), done with
// the openssl tool every Kubuntu has. Same files and same rules:
//   - one fenced-in authority (CA) kept across renewals: it may only vouch for *.local / localhost and private
//     addresses (plus Tailscale's 100.64.0.0/10 when made for AWAY MODE), so even a stolen copy can't fake a bank;
//   - server.pfx (passphrase "hyperspace", the same as Windows) for the secure door, 397 days;
//   - hyperspace-ca.cer (DER) that the phone installs once.
// Windows seals the authority's key with DPAPI; here it is kept in ca.key, readable only by you (mode 600).
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');

const PW = 'hyperspace';
const ossl = (args, opts = {}) => new Promise((res, rej) => execFile('openssl', args, { timeout: 60000, ...opts }, (e, out, err) => (e ? rej(new Error(String(err || e.message).trim())) : res(String(out)))));
const isIp = (s) => require('net').isIP(s) !== 0;

async function make(dir, names, ips, { newCa = false } = {}) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const caKey = path.join(dir, 'ca.key'), caCrt = path.join(dir, 'ca.crt');
  if (newCa) for (const f of [caKey, caCrt]) { try { fs.unlinkSync(f); } catch {} }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-certs-'));
  try {
    if (!fs.existsSync(caKey) || !fs.existsSync(caCrt)) {
      const fence = ['DNS:local', 'DNS:localhost', 'IP:192.168.0.0/255.255.0.0', 'IP:10.0.0.0/255.0.0.0', 'IP:172.16.0.0/255.240.0.0', 'IP:169.254.0.0/255.255.0.0', 'IP:127.0.0.0/255.0.0.0', 'IP:100.64.0.0/255.192.0.0']
        .map((x) => 'permitted;' + x).join(',');
      const cnf = path.join(tmp, 'ca.cnf');
      fs.writeFileSync(cnf, ['[req]', 'distinguished_name=dn', 'x509_extensions=v3', 'prompt=no', '[dn]', 'CN=HYPERSPACE Local CA', 'O=HYPERSPACE', '[v3]',
        'basicConstraints=critical,CA:TRUE,pathlen:0', 'keyUsage=critical,keyCertSign,cRLSign', 'subjectKeyIdentifier=hash', `nameConstraints=critical,${fence}`].join('\n'));
      await ossl(['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-days', '3650', '-keyout', caKey, '-out', caCrt, '-config', cnf]);
      fs.chmodSync(caKey, 0o600);
    }
    await ossl(['x509', '-in', caCrt, '-outform', 'DER', '-out', path.join(dir, 'hyperspace-ca.cer')]);

    const key = path.join(tmp, 'server.key'), csr = path.join(tmp, 'server.csr'), crt = path.join(tmp, 'server.crt'), ext = path.join(tmp, 'ext.cnf');
    const san = [...names.map((n) => 'DNS:' + n), ...ips.filter(isIp).map((i) => 'IP:' + i)].join(',');
    fs.writeFileSync(ext, ['basicConstraints=critical,CA:FALSE', 'keyUsage=critical,digitalSignature,keyEncipherment', 'extendedKeyUsage=serverAuth',
      'subjectKeyIdentifier=hash', 'authorityKeyIdentifier=keyid', `subjectAltName=${san}`].join('\n'));
    await ossl(['req', '-new', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', csr, '-subj', `/CN=${names[0]}/O=HYPERSPACE`]);
    const serial = crypto.randomBytes(16); serial[0] &= 0x7f;
    await ossl(['x509', '-req', '-in', csr, '-CA', caCrt, '-CAkey', caKey, '-set_serial', '0x' + serial.toString('hex'), '-days', '397', '-sha256', '-extfile', ext, '-out', crt]);
    await ossl(['pkcs12', '-export', '-inkey', key, '-in', crt, '-out', path.join(dir, 'server.pfx'), '-passout', 'pass:' + PW, '-name', names[0]]);
    const text = await ossl(['x509', '-in', caCrt, '-noout', '-text']);
    const tailnet = /100\.64\.0\.0\/255\.192\.0\.0/.test(text);
    const fp = (await ossl(['x509', '-in', caCrt, '-noout', '-fingerprint', '-sha1'])).split('=')[1]?.trim().replace(/:/g, '') || '';
    return `OK names=${names.join(',')} ips=${ips.join(',')} ca=${fp} tailnet=${tailnet ? 'yes' : 'no'}`;
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

module.exports = { make };
