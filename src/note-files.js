// Files attached to NOTES pages: which ones may be handed to the system with OPEN.
'use strict';
const fs = require('fs');
// types that run something when opened: programs, scripts, shortcuts, installers, macro Office files, disk images, remote desktop
const RUNNABLE = new RegExp('\\.(' + [
  'exe|com|scr|pif|bat|cmd|ps1|ps2|psm1|psd1|ps1xml|psc1|vb|vbs|vbe|js|jse|ws|wsf|wsh|wsc|sct|hta|py|pyw|pyz|rb|pl|jar|jnlp',
  'msi|msp|mst|msc|msu|appx|appxbundle|msix|msixbundle|appinstaller|appref-ms|application|xbap|gadget|cpl|dll|ocx|sys|drv',
  'lnk|url|website|scf|shb|shs|reg|inf|library-ms|search-ms|searchconnector-ms|settingcontent-ms|diagcab|diagcfg|diagpkg|theme|themepack|deskthemepack|chm|hlp',
  'docm|dotm|xlsm|xltm|xlam|xlsb|xla|xll|xlm|xlw|iqy|oqy|dqy|rqy|slk|pptm|potm|ppam|ppsm|sldm|ppa|wll|ade|adp|mdb|mde|accdb|accde|accda|mda|onepkg|pub',
  'iso|img|vhd|vhdx|udf|rdp|rdg|wsb',
  'desktop|sh|bash|run|bin|appimage|deb|rpm|flatpakref|flatpak|snap', // Linux
].join('|') + ')$', 'i');
// Judged by the name without trailing dots and spaces, and without a ":stream" part
const isRunnableName = (n) => RUNNABLE.test(String(n || '').split(':')[0].replace(/[.\s]+$/, ''));
// Windows' "came from somewhere else" mark, so Office and friends open the copy carefully (drives without NTFS can't hold it)
function markFromOutside(file) {
  if (process.platform !== 'win32') return;
  try { fs.writeFileSync(file + ':Zone.Identifier', '[ZoneTransfer]\r\nZoneId=3\r\n'); } catch {}
}
module.exports = { isRunnableName, markFromOutside };
