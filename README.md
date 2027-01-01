# HYPERSPACE

One project, two systems: **Windows 10/11** and **Linux** (Kubuntu, Ubuntu, Mint, Debian).

## [⬇ DOWNLOAD FOR WINDOWS](https://github.com/Subashton7/Hyperspace/releases/latest/download/HYPERSPACE-Setup.exe)

## [🐧 DOWNLOAD FOR KUBUNTU / UBUNTU](https://github.com/Subashton7/Hyperspace/releases/download/linux-v0.55.0/HYPERSPACE-Linux.deb)

### On Kubuntu (and Ubuntu, Mint, Debian)

1. **Click the Kubuntu link above.** You get one file, `HYPERSPACE-Linux.deb`.
2. **Double-click it** and press Install. Or in Konsole, in your Downloads folder: `sudo apt install ./HYPERSPACE-Linux.deb`
3. **Open HYPERSPACE** from the application menu.

Another Linux? Take [HYPERSPACE-Linux.AppImage](https://github.com/Subashton7/Hyperspace/releases/download/linux-v0.55.0/HYPERSPACE-Linux.AppImage), make it runnable (`chmod +x`) and open it.

**What is different on Linux:** fan control is off (temperatures and fan speeds are still shown where Linux gives them), and the
parts that are built on Windows itself are missing: Spout, rekordbox library reading, DEEP SCAN, and the
STORAGE and MEMORY pages. Saved keys need KDE Wallet to be on.

### On Windows

**Getting it takes three steps:**

1. **Click the DOWNLOAD link above.** You get one file, `HYPERSPACE-Setup.exe`. That's the whole app.
2. **Double-click it.** It installs itself, puts an icon on your desktop and starts up. No admin password, no wizard.
3. **Windows will panic: "Windows protected your PC".** That's normal. HYPERSPACE was made by a DJ, not a
   corporation, so it has no fancy Microsoft certificate. Click **More info → Run anyway**.

> 🚫 **Don't use the green `<> Code` button** or "Download ZIP". That's the source code (the recipe, not the cake),
> and there's no app inside it.

Link not working? Go to the [latest release](https://github.com/Subashton7/Hyperspace/releases/latest) and grab
`HYPERSPACE-Setup.exe` under **Assets**. Already installed? You never need this page again:
**Settings → General → UPDATES** does it in one click.

---

A Matrix-styled, sacred-geometry "control deck" for Windows and Linux. One app for the things you usually open five tools for:

- **Privacy switches**: seal the microphone and camera, and see which apps used them.
- **Operations**: what's running and what it costs (CPU, memory, graphics), with end / restart / suspend / eco mode.
- **Fans & temperatures**: live readouts, overheat alarm, power modes. On Acer Nitro / Predator laptops also one-click
  cooling presets, fan curves and the NitroSense key.
- **VJ**: visuals that react to whatever is playing, on screen, as a live wallpaper, or sent to Resolume / OBS /
  TouchDesigner over Spout.
- **Crate & deck**: your music library (rekordbox or plain folders), volume, now playing, speakers and screens.
- **Notes**: an encrypted notebook and journal. Everyday notes open by themselves; the journal needs your password.
  Copies can go to a backup drive. Imports OneNote exports.
- **To-do** with a "De-Big-Tech my life" quest line, **games** (blackjack, poker, spades), a **file router** that sorts
  downloads (videos are converted to HAP .mov in "File Router Final" for Resolume; needs ffmpeg), a **side dock**, **FIND** (Ctrl+F), your choice of accent colour (Settings → LOOK), and a **phone remote** over your Wi-Fi.

## Download

The DOWNLOAD link at the top is all most people need. The [Releases](https://github.com/Subashton7/Hyperspace/releases/latest)
page also has:

| File | For |
| --- | --- |
| `HYPERSPACE-Setup.exe` | Every Windows PC. Picks the right version by itself. (Same file as `HYPERSPACE-Setup-<version>.exe`) |
| `HYPERSPACE-Setup-<version>-x64.exe` | Smaller download, for Intel / AMD PCs (almost all of them) |
| `HYPERSPACE-Setup-<version>-arm64.exe` | Smaller download, for Windows on ARM (Snapdragon laptops) |
| `HYPERSPACE-<version>-<arch>-portable.zip` | No installer: unzip anywhere and run `HYPERSPACE.exe` |
| `HYPERSPACE-Linux.deb` | Kubuntu, Ubuntu, Mint, Debian (64-bit Intel / AMD) |
| `HYPERSPACE-Linux.AppImage` | Other Linux: one file, no installing |
| `latest.yml`, `latest-linux.yml`, `*.blockmap` | Read by the UPDATE button. Not for downloading |

The app isn't code-signed yet, so Windows SmartScreen says "Windows protected your PC". Click **More info → Run anyway**.

### Updating

After the first install, new versions are one click: **Settings → General → UPDATES** shows "Version X is ready" and an
**UPDATE** button. It downloads and restarts into the new version. Your notes and settings are not touched.

### Requirements

- Windows 10 22H2 or Windows 11, 64-bit (x64 or ARM64), or a 64-bit Linux based on Ubuntu 24.04 / Debian 13 or newer
- 4 GB RAM (8 GB recommended), about 1 GB free disk space
- Graphics with DirectX 11 / WebGL for the visuals (there's a no-GPU safe mode)
- Admin rights are **optional**: everything works without them except fan control, power limits, the camera hard
  switch and the one-click VPN. HYPERSPACE asks Windows only when you use one of those.

Hardware-specific extras switch on by themselves when the hardware is there: Acer fan control and the NitroSense key
on Acer Nitro / Predator laptops, graphics-card clocks and temperature on NVIDIA cards.

## Build it yourself

You need [Node.js](https://nodejs.org) 20 or newer and the [.NET 8 SDK](https://dotnet.microsoft.com/download).

```bash
npm install
npm start            # run from source
npm run core         # build the C# helper (HyperCore) for x64
npm run dist         # Windows: installers + portable zips for x64 and ARM64, into installer/
npm run dist:linux   # Linux: .deb + AppImage, into installer/ (run it on Linux; no .NET needed)
```

## How it's put together

- `src/`: the Electron main process (`main.js`), the encrypted notes vault (`notes.js`), the phone link (`remote.js`).
- `renderer/`: every page (plain HTML, CSS and JavaScript, no framework).
- `core/`: **HyperCore**, a C# helper for hardware and system access. It talks to the app over a local connection
  that needs a fresh one-time token, and it only runs with admin rights when you allow it.

### Security notes

- Notes are encrypted with AES-256-GCM. The journal key is protected by your password (scrypt) and a recovery key.
- The phone link only works on Wi-Fi networks you've marked as trusted, needs the pairing key, and can only use a
  short list of controls (media, volume, fan presets, the mic and camera switches, status). It can't run programs, read notes or touch files.
- App windows can't be steered to outside pages, and the installed app refuses debugger switches.

## License

MIT. See [LICENSE](LICENSE).
