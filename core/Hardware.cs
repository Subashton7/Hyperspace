using System.Diagnostics;
using System.Management;
using System.Text;
using System.Text.Json.Nodes;

namespace HyperCore;

/// Acer gaming WMI (root\WMI AcerGamingFunction) - the interface NitroSense uses.
/// Bit layouts follow the Linux acer-wmi driver, which lists the Nitro AN515-58 as supported.
public sealed class Acer
{
    public bool Ok { get; private set; }
    public string Error { get; private set; }

    public const int FanAuto = 1, FanMax = 2, FanCustom = 3;
    public const int CpuFan = 0x01, GpuFan = 0x04;
    public static readonly Dictionary<string, int> Profiles = new()
    {
        ["quiet"] = 0x00, ["balanced"] = 0x01, ["performance"] = 0x04, ["turbo"] = 0x05, ["eco"] = 0x06,
    };

    // dev checks only (`--regulator-test`, never elevated): fake sensor readings, hardware writes just logged
    public static Func<int, int?> Fake;
    public static Action<string> FakeLog;
    /// dev checks with several programs on one pretend laptop (core/FanSim.cs): answers every call itself
    public static Func<string, ulong, ulong> FakeAll;
    static ulong _fakeMode; // what the pretend laptop's fan mode reads back as

    /// Windows can take minutes to answer the first question on a busy laptop (2 min 25 s seen): waited for, up to 5.
    public Acer() { Connect(300); }

    void Connect(double seconds)
    {
        if (Fake != null || FakeAll != null) { Ok = true; return; }
        try { Ask(o => 0, seconds); Ok = true; Error = null; }
        catch (Exception e) { Ok = false; Error = e.Message.Contains("denied", StringComparison.OrdinalIgnoreCase) ? "needs admin" : e.Message; }
    }

    /// not reachable at the start (Windows still starting up): worth asking again now and then
    public bool Reconnect() { if (!Ok) Connect(30); return Ok; }

    // ----- Every question goes through one line of its own, with a time limit. WMI has none: a call that never came back
    // used to stop the whole fan loop for good. A line that is stuck is left behind and the next question gets a new one.
    public static double CallLimit = 10; // seconds
    sealed class Line
    {
        public readonly System.Collections.Concurrent.BlockingCollection<Action> Q = new();
        public ManagementObject O;
        public volatile bool Left;
    }
    readonly object _l = new();
    Line _line;
    int _lost; // lines left behind that are still stuck
    volatile bool _late;

    /// A command we had given up on was carried out after all, so the fans may not be where we think. Asking clears it.
    public bool LateWrite() { if (!_late) return false; _late = false; return true; }

    /// leave a stuck question behind now instead of waiting for its limit
    public void NewLine() { lock (_l) if (_line != null) { Leave(_line); } }
    void Leave(Line line) { if (line.Left) return; line.Left = true; if (_line == line) _line = null; try { line.Q.CompleteAdding(); } catch { } }

    Line Current()
    {
        lock (_l)
        {
            if (_line != null) return _line;
            if (_lost >= 6) throw new TimeoutException("the fan controls don't answer");
            var n = _line = new Line();
            new Thread(() =>
            {
                foreach (var job in n.Q.GetConsumingEnumerable()) { if (n.Left) break; job(); }
            }) { IsBackground = true, Name = "acer", Priority = ThreadPriority.Highest }.Start();
            return n;
        }
    }

    ulong Ask(Func<ManagementObject, ulong> what, double seconds, bool write = false)
    {
        var line = Current();
        ulong result = 0; Exception error = null;
        bool begun = false, gaveUp = false;
        var gate = new object();
        var done = new ManualResetEventSlim(false);
        void Job()
        {
            lock (gate) { if (gaveUp) return; begun = true; }
            try
            {
                if (Fake == null && FakeAll == null && line.O == null)
                {
                    using var s = new ManagementObjectSearcher(new ManagementScope(@"root\WMI"), new ObjectQuery("SELECT * FROM AcerGamingFunction"));
                    foreach (ManagementObject m in s.Get()) { line.O = m; break; }
                    if (line.O == null) throw new Exception("Acer gaming interface not found");
                }
                result = what(line.O);
            }
            catch (Exception e) { error = e; }
            lock (gate)
            {
                if (gaveUp) { Interlocked.Decrement(ref _lost); if (write) _late = true; }
                done.Set();
            }
        }
        try { line.Q.Add(Job); } catch (InvalidOperationException) { throw new TimeoutException("the fan controls don't answer"); }
        if (!done.Wait(FanSafe.Ms(seconds)))
            lock (gate)
                if (!done.IsSet)
                {
                    gaveUp = true;
                    if (begun) Interlocked.Increment(ref _lost);
                    lock (_l) Leave(line);
                    throw new TimeoutException($"the fan controls did not answer in {seconds:0} s");
                }
        if (error != null) throw error;
        return result;
    }

    ulong Call(string method, ulong input, bool wide)
    {
        bool write = method.StartsWith("Set", StringComparison.Ordinal);
        if (FakeAll != null) return Ask(_ => FakeAll(method, input), CallLimit, write);
        if (Fake != null)
        {
            if (method == "GetGamingSysInfo") { var v = Fake((int)(input >> 8) & 0xFF); return v == null ? 1UL : (ulong)v.Value << 8; }
            if (method == "GetGamingFanBehavior") return _fakeMode;
            FakeLog?.Invoke($"{method} 0x{input:X}");
            if (method == "SetGamingFanBehavior") _fakeMode = ((input >> 16) & 3) << 8 | ((input >> 22) & 3) << 14; // reads back as it was set
            return method == "GetGamingMiscSetting" ? 0x100UL : 0UL;
        }
        return Ask(o =>
        {
            var p = o.GetMethodParameters(method);
            p["gmInput"] = wide ? (object)input : (uint)input;
            using var r = o.InvokeMethod(method, p, null);
            return Convert.ToUInt64(r["gmOutput"]);
        }, CallLimit, write);
    }

