using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace HyperCore;

/// `HyperCore --regulator`: the background fan + power regulator. A scheduled task ("HYPERSPACE Regulator",
/// run with highest privileges, started at logon and re-checked every 5 minutes) runs it from
/// Program Files\HYPERSPACE Core, where only admins can write.
///
/// What it does while HYPERSPACE is closed:
///  - drives the fans with the saved curve / mode from HYPERSPACE's config.json (fans.mode auto = firmware decides)
///  - switches the Acer profile + Windows power mode by load (quiet when idle, balanced normally,
///    performance under heavy load or a full-screen game), or re-applies the saved preset, or leaves power alone
///  - thermal safety net: too hot for a few seconds = fans on MAX, whatever the settings say
///
/// Hand-over: an elevated HYPERSPACE core holds the "core has the fans" mutex. While it exists this regulator
/// changes nothing; it puts the power mode back how it found it and waits. When it stops, crashes cleanly, the
/// session ends or it is told to quit, it hands the fans back to the laptop's own firmware control.
///
/// Safety + footprint: one reading every 2 s (5 s while standing by), no network, no NVIDIA calls (they would wake
/// the graphics card), and status + a small log go to the admin-only Program Files folder (an elevated program
/// writing into your user folders could be tricked into overwriting other files through a link).
static class Regulator
{
    public const string TaskName = "HYPERSPACE Regulator";
    // test runs use their own names, so a dev check can never block or signal the real regulator
    static string N(string s) => _test != null ? s + "_TEST" : s;
    static string MutexName => N(@"Local\HYPERSPACE_Regulator");
    static string StopName => N(@"Local\HYPERSPACE_Regulator_Stop");
    static string UninstallName => N(@"Local\HYPERSPACE_Regulator_Uninstall");
    static string YieldedName => N(@"Local\HYPERSPACE_Regulator_Yielded");
    static string ClaimName => N(@"Local\HYPERSPACE_CoreFans");
    // straight hand-over when HYPERSPACE closes: the core wakes the regulator (TakeNow), the regulator answers once it
    // drives the fans (Took). Only admins may set them, so another program can't fake "the regulator has the fans".
    static string TakeNowName => N(@"Local\HYPERSPACE_Regulator_TakeNow");
    static string TookName => N(@"Local\HYPERSPACE_Regulator_Took");

