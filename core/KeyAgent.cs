using System.Collections.Generic;
using System.Diagnostics;
using System.Management;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;

namespace HyperCore;

/// `HyperCore --keyagent`: a small, NON-elevated background process started at logon. Acer's NitroSense
/// service answers the NitroSense key (above the numpad) by raising an AcerGenericEvent and opening the
/// NitroSense app. The agent watches for that window; when it appears right after the key (or at all, until
/// the key has been seen to raise an event), it closes NitroSense and opens / focuses HYPERSPACE instead.
/// Opening NitroSense yourself (Start menu, search, taskbar, or `HyperCore --open-nitrosense`) is always left alone.
static class KeyAgent
{
    const string MutexName = @"Local\HYPERSPACE_KeyAgent", StopName = @"Local\HYPERSPACE_KeyAgent_Stop";
    static string _app, _appArgs, _mode = "key", _statusFile, _logFile;
    // --allow-start used to switch on "opened by you -> leave it open"; that is now always on, so the flag is ignored
    static long _lastAcerEvent, _lastTrigger;
    // double tap: a NEW NitroSense process (one we hadn't seen at the first press) 120 ms - 8 s after it = second press
    static HashSet<int> _pressPids = new();
    static bool _instantSent;
    static HashSet<int> NitroPids() { var h = new HashSet<int>(); try { foreach (var p in Process.GetProcessesByName("NitroSense")) { h.Add(p.Id); p.Dispose(); } } catch { } return h; }
    static int _acerEvents, _triggers;
    static string _lastDetail;
    static readonly int Self = Environment.ProcessId;

    public static int Stop()
    {
        try { using var e = EventWaitHandle.OpenExisting(StopName); e.Set(); return 0; } catch { return 1; }
    }

    public static int Run(string[] args)
    {
        string Arg(string k) { int i = Array.IndexOf(args, k); return i >= 0 && i + 1 < args.Length ? args[i + 1] : null; }
        _app = Arg("--app");
        _appArgs = Arg("--app-args");
        _mode = Arg("--mode") ?? "key";
        var dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "HYPERSPACE");
        Directory.CreateDirectory(dir);
        _statusFile = Path.Combine(dir, "keyagent.json");
        _logFile = Path.Combine(dir, "keyagent.log");

        // Started from a Claude Code session (its marker is in our environment): every HYPERSPACE we launched would carry
        // it too and quit at once by design, so the key would do nothing (2026-11-19, twice). Refuse to run, but don't
        // leave the key dead: ask Task Scheduler to start the "HYPERSPACE Key" task, which runs a clean copy of us
        // (Task Scheduler gives it its own, Claude-free environment).
        if (!string.IsNullOrEmpty(Environment.GetEnvironmentVariable("CLAUDECODE")))
        {
            W("refused: started from a Claude session (the HYPERSPACE it opens would quit); asking the 'HYPERSPACE Key' task for a clean one");
            W(RunKeyTask());
            return 4;
        }

        using var mutex = new Mutex(true, MutexName, out bool first);
        if (!first) return 3; // already running
        using var stop = new EventWaitHandle(false, EventResetMode.AutoReset, StopName);
        W($"start mode={_mode} app={_app}");

        ManagementEventWatcher watcher = null;
        try
        {
            watcher = new ManagementEventWatcher(new ManagementScope(@"root\WMI"), new WqlEventQuery("SELECT * FROM AcerGenericEvent"));
            watcher.EventArrived += (_, e) =>
            {
                _lastAcerEvent = Environment.TickCount64;
                _acerEvents++;
                try { _lastDetail = e.NewEvent["EventDetail"] is byte[] b ? Convert.ToHexString(b, 0, Math.Min(b.Length, 16)) : null; } catch { }
                W($"acer event {_lastDetail}");
                Status();
            };
            watcher.Start();
        }
        catch (Exception ex) { W("wmi: " + ex.Message); }