    /// Sensor ids: 0x01 CPU temp, 0x02 CPU fan rpm, 0x03 ext temp, 0x06 GPU fan rpm, 0x0A GPU temp.
    public int? Sensor(int id)
    {
        if (!Ok) return null;
        try
        {
            var r = Call("GetGamingSysInfo", (ulong)(0x0001 | (id << 8)), false);
            return (r & 0xFF) == 0 ? (int)((r >> 8) & 0xFFFF) : null;
        }
        catch { return null; }
    }

    public bool SetFanBehavior(int cpuMode, int gpuMode)
    {
        ulong v = 0;
        if (cpuMode > 0) v |= 0x1UL | ((ulong)cpuMode << 16);
        if (gpuMode > 0) v |= 0x8UL | ((ulong)gpuMode << 22);
        try { return (Call("SetGamingFanBehavior", v, true) & 0xFF) == 0; }
        catch (Exception e) { Error = e.Message; return false; }
    }

    public (int cpu, int gpu)? GetFanBehavior()
    {
        try
        {
            var r = Call("GetGamingFanBehavior", 0x9, false);
            if ((r & 0xFF) != 0) return null;
            return ((int)((r >> 8) & 3), (int)((r >> 14) & 3));
        }
        catch { return null; }
    }

    public bool SetFanSpeed(int fan, int pct)
    {
        pct = Math.Clamp(pct, 0, 100);
        try { return (Call("SetGamingFanSpeed", (ulong)(fan | (pct << 8)), true) & 0xFF) == 0; }
        catch (Exception e) { Error = e.Message; return false; }
    }

    public int? GetMisc(int index)
    {
        try
        {
            var r = Call("GetGamingMiscSetting", (ulong)index, false);
            return (r & 0xFF) == 0 ? (int)((r >> 8) & 0xFF) : null;
        }
        catch { return null; }
    }

    public bool SetMisc(int index, int value)
    {
        try { return (Call("SetGamingMiscSetting", (ulong)(index | (value << 8)), true) & 0xFF) == 0; }
        catch (Exception e) { Error = e.Message; return false; }
    }

    public string Profile()
    {
        var v = GetMisc(0x0B);
        return v == null ? null : Profiles.FirstOrDefault(p => p.Value == v).Key ?? $"0x{v:X}";
    }

    public bool SetProfile(string name) => Profiles.TryGetValue(name, out var v) && SetMisc(0x0B, v);
}

/// NVIDIA dGPU via NVML (+ NVAPI for voltage).
public sealed class Gpu
{
    IntPtr _dev;
    public bool Ok { get; private set; }
    public string Name = "", Error;
    public uint MaxClock, MaxMemClock, TSlowdown, TShutdown, TMax;
    public uint? LockMax, MemLockMax;
    readonly object _l = new();

    public Gpu()
    {
        try
        {
            int r = Nvml.nvmlInit_v2();
            if (r != 0) { Error = Nvml.Err(r); return; }
            r = Nvml.nvmlDeviceGetHandleByIndex_v2(0, out _dev);
            if (r != 0) { Error = Nvml.Err(r); return; }
            var sb = new StringBuilder(96);
            Nvml.nvmlDeviceGetName(_dev, sb, 96);
            Name = sb.ToString();
            Nvml.nvmlDeviceGetMaxClockInfo(_dev, 0, out MaxClock);
            Nvml.nvmlDeviceGetMaxClockInfo(_dev, 2, out MaxMemClock);
            Nvml.nvmlDeviceGetTemperatureThreshold(_dev, 0, out TShutdown);
            Nvml.nvmlDeviceGetTemperatureThreshold(_dev, 1, out TSlowdown);
            Nvml.nvmlDeviceGetTemperatureThreshold(_dev, 3, out TMax);
            Ok = true;
        }
        catch (DllNotFoundException) { Error = "no NVIDIA driver"; }
        catch (Exception e) { Error = e.Message; }
    }

    public object Read()
    {
        if (!Ok) return null;
        lock (_l)
        {
            uint t = 0, gr = 0, mem = 0, mw = 0, lim = 0;
            bool hasT = Nvml.nvmlDeviceGetTemperature(_dev, 0, out t) == 0;
            Nvml.nvmlDeviceGetClockInfo(_dev, 0, out gr);
            Nvml.nvmlDeviceGetClockInfo(_dev, 2, out mem);
            bool hasP = Nvml.nvmlDeviceGetPowerUsage(_dev, out mw) == 0;
            Nvml.nvmlDeviceGetEnforcedPowerLimit(_dev, out lim);
            Nvml.nvmlDeviceGetUtilizationRates(_dev, out var u);
            Nvml.nvmlDeviceGetMemoryInfo(_dev, out var m);
            Nvml.nvmlDeviceGetPerformanceState(_dev, out int ps);
            Nvml.nvmlDeviceGetCurrentClocksThrottleReasons(_dev, out ulong reasons);
            return new
            {
                temp = hasT ? (int?)t : null, clock = gr, memClock = mem, power = hasP ? mw / 1000.0 : (double?)null,
                powerLimit = lim / 1000.0, util = u.gpu, memUtil = u.memory, memUsed = m.used, memTotal = m.total,
                pstate = ps, throttle = Throttle(reasons), voltage = NvApi.CoreVoltage(),
            };
        }
    }

    static string[] Throttle(ulong r)
    {
        var l = new List<string>();
        if ((r & 0x4) != 0) l.Add("power cap");
        if ((r & 0x20) != 0) l.Add("thermal (sw)");
        if ((r & 0x40) != 0) l.Add("thermal (hw)");
        if ((r & 0x80) != 0) l.Add("power brake");
        if ((r & 0x2) != 0) l.Add("app clocks");
        return l.ToArray();
    }

    public string LockClocks(uint max)
    {
        if (!Ok) return Error;
        lock (_l)
        {
            int r = max == 0 ? Nvml.nvmlDeviceResetGpuLockedClocks(_dev) : Nvml.nvmlDeviceSetGpuLockedClocks(_dev, 210, max);
            if (r == 0) LockMax = max == 0 ? null : max;
            return Nvml.Err(r);
        }
    }

