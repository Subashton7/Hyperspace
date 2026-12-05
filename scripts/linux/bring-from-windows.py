#!/usr/bin/env python3
"""Bring HYPERSPACE's data from the Windows side of the laptop to Kubuntu.

Run it ON KUBUNTU, with HYPERSPACE closed, after the Windows drive is mounted (Dolphin > click the Windows drive once).
    python3 bring-from-windows.py /media/$USER/Windows            # dry run: only shows what it would do
    python3 bring-from-windows.py /media/$USER/Windows --apply    # does it (keeps a backup of anything it replaces)

What moves:   settings (config.json, folder names changed to their Kubuntu twins), to-do, lists, budget, chats,
              CLAUDE projects, music analysis, phone files list, USB history, the page's own saved settings,
              and the NOTES folder (still encrypted: the journal asks for your master password once on Kubuntu).
What doesn't: anything Windows locked to itself (the laptop copy of the notes key, the Claude Console key,
              the phone certificate authority): type the password / key once on Kubuntu, re-scan the phone QR once.
              Caches and logs are skipped. Nothing on the Windows side is changed or deleted.
Written 2026-12-02 on Windows, NOT YET RUN ON KUBUNTU.
"""
import json, os, re, shutil, sys, time
from pathlib import Path

SKIP_NAMES = {"Cache", "Code Cache", "GPUCache", "DawnGraphiteCache", "DawnWebGPUCache", "GPUPersistentCache", "GrShaderCache",
              "ShaderCache", "blob_storage", "VideoDecodeStats", "Network", "Session", "Shared Dictionary", "SharedStorage",
              "SharedStorage-wal", "DIPS", "DIPS-wal", "lockfile", "core-conn.json", "heartbeat.json", "main-errors.log",
              "declarative_performance_observer.db", "declarative_performance_observer.db-journal", "shared_proto_db",
              # locked to Windows (DPAPI / Windows safeStorage): unreadable on Linux, re-entered once instead
              "notes-key.bin", "notes-key.dpapi", "claude-api-key.bin", "phone-tls", "ts-cert", "sysfacts.json", "Preferences"}
SKIP_RE = re.compile(r"\.bak|\.log$|^crashpad|^Crashpad", re.I)


def home_twin(win_path, user, win_root):
    """C:\\Users\\<user>\\X -> ~/X ; C:\\dev\\X -> ~/dev/X ; other drives are left (listed for you to fix)."""
    m = re.match(r"^([A-Za-z]):[\\/](.*)$", win_path)
    if not m:
        return None
    drive, rest = m.group(1).upper(), [p for p in re.split(r"[\\/]+", m.group(2)) if p]
    if drive != "C":
        return None
    if rest[:2] and rest[0].lower() == "users" and len(rest) >= 2:
        return str(Path.home().joinpath(*rest[2:]))
    if rest and rest[0].lower() == "dev":
        return str(Path.home().joinpath("dev", *rest[1:]))
    return None


def rewrite(obj, user, win_root, changed, unknown, where="config"):
    if isinstance(obj, dict):
        return {k: rewrite(v, user, win_root, changed, unknown, f"{where}.{k}") for k, v in obj.items()}
    if isinstance(obj, list):
        return [rewrite(v, user, win_root, changed, unknown, f"{where}[{i}]") for i, v in enumerate(obj)]
    if isinstance(obj, str) and re.match(r"^[A-Za-z]:[\\/]", obj):
        twin = home_twin(obj, user, win_root)
        if twin:
            changed.append((where, obj, twin))
            return twin
        unknown.append((where, obj))
    return obj


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    apply = "--apply" in sys.argv
    if not args:
        print(__doc__); sys.exit(2)
    win_root = Path(args[0])
    users = [p for p in (win_root / "Users").glob("*") if (p / "AppData" / "Roaming" / "HYPERSPACE").is_dir()]
    if not users:
        sys.exit(f"No HYPERSPACE data found under {win_root}/Users/*/AppData/Roaming/HYPERSPACE. Is the Windows drive mounted?")
    src_user = users[0]
    src = src_user / "AppData" / "Roaming" / "HYPERSPACE"
    dst = Path(os.environ.get("XDG_CONFIG_HOME", Path.home() / ".config")) / "HYPERSPACE"
    print(f"{'DOING IT' if apply else 'DRY RUN (add --apply to do it)'}\n  from {src}\n  to   {dst}\n")
    if apply and os.system("pgrep -x hyperspace >/dev/null") == 0:
        sys.exit("HYPERSPACE is running. Close it first (tray > QUIT), then run this again.")

    stamp = time.strftime("%Y%m%d-%H%M%S")
    if apply and dst.exists():
        backup = dst.with_name(f"HYPERSPACE.before-windows-{stamp}")
        shutil.copytree(dst, backup)
        print(f"  backup of the Kubuntu copy: {backup}")
    moved, skipped = [], []
    for item in sorted(src.iterdir()):
        if item.name in SKIP_NAMES or SKIP_RE.search(item.name):
            skipped.append(item.name); continue
        target = dst / item.name
        moved.append(item.name)
        if not apply:
            continue
        dst.mkdir(parents=True, exist_ok=True)
        if item.is_dir():
            shutil.copytree(item, target, dirs_exist_ok=True)
        elif item.name != "config.json":
            shutil.copy2(item, target)

    # settings: Windows folder names -> Kubuntu twins
    changed, unknown = [], []
    cfg = json.loads((src / "config.json").read_text(encoding="utf-8-sig"))
    cfg = rewrite(cfg, src_user.name, win_root, changed, unknown)
    notes_dir = (cfg.get("notes") or {}).get("dir") or str(Path.home() / "Documents" / "HYPERSPACE Notes")
    if apply:
        (dst / "config.json").write_text(json.dumps(cfg), encoding="utf-8")

    # the NOTES folder (encrypted files: they open with your master password)
    win_notes = src_user / "Documents" / "HYPERSPACE Notes"
    if win_notes.is_dir():
        print(f"  NOTES folder: {win_notes} -> {notes_dir}")
        if apply:
            Path(notes_dir).mkdir(parents=True, exist_ok=True)
            shutil.copytree(win_notes, notes_dir, dirs_exist_ok=True)

    print(f"\n  copied ({len(moved)}): " + ", ".join(moved))
    print(f"\n  left on Windows ({len(skipped)}): " + ", ".join(skipped))
    print(f"\n  folder names changed in settings ({len(changed)}):")
    for w, a, b in changed[:40]:
        print(f"    {w}: {a} -> {b}")
    if unknown:
        print(f"\n  folder names on other drives, CHECK THESE in Settings ({len(unknown)}):")
        for w, a in unknown[:40]:
            print(f"    {w}: {a}")
    print("\n  Next: open HYPERSPACE. NOTES asks for your master password once; re-enter the Claude Console key in"
          "\n  Settings > CLAUDE API; PHONE LINK makes a new certificate: scan the QR once on the phone.")


if __name__ == "__main__":
    main()
