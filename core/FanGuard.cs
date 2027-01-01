using System.Runtime.InteropServices;

namespace HyperCore;

/// `HyperCore --fan-guard`: a small admin program that looks after whoever looks after the fans.
///
/// A program that is killed can't clean up, and one that hangs doesn't know it. The background regulator covers a dead
/// HYPERSPACE; this covers the rest: the regulator itself, both at once, and anything that is alive but stuck.
///  - whoever drives the fans sends a heartbeat after every round that really worked (temperatures read, speeds taken)
///  - nobody there at all (their names in Windows' memory are gone, which needs no clock): acts after 3 s
///  - somebody there but no heartbeat for 45 s (20 s when it is hot): acts too. It never drives a curve, so a program that
///    was only slow and wakes up again finds the fans on automatic, never on somebody else's speed
/// Acting = the fans to the laptop's own control, read back, again and again until it is so; full speed when the laptop
/// refuses or gets too hot; and the regulator's task is started when it is gone. If the fan controls don't answer at all,
/// Windows' power mode goes to efficiency meanwhile: less heat is the only help left then.
///
/// Started (and started again) by the regulator and the core, runs from the admin-only folder, goes away by itself when
/// nobody drives the fans and the laptop has them. Killed together with the regulator: Windows' task starts that again
/// within a minute, and it starts this.
static class FanGuard
{
    static string MutexName => Regulator.N(@"Local\HYPERSPACE_FanGuard");
    static string BeatName => Regulator.N(@"Local\HYPERSPACE_FanGuard_Beat");
    static string StopName => Regulator.N(@"Local\HYPERSPACE_FanGuard_Stop");

    // ================= for the programs that drive the fans =================
    static void Set(string name) { try { if (EventWaitHandle.TryOpenExisting(name, out var e)) using (e) e.Set(); } catch { } }
    /// "this round worked": only from the one that has the fans
    public static void Beat() { if (!Mute) Set(BeatName); }
    /// test runs: play a helper from before the heartbeat
    public static bool Mute => Regulator.Testing && File.Exists(Path.Combine(Regulator.TestDir, "no-beat"));
    /// it looks once more and leaves (an update, or the regulator was told to stop)
    public static void Stop() => Set(StopName);
    public static bool Alive => FanOwner.Exists(MutexName);
    /// a regulator that starts, before it touches the fans: a guard of the version before makes place
    public static void Replace()
    {
        if (!Alive) return;
        Stop();
        for (int i = 0; i < 60 && Alive; i++) Thread.Sleep(FanSafe.Ms(0.1));
        _askedAt = -1000;
    }

    static double _askedAt = -1000;
    static int _asked;
    /// make sure a guard is there; cheap, call it every round
    public static void Ensure()
    {
        double now = FanSafe.Clock;
        if (now - _askedAt < 10) return;
        _askedAt = now;
        if (Alive) { _asked = 0; return; }
        if (Regulator.Testing && File.Exists(Path.Combine(Regulator.TestDir, "no-guard"))) return;
        var exe = Exe();
        if (exe == null) return;
        if (_asked++ is 0 or 30) FanSafe.Say("starting the fan guard");
        if (!Launch(exe, Regulator.Testing ? $"--fan-guard-start --fan-guard-test \"{Regulator.TestDir}\"" : $"--fan-guard-start --app \"{Environment.ProcessPath}\"")) FanSafe.Say("the fan guard did not start");
    }

    /// The step in between: starts the guard and is gone at once. So the guard has no living parent, and "End process tree" on
    /// the program that drives the fans (Task Manager) does not take it along.
    public static int StartOne(string[] args)
    {
        int t = Array.IndexOf(args, "--fan-guard-test"), a = Array.IndexOf(args, "--app");
        Program.CheckElevated();
        if (t >= 0 ? Program.Elevated || t + 1 >= args.Length : !Program.Elevated) return 5;
        string rest = t >= 0 ? $" --fan-guard-test \"{args[t + 1]}\"" : a >= 0 && a + 1 < args.Length ? $" --app \"{args[a + 1]}\"" : "";
        return Launch(Environment.ProcessPath!, "--fan-guard" + rest, t >= 0 ? args[t + 1] : null) ? 0 : 1;
    }