    public string LockMemClocks(uint max)
    {
        if (!Ok) return Error;
        lock (_l)
        {
            int r = max == 0 ? Nvml.nvmlDeviceResetMemoryLockedClocks(_dev) : Nvml.nvmlDeviceSetMemoryLockedClocks(_dev, 405, max);
            if (r == 0) MemLockMax = max == 0 ? null : max;
            return Nvml.Err(r);
        }
    }
}

/// CPU: effective clock and package power from Windows perf counters (no driver needed);
/// voltage/per-core temps from LibreHardwareMonitor when the optional PawnIO driver is installed.
public sealed class Cpu
{
    PerformanceCounter _perf, _freq, _util, _power;
    LibreHardwareMonitor.Hardware.Computer _lhm;
    public bool LhmVoltage { get; private set; }
    public string LhmNote = "PawnIO driver not installed";

    public Cpu()
    {
        try { _perf = new("Processor Information", "% Processor Performance", "_Total"); _perf.NextValue(); } catch { }
        try { _freq = new("Processor Information", "Processor Frequency", "_Total"); } catch { }
        try { _util = new("Processor Information", "% Processor Utility", "_Total"); _util.NextValue(); } catch { }
        try { _power = new("Energy Meter", "Power", "RAPL_Package0_PKG"); } catch { }
        if (Program.Elevated)
        {
            try
            {
                _lhm = new LibreHardwareMonitor.Hardware.Computer { IsCpuEnabled = true };
                _lhm.Open();
                foreach (var h in _lhm.Hardware)
                {
                    h.Update();
                    if (h.Sensors.Any(s => s.SensorType == LibreHardwareMonitor.Hardware.SensorType.Voltage && s.Value is > 0.3f and < 2f))
                    { LhmVoltage = true; LhmNote = null; }
                }
                if (!LhmVoltage) { _lhm.Close(); _lhm = null; }
            }
            catch (Exception e) { LhmNote = e.Message; _lhm = null; }
        }
        else LhmNote = "needs admin";
    }

    public (double? clock, double? util, double? power, double? voltage, double? lhmTemp) Read()
    {
        double? clock = null, util = null, power = null, volt = null, temp = null;
        try { if (_perf != null && _freq != null) clock = _freq.NextValue() * _perf.NextValue() / 100.0; } catch { }
        try { if (_util != null) util = Math.Min(100, _util.NextValue()); } catch { }
        try { if (_power != null) power = _power.NextValue() / 1000.0; } catch { }
        if (_lhm != null)
        {
            try
            {
                foreach (var h in _lhm.Hardware)
                {
                    h.Update();
                    var v = h.Sensors.Where(s => s.SensorType == LibreHardwareMonitor.Hardware.SensorType.Voltage && s.Value is > 0.3f and < 2f)
                        .OrderByDescending(s => s.Name.Contains("Core") ? 1 : 0).FirstOrDefault();
                    if (v != null) volt = v.Value;
                    var t = h.Sensors.FirstOrDefault(s => s.SensorType == LibreHardwareMonitor.Hardware.SensorType.Temperature && s.Name.Contains("Package"));
                    if (t?.Value != null) temp = t.Value;
                }
            }
            catch { }
        }
        return (clock, util, power, volt, temp);
    }
}

/// Fan curves -> Acer custom fan speed. Safety: minimum speeds once warm, a curve never falls with heat, and back to auto if temps disappear.
/// Acer's custom percentage is measured from the fans' idle speed, not from zero (AN515-58, measured with
/// `--fan-cal`): 0% ≈ 2,800 rpm (the same as firmware auto at idle), 30% ≈ 4,200, 50% ≈ 5,000, 100% ≈ 7,500.
/// Laptop CPUs also jump 20-30°C for a second whenever something starts, so the curve follows a smoothed
/// temperature and the speed moves a few percent per second: short spikes never become a fan roar.
public sealed class FanController
{
    readonly Acer _acer;
    public string Mode = "auto"; // auto | max | curve
    public int[][] CpuCurve = Curves["balanced"].cpu, GpuCurve = Curves["balanced"].gpu;
    public bool Override; // overheat protocol forces max
    public int? Cap; // night quiet hours (background regulator): highest curve speed, the safety floors still win
    public string Applied, LastError;
    int _cpuPct = -1, _gpuPct = -1;
    public int CpuPctNow => _cpuPct;
    public int GpuPctNow => _gpuPct;
    DateTime _cpuLower, _gpuLower;
    double _cpuSm = double.NaN, _gpuSm = double.NaN;
    readonly object _l = new();

    // ----- who really has the fans: once set, the Acer firmware or Acer's own service (PSSvc / NitroSense, a thermal
    // profile switch, sleep) can quietly put them back on the laptop's automatic control. We used to set the mode
    // once and never look again, so the screen said "65%" while the laptop ran its own speed. Now: every 15 s the
    // mode is read back (compared with what it read right after we set it, so the exact bit layout doesn't matter)
    // and the fan speeds are compared with what the asked % spins at; a mismatch is logged and our setting goes back.
    public Action<string> Note;       // log line for "something else changed the fans"
    public int Resets;                // how many times it had to be put back since this core started
    public DateTime ResetAt;          // last time (UTC)
    public string ResetWhat;          // what it saw
    public bool CpuBoost, GpuBoost;   // the heat safety floor is running that fan faster than your setting right now
    (int, int)? _modeSig;
    DateTime _checkAt, _resendAt, _setAt;
    int _rpmOff;
    /// rough rpm the Acer custom % spins at on this laptop (fan-cal / weekly check: 30% ≈ 4,300, 60% ≈ 5,900, 100% ≈ 7,800)
    public static int ExpectedRpm(int pct) => 2800 + (int)(Math.Clamp(pct, 0, 100) * 50);
    /// next Tick sets the mode and speeds again (after a thermal profile switch, sleep, a fan check…)
    public void Reassert() { lock (_l) Applied = null; }

