namespace HyperCore;

/// Dev checks only: a pretend laptop in a throwaway folder that several real HyperCore programs share (regulator, core,
/// guard), so a kill, a hang or two copies at once can be tried without a real fan. scripts/test-fan-safety.js drives it.
/// Refuses to run as admin, uses the _TEST names, never asks Windows for the Acer interface.
///   sensors.txt      "cpu°C gpu°C cpuRpm gpuRpm" (rpm -1 = what the set speed would spin at)
///   ec.txt           the fan mode and speeds now: "cpuMode gpuMode cpu% gpu%" (1 automatic, 2 max, 3 fixed)
///   ec.log           every write: "ms pid role what"
///   fault-ROLE.txt   hang (the call waits until the file is gone, then is carried out LATE) | hang-speed (only setting a speed; makes hanging-ROLE) | slow MS | refuse | refuse-auto | refuse-speed | blind
static class FanSim
{
    static string _dir, _role;
    static string P(string f) => Path.Combine(_dir, f);
    static string Text(string f)
    {
        for (int i = 0; i < 20; i++)
            try { if (!File.Exists(P(f))) return ""; using var s = new StreamReader(SafeCopy.Read(P(f))); return s.ReadToEnd().Trim(); } catch { Thread.Sleep(5); }
        return "";
    }
    static string Fault => Text($"fault-{_role}.txt");

    public static void Use(string dir, string role, Action<string> log = null)
    {
        _dir = Path.GetFullPath(dir); _role = role;
        Directory.CreateDirectory(_dir);
        Regulator.UseTest(_dir);
        if (double.TryParse(Environment.GetEnvironmentVariable("HS_FAN_SPEED"), System.Globalization.CultureInfo.InvariantCulture, out var s) && s is >= 1 and <= 50) FanSafe.Speed = s;
        FanSafe.Say = m => { try { File.AppendAllText(P(role + ".log"), $"{DateTime.Now:HH:mm:ss.fff} {m}\n"); } catch { } };
        Acer.FakeAll = (method, input) => Do(method, input, log);
    }

    static ulong Do(string method, ulong input, Action<string> log)
    {
        var fault = Fault;
        if (fault.StartsWith("slow ")) Thread.Sleep(int.Parse(fault[5..]));
        while (Fault == "hang") Thread.Sleep(15);
        if (method == "SetGamingFanSpeed") while (Fault == "hang-speed") { try { File.WriteAllText(P("hanging-" + _role), ""); } catch { } Thread.Sleep(15); }
        if (method == "GetGamingSysInfo")
        {
            if (fault == "blind") return 1;
            var v = Text("sensors.txt").Split(' ', StringSplitOptions.RemoveEmptyEntries).Select(int.Parse).ToArray();
            if (v.Length < 4) return 1;
            var e = Ec();
            int Rpm(int given, int mode, int pct) => given >= 0 ? given : mode == 2 ? 7600 : mode == 3 ? FanController.ExpectedRpm(pct) : 3000;
            int? r = ((int)(input >> 8) & 0xFF) switch { 0x01 => v[0], 0x0A => v[1], 0x02 => Rpm(v[2], e[0], e[2]), 0x06 => Rpm(v[3], e[1], e[3]), _ => null };
            return r is int x ? (ulong)x << 8 : 1;
        }
        if (method == "GetGamingFanBehavior") { var e = Ec(); return (ulong)e[0] << 8 | (ulong)e[1] << 14; }
        if (method == "GetGamingMiscSetting") return 0x100;
        log?.Invoke($"{method} 0x{input:X}");
        if (method == "SetGamingFanBehavior")
        {
            int c = (int)(input >> 16) & 3, g = (int)(input >> 22) & 3;
            if (fault == "refuse" || (fault == "refuse-auto" && c == 1)) { Note("refused " + Name(c)); return 1; }
            Change(e => { e[0] = c; e[1] = g; }, Name(c));
        }
        else if (method == "SetGamingFanSpeed")
        {
            int fan = (int)input & 0xFF, pct = (int)(input >> 8) & 0xFF;
            if (fault is "refuse" or "refuse-speed") { Note("refused speed"); return 1; }
            Change(e => e[fan == Acer.CpuFan ? 2 : 3] = pct, (fan == Acer.CpuFan ? "cpu=" : "gpu=") + pct);
        }
        return 0;
    }
    static string Name(int m) => m switch { 1 => "auto", 2 => "max", 3 => "custom", _ => "mode" + m };