    /// Only from the admin-only folder, and only this very version (by fingerprint). From the app's own folder it would keep the
    /// file busy while an installer wants to replace it, and anything running as you could swap that file. When the regulator's
    /// copy there is missing (switched off, never set up) or older (an update that could not replace it), the guard gets a file
    /// of its own. Reading and copying 170 MB is not for the fan loop: on a thread, and the core sets no fixed speed meanwhile.
    static string Exe()
    {
        var self = Environment.ProcessPath;
        if (Regulator.Testing || string.Equals(Path.GetDirectoryName(self), TaskSetup.SafeDir, StringComparison.OrdinalIgnoreCase)) return self;
        if (_exe != null && File.Exists(_exe)) return _exe;
        if (FanSafe.Clock < _nextTry || Interlocked.Exchange(ref _copying, 1) == 1) return null;
        if (!_tried) { _tried = true; _busySince = FanSafe.Clock; }
        new Thread(() =>
        {
            try
            {
                Remember();
                lock (_self)
                {
                    _exe = Pick(_self, TaskSetup.SafeDir);
                    if (_exe == null) { _exe = OwnCopy(_self, TaskSetup.SafeDir); FanSafe.Say("the fan guard got a file of its own"); }
                    else if (!_exe.EndsWith(OwnName)) try { File.Delete(Path.Combine(TaskSetup.SafeDir, OwnName)); } catch { } // (not needed any more)
                }
                _askedAt = -1000;
            }
            catch (Exception e) { _nextTry = FanSafe.Clock + 300; FanSafe.Say("a file for the fan guard: " + e.Message); }
            finally { _busySince = -1000; Interlocked.Exchange(ref _copying, 0); }
        }) { IsBackground = true, Name = "guard-file" }.Start();
        return null;
    }
    static int _copying;
    static volatile string _exe;
    static bool _tried;
    static double _nextTry = -1000, _busySince = -1000;
    /// the very first guard is on its way: nobody would look after a fixed speed yet (at most 30 s, then without)
    public static bool Preparing => FanSafe.Clock - _busySince < 30;

    /// This program's own file, opened when it starts: what gets copied is what was started, also when somebody puts another
    /// file in its place later.
    static FileStream _self;
    public static void Remember() { _self ??= SafeCopy.Read(Environment.ProcessPath!); }

    const string OwnName = "HyperCore-guard.exe";
    static byte[] Print(Stream s) { s.Position = 0; return System.Security.Cryptography.SHA256.HashData(s); }
    /// the file in that folder that is this version, or null
    internal static string Pick(FileStream self, string dir)
    {
        byte[] me = null;
        foreach (var n in new[] { "HyperCore.exe", OwnName })
            try
            {
                using var f = SafeCopy.Read(Path.Combine(dir, n));
                if (f.Length == self.Length && Print(f).AsSpan().SequenceEqual(me ??= Print(self))) return f.Name;
            }
            catch (IOException) { }
        return null;
    }
    internal static string OwnCopy(FileStream self, string dir)
    {
        Directory.CreateDirectory(dir);
        string f = Path.Combine(dir, OwnName), part = f + ".part";
        using (var to = new FileStream(part, FileMode.Create, FileAccess.Write, FileShare.None)) { self.Position = 0; self.CopyTo(to, 1 << 20); }
        File.Move(part, f, true); // (only a whole file gets the name)
        return f;
    }