    /// asked right before every write that fixes the fans: false = they are somebody else's by now
    public Func<bool> MayWrite = () => true;
    /// how often Tick is meant to come, in seconds. On a busy laptop it comes later: then each step is as much bigger.
    public double Every = 1;
    /// the last tick did all it had to (temperatures read, mode and speeds taken): this is what the guard's heartbeat means
    public bool Healthy { get; private set; }
    /// a fan stood still while it was warm, or speeds were refused: the laptop has them for a while (seconds on FanSafe.Clock)
    public double GivenUpUntil;
    public string GivenUpWhy;
    double _lastTick, _blind, _stall;
    int _stallTicks;
    int _speedFails;
    volatile bool _paused;
    int[][] _cpuSafe = SafeCurve(Curves["balanced"].cpu), _gpuSafe = SafeCurve(Curves["balanced"].gpu);

    /// A curve we may run whoever drew it: 0-100%, at least 25% from 75°C and 50% from 85°C, and never slower when hotter.
    public static int[][] SafeCurve(int[][] c)
    {
        if (c == null || c.Length < 2) c = Curves["balanced"].cpu;
        static int Floor(int t) => t >= 85 ? 50 : t >= 75 ? 25 : 0;
        var pts = c.OrderBy(p => p[0]).Select(p => new[] { Math.Clamp(p[0], 20, 110), Math.Clamp(p[1], 0, 100) }).ToArray();
        var all = pts.Select(p => new[] { p[0], Math.Max(p[1], Floor(p[0])) }).ToList();
        foreach (var t in new[] { 75, 85 }) if (Raw(pts, t) < Floor(t) && !all.Any(p => p[0] == t)) all.Add(new[] { t, Floor(t) });
        all = all.OrderBy(p => p[0]).ThenBy(p => p[1]).ToList();
        for (int i = 1; i < all.Count; i++) all[i][1] = Math.Max(all[i][1], all[i - 1][1]);
        return all.ToArray();
    }

    public static readonly Dictionary<string, (int[][] cpu, int[][] gpu)> Curves = new()
    {
        // quiet stays at the idle speed until the laptop is properly warm, like the firmware does
        ["quiet"] = (new[] { new[] { 50, 0 }, new[] { 65, 0 }, new[] { 75, 10 }, new[] { 82, 25 }, new[] { 88, 50 }, new[] { 95, 100 } },
                     new[] { new[] { 50, 0 }, new[] { 62, 0 }, new[] { 70, 12 }, new[] { 77, 30 }, new[] { 83, 55 }, new[] { 87, 100 } }),
        ["balanced"] = (new[] { new[] { 45, 0 }, new[] { 60, 5 }, new[] { 70, 18 }, new[] { 78, 35 }, new[] { 85, 60 }, new[] { 92, 100 } },
                        new[] { new[] { 45, 0 }, new[] { 58, 5 }, new[] { 66, 20 }, new[] { 74, 40 }, new[] { 80, 65 }, new[] { 86, 100 } }),
        ["aggressive"] = (new[] { new[] { 40, 10 }, new[] { 55, 22 }, new[] { 65, 38 }, new[] { 75, 60 }, new[] { 82, 85 }, new[] { 88, 100 } },
                          new[] { new[] { 40, 10 }, new[] { 52, 25 }, new[] { 62, 45 }, new[] { 70, 70 }, new[] { 77, 90 }, new[] { 82, 100 } }),
    };

    /// Exponential average: rises over ~7 s, falls over ~3 s. The first reading is capped so the burst of
    /// launching HYPERSPACE itself doesn't pick the starting speed; real heat catches up within seconds.
    /// `late`: how many ticks' worth of time went by (1 = on time).
    static double Smooth(ref double s, int t, double late)
    {
        if (double.IsNaN(s)) s = Math.Min(t, 70);
        else s += (t - s) * (1 - Math.Pow(t > s ? 0.85 : 0.7, late));
        return s;
    }

    public FanController(Acer acer) { _acer = acer; }

    public void Configure(string mode, int[][] cpu, int[][] gpu)
    {
        lock (_l)
        {
            if (mode is "auto" or "max" or "curve") Mode = mode;
            if (cpu != null) { CpuCurve = cpu; _cpuSafe = SafeCurve(cpu); }
            if (gpu != null) { GpuCurve = gpu; _gpuSafe = SafeCurve(gpu); }
            _cpuPct = _gpuPct = -1;
            GivenUpUntil = 0; GivenUpWhy = null; _speedFails = 0;
        }
    }

    public static int Target(int[][] c, int t) => Math.Clamp(Math.Max(Raw(c, t), t >= 88 ? Math.Min(100, 40 + (t - 88) * 10) : 0), 0, 100); // safety floor on sustained heat

    /// the curve alone, without the heat safety floor
    public static int Raw(int[][] c, int t)
    {
        int v;
        if (t <= c[0][0]) v = c[0][1];
        else if (t >= c[^1][0]) v = c[^1][1];
        else
        {
            v = c[^1][1];
            for (int i = 1; i < c.Length; i++)
                if (t <= c[i][0])
                {
                    double f = (t - c[i - 1][0]) / (double)Math.Max(1, c[i][0] - c[i - 1][0]);
                    v = (int)Math.Round(c[i - 1][1] + f * (c[i][1] - c[i - 1][1]));
                    break;
                }
        }
        return Math.Clamp(v, 0, 100);
    }