    static int[] Ec() { var a = Text("ec.txt").Split(' ', StringSplitOptions.RemoveEmptyEntries); return a.Length == 4 ? a.Select(int.Parse).ToArray() : new[] { 1, 1, 0, 0 }; }
    static void Locked(Action a)
    {
        using var m = new Mutex(false, Regulator.N(@"Local\HYPERSPACE_FanSim"));
        bool got = false;
        try { try { got = m.WaitOne(200); /* (a frozen program may hold it for good) */ } catch (AbandonedMutexException) { got = true; } a(); }
        finally { if (got) m.ReleaseMutex(); }
    }
    static void Line(string what) => File.AppendAllText(P("ec.log"), $"{DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()} {Environment.ProcessId} {_role} {what}\n");
    static void Note(string what) => Locked(() => Line(what));
    static void Change(Action<int[]> a, string what) => Locked(() =>
    {
        var e = Ec(); a(e);
        File.WriteAllText(P("ec.tmp"), string.Join(' ', e)); File.Move(P("ec.tmp"), P("ec.txt"), true);
        Line(what);
    });

    /// `--fan-core-test <folder>`: the real fan part of HYPERSPACE's core (FanLoop, FanController, Overheat) on the pretend laptop.
    /// HS_ROLE names it (two copies at once). A file close-ROLE = the app closed, crash-ROLE = an exception nobody caught.
    public static int CoreTest(string[] args)
    {
        int i = Array.IndexOf(args, "--fan-core-test");
        Program.CheckElevated();
        if (Program.Elevated || i + 1 >= args.Length) return 6;
        var role = Environment.GetEnvironmentVariable("HS_ROLE") ?? "core";
        Use(args[i + 1], role);
        Program.ForceElevated();
        var acer = new Acer();
        var fans = new FanController(acer) { Note = FanSafe.Say };
        var overheat = new Overheat(fans, new Power(acer, null));
        var loop = new FanLoop(acer, fans, overheat);
        AppDomain.CurrentDomain.UnhandledException += (_, e) => { FanSafe.Say("FATAL " + e.ExceptionObject.GetType().Name); loop.GiveBack(); };
        AppDomain.CurrentDomain.ProcessExit += (_, _) => loop.GiveBack();
        var c = FanController.Curves["aggressive"];
        fans.Configure("curve", c.cpu, c.gpu);
        FanSafe.Say($"start pid={Environment.ProcessId}");
        loop.Start();
        while (!File.Exists(P("close-" + role)))
        {
            if (File.Exists(P("crash-" + role))) new Thread(() => throw new InvalidOperationException("test crash")).Start();
            Thread.Sleep(30);
        }
        loop.Close();
        FanSafe.Say("exit");
        return 0;
    }

    /// `--fan-sim-freeze <pid> on|off`: stops a whole program in the middle of whatever it does. Only one of these pretend ones.
    public static int Freeze(string[] args)
    {
        int i = Array.IndexOf(args, "--fan-sim-freeze");
        Program.CheckElevated();
        if (Program.Elevated || i + 2 >= args.Length) return 6;
        using var p = System.Diagnostics.Process.GetProcessById(int.Parse(args[i + 1]));
        if (!string.Equals(p.MainModule?.FileName, Environment.ProcessPath, StringComparison.OrdinalIgnoreCase)) return 6;
        if (args[i + 2] != "on") return NtResumeProcess(p.Handle);
        Regulator.UseTest(Path.GetTempPath()); int r = 1; Locked(() => r = NtSuspendProcess(p.Handle)); // (not while it is writing in the pretend laptop: that would freeze the laptop too)
        return r;
    }
    [System.Runtime.InteropServices.DllImport("ntdll.dll")] static extern int NtSuspendProcess(IntPtr h);
    [System.Runtime.InteropServices.DllImport("ntdll.dll")] static extern int NtResumeProcess(IntPtr h);