    // `--regulator-test <folder>` (dev check, refuses to run elevated): fake sensors from <folder>\sensors.txt
    // ("cpuTemp gpuTemp cpuRpm gpuRpm"), hardware + power writes only logged, config/status/log in that folder.
    static string _test;
    static string Dir => _test ?? TaskSetup.SafeDir;
    static string StatusFile => Path.Combine(Dir, "regulator.json");
    static string LogFile => Path.Combine(Dir, "regulator.log");
    static string EventsFile => Path.Combine(Dir, "regulator-events.json"); // the timeline HYPERSPACE shows (newest 300)
    static string ConfigFile => _test != null ? Path.Combine(_test, "config.json") : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "HYPERSPACE", "config.json");

    // ================= used by the normal (app-connected) core =================
    static Mutex _claim;

    /// The elevated HYPERSPACE core (or the fan calibration) takes the fans: the regulator stands by.
    /// Waits up to 6 s for a running regulator to confirm it has let go, so the two never write at once.
    public static void ClaimFans()
    {
        try { _claim ??= new Mutex(true, ClaimName, out _); } catch { return; }
        try
        {
            if (EventWaitHandle.TryOpenExisting(YieldedName, out var ev)) using (ev) ev.WaitOne(6000);
        }
        catch { }
    }

    /// HYPERSPACE is closing and its core has already stopped driving the fans (still on their last setting). Give them
    /// straight to the background regulator, like NitroSense leaving its setting in place, instead of a stop at the
    /// laptop's own control first and a second change when the regulator takes them back seconds later.
    /// True only when a running regulator confirms it drives them now. False (none running, an older copy without the
    /// hand-over, switched off, can't reach the fan controls): the caller hands them to the firmware as before.
    public static bool HandOver(int ms = 3000)
    {
        EventWaitHandle take = null, took = null;
        try
        {
            if (!EventWaitHandle.TryOpenExisting(TakeNowName, out take) || !EventWaitHandle.TryOpenExisting(TookName, out took)) return false;
            ReleaseClaim();
            take.Set();
            return took.WaitOne(ms);
        }
        catch { return false; }
        finally { ReleaseClaim(); take?.Dispose(); took?.Dispose(); }
    }

    /// let go of the "core has the fans" name (closing the only handle removes it; works from any thread)
    static void ReleaseClaim() { try { _claim?.Dispose(); } catch { } _claim = null; }

    /// `--regulator-handover-test <folder>` (dev check, not elevated): plays HYPERSPACE's core against a
    /// `--regulator-test` regulator using the _TEST names: takes the fans, waits, closes with the hand-over.
    /// Exit 0 = the regulator confirmed, 1 = no answer (the core would hand the fans to the firmware).
    public static int HandOverTest(string[] args)
    {
        Program.CheckElevated();
        if (Program.Elevated) return 6;
        int i = Array.IndexOf(args, "--regulator-handover-test");
        _test = Path.GetFullPath(i >= 0 && i + 1 < args.Length ? args[i + 1] : Path.GetTempPath());
        int hold = int.TryParse(Environment.GetEnvironmentVariable("HS_HANDOVER_HOLD_MS"), out var h) ? h : 4000;
        ClaimFans();
        Console.WriteLine("claimed");
        Thread.Sleep(hold);
        var sw = Stopwatch.StartNew();
        bool ok = HandOver();
        Console.WriteLine((ok ? "handed over" : "no answer") + $" in {sw.ElapsedMilliseconds} ms");
        return ok ? 0 : 1;
    }

    // ================= command line =================
    public static int Stop(bool uninstall, bool test = false)
    {
        if (test) _test = Path.GetTempPath(); // only so the _TEST names are used
        try { using var e = EventWaitHandle.OpenExisting(uninstall ? UninstallName : StopName); e.Set(); }
        catch { return 1; }
        // wait (max 8 s) until it has handed the fans back and exited
        for (int i = 0; i < 40; i++)
        {
            try { if (!Mutex.TryOpenExisting(MutexName, out var m)) return 0; m.Dispose(); }
            catch { } // can't look at it (not admin): count it as still running
            Thread.Sleep(200);
        }
        return 2;
    }

    /// `--regulator-install --app X` / `--regulator-remove` through one UAC prompt (when there is no elevated core yet)
    public static int Cli(string[] args)
    {
        string Arg(string k) { var i = Array.IndexOf(args, k); return i >= 0 && i + 1 < args.Length ? args[i + 1] : null; }
        Program.CheckElevated();
        try
        {
            if (args.Contains("--regulator-remove")) Remove(); else Install(Arg("--app"));
            return 0;
        }
        catch (Exception e) { Log.W("regulator setup: " + e.Message); return 1; }
    }

    // ================= scheduled task =================
    public static object Install(string app)
    {
        if (!Program.Elevated) throw new Exception("needs admin");
        app = Path.GetFullPath(app ?? "");
        if (!app.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) || !File.Exists(app)) throw new Exception("HYPERSPACE.exe not found");
        var user = Environment.UserDomainName + "\\" + Environment.UserName;
        // on a standard account the admin prompt runs us as the admin account: that isn't whose fans settings these are
        if (!File.Exists(ConfigFile)) throw new Exception("this Windows account has no HYPERSPACE settings (an admin prompt from a standard account?)");
        // no quote characters of any kind (PowerShell also treats the curly ones as quotes) in what goes into the script
        if (TaskSetup.HasQuote(app) || TaskSetup.HasQuote(user)) throw new Exception("the app path or user name has a quote character in it");
        Stop(false); // a running copy locks the exe we may be about to refresh
        var exe = TaskSetup.CopyToSafeDir();
        string Q(string s) => "'" + s + "'";
        var script =
            $"$a = New-ScheduledTaskAction -Execute {Q(exe)} -Argument {Q($"--regulator --app \"{app}\"")}; " +
            $"$t1 = New-ScheduledTaskTrigger -AtLogOn -User {Q(user)}; " +
            // every 5 minutes: brings it back after a crash or a kill (already running = nothing happens)
            "$t2 = New-ScheduledTaskTrigger -Once -At (Get-Date).Date -RepetitionInterval (New-TimeSpan -Minutes 5); " +
            $"$p = New-ScheduledTaskPrincipal -UserId {Q(user)} -LogonType Interactive -RunLevel Highest; " +
            "$s = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit 0 -MultipleInstances IgnoreNew -StartWhenAvailable -Priority 7 -Hidden; " +
            $"Register-ScheduledTask -TaskName '{TaskName}' -Description 'HYPERSPACE background fan and power regulator: keeps your fan curve, power modes and the overheat safety net working while HYPERSPACE is closed.' -Action $a -Trigger $t1,$t2 -Principal $p -Settings $s -Force | Out-Null; " +
            $"Start-ScheduledTask -TaskName '{TaskName}'; " +
            // the copy we just stopped can still count as running for a moment, and the task ignores a second start
            // then: try again so the fans are never left without the regulator until the 5-minute re-check
            $"Start-Sleep -Seconds 3; if ((Get-ScheduledTask -TaskName '{TaskName}').State -ne 'Running') {{ Start-ScheduledTask -TaskName '{TaskName}' }}";
        TaskSetup.Ps(script);
        return new { ok = true, exe };
    }

    public static object Remove()
    {
        if (!Program.Elevated) throw new Exception("needs admin");
        Stop(false);
        TaskSetup.Ps($"Unregister-ScheduledTask -TaskName '{TaskName}' -Confirm:$false -ErrorAction SilentlyContinue");
        try { File.Delete(StatusFile); } catch { }
        return true;
    }

    /// what the app needs to decide whether to (re)register: does the task exist and is its exe this build?
    public static object Check()
    {
        var exe = Path.Combine(Dir, "HyperCore.exe");
        bool task = false;
        try
        {
            var psi = new ProcessStartInfo("schtasks.exe") { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true };
            foreach (var x in new[] { "/query", "/tn", TaskName }) psi.ArgumentList.Add(x);
            using var p = Process.Start(psi)!;
            p.StandardOutput.ReadToEnd();
            p.WaitForExit(10000);
            task = p.ExitCode == 0;
        }
        catch { }
        string have = null;
        try { if (File.Exists(exe)) { using var f = File.OpenRead(exe); have = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(f)); } } catch { }
        return new { task, current = have != null && have == TaskSetup.SelfHash() };
    }

    // ================= the agent =================
    static readonly object WLock = new();
    static Acer _acer;
    static FanController _fans;
    static string _app;
    static volatile bool _quit;
    static string _state = "starting", _level, _note;
    static int? _cpuT, _gpuT;
    static bool _hot;
    static DateTime _started = DateTime.UtcNow;
    // the Acer profile + Windows power mode we found, put back when we stand by or stop
    static string _baseProfile, _baseOverlay;
    static bool _powerTouched;
    static volatile bool _driving; // we are driving the fans right now: only then is there anything to hand back

    /// HYPERSPACE uninstalled: its whole install folder is gone (not just the exe, which a program could rename)
    static bool AppGone()
    {
        if (string.IsNullOrEmpty(_app)) return false;
        var dir = Path.GetDirectoryName(_app);
        return !string.IsNullOrEmpty(dir) && !Directory.Exists(dir);
    }

    public static int Run(string[] args)
    {
        string Arg(string k) { int i = Array.IndexOf(args, k); return i >= 0 && i + 1 < args.Length ? args[i + 1] : null; }
        _app = Arg("--app");
        _test = Arg("--regulator-test");
        Program.CheckElevated();
        if (_test != null)
        {
            if (Program.Elevated) return 6; // the fake hardware is for plain dev runs only
            _test = Path.GetFullPath(_test);
            Acer.Fake = (id) =>
            {
                try
                {
                    var v = File.ReadAllText(Path.Combine(_test, "sensors.txt")).Split(' ', StringSplitOptions.RemoveEmptyEntries).Select(int.Parse).ToArray();
                    return id switch { 0x01 => v[0], 0x0A => v[1], 0x02 => v[2], 0x06 => v[3], _ => null };
                }
                catch { return null; }
            };
            Acer.FakeLog = (x) => W("(test) acer " + x);
        }
        Mutex mutex;
        bool first;
        try { mutex = SyncMutex(MutexName, out first); } // you may look at it (so the uninstaller can wait), not take it
        catch (UnauthorizedAccessException) { return 3; } // exists and isn't ours to take: another copy is running
        using var _m = mutex;
        if (!first) return 3; // already running
        try { Directory.CreateDirectory(Dir); } catch { }
        if (_test != null) Program.ForceElevated(); // FanController only drives fans when elevated; here they're fake
        if (!Program.Elevated) { W("not running as admin: the fans can't be driven, nothing to do"); return 5; }

        using var stop = OpenableEvent(StopName, EventResetMode.ManualReset, out bool s1);
        using var uninstall = OpenableEvent(UninstallName, EventResetMode.ManualReset, out bool s2);
        // someone made these before us (they could be pre-set to "stop" or "uninstall"): don't trust them, don't start
        if (!s1 || !s2) { W("stop/uninstall signals already existed (made by another program?): not starting"); return 7; }
        using var takeNow = AdminEvent(TakeNowName, EventResetMode.AutoReset, out bool s3);
        using var took = AdminEvent(TookName, EventResetMode.ManualReset, out bool s4);
        if (!s3 || !s4) { W("hand-over signals already existed (made by another program?): not starting"); return 7; }
        using var yielded = new EventWaitHandle(false, EventResetMode.ManualReset, YieldedName);
        AppDomain.CurrentDomain.UnhandledException += (_, e) => { W("FATAL " + e.ExceptionObject); HandBack(); };
        AppDomain.CurrentDomain.ProcessExit += (_, _) => HandBack();
        new Thread(SessionWatch) { IsBackground = true, Name = "session" }.Start();

        // switched off: the 5-minute re-check trigger still starts us, so leave quietly without touching anything
        var cfg = Cfg.Load(ConfigFile);
        if (!cfg.Enabled)
        {
            yielded.Set();
            // HYPERSPACE uninstalled while this was off: remember when we first noticed, clean up 10 minutes later
            // (an update removes the exe for a moment too, so not on the first sight)
            var gone = Path.Combine(Dir, "app-gone.txt");
            try
            {
                if (!AppGone()) File.Delete(gone);
                else if (!File.Exists(gone)) File.WriteAllText(gone, "");
                else if ((DateTime.UtcNow - File.GetCreationTimeUtc(gone)).TotalMinutes > 10) { W("HYPERSPACE is gone: removing myself"); File.Delete(gone); SelfRemove(); }
            }
            catch { }
            return 0;
        }

        _acer = new Acer();
        _fans = new FanController(_acer) { Note = (m) => { W(m); Ev("fan", "something else changed the fans (Acer service / firmware): put your setting back"); } };
        W($"start pid={Environment.ProcessId} acer={_acer.Ok} ({_acer.Error}) app={_app}");
        if (!_acer.Ok) { _state = "no-acer"; _note = _acer.Error; Status(true); }
        LoadEvents();
        Ev("start", _acer.Ok ? "regulator started" : "started, but can't reach the Acer fan controls");

        DateTime cfgStamp = Cfg.Stamp(ConfigFile), lastTick = DateTime.UtcNow, lastReassert = DateTime.UtcNow, lastStatus = default, appMissingSince = default;
        bool yielding = false, presetApplied = false, tookOver = false;
        var load = new Load();
        int tick = 0;
        bool uninstalling = false;
        string endWhy = "stopped";

        while (!_quit)
        {
            int wait = 2000;
            try
            {
                // ----- config changed? -----
                var st = Cfg.Stamp(ConfigFile);
                if (st != cfgStamp)
                {
                    var old = cfg.ToString();
                    cfgStamp = st; cfg = Cfg.Load(ConfigFile, cfg); // a half-written file keeps the last good settings
                    if (cfg.ToString() != old) // HYPERSPACE saves config.json for all kinds of things: only react to ours
                    {
                        W($"config: {cfg}");
                        presetApplied = false;
                        if (!yielding && _state == "regulating") { RestorePower(); _level = null; _fans.Configure(cfg.FanMode, cfg.Cpu, cfg.Gpu); }
                    }
                }
                if (!cfg.Enabled) { W("switched off in HYPERSPACE: handing back to the laptop"); endWhy = "switched off: the laptop runs the fans"; break; }

                // ----- HYPERSPACE uninstalled (its whole folder gone for 10 minutes, longer than any update takes)? -----
                if (AppGone())
                {
                    if (appMissingSince == default) appMissingSince = DateTime.UtcNow;
                    else if ((DateTime.UtcNow - appMissingSince).TotalMinutes > 10) { W("HYPERSPACE is gone: removing myself"); uninstalling = true; endWhy = "HYPERSPACE uninstalled: removed itself"; break; }
                }
                else appMissingSince = default;

                if (!_acer.Ok) { yielded.Set(); wait = 30000; goto rest; }

                // ----- HYPERSPACE's own core has the fans: stand by -----
                bool claimed = Mutex.TryOpenExisting(ClaimName, out var cm);
                cm?.Dispose();
                if (claimed)
                {
                    if (!yielding)
                    {
                        yielding = true;
                        // fans back to the firmware first: if whoever holds that name isn't really HYPERSPACE, the
                        // laptop's own control (with its own heat protection) runs them, never our last fixed speed
                        if (_driving) _acer.SetFanBehavior(Acer.FanAuto, Acer.FanAuto);
                        _driving = false;
                        RestorePower();
                        _fans.Applied = null; // we'll set everything again when we come back
                        took.Reset(); // the next close waits for a fresh "I have them"
                        _state = "standby"; _level = null;
                        W("HYPERSPACE has the fans: standing by");
                        Ev("standby", "HYPERSPACE opened: standing by");
                        Status(true);
                    }
                    yielded.Set();
                    wait = 5000;
                    goto rest;
                }
                if (yielding)
                {
                    yielding = false; presetApplied = false; load = new Load(); tookOver = true;
                    W("HYPERSPACE closed: regulating again");
                    Ev("take", "HYPERSPACE closed: regulating");
                }
                yielded.Reset();
                _driving = true;
                if (_state != "regulating")
                {
                    _state = "regulating"; _fans.Configure(cfg.FanMode, cfg.Cpu, cfg.Gpu); CaptureBase();
                    // carry on from the power mode the laptop is in now: no profile switch (which also jolts the fans)
                    // unless the load really asks for a different one
                    _level = _baseProfile is "quiet" or "balanced" or "performance" ? _baseProfile : null;
                    _levelSince = DateTime.UtcNow;
                    Status(true);
                }

                // ----- slept or stalled? the firmware may have reset the fan mode: set it again -----
                var now = DateTime.UtcNow;
                if ((now - lastTick).TotalSeconds > 15 || (now - lastReassert).TotalMinutes >= 5) { _fans.Applied = null; lastReassert = now; }
                lastTick = now;

                // ----- read + regulate -----
                _cpuT = Sane(_acer.Sensor(0x01));
                _gpuT = Sane(_acer.Sensor(0x0A));
                SafetyNet(cfg);
                // night quiet hours: the curve is capped (the warm minimums and the overheat net still win)
                bool night = cfg.IsQuiet(DateTime.Now);
                if (night != _night) { _night = night; Ev("quiet", night ? $"night quiet hours: fans capped at {cfg.QuietMax}%" : "night quiet hours over"); Status(true); }
                _fans.Cap = night ? cfg.QuietMax : null;
                int? cRpm = _acer.Sensor(0x02), gRpm = _acer.Sensor(0x06);
                if (tookOver) _fans.Seed(_cpuT, _gpuT, cRpm, gRpm); // start from the speed the fans spin at now: ramp, never jump
                _fans.Tick(_cpuT, _gpuT, cRpm, gRpm);
                if (tookOver && _fans.Applied != null) { tookOver = false; took.Set(); } // HYPERSPACE's core may stop waiting
                StallCheck(cRpm, gRpm);
                FanEvent(now);

                load.Sample(_gpuT);
                if (cfg.Power == "auto") AutoPower(load, cfg, night);
                else if (cfg.Power == "preset" && !presetApplied) { ApplyPreset(cfg.Preset); presetApplied = true; }

                // ----- weekly fan health check: idle, cool, on AC, not at night, not gaming, you away for 2+ minutes -----
                bool asked = _test != null && File.Exists(Path.Combine(_test, "health-now")); // dev checks only
                if (tick % 150 == 75 || asked)
                {
                    if (asked) try { File.Delete(Path.Combine(_test, "health-now")); } catch { }
                    bool calm = !_hot && load.OnAc && !load.Game && load.Count >= 60 && load.Avg(30) < 12 && _cpuT < 60 && _gpuT < 55
                                && !night && (DateTime.UtcNow - _started).TotalMinutes >= 10 && IdleSeconds() >= 120;
                    if (cfg.HealthWeekly && (asked || (calm && FanHealth.Due(Dir))))
                    {
                        var r = FanHealth.Run(_acer, Dir, () =>
                            _quit || stop.WaitOne(0) || uninstall.WaitOne(0) ? "the regulator is stopping"
                            : Mutex.TryOpenExisting(ClaimName, out var hm) && Dispose(hm) ? "HYPERSPACE took the fans" : null, W, false);
                        _fans.Applied = null; // the check handed the fans to the firmware: put our settings back
                        Ev("health", (string)r["text"]);
                        if ((string)r["status"] == "warn") _note = "fan health: " + (string)r["text"];
                        else if ((string)r["status"] is "ok" or "baseline" && _note?.StartsWith("fan health") == true) _note = null;
                        Status(true);
                        wait = 200; // if HYPERSPACE took the fans meanwhile, stand by straight away
                    }
                }

                if (++tick % 30 == 0) { Status(false); lastStatus = now; }
            }
            catch (Exception e) { W("tick: " + e.Message); wait = 5000; }
        rest:
            // heartbeat at least once a minute in every state, so HYPERSPACE can tell it's alive
            if ((DateTime.UtcNow - lastStatus).TotalSeconds > 60) { Status(false); lastStatus = DateTime.UtcNow; }
            // TakeNow: HYPERSPACE is closing right now, look again at once instead of after the standby pause
            if (WaitHandle.WaitAny(new WaitHandle[] { stop, uninstall, takeNow }, wait) is 0 or 1)
            {
                uninstalling = uninstall.WaitOne(0);
                W(uninstalling ? "uninstall: handing back and removing the task" : "stop requested");
                endWhy = uninstalling ? "HYPERSPACE uninstalled: removed itself" : "stopped (asked to)";
                break;
            }
        }

        bool wasEnding = _ending;
        HandBack();
        if (!wasEnding) Ev("stop", endWhy);
        yielded.Set();
        if (uninstalling) SelfRemove();
        try { File.Delete(StatusFile); } catch { }
        W("exit");
        return 0;
    }

    static int? Sane(int? t) => t is > 5 and < 125 ? t : null;
    static bool Dispose(IDisposable d) { d?.Dispose(); return true; }
    static bool _night;

    [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LASTINPUTINFO i);
    [StructLayout(LayoutKind.Sequential)] struct LASTINPUTINFO { public uint cbSize, dwTime; }
    /// how long since the last key press / mouse move (this regulator runs in your session, so it sees yours)
    static double IdleSeconds()
    {
        var i = new LASTINPUTINFO { cbSize = (uint)Marshal.SizeOf<LASTINPUTINFO>() };
        return GetLastInputInfo(ref i) ? unchecked((uint)Environment.TickCount - i.dwTime) / 1000.0 : 0;
    }

    // ---------- fan speed events for the timeline: mode changes, and curve moves of 15%+ (at most one a minute) ----------
    static string _evFanMode;
    static int _evFanPct = -1;
    static DateTime _evFanAt;
    static void FanEvent(DateTime now)
    {
        var mode = _fans.Applied;
        if (mode == null) return;
        int pct = Math.Max(_fans.CpuPctNow, _fans.GpuPctNow);
        if (mode != _evFanMode)
        {
            _evFanMode = mode; _evFanPct = pct; _evFanAt = now;
            Ev("fan", mode == "auto" ? "fans: laptop's own control" : mode == "max" ? "fans: MAX" : "fans: my curve" + (pct >= 0 ? $" {pct}%" : ""), pct >= 0 ? pct : null);
            return;
        }
        if (mode == "curve" && pct >= 0 && Math.Abs(pct - _evFanPct) >= 15 && (now - _evFanAt).TotalSeconds >= 60)
        {
            _evFanPct = pct; _evFanAt = now;
            Ev("fan", $"fans {pct}%", pct);
        }
    }

    // ---------- thermal safety net: always on, the config can only make it stricter ----------
    static int _hotTicks, _coolTicks;
    static void SafetyNet(Cfg cfg)
    {
        bool hot = _cpuT >= cfg.CpuLimit || _gpuT >= cfg.GpuLimit;
        bool critical = _cpuT >= 98 || _gpuT >= 95;
        if (!_hot)
        {
            _hotTicks = hot ? _hotTicks + 1 : 0;
            if (critical || _hotTicks >= 3) // 6 s in a row (a launch burst isn't an emergency)
            {
                _hot = true; _coolTicks = 0; _fans.Override = true;
                _noPerfUntil = DateTime.UtcNow.AddMinutes(15); // no performance mode for a while (see AutoPower)
                if (cfg.Throttle) SetPower("quiet", "efficiency");
                W($"OVERHEAT cpu {_cpuT}°C gpu {_gpuT}°C: fans on MAX");
                Ev("hot", "OVERHEAT: fans on MAX");
                Status(true);
            }
            return;
        }
        bool cool = (_cpuT ?? 0) < cfg.CpuLimit - 8 && (_gpuT ?? 0) < cfg.GpuLimit - 8;
        _coolTicks = cool ? _coolTicks + 1 : 0;
        if (_coolTicks >= 15) // 30 s properly cool
        {
            _hot = false; _hotTicks = 0; _fans.Override = false; _level = null; // auto power picks again
            W($"cooled down (cpu {_cpuT}°C gpu {_gpuT}°C)");
            Ev("cool", "cooled down");
            Status(true);
        }
    }

    // ---------- a fan reading 0 rpm while warm under our custom control: give it back to the firmware ----------
    static int _stallTicks;
    static void StallCheck(int? c, int? g)
    {
        if (_fans.Applied != "curve") { _stallTicks = 0; return; }
        var warm = _cpuT >= 65 || _gpuT >= 65;
        _stallTicks = warm && (c == 0 || g == 0) ? _stallTicks + 1 : 0;
        if (_stallTicks >= 5)
        {
            W($"fan reads 0 rpm at cpu {_cpuT}°C gpu {_gpuT}°C: handing the fans to the firmware");
            _fans.Configure("auto", null, null);
            _note = "a fan read 0 rpm while warm, so the laptop's own control took over";
            Ev("stall", "a fan read 0 rpm while warm: laptop's own control took over");
            _stallTicks = 0;
            Status(true);
        }
    }

    // ---------- power by load ----------
    sealed class Load
    {
        readonly Queue<double> _cpu = new();
        long _idle, _total;
        public double Avg(int n) { if (_cpu.Count == 0) return 0; var a = _cpu.Reverse().Take(n).ToArray(); return a.Average(); }
        public int Count => _cpu.Count;
        public bool Game, OnAc = true;
        public int? GpuT;
        public void Sample(int? gpuT)
        {
            GpuT = gpuT;
            if (RN.GetSystemTimes(out var idle, out var kernel, out var user))
            {
                long i = idle, t = kernel + user; // kernel includes idle
                if (_total > 0 && t > _total)
                {
                    var busy = 100.0 * (1 - (double)(i - _idle) / (t - _total));
                    _cpu.Enqueue(Math.Clamp(busy, 0, 100));
                    while (_cpu.Count > 60) _cpu.Dequeue(); // 2 minutes
                }
                _idle = i; _total = t;
            }
            // QUNS_RUNNING_D3D_FULL_SCREEN = 3 (exclusive full screen game); QUNS_BUSY = 2 (any full screen app)
            int q = 0;
            try { RN.SHQueryUserNotificationState(out q); } catch { }
            Game = q == 3 || (q == 2 && Avg(15) > 25) || (gpuT >= 72 && Avg(15) > 20);
            OnAc = !RN.GetSystemPowerStatus(out var ps) || ps.ACLineStatus != 0;
        }
    }

    static DateTime _levelSince, _noPerfUntil, _noPerfSaid;
    /// thresholds (CPU %) come from config.regulator.thresholds: quiet when the 2-minute average is under quietBelow,
    /// performance when the 30-second average reaches perfAbove (or a game); in between balanced. At night (quiet hours)
    /// it settles on quiet sooner and leaves it later.
    static void AutoPower(Load l, Cfg c, bool night)
    {
        if (_hot || l.Count < 5) return;
        string want = _level ?? "balanced";
        double a10 = l.Avg(5), a30 = l.Avg(15), a60 = l.Avg(30), a120 = l.Avg(60);
        bool heavy = l.Game || a30 >= c.PerfAbove;
        double up = Math.Min(Math.Max(20, c.QuietBelow + 10), c.PerfAbove - 5); // quiet -> balanced
        if (night) up = Math.Min(Math.Max(up, 35), c.PerfAbove - 5);
        double down = Math.Max(c.QuietBelow + 5, c.PerfAbove - 20);             // performance -> balanced
        switch (want)
        {
            case "quiet": if (heavy) want = "performance"; else if (a10 > up) want = "balanced"; break;
            case "balanced":
                if (heavy) want = "performance";
                else if (l.Count >= 60 && a120 < c.QuietBelow) want = "quiet";
                else if (night && l.Count >= 30 && a60 < Math.Max(c.QuietBelow * 2, 15)) want = "quiet";
                break;
            case "performance": if (!l.Game && a60 < down && (DateTime.UtcNow - _levelSince).TotalSeconds > 60) want = "balanced"; break;
        }
        if (want == "performance" && !l.OnAc) want = "balanced"; // on battery: never the hungry mode
        // up to performance only after 15 s at the current level (a game still goes at once): no back-and-forth
        if (want == "performance" && _level != "performance" && !l.Game && (DateTime.UtcNow - _levelSince).TotalSeconds < 15) want = _level ?? "balanced";
        // 2026-12-01: hot under load it flipped balanced <-> performance every 2-4 s (performance dropped at 90°C, the
        // CPU cooled a degree, straight back up), and every flip changed the fan speed. Too hot now = 3 minutes off it.
        if (want == "performance" && (_cpuT ?? 0) >= 90 && _noPerfUntil < DateTime.UtcNow.AddMinutes(3)) _noPerfUntil = DateTime.UtcNow.AddMinutes(3);
        // performance pushed this laptop to 100°C within seconds, over and over (2026-11-19: 7 overheats in 50 min).
        // After an overheat it stays off performance for 15 minutes, and never goes there while the CPU is already hot.
        if (want == "performance" && (DateTime.UtcNow < _noPerfUntil || (_cpuT ?? 0) >= 90))
        {
            want = "balanced";
            if (_level == "balanced" && (DateTime.UtcNow - _noPerfSaid).TotalMinutes >= 5)
            {
                _noPerfSaid = DateTime.UtcNow;
                W($"heavy load but keeping balanced (cpu {_cpuT}°C{(DateTime.UtcNow < _noPerfUntil ? ", overheated recently" : "")})");
            }
        }
        if (want == _level) return;
        var (acer, overlay) = want switch { "quiet" => ("quiet", "efficiency"), "performance" => ("performance", "performance"), _ => ("balanced", "balanced") };
        SetPower(acer, overlay);
        W($"power → {want} (cpu {a10:0}% / {a30:0}% / {a120:0}%{(l.Game ? ", game" : "")}{(l.OnAc ? "" : ", battery")})");
        Ev("power", want + (l.Game ? " (game)" : night && want == "quiet" ? " (night)" : ""));
        _level = want; _levelSince = DateTime.UtcNow;
        Status(true);
    }

    static void ApplyPreset(string name)
    {
        if (name == null || !Power.Presets.TryGetValue(name, out var p)) return;
        SetPower(p.Acer, p.Overlay);
        _level = "preset " + name;
        W($"preset {name}: Acer {p.Acer}, Windows {p.Overlay}");
        Ev("power", "preset " + name);
        Status(true);
    }

    static void CaptureBase()
    {
        _baseProfile = _acer.Profile();
        _baseOverlay = Power.Overlay();
        _powerTouched = false;
    }

    static void SetPower(string acer, string overlay)
    {
        _powerTouched = true;
        _fans?.Reassert(); // switching the Acer profile can hand the fans back to the firmware: set ours again right away
        if (_test != null) { W($"(test) power: Acer {acer}, Windows {overlay}"); return; }
        if (!_acer.SetProfile(acer)) W($"Acer profile {acer} refused");
        if (!Power.SetOverlay(overlay)) W($"Windows power mode {overlay} refused");
    }

    static void RestorePower()
    {
        if (!_powerTouched) return;
        _powerTouched = false;
        if (_test != null) { W($"(test) power back to Acer {_baseProfile}, Windows {_baseOverlay}"); return; }
        if (_baseProfile != null && Acer.Profiles.ContainsKey(_baseProfile)) _acer.SetProfile(_baseProfile);
        if (_baseOverlay is "efficiency" or "balanced" or "performance") Power.SetOverlay(_baseOverlay);
    }

    static int _handedBack;
    /// fans back to the firmware + the power mode we found; safe to call more than once
    static void HandBack()
    {
        if (Interlocked.Exchange(ref _handedBack, 1) == 1) return;
        _quit = true;
        try
        {
            // only while we drive them (in standby they're already with the firmware or HYPERSPACE's core)
            if (_acer?.Ok == true && _driving)
            {
                _acer.SetFanBehavior(Acer.FanAuto, Acer.FanAuto);
                RestorePower();
            }
        }
        catch { }
        finally { _state = "stopped"; }
    }

    // ---------- logoff / shutdown: a hidden (never shown) top-level window hears WM_ENDSESSION ----------
    static RN.WndProc _proc;
    static volatile bool _ending;
    static void SessionWatch()
    {
        try
        {
            _proc = (h, msg, w, l) =>
            {
                if (msg == 0x0016 /* WM_ENDSESSION */ && w != IntPtr.Zero) { W("session ending: handing the fans back"); _ending = true; HandBack(); Ev("stop", "signed out / shut down: fans back to the laptop"); }
                return RN.DefWindowProc(h, msg, w, l);
            };
            var wc = new RN.WNDCLASS { lpfnWndProc = _proc, lpszClassName = "HyperspaceRegulator", hInstance = RN.GetModuleHandle(null) };
            RN.RegisterClass(ref wc);
            var hwnd = RN.CreateWindowEx(0x80 /* WS_EX_TOOLWINDOW */, wc.lpszClassName, "", 0, 0, 0, 0, 0, IntPtr.Zero, IntPtr.Zero, wc.hInstance, IntPtr.Zero);
            if (hwnd == IntPtr.Zero) return;
            while (RN.GetMessage(out var msg, IntPtr.Zero, 0, 0) > 0) { RN.TranslateMessage(ref msg); RN.DispatchMessage(ref msg); }
        }
        catch (Exception e) { W("session watch: " + e.Message); }
    }

    static void SelfRemove()
    {
        if (_test != null) { W("(test) would remove the task now"); return; }
        try { TaskSetup.Ps($"Unregister-ScheduledTask -TaskName '{TaskName}' -Confirm:$false -ErrorAction SilentlyContinue"); } catch (Exception e) { W("unregister: " + e.Message); }
        // HYPERSPACE itself is gone: its silent-admin task and the Program Files copy go too
        if (AppGone())
        {
            try { TaskSetup.Ps("Unregister-ScheduledTask -TaskName 'HYPERSPACE Core' -Confirm:$false -ErrorAction SilentlyContinue"); } catch { }
            try
            {
                var psi = new ProcessStartInfo("cmd.exe") { UseShellExecute = false, CreateNoWindow = true, WindowStyle = ProcessWindowStyle.Hidden };
                foreach (var x in new[] { "/d", "/c", $"ping -n 4 127.0.0.1 >nul & rmdir /s /q \"{Dir}\"" }) psi.ArgumentList.Add(x);
                Process.Start(psi);
            }
            catch { }
        }
    }

    /// stop / uninstall signals: you (not just admins) may set them, so the uninstaller and the app can ask it to quit
    static EventWaitHandle OpenableEvent(string name, EventResetMode mode, out bool createdNew)
    {
        var sec = new EventWaitHandleSecurity();
        var me = WindowsIdentity.GetCurrent().User!;
        sec.AddAccessRule(new EventWaitHandleAccessRule(me, EventWaitHandleRights.Synchronize | EventWaitHandleRights.Modify, AccessControlType.Allow));
        sec.AddAccessRule(new EventWaitHandleAccessRule(new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid, null), EventWaitHandleRights.FullControl, AccessControlType.Allow));
        sec.AddAccessRule(new EventWaitHandleAccessRule(new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null), EventWaitHandleRights.FullControl, AccessControlType.Allow));
        return EventWaitHandleAcl.Create(false, mode, name, out createdNew, sec);
    }

    /// a signal you may wait on but only admins may set (in dev test runs, which aren't admin, you may set it too)
    static EventWaitHandle AdminEvent(string name, EventResetMode mode, out bool createdNew)
    {
        var sec = new EventWaitHandleSecurity();
        var me = WindowsIdentity.GetCurrent().User!;
        sec.AddAccessRule(new EventWaitHandleAccessRule(me, EventWaitHandleRights.Synchronize | (_test != null ? EventWaitHandleRights.Modify : 0), AccessControlType.Allow));
        sec.AddAccessRule(new EventWaitHandleAccessRule(new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid, null), EventWaitHandleRights.FullControl, AccessControlType.Allow));
        sec.AddAccessRule(new EventWaitHandleAccessRule(new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null), EventWaitHandleRights.FullControl, AccessControlType.Allow));
        return EventWaitHandleAcl.Create(false, mode, name, out createdNew, sec);
    }

    /// the "already running" mutex: you may wait on it (the uninstaller watches it go away), only admins may take it
    static Mutex SyncMutex(string name, out bool createdNew)
    {
        var sec = new MutexSecurity();
        sec.AddAccessRule(new MutexAccessRule(WindowsIdentity.GetCurrent().User!, MutexRights.Synchronize | MutexRights.Modify, AccessControlType.Allow));
        sec.AddAccessRule(new MutexAccessRule(new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid, null), MutexRights.FullControl, AccessControlType.Allow));
        sec.AddAccessRule(new MutexAccessRule(new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null), MutexRights.FullControl, AccessControlType.Allow));
        return MutexAcl.Create(true, name, out createdNew, sec);
    }

    static class RN
    {
        [DllImport("kernel32.dll")] public static extern bool GetSystemTimes(out long idle, out long kernel, out long user);
        [DllImport("shell32.dll")] public static extern int SHQueryUserNotificationState(out int state);
        [StructLayout(LayoutKind.Sequential)] public struct SYSTEM_POWER_STATUS { public byte ACLineStatus, BatteryFlag, BatteryLifePercent, SystemStatusFlag; public int BatteryLifeTime, BatteryFullLifeTime; }
        [DllImport("kernel32.dll")] public static extern bool GetSystemPowerStatus(out SYSTEM_POWER_STATUS s);
        public delegate IntPtr WndProc(IntPtr h, uint msg, IntPtr w, IntPtr l);
        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        public struct WNDCLASS { public uint style; public WndProc lpfnWndProc; public int cbClsExtra, cbWndExtra; public IntPtr hInstance, hIcon, hCursor, hbrBackground; public string lpszMenuName, lpszClassName; }
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern ushort RegisterClass(ref WNDCLASS wc);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr CreateWindowEx(uint ex, string cls, string name, uint style, int x, int y, int w, int h, IntPtr parent, IntPtr menu, IntPtr inst, IntPtr p);
        [DllImport("user32.dll")] public static extern IntPtr DefWindowProc(IntPtr h, uint msg, IntPtr w, IntPtr l);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr GetModuleHandle(string name);
        [StructLayout(LayoutKind.Sequential)] public struct MSG { public IntPtr hwnd; public uint message; public IntPtr w, l; public uint time; public int x, y; }
        [DllImport("user32.dll")] public static extern int GetMessage(out MSG msg, IntPtr hwnd, uint min, uint max);
        [DllImport("user32.dll")] public static extern bool TranslateMessage(ref MSG msg);
        [DllImport("user32.dll")] public static extern IntPtr DispatchMessage(ref MSG msg);
    }

    // ---------- status + log (Program Files\HYPERSPACE Core: admins write, everyone reads) ----------
    static string _lastStatus;
    static void Status(bool force)
    {
        try
        {
            var s = JsonSerializer.Serialize(new
            {
                pid = Environment.ProcessId, state = _state, fans = _fans?.Applied ?? (_state == "standby" ? "hyperspace" : null),
                fanPct = _fans == null ? null : (int?)Math.Max(_fans.CpuPctNow, _fans.GpuPctNow), power = _level, hot = _hot,
                cpuPct = _fans?.CpuPctNow, gpuPct = _fans?.GpuPctNow, mode = _fans?.Mode, boost = _fans != null && (_fans.CpuBoost || _fans.GpuBoost),
                resets = _fans?.Resets ?? 0,
                cpuTemp = _cpuT, gpuTemp = _gpuT, note = _note, quiet = _night,
                started = new DateTimeOffset(_started).ToUnixTimeMilliseconds(), updated = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
            });
            if (!force && s == _lastStatus) return;
            _lastStatus = s;
            var tmp = StatusFile + ".tmp";
            File.WriteAllText(tmp, s);
            File.Move(tmp, StatusFile, true);
        }
        catch { }
    }

    // ---------- timeline: compact events, newest 300, in regulator-events.json next to the status ----------
    static readonly List<JsonObject> _events = new();
    static void LoadEvents()
    {
        lock (WLock)
        {
            try
            {
                var fi = new FileInfo(EventsFile);
                if (fi.Exists && fi.Length < 512 * 1024 && JsonNode.Parse(File.ReadAllText(EventsFile)) is JsonArray a)
                    foreach (var e in a.TakeLast(300)) if (e is JsonObject o) _events.Add((JsonObject)o.DeepClone());
            }
            catch { }
        }
    }
    static void Ev(string kind, string text, int? pct = null)
    {
        lock (WLock)
        {
            try
            {
                var e = new JsonObject { ["t"] = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), ["k"] = kind, ["v"] = text };
                if (pct != null) e["p"] = pct;
                if (_cpuT != null) e["c"] = _cpuT;
                if (_gpuT != null) e["g"] = _gpuT;
                _events.Add(e);
                while (_events.Count > 300) _events.RemoveAt(0);
                var arr = new JsonArray(_events.Select(x => x.DeepClone()).ToArray());
                var tmp = EventsFile + ".tmp";
                File.WriteAllText(tmp, arr.ToJsonString());
                File.Move(tmp, EventsFile, true);
            }
            catch { }
        }
    }

    static void W(string s)
    {
        lock (WLock)
        {
            try
            {
                var fi = new FileInfo(LogFile);
                if (fi.Exists && fi.Length > 200 * 1024) File.Move(LogFile, LogFile + ".1", true); // keeps at most ~400 KB
                File.AppendAllText(LogFile, $"{DateTime.Now:yyyy-MM-dd HH:mm:ss} {s}\n");
            }
            catch { }
        }
    }

    // ---------- config.json (written by HYPERSPACE as you: read defensively, everything clamped) ----------
    sealed class Cfg
    {
        public bool Enabled = true, Throttle;
        public string FanMode = "auto", Power = "auto", Preset;
        public int[][] Cpu, Gpu;
        public int CpuLimit = 95, GpuLimit = 87;
        // night quiet hours (minutes after midnight, local time) + the fan cap during them
        public bool QuietOn, HealthWeekly = true;
        public int QuietFrom = 23 * 60, QuietTo = 7 * 60, QuietMax = 35;
        // power by load thresholds (CPU %)
        public int QuietBelow = 8, PerfAbove = 55;

        public bool IsQuiet(DateTime local)
        {
            if (!QuietOn || QuietFrom == QuietTo) return false;
            int m = local.Hour * 60 + local.Minute;
            return QuietFrom < QuietTo ? m >= QuietFrom && m < QuietTo : m >= QuietFrom || m < QuietTo;
        }
        static int Hm(string s, int d)
        {
            var p = (s ?? "").Split(':');
            return p.Length == 2 && int.TryParse(p[0], out var h) && int.TryParse(p[1], out var m) && h is >= 0 and < 24 && m is >= 0 and < 60 ? h * 60 + m : d;
        }

        public static DateTime Stamp(string f) { try { return File.GetLastWriteTimeUtc(f); } catch { return default; } }

        /// `prev`: what to keep when the file can't be read whole (HYPERSPACE writing it right now). It used to be that a
        /// half-written config.json read as "all defaults", which meant fans=auto: the laptop took the fans back.
        public static Cfg Load(string f, Cfg prev = null)
        {
            var c = new Cfg();
            try
            {
                var fi = new FileInfo(f);
                if (!fi.Exists || fi.Length > 8_000_000) return prev ?? c;
                var j = JsonNode.Parse(File.ReadAllText(f)) as JsonObject;
                if (j == null) return prev ?? c;
                if (j["regulator"] is JsonObject r)
                {
                    c.Enabled = A.B(r, "enabled", true);
                    var p = A.S(r, "power", "auto");
                    c.Power = p is "auto" or "preset" or "off" ? p : "auto";
                    c.HealthWeekly = A.B(r, "healthCheck", true);
                    if (r["quiet"] is JsonObject q)
                    {
                        c.QuietOn = A.B(q, "enabled", false);
                        c.QuietFrom = Hm(A.S(q, "from"), c.QuietFrom);
                        c.QuietTo = Hm(A.S(q, "to"), c.QuietTo);
                        c.QuietMax = Math.Clamp(A.I(q, "maxPct", 35), 20, 80); // never a near-off cap
                    }
                    if (r["thresholds"] is JsonObject th)
                    {
                        c.QuietBelow = Math.Clamp(A.I(th, "quietBelow", 8), 2, 40);
                        c.PerfAbove = Math.Clamp(A.I(th, "perfAbove", 55), 30, 95);
                        if (c.PerfAbove < c.QuietBelow + 15) c.PerfAbove = Math.Min(95, c.QuietBelow + 15);
                    }
                }
                if (j["fans"] is JsonObject fa)
                {
                    var m = A.S(fa, "mode", "auto");
                    c.FanMode = m is "auto" or "curve" or "max" ? m : "auto";
                    c.Cpu = Curve(fa["cpu"]); c.Gpu = Curve(fa["gpu"]);
                    if (c.FanMode == "curve" && (c.Cpu == null || c.Gpu == null)) { c.Cpu ??= FanController.Curves["balanced"].cpu; c.Gpu ??= FanController.Curves["balanced"].gpu; }
                }
                if (j["overheat"] is JsonObject o)
                {
                    // only ever stricter than the built-in limits, and never below a sane floor
                    c.CpuLimit = Math.Clamp(A.I(o, "cpu", 95), 70, 95);
                    c.GpuLimit = Math.Clamp(A.I(o, "gpu", 87), 70, 90); // RTX 3050 Ti slows itself at 97°C
                    c.Throttle = A.B(o, "throttle", false);
                }
                var ps = j["preset"] is JsonValue pv && pv.TryGetValue<string>(out var s) ? s : null;
                c.Preset = ps != null && HyperCore.Power.Presets.ContainsKey(ps) ? ps : null;
            }
            catch { return prev ?? c; }
            return c;
        }

        static int[][] Curve(JsonNode n)
        {
            try
            {
                var c = A.Curve(n);
                if (c == null || c.Length > 16) return null;
                foreach (var p in c) { p[0] = Math.Clamp(p[0], 20, 110); p[1] = Math.Clamp(p[1], 0, 100); }
                // minimum speeds once it's warm, whatever the saved curve says: 25% from 75°C, 50% from 85°C
                // (a curve edited to keep the fans near idle while hot can't get past this)
                int Floor(int t) => t >= 85 ? 50 : t >= 75 ? 25 : 0;
                var pts = c.Select(p => new[] { p[0], Math.Max(p[1], Floor(p[0])) }).ToList();
                foreach (var t in new[] { 75, 85 })
                    if (!pts.Any(p => p[0] == t)) pts.Add(new[] { t, Math.Max(FanController.Target(c, t), Floor(t)) });
                return pts.OrderBy(p => p[0]).ToArray();
            }
            catch { return null; }
        }

        public override string ToString() => $"enabled={Enabled} fans={FanMode} power={Power} preset={Preset} limits={CpuLimit}/{GpuLimit} throttle={Throttle} quiet={(QuietOn ? $"{QuietFrom / 60:00}:{QuietFrom % 60:00}-{QuietTo / 60:00}:{QuietTo % 60:00} max {QuietMax}%" : "off")} load={QuietBelow}/{PerfAbove} weekly-check={HealthWeekly} curves={Flat(Cpu)} | {Flat(Gpu)}";
        static string Flat(int[][] c) => c == null ? "-" : string.Join(",", c.Select(p => p[0] + ":" + p[1]));
    }
}