    public void Tick(int? cpuT, int? gpuT, int? cpuRpm = null, int? gpuRpm = null)
    {
        if (!_acer.Ok || !Program.Elevated || _handedBack) { Healthy = false; return; } // handed back for good (closing / crashing): never grab them again
        cpuT = FanSafe.Sane(cpuT); gpuT = FanSafe.Sane(gpuT);
        lock (_l)
        {
            Healthy = false;
            if (_handedBack) return;
            double clock = FanSafe.Clock, gone = _lastTick == 0 ? Every : Math.Max(0, clock - _lastTick), late = Math.Clamp(gone / Every, 1, 30);
            _lastTick = clock;
            if (_paused) { Healthy = true; return; } // the laptop sleeps or is about to: its own control has them
            if (cpuT != null) Smooth(ref _cpuSm, cpuT.Value, late);
            if (gpuT != null) Smooth(ref _gpuSm, gpuT.Value, late);
            if (!MayWrite()) return;
            // long away (sleep, a stuck call) or a given-up command landed after all: set everything again
            if (gone > 15 || _acer.LateWrite()) Applied = null;

            var want = Override ? "max" : Mode;
            bool blind = cpuT == null || gpuT == null;
            _blind = blind ? _blind + gone : 0;
            _stall = Applied == "curve" && (cpuT >= 65 || gpuT >= 65) && (cpuRpm == 0 || gpuRpm == 0) ? _stall + gone : 0;
            _stallTicks = _stall > 0 ? _stallTicks + 1 : 0;
            if (_stall >= 8 && _stallTicks >= 3) GiveUp($"a fan read 0 rpm while warm (cpu {cpuT}°C, gpu {gpuT}°C)", 600);
            if (want == "curve" && (_blind > 5 || clock < GivenUpUntil)) want = "auto"; // can't see temps -> let the firmware drive

            if (want != Applied)
            {
                if (want == "auto")
                {
                    if (!FanSafe.ToFirmware(_acer, m => Note?.Invoke(m), 2, false, MayWrite)) { Applied = null; LastError = "the laptop does not take the fans: " + _acer.Error; return; }
                    Applied = "auto"; LastError = null; _cpuPct = _gpuPct = -1;
                }
                else
                {
                    int m = want == "max" ? Acer.FanMax : Acer.FanCustom;
                    if (!_acer.SetFanBehavior(m, m)) { Applied = null; LastError = "fan mode rejected: " + _acer.Error; return; }
                    _modeSig = _acer.GetFanBehavior(); // what "our" mode reads back as on this firmware
                    if (_modeSig == (Acer.FanAuto, Acer.FanAuto)) { Applied = null; LastError = "the laptop kept the fans on automatic"; return; }
                    Applied = want; LastError = null;
                    // curve after a take-over: carry on from the speed the fans had (Seed), after something else changed the
                    // fans: from ours. Written at once: the speed register may still hold an old value, and Step would skip
                    // a write when the target is within 3% of the start.
                    if (want == "curve")
                    {
                        int c0 = _seedCpu >= 0 ? _seedCpu : _cpuPct, g0 = _seedGpu >= 0 ? _seedGpu : _gpuPct;
                        _cpuPct = c0 >= 0 && MayWrite() && _acer.SetFanSpeed(Acer.CpuFan, c0) ? c0 : -1;
                        _gpuPct = g0 >= 0 && MayWrite() && _acer.SetFanSpeed(Acer.GpuFan, g0) ? g0 : -1;
                    }
                    else _cpuPct = _gpuPct = -1;
                }
                _seedCpu = _seedGpu = -1;
                _setAt = _checkAt = _resendAt = DateTime.UtcNow; _rpmOff = 0;
            }
            CpuBoost = GpuBoost = false;
            if (Watch(cpuRpm, gpuRpm)) return; // something else took them: set again on the next tick
            if (Applied != "curve") { Healthy = true; return; }
            if (blind) return;
            int cs = (int)Math.Round(_cpuSm), gs = (int)Math.Round(_gpuSm);
            int ct = Capped(Target(_cpuSafe, cs), Math.Max(cs, cpuT.Value)), gt = Capped(Target(_gpuSafe, gs), Math.Max(gs, gpuT.Value));
            CpuBoost = ct > Raw(CpuCurve, cs); GpuBoost = gt > Raw(GpuCurve, gs);
            bool ok = Apply(Acer.CpuFan, ct, late, ref _cpuPct, ref _cpuLower) & Apply(Acer.GpuFan, gt, late, ref _gpuPct, ref _gpuLower);
            if (ok) { _speedFails = 0; Healthy = true; }
            // fixed mode with a speed nobody knows is the one state that must not last
            else if (++_speedFails >= 3) { GiveUp("the fans refused the speeds", 60); _speedFails = 0; }
        }
    }

    /// (under the lock) the laptop's own control has them for a while; the overheat net still goes to full speed over this
    void GiveUp(string why, double seconds)
    {
        GivenUpUntil = FanSafe.Clock + seconds; GivenUpWhy = why; _stall = 0;
        try { Note?.Invoke(why + ": the laptop's own control has the fans for a while"); } catch { }
    }

    /// Called under the lock while we drive the fans (curve or max). True = something else changed them back.
    bool Watch(int? cpuRpm, int? gpuRpm)
    {
        var now = DateTime.UtcNow;
        string why = null;
        // often right after taking them (whoever had them before may still have a command on its way), then every 15 s
        if ((now - _checkAt).TotalSeconds * FanSafe.Speed >= ((now - _setAt).TotalSeconds * FanSafe.Speed < 30 ? 3 : 15))
        {
            _checkAt = now;
            var sig = _acer.GetFanBehavior();
            if (Applied == "auto")
            {
                if (sig is { } a && (a.cpu is Acer.FanCustom or Acer.FanMax || a.gpu is Acer.FanCustom or Acer.FanMax)) why = $"they should be on automatic but read {sig}";
            }
            else if (_modeSig != null && sig != null && sig != _modeSig) why = $"fan mode read back as {sig} instead of {_modeSig}";
        }
        // rpm far from what the asked speed spins at, for 20 s in a row (only once the speed has settled)
        if (why == null && Applied == "curve" && cpuRpm is int cr && gpuRpm is int gr && _cpuPct >= 0 && _gpuPct >= 0)
        {
            bool Off(int rpm, int pct) { int e = ExpectedRpm(pct); return rpm > 0 && (rpm < e * 0.6 || (pct <= 60 && rpm > e * 1.45)); }
            _rpmOff = Off(cr, _cpuPct) || Off(gr, _gpuPct) ? _rpmOff + 1 : 0;
            if (_rpmOff >= 20) why = $"fans spin at {cr}/{gr} rpm but HYPERSPACE asked for {_cpuPct}%/{_gpuPct}% (~{ExpectedRpm(_cpuPct)}/{ExpectedRpm(_gpuPct)} rpm)";
        }
        else if (Applied != "curve") _rpmOff = 0;
        if (why != null)
        {
            Resets++; ResetAt = now; ResetWhat = why; _rpmOff = 0;
            try { Note?.Invoke("fans changed outside HYPERSPACE (" + why + "): putting your setting back"); } catch { }
            Applied = null;
            return true;
        }
        // belt and braces: every 20 s send the same mode + speeds again (costs nothing, survives a firmware reset we can't see)
        if (Applied != "auto" && (now - _resendAt).TotalSeconds * FanSafe.Speed >= 20 && MayWrite())
        {
            _resendAt = now;
            int m = Applied == "max" ? Acer.FanMax : Acer.FanCustom;
            _acer.SetFanBehavior(m, m);
            if (Applied == "curve")
            {
                if (_cpuPct >= 0 && MayWrite()) _acer.SetFanSpeed(Acer.CpuFan, _cpuPct);
                if (_gpuPct >= 0 && MayWrite()) _acer.SetFanSpeed(Acer.GpuFan, _gpuPct);
            }
        }
        return false;
    }