    /// Going, and HYPERSPACE itself is not there any more (uninstalled): take the guard's own file along.
    static void CleanUp(string[] args)
    {
        try
        {
            int i = Array.IndexOf(args, "--app");
            var self = Environment.ProcessPath!;
            if (Regulator.Testing || i < 0 || i + 1 >= args.Length || File.Exists(args[i + 1]) || !string.Equals(self, Path.Combine(TaskSetup.SafeDir, OwnName), StringComparison.OrdinalIgnoreCase)) return;
            W("HYPERSPACE is gone: removing my own file");
            var psi = new System.Diagnostics.ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "cmd.exe")) { UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = Environment.SystemDirectory };
            // (the folder only when nothing else is left in it)
            foreach (var x in new[] { "/d", "/c", $"ping -n 5 127.0.0.1 >nul & del /q \"{self}\" \"{TaskSetup.SafeDir}\\fan-guard.log*\" & rmdir \"{TaskSetup.SafeDir}\"" }) psi.ArgumentList.Add(x);
            System.Diagnostics.Process.Start(psi);
        }
        catch { }
    }

    // ================= the guard =================
    static readonly object WLock = new();
    static void W(string s)
    {
        lock (WLock)
            try
            {
                var f = Path.Combine(Regulator.TestDir ?? TaskSetup.SafeDir, "fan-guard.log");
                var fi = new FileInfo(f);
                if (fi.Exists && fi.Length > 100 * 1024) File.Move(f, f + ".1", true);
                File.AppendAllText(f, $"{DateTime.Now:yyyy-MM-dd HH:mm:ss.fff} {s}\n");
            }
            catch { }
    }

    static volatile Acer _acer;
    static EventWaitHandle _beat;
    static bool _heard;            // a heartbeat came
    static volatile bool _ending, _woke;
    static bool Heard() { if (_beat.WaitOne(0)) _heard = true; return _heard; }

    public static int Run(string[] args)
    {
        int i = Array.IndexOf(args, "--fan-guard-test");
        Program.CheckElevated();
        if (i >= 0)
        {
            if (Program.Elevated || i + 1 >= args.Length) return 6; // pretend fans only, never as admin
            FanSim.Use(args[i + 1], "guard");
            Program.ForceElevated();
        }
        else if (!Program.Elevated) return 5;
        FanSafe.Say = W;

        Mutex mutex; bool first;
        try { mutex = Regulator.SyncMutex(MutexName, out first); } catch (UnauthorizedAccessException) { return 3; }
        using var _m = mutex;
        if (!first) return 3;
        using var beat = Regulator.AdminEvent(BeatName, EventResetMode.AutoReset, out bool b1);
        using var stop = Regulator.AdminEvent(StopName, EventResetMode.ManualReset, out bool b2);
        if (!b1 || !b2) { W("the guard's signals already existed (made by another program?): not starting"); return 7; }
        _beat = beat;
        FanSafe.GoFirst(true);
        W($"start pid={Environment.ProcessId}");
        // the first question to Windows can take minutes on a busy laptop: not in the way of the watching
        new Thread(() => { Acer a; do { a = new Acer(); if (!a.Ok) { W("fan controls: " + a.Error); Thread.Sleep(FanSafe.Ms(20)); } } while (!a.Ok); _acer = a; W("fan controls reached"); }) { IsBackground = true, Name = "acer-first" }.Start();
        // last of all programs at a shutdown: the others give the fans back themselves, this makes sure of it
        WindowsNews.OnSessionEnd("HyperspaceFanGuard", () =>
        {
            _ending = true;
            for (int k = 0; k < 15 && (FanOwner.CoreHas || Regulator.Alive); k++) Thread.Sleep(100);
            W("session ending: fans with the laptop: " + (_acer != null && FanSafe.ToFirmware(_acer, W, 3, true)));
        }, last: true);
        WindowsNews.OnSleep(on => _woke = true); // (time asleep is not time without a heartbeat)

        int silent = 0, nobody = 0, round = 0, hot = 0, cool = 0, failed = 0, warm = 0, roast = 0;
        bool coreSpoke = false, acting = false, looked = false, max = false, left = false, safe = false, saver = false;
        string mode0 = null; double startedTask = -1000, since = 0;
        while (true)
        {
            bool leave = stop.WaitOne(FanSafe.Ms(1));
            if (_ending) { Thread.Sleep(200); continue; }
            if (_woke) { _woke = false; silent = nobody = 0; }
            bool core = FanOwner.CoreHas, reg = Regulator.Alive, spoke = Heard();
            _heard = false;
            if (!core) coreSpoke = false; else if (spoke) coreSpoke = true;
            silent = spoke ? 0 : silent + 1;
            // a regulator that stands by, is switched off or can't reach the fans says so, and drives nothing. Given 10 s to come forward.
            nobody = core || (reg && !Regulator.HasYielded) ? 0 : nobody + 1;
            int patience = reg ? 10 : 3;

            // hot: less patience. (Only looked at when it has been quiet for a while: every question costs a busy laptop.)
            if (silent < 12) warm = 0;
            else if (!acting && silent % 4 == 0) { var (c, g) = Temps(); warm = c >= 90 || g >= 85 ? warm + 1 : 0; }

            // A helper or regulator from before the heartbeat (0.65 and older, still there for a while after an update) has the
            // fans: no way to tell whether it is stuck. Left alone, unless it gets really hot.
            bool unknown = core ? !coreSpoke && !FanOwner.CoreTalks : reg && !Regulator.Talks;
            if (!unknown || silent < 20) roast = 0;
            string why = nobody >= patience ? "nobody has the fans"
                : !unknown && (silent >= 45 || (warm >= 2 && silent >= 20)) ? (core ? "HYPERSPACE's core" : "the regulator") + $" has the fans but gave no sign of life for {silent} rounds" : null;
            if (unknown && silent >= 20 && silent % 5 == 0)
            {
                var (c, g) = Temps();
                roast = c >= 97 || g >= 92 ? roast + 1 : 0;
                if (roast >= 3 && _acer != null) { roast = 0; W($"too hot (cpu {c}°C gpu {g}°C) and no sign of life: full speed {_acer.SetFanBehavior(Acer.FanMax, Acer.FanMax)}"); }
            }

            if (why == null && !leave)
            {
                if (acting) W(spoke ? "somebody looks after the fans again" : "somebody has the fans again");
                if (acting && saver) { LessHeat(false, ref mode0); saver = false; }
                acting = looked = max = left = safe = false; round = hot = cool = failed = 0;
                continue;
            }
            if (!acting) { acting = true; since = FanSafe.Clock; round = 0; W(why ?? "told to leave: a last look"); }
            if (!leave && round++ % 5 != 0 && failed == 0) continue; // every 5 s; every round while it doesn't work
            // Told to leave by a regulator that is going (gone within a moment: then this is about fans that nobody has) or by a
            // new one that starts, or while the core drives: those take over from whatever is set, full speed included.
            if (leave) for (int k = 0; k < 30 && Regulator.Alive && !FanOwner.CoreHas; k++) Thread.Sleep(FanSafe.Ms(0.1));
            if (leave && (FanOwner.CoreHas || Regulator.Alive)) { W("leaving, somebody has the fans" + (max ? " (they are on full speed)" : "")); return 0; }
            if (_acer == null)
            {
                if (leave) return 0;
                if (++failed == 15 && !saver) { LessHeat(true, ref mode0); saver = true; } // can't reach them at all
                if (nobody >= patience && !reg && FanSafe.Clock - startedTask > 60) { startedTask = FanSafe.Clock; Regulator.StartTask(); }
                continue;
            }

            // asked right before each write: nobody came to life in between
            bool wasNobody = leave || nobody >= patience;
            bool Ours() => !Heard() && !(wasNobody && (FanOwner.CoreHas || (Regulator.Alive && !Regulator.HasYielded)));
            if (leave)
            {
                var (c, g) = Temps();
                bool warmNow = c >= 85 || g >= 80, back = !max && !warmNow && FanSafe.ToFirmware(_acer, W, 4, true, Ours);
                if (back) { W("leaving, the laptop's own control has the fans (read back)"); return 0; }
                stop.Reset(); W("told to leave, but " + (max || warmNow ? $"it is hot (cpu {c}°C gpu {g}°C)" : "the laptop does not have the fans") + ": staying");
            }

            var (ct, gt) = Temps();
            // at the first look warm is enough: whoever drove them had them on a high speed, and automatic would be slower
            if (ct >= 95 || gt >= 90) hot++; else if (!looked && (ct >= 85 || gt >= 80)) hot = 2; else if (ct != null && gt != null) hot = 0;
            bool isCool = ct < 80 && gt < 75;
            cool = isCool ? cool + 1 : 0;
            if (!max && !safe && !left)
            {
                var b = _acer.GetFanBehavior();
                if (b is { } x && (x.cpu is Acer.FanCustom or Acer.FanMax || x.gpu is Acer.FanCustom or Acer.FanMax)) { left = true; W($"the fans were left on a fixed mode {b} (cpu {ct}°C gpu {gt}°C)"); }
                // full speed was somebody's answer to the heat: it stays until it is cool
                if (!looked && b == (Acer.FanMax, Acer.FanMax) && !isCool) { max = true; W("full speed stays until it is cool"); }
                looked |= b != null;
            }
            if (!max && hot >= 2 && Ours()) { max = _acer.SetFanBehavior(Acer.FanMax, Acer.FanMax); W($"too hot (cpu {ct}°C gpu {gt}°C): full speed {(max ? "" : "REFUSED")}"); cool = 0; }
            else if (max && cool >= 6) { max = false; hot = 0; W($"cooled down (cpu {ct}°C gpu {gt}°C)"); }
            if (!max)
            {
                bool now = FanSafe.ToFirmware(_acer, W, 2, true, Ours);
                if (now && !safe) W("the laptop's own control has the fans (read back)");
                safe = now;
                failed = now || !Ours() ? 0 : failed + 1;
            }
            else failed = 0;
            if (failed >= 3 && !saver) { LessHeat(true, ref mode0); saver = true; }
            else if (failed == 0 && saver) { LessHeat(false, ref mode0); saver = false; }
            if (wasNobody && left && !reg && FanSafe.Clock - startedTask > 60) { startedTask = FanSafe.Clock; W("starting the background regulator"); Regulator.StartTask(); }
            // nobody drives them, the laptop has them and it isn't hot: no work left (much later when somebody had been killed).
            // The same for a regulator that is there but switched off or stuck: it starts a guard itself when it drives again,
            // and a guard that stays would undo what NitroSense or another fan program sets.
            if (!core && safe && !max && FanSafe.Clock - since > (left || !wasNobody ? 180 : 15)) { W("nothing left to guard"); CleanUp(args); return 0; }
        }
    }

    static (int?, int?) Temps() { var a = _acer; return a == null ? (null, null) : (FanSafe.Sane(a.Sensor(0x01)), FanSafe.Sane(a.Sensor(0x0A))); }

    /// Windows' own power mode, not Acer's: works when the fan controls don't
    static void LessHeat(bool on, ref string was)
    {
        if (Regulator.Testing) { W(on ? "(test) power mode to efficiency" : "(test) power mode back"); return; }
        try
        {
            if (on) { was = Power.Overlay(); W("the fan controls don't work: Windows' power mode to efficiency, for less heat " + Power.SetOverlay("efficiency")); }
            else if (was is "balanced" or "performance") { W("power mode back to " + was + " " + Power.SetOverlay(was)); was = null; }
        }
        catch (Exception e) { W("power mode: " + e.Message); }
    }

    // ---------- started so that it outlives its starter: out of the task's job where Windows allows it, no window, nothing inherited ----------
    static bool Launch(string exe, string args, string testDir = null)
    {
        foreach (uint flags in new uint[] { 0x08000000 | 0x01000000 /* no window, out of the job */, 0x08000000 })
        {
            var si = new STARTUPINFO { cb = Marshal.SizeOf<STARTUPINFO>() };
            var cmd = new System.Text.StringBuilder($"\"{exe}\" {args}");
            if (!CreateProcess(exe, cmd, IntPtr.Zero, IntPtr.Zero, false, flags, IntPtr.Zero, Path.GetDirectoryName(exe), ref si, out var pi)) continue;
            CloseHandle(pi.hThread); CloseHandle(pi.hProcess);
            testDir ??= Regulator.Testing ? Regulator.TestDir : null;
            if (testDir != null) try { File.AppendAllText(Path.Combine(testDir, "guards.txt"), pi.pid + "\n"); } catch { } // (the test ends what it started)
            return true;
        }
        return false;
    }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct STARTUPINFO { public int cb; public string r1, desktop, title; public int x, y, xs, ys, xc, yc, fill, flags; public short show, r2; public IntPtr r3, i, o, e; }
    [StructLayout(LayoutKind.Sequential)] struct PROCESS_INFORMATION { public IntPtr hProcess, hThread; public int pid, tid; }
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool CreateProcess(string app, System.Text.StringBuilder cmd, IntPtr pa, IntPtr ta, bool inherit, uint flags, IntPtr env, string dir, ref STARTUPINFO si, out PROCESS_INFORMATION pi);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
}