    /// `--fan-sim-endsession`: "Windows shuts down", for the pretend programs of this lane only
    public static int EndSession()
    {
        Regulator.UseTest(Path.GetTempPath());
        Console.WriteLine(WindowsNews.TestSessionEnd("HyperspaceRegulator", "HyperspaceCoreFans", "HyperspaceFanGuard") + " told");
        return 0;
    }

    // ================= `--fan-selftest`: the rules, one by one, inside one program =================
    public static int SelfTest()
    {
        Program.CheckElevated();
        if (Program.Elevated) { Console.WriteLine("not as admin"); return 6; }
        int bad = 0, n = 0;
        void Ok(bool v, string what) { n++; if (!v) bad++; Console.WriteLine((v ? "ok    " : "FAIL  ") + what); }
        var said = new List<string>();
        FanSafe.Say = m => { lock (said) said.Add(m); };
        FanSafe.Speed = 20;
        Regulator.UseTest(Path.GetTempPath());
        Program.ForceElevated();

        // ----- a pretend laptop in memory -----
        int[] ec = { 1, 1, 0, 0 }; var log = new List<string>();
        int? cpu = 50, gpu = 45; int? rpm = null; string fault = null; int unknown = -1; var hang = new ManualResetEventSlim(true);
        Acer.FakeAll = (m, x) =>
        {
            if (fault == "hang") hang.Wait();
            if (m == "GetGamingSysInfo")
            {
                int? v = ((int)(x >> 8) & 0xFF) switch { 0x01 => cpu, 0x0A => gpu, 0x02 => rpm ?? FanController.ExpectedRpm(ec[2]), 0x06 => rpm ?? FanController.ExpectedRpm(ec[3]), _ => null };
                return v is int t ? (ulong)t << 8 : 1;
            }
            if (m == "GetGamingFanBehavior") return unknown >= 0 ? (ulong)unknown << 8 : (ulong)ec[0] << 8 | (ulong)ec[1] << 14;
            if (m == "SetGamingFanBehavior")
            {
                int c = (int)(x >> 16) & 3;
                lock (log) log.Add((fault == "refuse-auto" && c == 1 ? "refused " : "") + Name(c));
                if (fault == "refuse-auto" && c == 1) return 1;
                if (fault == "lie-auto" && c == 1) return 0;
                ec[0] = c; ec[1] = (int)(x >> 22) & 3; return 0;
            }
            if (m == "SetGamingFanSpeed") { if (fault == "refuse-speed") return 1; ec[((int)x & 0xFF) == 1 ? 2 : 3] = (int)(x >> 8) & 0xFF; lock (log) log.Add("speed"); return 0; }
            return 0x100;
        };
        void Fresh() { ec = new[] { 1, 1, 0, 0 }; lock (log) log.Clear(); lock (said) said.Clear(); cpu = 50; gpu = 45; rpm = null; fault = null; unknown = -1; hang.Set(); }
        void Ticks(FanController f, int k, double every = 1) { for (int i = 0; i < k; i++) { Thread.Sleep(FanSafe.Ms(every)); f.Tick(cpu, gpu, rpm ?? FanController.ExpectedRpm(ec[2]), rpm ?? FanController.ExpectedRpm(ec[3])); } }

        // ----- curves -----
        var worst = FanController.SafeCurve(new[] { new[] { 40, 80 }, new[] { 60, 0 }, new[] { 90, 0 } });
        bool rises = true; for (int t = 21; t <= 110; t++) rises &= FanController.Target(worst, t) >= FanController.Target(worst, t - 1);
        Ok(rises, "a curve that goes down with heat never does");
        var flat = FanController.SafeCurve(new[] { new[] { 20, 0 }, new[] { 110, 0 } });
        Ok(FanController.Target(flat, 75) >= 25 && FanController.Target(flat, 85) >= 50 && FanController.Target(flat, 94) >= 100, "a curve of only zeros still cools at 75, 85 and 94 degrees");
        Ok(FanController.SafeCurve(null).Length > 2 && FanController.SafeCurve(new[] { new[] { 50, 999 } }).Length > 2 && FanController.SafeCurve(new[] { new[] { 50, -5 }, new[] { 500, 999 } }).All(p => p[1] is >= 0 and <= 100), "no curve, half a curve, silly numbers: something sane instead");
        var mineC = FanController.Curves["aggressive"].cpu;
        Ok(Enumerable.Range(20, 90).All(t => FanController.Target(FanController.SafeCurve(mineC), t) == FanController.Target(mineC, t)), "a good curve stays exactly as it was drawn");
        Ok(new int?[] { null, 0, 5, 125, 255, 65535 }.All(t => FanSafe.Sane(t) == null) && FanSafe.Sane(60) == 60, "0 and 255 degrees are not temperatures");

        // ----- steps -----
        DateTime low = default; var at = DateTime.UtcNow;
        Ok(FanController.Step(10, 90, ref low, at) == 16 && FanController.Step(10, 90, ref low, at, 10) == 70 && FanController.Step(10, 90, ref low, at, 30) == 90, "a round that comes 10 s late goes up 10 s worth");

        // ----- to the firmware -----
        Fresh(); var a = new Acer(); ec[0] = ec[1] = 3;
        Ok(FanSafe.ToFirmware(a) && ec[0] == 1 && log.Count == 1, "back to the laptop: one command when it works");
        Ok(FanSafe.ToFirmware(a, lookFirst: true) && log.Count == 1, "already there: no command");
        Fresh(); ec[0] = ec[1] = 3; fault = "refuse-auto"; Ok(!FanSafe.ToFirmware(a) && ec[0] == 2 && log.Count(x => x.StartsWith("refused")) == 4, "refused 4 times: full speed, and it says so");
        Fresh(); ec[0] = ec[1] = 3; fault = "lie-auto"; Ok(!FanSafe.ToFirmware(a) && ec[0] == 2, "it says yes but reads back fixed: full speed too");
        Fresh(); unknown = 0; Ok(FanSafe.ToFirmware(a) && !log.Contains("max"), "a laptop that answers something unknown is not put on full speed");
        Fresh(); ec[0] = ec[1] = 3; Ok(!FanSafe.ToFirmware(a, ours: () => false) && log.Count == 0, "somebody else has them: not touched");

        // ----- driving -----
        Fresh(); var f = new FanController(a); f.Configure("curve", mineC, mineC); cpu = gpu = 80; Ticks(f, 3);
        Ok(ec[0] == 3 && f.Healthy && ec[2] > 0, "curve: fixed mode, speeds set, healthy");
        cpu = null; Ticks(f, 3); Ok(!f.Healthy || ec[0] == 1, "temperature gone: no heartbeat"); Ticks(f, 6); Ok(ec[0] == 1 && f.Healthy, "still gone: the laptop has the fans");
        cpu = 80; Ticks(f, 3); Ok(ec[0] == 3 && f.Healthy, "temperature back: the curve too");
        ec[0] = ec[1] = 1; Ticks(f, 5); Ok(ec[0] == 3 && f.Resets == 1, "something else took the fans: noticed within 5 s, taken back once");
        rpm = 0; Ticks(f, 12); Ok(ec[0] == 1 && f.GivenUpWhy != null, "a fan stands still while warm: the laptop has them");
        f.Override = true; Ticks(f, 2); Ok(ec[0] == 2, "and too hot still means full speed");
        Fresh(); f = new FanController(a); f.Configure("curve", mineC, mineC); cpu = gpu = 80; fault = "refuse-speed"; Ticks(f, 6); Ok(ec[0] == 1, "fixed mode but no speed taken: back to the laptop, not left at an unknown speed");
        Fresh(); f = new FanController(a) { MayWrite = () => false }; f.Configure("curve", mineC, mineC); Ticks(f, 4); Ok(log.Count == 0 && !f.Healthy, "not ours: not one command, no heartbeat");
        Fresh(); f = new FanController(a); f.Configure("curve", mineC, mineC); cpu = gpu = 60; Ticks(f, 2); int before = ec[2]; cpu = 87; Ticks(f, 1, 10); Ok(ec[2] >= before + 30, $"a busy laptop: one round after 10 s goes from {before}% to {ec[2]}%");
        f.Sleep(true); Ok(ec[0] == 1, "going to sleep: the laptop has them"); Ticks(f, 3); Ok(ec[0] == 1 && f.Healthy, "asleep: left alone"); f.Sleep(false); Ticks(f, 2); Ok(ec[0] == 3, "awake: taken again");
        f.Reassert(); f.Sleep(true); Ok(ec[0] == 1, "going to sleep right after 'set it all again': the laptop has them"); f.Sleep(false); Ticks(f, 2);
        Ok(f.Restore() && ec[0] == 1, "handed back"); Ticks(f, 3); Ok(ec[0] == 1, "and never grabbed again");

        // ----- a call that hangs -----
        Fresh(); Acer.CallLimit = 2; a = new Acer(); f = new FanController(a); f.Configure("curve", mineC, mineC); cpu = gpu = 80; Ticks(f, 2);
        fault = "hang"; hang.Reset(); var sw = System.Diagnostics.Stopwatch.StartNew(); bool set = a.SetFanSpeed(Acer.CpuFan, 1);
        Ok(!set && sw.ElapsedMilliseconds < 1500, $"a command that hangs is given up ({sw.ElapsedMilliseconds} ms, the limit is 100)");
        fault = null; Ok(a.Sensor(0x01) == 80, "and the next question gets an answer over a new line");
        hang.Set(); Thread.Sleep(100); Ok(ec[2] == 1, "(the old command is carried out late: 1%)");
        Ticks(f, 2); Ok(ec[2] > 50, $"noticed: the right speed is set again ({ec[2]}%)");
        Acer.CallLimit = 10;

        // ----- overheat -----
        Fresh(); f = new FanController(a); f.Configure("curve", mineC, mineC); var o = new Overheat(f, new Power(a, null));
        void Hot(int? c, int? g, int k) { for (int i = 0; i < k; i++) { Thread.Sleep(FanSafe.Ms(1)); o.Tick(c, g); f.Tick(c, g, 4000, 4000); } }
        Hot(99, 60, 1); Ok(ec[0] == 2, "99 degrees: full speed in the same round");
        Hot(null, null, 30); Ok(f.Override && ec[0] == 2, "temperatures gone while too hot: stays on full speed (used to count as cool)");
        Hot(0, 0, 30); Ok(f.Override, "0 degrees while too hot: the same");
        Hot(60, 50, 28); Ok(!f.Override, "really cool for 20 s: over");

        // ----- which file the guard starts from -----
        var gd = Directory.CreateTempSubdirectory("hs-guard-").FullName; string app = Path.Combine(gd, "app.exe"), dir = Path.Combine(gd, "safe"), reg = Path.Combine(dir, "HyperCore.exe");
        File.WriteAllText(app, "new version");
        using (var me = SafeCopy.Read(app))
        {
            Ok(FanGuard.Pick(me, dir) == null, "no admin-only copy: never started from the app's own folder");
            File.Move(app, app + ".old"); File.WriteAllText(app, "a swapped file"); // (somebody puts another one in its place)
            Ok(FanGuard.OwnCopy(me, dir) is { } own && own.StartsWith(dir) && File.ReadAllText(own) == "new version" && FanGuard.Pick(me, dir) == own, "then it gets a file of its own there: what was started, not what was put in its place");
            File.WriteAllText(reg, "old version"); Ok(FanGuard.Pick(me, dir) != reg, "an older regulator there, just as long: not that one");
            File.WriteAllText(reg, "new version"); Ok(FanGuard.Pick(me, dir) == reg, "the regulator's copy is this version: that one");
        }
        Directory.Delete(gd, true);

        // ----- the app is frozen and takes nothing -----
        var pipe = new System.IO.Pipes.AnonymousPipeServerStream(System.IO.Pipes.PipeDirection.Out);
        typeof(Program).GetField("_out", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Static)?.SetValue(null, new StreamWriter(pipe));
        new Thread(() => { for (int i = 0; i < 5000; i++) Program.Event("telemetry", new string('x', 200)); }) { IsBackground = true }.Start(); // (fills the line and stays stuck)
        Thread.Sleep(300); sw.Restart(); Hot(99, 60, 1); Ok(f.Override && sw.ElapsedMilliseconds < 1000, $"a frozen app does not stop the overheat net ({sw.ElapsedMilliseconds} ms)");

        Console.WriteLine($"{n - bad} of {n} ok");
        Console.Out.Flush();
        Environment.Exit(bad == 0 ? 0 : 1);
        return bad;
    }
}