    /// Minimum speeds once warm that no cap can go under: 25% from 75°C, 50% from 85°C, rising from 88°C (as in Target)
    public static int SafetyFloor(int t) => Math.Max(t >= 88 ? Math.Min(100, 40 + (t - 88) * 10) : 0, t >= 85 ? 50 : t >= 75 ? 25 : 0);
    int Capped(int target, int t) => Cap is int c ? Math.Max(Math.Min(target, c), SafetyFloor(t)) : target;

    /// Next speed toward the target: up at most 6%/s; down only after it has wanted lower for 5 s, then 4%/s.
    /// A tick that comes late goes up as much further: 6% per tick took minutes on a busy laptop, when it was hottest.
    public static int Step(int cur, int target, ref DateTime lowerSince, DateTime now, double late = 1)
    {
        if (cur < 0) return target;
        if (target > cur) { lowerSince = default; return Math.Min(target, cur + (int)Math.Min(100, 6 * late)); }
        if (target > cur - 3) { lowerSince = default; return cur; }
        if (lowerSince == default) { lowerSince = now; return cur; }
        return (now - lowerSince).TotalSeconds < 5 ? cur : Math.Max(target, cur - 4);
    }

    bool Apply(int fan, int target, double late, ref int cur, ref DateTime lowerSince)
    {
        int next = Step(cur, target, ref lowerSince, DateTime.UtcNow, late);
        if (next == cur) return true;
        if (!MayWrite()) return false;
        if (_acer.SetFanSpeed(fan, next)) { cur = next; return true; }
        LastError = "fan speed rejected";
        return false;
    }

    public object State() => new
    {
        mode = Mode, applied = Applied, overridden = Override, cpuPct = _cpuPct, gpuPct = _gpuPct, error = LastError,
        cpuCurve = CpuCurve, gpuCurve = GpuCurve,
        cpuSmooth = double.IsNaN(_cpuSm) ? (int?)null : (int)Math.Round(_cpuSm), gpuSmooth = double.IsNaN(_gpuSm) ? (int?)null : (int)Math.Round(_gpuSm),
        cpuBoost = CpuBoost, gpuBoost = GpuBoost, cap = Cap,
        healthy = Healthy, givenUp = FanSafe.Clock < GivenUpUntil ? GivenUpWhy : null,
        resets = Resets, resetAt = Resets > 0 ? (long?)new DateTimeOffset(ResetAt).ToUnixTimeMilliseconds() : null, resetWhat = ResetWhat,
    };

    volatile bool _handedBack;

    /// Stop driving the fans and leave them exactly where they are (closing: the background regulator takes over).
    /// True once no tick of ours can write any more. Restore() still works afterwards (no taker: firmware).
    public bool Freeze()
    {
        if (!Monitor.TryEnter(_l, 2000)) return false; // a stuck tick: let Restore() do the safe thing
        try { _handedBack = true; return true; }
        finally { Monitor.Exit(_l); }
    }

    int _seedCpu = -1, _seedGpu = -1;
    /// Taking over fans someone else was driving: start the smoothing at today's temperatures and the speed at what the
    /// fans spin at now (from rpm), so the first steps ramp toward the curve instead of jumping. Used on the next mode set.
    public void Seed(int? cpuT, int? gpuT, int? cpuRpm, int? gpuRpm)
    {
        static int Pct(int? rpm) => rpm is int r && r > 0 ? Math.Clamp((r - 2800) / 50, 0, 100) : -1; // inverse of ExpectedRpm
        lock (_l)
        {
            if (cpuT != null) _cpuSm = cpuT.Value;
            if (gpuT != null) _gpuSm = gpuT.Value;
            _seedCpu = Pct(cpuRpm); _seedGpu = Pct(gpuRpm);
        }
    }

    /// Fans back to the laptop's own control and never touched again by this core. Safe to call twice, from any
    /// thread (crash handler, process exit, normal shutdown), and it never throws. Unlike "set auto only if we
    /// think we changed it", it also covers Applied == null (a re-apply was pending), where the hardware may
    /// still be on our last fixed speed.
    /// True = it reads back as automatic.
    public bool Restore(int tries = 4, Func<bool> ours = null)
    {
        _handedBack = true;
        bool got = false;
        try
        {
            got = Monitor.TryEnter(_l, 2000); // a stuck telemetry tick must not stop the hand-back
            if (!_acer.Ok || !Program.Elevated) return true;
            if (!got) _acer.NewLine();
            bool ok = FanSafe.ToFirmware(_acer, m => Note?.Invoke(m), tries, Applied == "auto", ours);
            if (ok) Applied = "auto";
            return ok;
        }
        catch { return false; }
        finally { if (got) Monitor.Exit(_l); }
    }