        var ui = new Thread(HookLoop) { IsBackground = true, Name = "winevents" };
        ui.SetApartmentState(ApartmentState.STA);
        ui.Start();
        new Thread(PollLoop) { IsBackground = true, Name = "nitropoll" }.Start();
        Status();
        stop.WaitOne();
        W("stop");
        try { watcher?.Stop(); } catch { }
        try { File.Delete(_statusFile); } catch { }
        return 0;
    }

    // starts the per-user scheduled task that runs a clean helper; returns a line for the log either way
    static string RunKeyTask()
    {
        try
        {
            using var p = Process.Start(new ProcessStartInfo("schtasks.exe", "/Run /TN \"HYPERSPACE Key\"")
            {
                UseShellExecute = false, CreateNoWindow = true, WindowStyle = ProcessWindowStyle.Hidden,
                RedirectStandardOutput = true, RedirectStandardError = true,
            });
            var output = (p.StandardOutput.ReadToEnd() + " " + p.StandardError.ReadToEnd()).Replace("\r", "").Replace("\n", " ").Trim();
            if (!p.WaitForExit(10000)) return "self-heal: schtasks did not answer in 10 s";
            return p.ExitCode == 0 ? "self-heal: started the 'HYPERSPACE Key' task" : $"self-heal failed (schtasks exit {p.ExitCode}): {output}";
        }
        catch (Exception e) { return "self-heal failed: " + e.Message; }
    }

    // ---------------- "open NitroSense on purpose" ----------------
    // HYPERSPACE (or a shortcut) runs `HyperCore --open-nitrosense`: it leaves a pass note with the time, then opens
    // NitroSense. The running helper sees a fresh note and leaves that NitroSense open.
    const string NitroAumidFallback = "AcerIncorporated.NitroSenseV31_48frkmn4z8aw4!App"; // from Get-StartApps on this laptop
    const int PassWindowMs = 20000;
    static string PassFile => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "HYPERSPACE", "nitro-pass.txt");

    public static int OpenNitroSense()
    {
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(PassFile));
            File.WriteAllText(PassFile, DateTime.UtcNow.ToString("o"));
            // explorer hands the AppsFolder link to the Store-app launcher, exactly like clicking it in the Start menu
            Process.Start(new ProcessStartInfo("explorer.exe", @"shell:AppsFolder\" + FindNitroAumid()) { UseShellExecute = false });
            return 0;
        }
        catch { return 1; }
    }

    // A NitroSense update can rename the package (it is "V31" now), so look it up; the known name is the fallback
    static string FindNitroAumid()
    {
        try
        {
            foreach (var pkg in new Windows.Management.Deployment.PackageManager().FindPackagesForUser(""))
            {
                var fam = pkg.Id.FamilyName;
                if (fam.StartsWith("AcerIncorporated.NitroSense", StringComparison.OrdinalIgnoreCase)) return fam + "!App";
            }
        }
        catch { }
        return NitroAumidFallback;
    }

    // how old the pass note is in ms, or -1 when there is none (a clock slightly behind counts as "just now")
    static long PassAgeMs()
    {
        try
        {
            if (!File.Exists(PassFile)) return -1;
            if (!DateTime.TryParse(File.ReadAllText(PassFile).Trim(), null, System.Globalization.DateTimeStyles.RoundtripKind, out var t))
                t = File.GetLastWriteTimeUtc(PassFile);
            var age = (long)(DateTime.UtcNow - t.ToUniversalTime()).TotalMilliseconds;
            return age < -5000 ? -1 : Math.Max(0, age);
        }
        catch { return -1; }
    }

    static void Status()
    {
        try
        {
            File.WriteAllText(_statusFile, JsonSerializer.Serialize(new
            {
                pid = Self, mode = _mode, started = Process.GetCurrentProcess().StartTime.ToUniversalTime(),
                acerEvents = _acerEvents, lastDetail = _lastDetail, triggers = _triggers,
            }));
        }
        catch { }
    }

    static void W(string s)
    {
        try
        {
            var fi = new FileInfo(_logFile);
            if (fi.Exists && fi.Length > 256 * 1024) fi.Delete();
            File.AppendAllText(_logFile, $"{DateTime.Now:yyyy-MM-dd HH:mm:ss} {s}\n");
        }
        catch { }
    }

    // ---------------- window events ----------------
    const uint EVENT_SYSTEM_FOREGROUND = 0x0003, EVENT_OBJECT_SHOW = 0x8002, WINEVENT_OUTOFCONTEXT = 0;
    delegate void WinEventProc(IntPtr hook, uint ev, IntPtr hwnd, int idObject, int idChild, uint thread, uint time);
    [DllImport("user32.dll")] static extern IntPtr SetWinEventHook(uint min, uint max, IntPtr mod, WinEventProc proc, uint pid, uint tid, uint flags);
    [DllImport("user32.dll")] static extern int GetMessage(out MSG msg, IntPtr hwnd, uint min, uint max);
    [DllImport("user32.dll")] static extern bool TranslateMessage(ref MSG msg);
    [DllImport("user32.dll")] static extern IntPtr DispatchMessage(ref MSG msg);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr hwnd, uint msg, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr hwnd, uint flags);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, System.Text.StringBuilder s, int n);
    delegate bool EnumProc(IntPtr hwnd, IntPtr l);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc proc, IntPtr l);
    [StructLayout(LayoutKind.Sequential)] struct MSG { public IntPtr hwnd; public uint message; public IntPtr w, l; public uint time; public int x, y; }
    static WinEventProc _proc; // kept alive: the hook calls back into it

    static void HookLoop()
    {
        _proc = OnWinEvent;
        SetWinEventHook(EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND, IntPtr.Zero, _proc, 0, 0, WINEVENT_OUTOFCONTEXT);
        SetWinEventHook(EVENT_OBJECT_SHOW, EVENT_OBJECT_SHOW, IntPtr.Zero, _proc, 0, 0, WINEVENT_OUTOFCONTEXT);
        while (GetMessage(out var m, IntPtr.Zero, 0, 0) > 0) { TranslateMessage(ref m); DispatchMessage(ref m); }
    }

    // Opening NitroSense yourself means the Start menu, Windows search or the taskbar was in front a moment before
    // it appeared. The NitroSense key opens it while you're still in whatever you were using, the desktop and File
    // Explorer included (those are explorer.exe too, so explorer only counts when it's the taskbar).
    // (This laptop's key never raises Acer's key event, so that alone can't tell the two apart.)
    static readonly string[] Shell = { "StartMenuExperienceHost", "SearchHost", "SearchApp", "SearchUI", "ShellExperienceHost", "ShellHost" };
    static readonly string[] Taskbar = { "Shell_TrayWnd", "Shell_SecondaryTrayWnd" };
    static long _lastShell, _swallowUntil;

    static bool IsShell(IntPtr hwnd)
    {
        var name = ProcName(hwnd);
        if (name == null) return false;
        if (Shell.Any((x) => x.Equals(name, StringComparison.OrdinalIgnoreCase))) return true;
        if (!name.Equals("explorer", StringComparison.OrdinalIgnoreCase)) return false;
        var sb = new System.Text.StringBuilder(64);
        GetClassName(GetAncestor(hwnd, 2 /* GA_ROOT */), sb, 64);
        return Taskbar.Contains(sb.ToString());
    }

    static void OnWinEvent(IntPtr hook, uint ev, IntPtr hwnd, int idObject, int idChild, uint thread, uint time)
    {
        if (hwnd == IntPtr.Zero || idObject != 0 || idChild != 0) return;
        if (ev == EVENT_SYSTEM_FOREGROUND && IsShell(hwnd)) _lastShell = Environment.TickCount64;
        if (GetAncestor(hwnd, 2 /* GA_ROOT */) != hwnd || !IsWindowVisible(hwnd)) return;
        if (!IsNitroSense(hwnd) && !IsNitroFrame(hwnd)) return;
        Decide();
    }

    // The NitroSense key makes Acer's Quick Access service start the NitroSense Store app. Watching its windows alone is
    // too slow (a Store app shows a splash from another process first), so a poller also catches the PROCESS the moment it
    // exists and ends it before it can draw anything.
    static bool _leave; // NitroSense was opened on purpose (Start menu etc.): leave it alone until it has closed
    static void PollLoop()
    {
        while (true)
        {
            Thread.Sleep(60);
            try
            {
                var ps = Process.GetProcessesByName("NitroSense");
                bool any = ps.Length > 0;
                foreach (var p in ps) p.Dispose();
                if (!any) { _leave = false; continue; }
                if (!_leave) Decide();
            }
            catch { }
        }
    }

    static readonly object _decide = new();
    static void Decide()
    {
        lock (_decide)
        {
            var now = Environment.TickCount64;
            // an on-purpose open (fresh pass note, written after the last key press) wins even inside the swallow window
            var passAge = PassAgeMs();
            if (passAge >= 0 && passAge < PassWindowMs && passAge < now - _lastTrigger)
            {
                _leave = true; _swallowUntil = 0;
                W("nitrosense opened with --open-nitrosense: left open");
                try { File.Delete(PassFile); } catch { }
                return;
            }
            // NitroSense shows a logo window first and its main window a moment later: after a key press, every
            // NitroSense window in the next few seconds goes too (without opening HYPERSPACE twice)
            if (now < _swallowUntil)
            {
                var since = now - _lastTrigger;
                // any time in the swallow window (it covers the whole ~7 s intro): a quick double tap, or a tap during the intro
                if (!_instantSent && since > 120)
                {
                    var pids = NitroPids(); pids.ExceptWith(_pressPids);
                    if (pids.Count > 0)
                    {
                        _instantSent = true;
                        W("second press -> HYPERSPACE instant (no intro)");
                        ThreadPool.QueueUserWorkItem(_ => OpenHyperspace(true));
                    }
                }
                _pressPids.UnionWith(NitroPids());
                KillNitro(); return;
            }
            bool keyJustPressed = now - _lastAcerEvent < 4000;
            if (Classify(now, _lastShell, _lastAcerEvent, _acerEvents, -1 /* pass note handled above */, _mode) == Verdict.Leave)
            {
                _leave = true;
                W(_lastShell > 0 && now - _lastShell < ShellWindowMs
                    ? "nitrosense opened from the Start menu / search / taskbar: left open"
                    : "nitrosense started without the key's event: left open");
                return;
            }
            if (now - _lastTrigger < 1500) { KillNitro(); return; }
            _lastTrigger = now;
            _pressPids = NitroPids(); _instantSent = false;
            _triggers++;
            W($"nitrosense start (key {(keyJustPressed ? "event" : "no event")}) -> HYPERSPACE");
            _swallowUntil = now + 8000;
            KillNitro();
            ThreadPool.QueueUserWorkItem(_ => OpenHyperspace());
            Status();
        }
    }

    public enum Verdict { Redirect, Leave }
    const int KeyWindowMs = 4000, ShellWindowMs = 8000;

    // The whole "key, or opened on purpose?" decision with no side effects, so --keyagent-selftest can check it.
    // Times are Environment.TickCount64 ms (0 = never); passAgeMs is the pass note's age in ms (-1 = none).
    public static Verdict Classify(long now, long lastShell, long lastAcerEvent, int acerEvents, long passAgeMs, string mode)
    {
        if (passAgeMs >= 0 && passAgeMs < PassWindowMs) return Verdict.Leave;                  // HyperCore --open-nitrosense
        if (mode == "always") return Verdict.Redirect;                                          // every other start goes to HYPERSPACE
        if (lastAcerEvent > 0 && now - lastAcerEvent < KeyWindowMs) return Verdict.Redirect;    // Acer reported the key
        if (lastShell > 0 && now - lastShell < ShellWindowMs) return Verdict.Leave;             // Start menu / search / taskbar
        // this laptop's key never raises Acer's event: until it has been seen, any other start counts as the key
        return acerEvents == 0 ? Verdict.Redirect : Verdict.Leave;
    }

    public static int SelfTest()
    {
        const long T = 1_000_000; // "now", well after boot
        var cases = new (string name, long shell, long acer, int events, long pass, string mode, Verdict want)[]
        {
            ("key press while in a normal app",         0,        0,         0, -1,    "key",    Verdict.Redirect),
            ("Start menu in front 2 s before",          T - 2000, 0,         0, -1,    "key",    Verdict.Leave),
            ("taskbar in front 2 s before",             T - 2000, 0,         0, -1,    "key",    Verdict.Leave),
            ("shell 9 s before (too old)",              T - 9000, 0,         0, -1,    "key",    Verdict.Redirect),
            ("pass note 5 s old",                       0,        0,         0, 5000,  "key",    Verdict.Leave),
            ("pass note 60 s old, no shell",            0,        0,         0, 60000, "key",    Verdict.Redirect),
            ("mode always + Start menu",                T - 2000, 0,         0, -1,    "always", Verdict.Redirect),
            ("mode always + pass note 5 s old",         0,        0,         0, 5000,  "always", Verdict.Leave),
            ("Acer key event 1 s before + Start menu",  T - 2000, T - 1000,  3, -1,    "key",    Verdict.Redirect),
            ("key seen before, start without event",    0,        T - 60000, 3, -1,    "key",    Verdict.Leave),
        };
        int fails = 0;
        foreach (var c in cases)
        {
            var got = Classify(T, c.shell, c.acer, c.events, c.pass, c.mode);
            bool ok = got == c.want;
            if (!ok) fails++;
            Console.WriteLine($"{(ok ? "PASS" : "FAIL")}  {c.name}: {got}{(ok ? "" : $" (wanted {c.want})")}");
        }
        Console.WriteLine(fails == 0 ? $"all {cases.Length} passed" : $"{fails} of {cases.Length} failed");
        return fails == 0 ? 0 : 1;
    }

    // ends NitroSense outright (closing only the logo window lets the main window open anyway)
    static void KillNitro()
    {
        try { foreach (var p in Process.GetProcessesByName("NitroSense")) { try { p.Kill(); } catch { } p.Dispose(); } } catch { }
        // the Store-app frame window (owned by ApplicationFrameHost) is asked to close too, so no empty frame is left behind
        try { EnumWindows((h, _) => { if (IsWindowVisible(h) && IsNitroFrame(h)) PostMessage(h, 0x0010 /* WM_CLOSE */, IntPtr.Zero, IntPtr.Zero); return true; }, IntPtr.Zero); } catch { }
    }

    static bool IsNitroFrame(IntPtr hwnd)
    {
        try
        {
            if (!"ApplicationFrameHost".Equals(ProcName(hwnd), StringComparison.OrdinalIgnoreCase)) return false;
            var sb = new StringBuilder(64); UserApi.GetWindowText(hwnd, sb, 64);
            return sb.ToString().IndexOf("NitroSense", StringComparison.OrdinalIgnoreCase) >= 0;
        }
        catch { return false; }
    }

    static string ProcName(IntPtr hwnd)
    {
        try { UserApi.GetWindowThreadProcessId(hwnd, out int pid); using var p = Process.GetProcessById(pid); return p.ProcessName; }
        catch { return null; }
    }

    static bool IsNitroSense(IntPtr hwnd)
    {
        try
        {
            UserApi.GetWindowThreadProcessId(hwnd, out int pid);
            if (pid == Self) return false;
            using var p = Process.GetProcessById(pid);
            return p.ProcessName.Equals("NitroSense", StringComparison.OrdinalIgnoreCase);
        }
        catch { return false; }
    }

    static void OpenHyperspace(bool instant = false)
    {
        Thread.Sleep(150);
        // a synthetic Alt tap gives this background agent the right to hand over the foreground, and it passes
        // that on to HYPERSPACE: the window comes up over whatever you were looking at
        UserApi.Key(0x12);
        UserApi.AllowSetForegroundWindow(-1 /* ASFW_ANY */);
        var win = FindHyperspace();
        if (win != IntPtr.Zero)
        {
            if (UserApi.IsIconic(win)) UserApi.ShowWindow(win, 9 /* SW_RESTORE */);
            UserApi.SetForegroundWindow(win);
        }
        if (string.IsNullOrEmpty(_app)) { W("no app path"); return; }
        // launching again reaches the running app as a "second instance": it raises itself and replays the intro
        try { Process.Start(new ProcessStartInfo(_app, ((_appArgs ?? "") + (instant ? " --instant" : "")).Trim()) { UseShellExecute = true, WorkingDirectory = Path.GetDirectoryName(_app) }); }
        catch (Exception e) { W("launch: " + e.Message); }
    }

    static IntPtr FindHyperspace()
    {
        IntPtr found = IntPtr.Zero;
        EnumWindows((h, _) =>
        {
            if (!IsWindowVisible(h) && !UserApi.IsIconic(h)) return true;
            var sb = new StringBuilder(64);
            UserApi.GetWindowText(h, sb, 64);
            if (sb.ToString() != "HYPERSPACE") return true;
            UserApi.GetWindowThreadProcessId(h, out int pid);
            try
            {
                using var p = Process.GetProcessById(pid);
                if (p.ProcessName is "HYPERSPACE" or "electron") { found = h; return false; }
            }
            catch { }
            return true;
        }, IntPtr.Zero);
        return found;
    }
}
