#!/bin/bash
# Install the built .deb in the test box and run the INSTALLED app off-screen with a throwaway profile and the
# phone link on, then ask it (like a phone) whether the Linux core is online. Usage: bash installed-run.sh <deb>
set -u
DEB=$1
[ -w /proc/sys/fs/binfmt_misc/WSLInterop ] && echo 0 > /proc/sys/fs/binfmt_misc/WSLInterop
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin DEBIAN_FRONTEND=noninteractive
apt-get install -y -qq "$DEB" > /tmp/deb-install.log 2>&1; echo "install=$?"; tail -2 /tmp/deb-install.log
BIN=$(dpkg -L hyperspace 2>/dev/null | grep -E "/opt/.*/hyperspace$" | head -1); echo "installed at: $BIN"
ls /usr/share/applications | grep -i hyperspace
U=$(mktemp -d /tmp/hsinst.XXXX); cp /mnt/c/dev/hyperspace-wt-linux/scripts/linux-tests/phone.json "$U/config.json"
(sleep 25; bash /mnt/c/dev/hyperspace-wt-linux/scripts/linux-tests/phone-probe.sh) > "$U/probe.txt" 2>&1 &
timeout 45 xvfb-run -a -s "-screen 0 1600x1000x24" "$BIN" --no-sandbox --disable-gpu --user-data-dir="$U" > "$U/log.txt" 2>&1
echo "exit=$?"; wait
grep -v -E "dbus|Fontconfig|libva|viz_main|gpu_init|ALSA|^\[[0-9:/.]+:(ERROR|WARNING)" "$U/log.txt" | head -15
echo "--- probe ---"; cat "$U/probe.txt"