    /// The laptop goes to sleep: its own control gets the fans, so no fixed speed runs on in a bag with nobody watching.
    /// Awake again: the next tick sets everything afresh.
    public void Sleep(bool on)
    {
        if (!on) { _paused = false; Reassert(); return; }
        if (_paused || _handedBack) return;
        _paused = true;
        bool got = false;
        try
        {
            got = Monitor.TryEnter(_l, 1000);
            // (null = to be set again: the laptop is still on what we set before)
            if (Applied != "auto" && MayWrite()) FanSafe.ToFirmware(_acer, m => Note?.Invoke(m), 2, false, MayWrite);
            Applied = null;
        }
        finally { if (got) Monitor.Exit(_l); }
    }
    public bool Asleep => _paused;
}

/// CPU max state, boost, Windows power mode, Acer thermal profile, GPU clock caps, presets.
public sealed class Power
{
    readonly Acer _acer;
    readonly Gpu _gpu;
    (uint cpuMax, uint boost, uint? gpu)? _saved;

    public Power(Acer acer, Gpu gpu) { _acer = acer; _gpu = gpu; }

    public static readonly Dictionary<string, Preset> Presets = new()
    {
        ["gamer"] = new("GAMER / OC", "turbo", "performance", 100, 2, 0, "curve", "aggressive",
            "Acer TURBO profile (factory GPU overclock + max power), Windows Best Performance, CPU 100% with aggressive boost, GPU clocks unlocked, aggressive fan curve"),
        ["silent"] = new("SILENT / RENDER", "quiet", "balanced", 99, 0, 1500, "curve", "quiet",
            "Acer QUIET profile, Windows Balanced, CPU capped at 99% (turbo boost off: much cooler, steady all-core for renders), GPU capped at 1500 MHz, quiet fan curve (idle speed until 65°C)"),
        ["eco"] = new("ECO / LOW POWER", "eco", "efficiency", 70, 0, 900, "auto", "quiet",
            "Acer ECO profile, Windows Best Power Efficiency, CPU capped at 70% with boost off, GPU capped at 900 MHz, fans on firmware auto"),
    };

    public record Preset(string Label, string Acer, string Overlay, uint CpuMax, uint Boost, uint GpuMax, string FanMode, string Curve, string Desc);

    static uint Read(Guid setting)
    {
        var scheme = PowerApi.ActiveScheme();
        var sub = PowerApi.SubProcessor;
        PowerApi.PowerReadACValueIndex(IntPtr.Zero, ref scheme, ref sub, ref setting, out var v);
        return v;
    }

    static bool Write(Guid setting, uint value)
    {
        var scheme = PowerApi.ActiveScheme();
        var sub = PowerApi.SubProcessor;
        var a = PowerApi.PowerWriteACValueIndex(IntPtr.Zero, ref scheme, ref sub, ref setting, value);
        var d = PowerApi.PowerWriteDCValueIndex(IntPtr.Zero, ref scheme, ref sub, ref setting, value);
        PowerApi.PowerSetActiveScheme(IntPtr.Zero, ref scheme);
        return a == 0 && d == 0;
    }

    public static string Overlay()
    {
        if (PowerApi.PowerGetEffectiveOverlayScheme(out var g) != 0) return null;
        if (g == PowerApi.OverlayEfficiency) return "efficiency";
        if (g == PowerApi.OverlayPerformance) return "performance";
        if (g == Guid.Empty) return "balanced";
        return "custom";
    }

    public static bool SetOverlay(string name)
    {
        var g = name switch { "efficiency" => PowerApi.OverlayEfficiency, "performance" => PowerApi.OverlayPerformance, _ => PowerApi.OverlayBalanced };
        return PowerApi.PowerSetActiveOverlayScheme(g) == 0;
    }

    public object Get() => new
    {
        overlay = Overlay(),
        cpuMax = Read(PowerApi.ProcThrottleMax),
        boost = Read(PowerApi.PerfBoostMode),
        acerProfile = _acer.Ok ? _acer.Profile() : null,
        gpuMax = _gpu.LockMax, gpuRange = new[] { 300u, _gpu.MaxClock },
        memMax = _gpu.MemLockMax, memRange = new[] { 405u, _gpu.MaxMemClock },
    };

    public string Set(string key, JsonObject a)
    {
        switch (key)
        {
            case "overlay": return SetOverlay(A.S(a, "value")) ? "ok" : "Windows refused the power mode (only works on a Balanced-based plan)";
            case "cpuMax":
                {
                    var v = (uint)Math.Clamp(A.I(a, "value", 100), 5, 100);
                    bool ok = Write(PowerApi.ProcThrottleMax, v);
                    Write(PowerApi.ProcThrottleMax1, v);
                    return ok ? "ok" : "power plan write failed";
                }
            case "boost": return Write(PowerApi.PerfBoostMode, (uint)Math.Clamp(A.I(a, "value", 2), 0, 6)) ? "ok" : "power plan write failed";
            case "acerProfile":
                if (!_acer.Ok) return "Acer interface unavailable (" + _acer.Error + ")";
                return _acer.SetProfile(A.S(a, "value")) ? "ok" : "this profile isn't supported by the firmware";
            case "gpuMax": return _gpu.LockClocks((uint)Math.Max(0, A.I(a, "value")));
            case "memMax": return _gpu.LockMemClocks((uint)Math.Max(0, A.I(a, "value")));
        }
        return "unknown setting " + key;
    }

    public List<object> ApplyPreset(Preset p)
    {
        var steps = new List<object>();
        void Step(string name, string r) => steps.Add(new { step = name, ok = r == "ok", msg = r });
        Step("Acer profile → " + p.Acer, Set("acerProfile", new JsonObject { ["value"] = p.Acer }));
        Step("Windows power mode → " + p.Overlay, Set("overlay", new JsonObject { ["value"] = p.Overlay }));
        Step($"CPU max state → {p.CpuMax}%", Set("cpuMax", new JsonObject { ["value"] = p.CpuMax }));
        Step("CPU boost → " + p.Boost, Set("boost", new JsonObject { ["value"] = p.Boost }));
        Step(p.GpuMax == 0 ? "GPU clocks → unlocked" : $"GPU clock cap → {p.GpuMax} MHz", Set("gpuMax", new JsonObject { ["value"] = p.GpuMax }));
        return steps;
    }

