#!/bin/bash
# Off-screen Linux test run inside WSL: sync, then run HYPERSPACE on a hidden Xvfb screen with throwaway data.
# Usage (from Windows, Git Bash): MSYS_NO_PATHCONV=1 wsl -d Ubuntu -u root -- bash /mnt/c/dev/<this folder>/scripts/linux-run.sh [seconds] [VAR=value ...]
#   SHOT=name        screenshot name (docs/linux-shots/<name>.png)
#   DELAY=ms         when the screenshot is taken
#   PRECONFIG=file   starting settings (config.json) for the throwaway profile
#   PROBE=file       a shell script run against the live app after PROBE_AT seconds; its output is printed
set -u
SRC=${HS_SRC:-$(cd "$(dirname "$0")/.." && pwd)}; DST=${HS_DST:-/root/hs-$(basename "$SRC")}
rsync -a --exclude node_modules --exclude .git --exclude core/bin --exclude core/obj --exclude core/dist --exclude installer --exclude release --exclude dist-linux "$SRC/" "$DST/"
cd "$DST"
# Pure Linux: no Windows programs through WSL interop, no Windows folders on PATH.
[ -w /proc/sys/fs/binfmt_misc/WSLInterop ] && echo 0 > /proc/sys/fs/binfmt_misc/WSLInterop
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
SECS=${1:-40}; shift || true
for kv in "$@"; do export "$kv"; done
T=$(mktemp -d /tmp/hsrun.XXXX)
mkdir -p "$T/ud" "$T/notes" "$SRC/docs/linux-shots"
[ -n "${PRECONFIG:-}" ] && cp "$PRECONFIG" "$T/ud/config.json"
export HS_USERDATA="$T/ud" HS_NOTES_DIR="$T/notes" HS_SNAPSHOT="$SRC/docs/linux-shots/${SHOT:-boot}.png" HS_SNAPSHOT_DELAY=${DELAY:-20000} HS_LINUX_NO_PKEXEC=1
if [ -n "${PROBE:-}" ]; then (sleep "${PROBE_AT:-20}"; bash "$PROBE") > "$T/probe.txt" 2>&1 & fi
timeout "$SECS" xvfb-run -a -s "-screen 0 1600x1000x24" ./node_modules/.bin/electron . --no-sandbox --ozone-platform=x11 --disable-gpu ${EXTRA_FLAGS:-} > "$T/log.txt" 2>&1
echo "exit=$? log=$T/log.txt"
wait 2>/dev/null
grep -v -E "dbus|Fontconfig|libva|viz_main|gpu_init|ALSA|^\[[0-9:/.]+:(ERROR|WARNING)|allow-same-origin" "$T/log.txt" | head -"${LINES_OUT:-60}"
if [ -f "$T/probe.txt" ]; then echo "--- probe ---"; cat "$T/probe.txt"; fi