    /// Overheat throttle: remember current limits, clamp them, restore later.
    public void Throttle()
    {
        if (_saved != null) return;
        _saved = (Read(PowerApi.ProcThrottleMax), Read(PowerApi.PerfBoostMode), _gpu.LockMax);
        Write(PowerApi.ProcThrottleMax, 80); Write(PowerApi.ProcThrottleMax1, 80);
        Write(PowerApi.PerfBoostMode, 0);
        _gpu.LockClocks(1200);
    }

    public void Unthrottle()
    {
        if (_saved is not { } s) return;
        Write(PowerApi.ProcThrottleMax, s.cpuMax); Write(PowerApi.ProcThrottleMax1, s.cpuMax);
        Write(PowerApi.PerfBoostMode, s.boost);
        _gpu.LockClocks(s.gpu ?? 0);
        _saved = null;
    }
}

/// Overheat emergency protocol. Defaults come from this laptop's specs:
/// i5-12500H Tjmax 100C (alarm 95), RTX 3050 Ti Laptop target 87C / slowdown 97C / shutdown 100C (alarm 87).
public sealed class Overheat
{
    public bool Enabled = true, MaxFans = true, ThrottlePower;
    public int CpuLimit = 95, GpuLimit = 87, Hysteresis = 8;
    // Hard limits: always on, not settable. The adjustable limits are clamped below these (Hub, overheat.set).
    public const int HardCpu = 98, HardGpu = 95, MaxCpuLimit = 97, MaxGpuLimit = 94;
    public bool Active, Simulated;
    public bool Critical; // the hard limit tripped: fans forced to max until properly cool
    public string Reason;
    public int PeakCpu, PeakGpu;
    DateTime _coolSince, _since;
    readonly FanController _fans;
    readonly Power _power;

    public Overheat(FanController fans, Power power) { _fans = fans; _power = power; }

    /// told on a thread of its own: an app that is frozen takes nothing, and the fans must not wait for it
    void Tell() { var s = State(); ThreadPool.QueueUserWorkItem(_ => Program.Event("alarm", s)); }

    int _hotFor;
    DateTime _critCool;
    public void Tick(int? cpuT, int? gpuT)
    {
        cpuT = FanSafe.Sane(cpuT); gpuT = FanSafe.Sane(gpuT);
        // Hard net first (same limits as the background regulator's "critical"): fires at once and ignores Enabled,
        // MaxFans and the 5 s wait, so a settings change or a bad saved config can never switch it off.
        if (cpuT >= HardCpu || gpuT >= HardGpu)
        {
            _critCool = default;
            if (!Critical)
            {
                Critical = true; _fans.Override = true;
                FanSafe.Say($"OVERHEAT CRITICAL cpu {cpuT}°C gpu {gpuT}°C: fans on MAX");
                Tell();
            }
        }
        else if (Critical)
        {
            // cool = both temperatures really read and well below the hard limits; a missing reading keeps the fans on max
            bool critCool = cpuT != null && gpuT != null && cpuT < HardCpu - Hysteresis && gpuT < HardGpu - Hysteresis;
            if (!critCool) _critCool = default;
            else if (_critCool == default) _critCool = DateTime.UtcNow;
            else if ((DateTime.UtcNow - _critCool).TotalSeconds * FanSafe.Speed > 20)
            {
                Critical = false; _fans.Override = Active && MaxFans && !Simulated;
                FanSafe.Say("critical overheat cleared");
                Tell();
            }
        }
        if (Simulated) return;
        bool cpuHot = cpuT >= CpuLimit, gpuHot = gpuT >= GpuLimit;
        if (!Active)
        {
            // one hot second (launching an app does that to a laptop CPU) isn't an emergency: 5 s in a row is
            _hotFor = cpuHot || gpuHot ? _hotFor + 1 : 0;
            if (Enabled && _hotFor >= 5)
            {
                Active = true; _since = DateTime.UtcNow; _coolSince = default;
                PeakCpu = cpuT ?? 0; PeakGpu = gpuT ?? 0;
                Reason = cpuHot && gpuHot ? $"CPU {cpuT}°C + GPU {gpuT}°C" : cpuHot ? $"CPU {cpuT}°C ≥ {CpuLimit}°C" : $"GPU {gpuT}°C ≥ {GpuLimit}°C";
                if (MaxFans) _fans.Override = true;
                if (ThrottlePower) _power.Throttle();
                FanSafe.Say("OVERHEAT " + Reason);
                Tell();
            }
            return;
        }
        PeakCpu = Math.Max(PeakCpu, cpuT ?? 0); PeakGpu = Math.Max(PeakGpu, gpuT ?? 0);
        bool cool = cpuT != null && gpuT != null && cpuT < CpuLimit - Hysteresis && gpuT < GpuLimit - Hysteresis; // (a temperature we can't read is not a cool one)
        if (!Enabled) { Clear(); return; }
        if (!cool) { _coolSince = default; return; }
        if (_coolSince == default) _coolSince = DateTime.UtcNow;
        else if ((DateTime.UtcNow - _coolSince).TotalSeconds * FanSafe.Speed > 20) Clear();
    }

    public void Simulate(bool on)
    {
        Simulated = on; Active = on; Reason = on ? "SIMULATION (no hardware changes)" : null;
        Tell();
    }

    void Clear()
    {
        Active = false; Simulated = false; _hotFor = 0;
        _fans.Override = Critical; // the hard net may still be holding the fans on max
        _power.Unthrottle();
        FanSafe.Say("overheat cleared");
        Tell();
    }

    public object State() => new
    {
        enabled = Enabled, active = Active, critical = Critical, simulated = Simulated, reason = Reason, cpuLimit = CpuLimit, gpuLimit = GpuLimit,
        maxFans = MaxFans, throttle = ThrottlePower, peakCpu = PeakCpu, peakGpu = PeakGpu,
        since = Active ? (long?)new DateTimeOffset(_since).ToUnixTimeMilliseconds() : null,
    };
}
