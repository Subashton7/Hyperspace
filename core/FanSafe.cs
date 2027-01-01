using System.Runtime.InteropServices;

namespace HyperCore;

/// What everybody who touches the fans shares: the one way back to the laptop's own control, who has the fans right
/// now, and the news that Windows goes to sleep or shuts down.
static class FanSafe
{
    /// the log of whoever runs (core.log; the regulator and the guard have their own; test runs write in their folder)
    public static Action<string> Say = Log.W;

    /// Test runs only: everything below that waits goes this many times faster. Always 1 on real fans.
    public static double Speed = 1;
    public static int Ms(double seconds) => Math.Max(1, (int)(seconds * 1000 / Speed));
    /// seconds on this file's clock (sleep of the laptop included)
    public static double Clock => Environment.TickCount64 / 1000.0 * Speed;

    /// a temperature that can be real; anything else (0, 255, nothing) counts as "can't read it", never as "cool"
    public static int? Sane(int? t) => t is > 5 and < 125 ? t : null;

    /// The fans to the laptop's own control, proven by reading the mode back, with retries. True = it reads back as automatic.
    /// `ours` is asked right before every write: false = somebody else has the fans by now, so hands off.
    /// Still refused after the last try: full speed, the only other thing that is safe without anybody watching.
    /// A laptop that answers something we don't know is believed when it accepted the command: only a mode that is
    /// clearly still fixed (custom or max) counts as refused.
    public static bool ToFirmware(Acer acer, Action<string> say = null, int tries = 4, bool lookFirst = false, Func<bool> ours = null)
    {
        say ??= Say;
        if (acer == null || !acer.Ok) return false;
        if (lookFirst && acer.GetFanBehavior() == (Acer.FanAuto, Acer.FanAuto)) return true;
        bool refused = false;
        for (int i = 0; i < tries; i++)
        {
            if (i > 0) Thread.Sleep(Ms(0.25 * i));
            if (ours != null && !ours()) return false;
            bool set = acer.SetFanBehavior(Acer.FanAuto, Acer.FanAuto);
            var b = acer.GetFanBehavior();
            bool isFixed = b is { } x && (x.cpu is Acer.FanCustom or Acer.FanMax || x.gpu is Acer.FanCustom or Acer.FanMax);
            if (b != null && !isFixed && (set || b == (Acer.FanAuto, Acer.FanAuto)))
            {
                if (i > 0) say($"fans back with the laptop at try {i + 1}");
                return true;
            }
            refused = isFixed || (b != null && !set);
        }
        if (!refused) { say("fans to the laptop's own control: no answer from the fan controls, not confirmed"); return false; }
        if (ours != null && !ours()) return false;
        say("the laptop does not take the fans back: FULL SPEED instead" + (acer.SetFanBehavior(Acer.FanMax, Acer.FanMax) ? "" : " (refused too)"));
        return false;
    }

    /// The small programs whose only work is the fans go before everything else on a busy laptop. On 2026-12-25 the fan
    /// loop got its turn only every 7-18 s (38 s at worst) while the processor was at 85-90%.
    public static void GoFirst(bool wholeProcess)
    {
        try
        {
            using var p = System.Diagnostics.Process.GetCurrentProcess();
            if (wholeProcess) p.PriorityClass = System.Diagnostics.ProcessPriorityClass.High;
            else if (p.PriorityClass is System.Diagnostics.ProcessPriorityClass.BelowNormal or System.Diagnostics.ProcessPriorityClass.Idle)
                p.PriorityClass = System.Diagnostics.ProcessPriorityClass.Normal; // (a scheduled task starts below normal)
        }
        catch { }
    }
}

/// Who has the fans. A name in Windows' memory that exists for as long as the program that made it lives, however it
/// ends: nothing to clean up after a kill, and no clock that could take a slow program for a dead one.
/// Only ONE copy of the helper can have it. A second copy (the app starts one when the first is slow to answer) gets
/// nothing and writes nothing: until 0.65 it set the fans to automatic under the copy that was driving them.
static class FanOwner
{
    static string ClaimName => Regulator.N(@"Local\HYPERSPACE_CoreFans");
    static readonly object L = new();
    static Mutex _claim, _talks;
    static string TalksName => ClaimName + "_Beats";
    /// the copy that has the fans is new enough to send heartbeats (0.65 and older never do)
    public static bool CoreTalks => Exists(TalksName);
    static bool _ready;
    static double _since;

    public static bool Mine { get { lock (L) return _claim != null; } }
    /// some copy of the helper (this one included) has the fans
    public static bool CoreHas => Exists(ClaimName);
    /// another copy of the helper has them
    public static bool OtherCore => !Mine && CoreHas;

    public static bool Exists(string name)
    {
        try { if (!Mutex.TryOpenExisting(name, out var m)) return false; m.Dispose(); return true; }
        catch { return true; } // there, but not ours to look at
    }

    public static bool TryClaim()
    {
        lock (L)
        {
            if (_claim != null) return true;
            try
            {
                var m = new Mutex(false, ClaimName, out bool first);
                if (!first) { m.Dispose(); return false; }
                _claim = m; _ready = false; _since = FanSafe.Clock;
                if (!FanGuard.Mute) _talks = new Mutex(false, TalksName);
                return true;
            }
            catch { return false; }
        }
    }

    /// Ask this every tick, it never waits: true = the fans are this program's to drive. That is once it has the name AND
    /// the background regulator has let go. A regulator that hangs gets 45 s; it looks at the name before each
    /// write, so when it wakes up it stops by itself.
    public static bool Step()
    {
        if (!TryClaim()) return false;
        lock (L)
        {
            if (_claim == null) return false;
            if (_ready) return true;
            if (!Regulator.Alive || Regulator.HasYielded) return _ready = true;
            if (FanSafe.Clock - _since < 45) return false;
            FanSafe.Say("the background regulator did not let go in 45 s: driving the fans without its answer");
            return _ready = true;
        }
    }

    public static void Release() { lock (L) { try { _talks?.Dispose(); _claim?.Dispose(); } catch { } _claim = _talks = null; _ready = false; } }
}

/// Windows shuts down / signs out, or goes to sleep. Both without a visible window.
static class WindowsNews
{
    static readonly List<object> Keep = new(); // (Windows calls these: they must not be cleaned up)

    /// `last`: hear it after the other programs (the guard, which then looks at what they left behind)
    public static void OnSessionEnd(string name, Action a, bool last = false)
    {
        name = Regulator.N(name);
        if (last) try { SetProcessShutdownParameters(0x110, 0); } catch { }
        new Thread(() =>
        {
            try
            {
                WndProc proc = (h, msg, w, l) =>
                {
                    if (msg == 0x0016 /* WM_ENDSESSION */ && w != IntPtr.Zero) try { a(); } catch { }
                    return DefWindowProc(h, msg, w, l);
                };
                lock (Keep) Keep.Add(proc);
                var wc = new WNDCLASS { lpfnWndProc = proc, lpszClassName = name, hInstance = GetModuleHandle(null) };
                RegisterClass(ref wc);
                // (top level, never shown: a message-only window would not hear it)
                if (CreateWindowEx(0x80 /* WS_EX_TOOLWINDOW */, name, "", 0, 0, 0, 0, 0, IntPtr.Zero, IntPtr.Zero, wc.hInstance, IntPtr.Zero) == IntPtr.Zero) return;
                while (GetMessage(out var m, IntPtr.Zero, 0, 0) > 0) { TranslateMessage(ref m); DispatchMessage(ref m); }
            }
            catch (Exception e) { FanSafe.Say("session watch: " + e.Message); }
        }) { IsBackground = true, Name = "session" }.Start();
    }

    /// true = going to sleep (Windows waits about 2 s for the answer), false = awake again
    public static void OnSleep(Action<bool> a)
    {
        try
        {
            SleepProc proc = (_, type, _) =>
            {
                try { if (type == 4 /* suspend */) a(true); else if (type is 7 or 18 /* resume */) a(false); } catch { }
                return 0;
            };
            var p = new SleepParams { Callback = Marshal.GetFunctionPointerForDelegate(proc) };
            var mem = Marshal.AllocHGlobal(Marshal.SizeOf<SleepParams>()); // (for as long as the program runs)
            Marshal.StructureToPtr(p, mem, false);
            lock (Keep) Keep.Add(proc);
            if (PowerRegisterSuspendResumeNotification(2 /* callback */, mem, out _) != 0) FanSafe.Say("sleep watch: Windows refused");
        }
        catch (Exception e) { FanSafe.Say("sleep watch: " + e.Message); }
    }

    /// dev checks: tells the _TEST windows (never the real ones, they have other names) that Windows shuts down
    public static int TestSessionEnd(params string[] names)
    {
        int n = 0;
        foreach (var x in names)
        {
            var h = Regulator.Testing ? FindWindow(Regulator.N(x), null) : IntPtr.Zero;
            if (h != IntPtr.Zero && PostMessage(h, 0x0016, (IntPtr)1, IntPtr.Zero)) n++;
        }
        return n;
    }
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindow(string cls, string title);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);

    [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate uint SleepProc(IntPtr ctx, uint type, IntPtr setting);
    [StructLayout(LayoutKind.Sequential)] struct SleepParams { public IntPtr Callback, Context; }
    [DllImport("powrprof.dll")] static extern uint PowerRegisterSuspendResumeNotification(uint flags, IntPtr recipient, out IntPtr handle);
    [DllImport("kernel32.dll")] static extern bool SetProcessShutdownParameters(uint level, uint flags);

    delegate IntPtr WndProc(IntPtr h, uint msg, IntPtr w, IntPtr l);
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct WNDCLASS { public uint style; public WndProc lpfnWndProc; public int cbClsExtra, cbWndExtra; public IntPtr hInstance, hIcon, hCursor, hbrBackground; public string lpszMenuName, lpszClassName; }
    [StructLayout(LayoutKind.Sequential)] struct MSG { public IntPtr hwnd; public uint message; public IntPtr w, l; public uint time; public int x, y; }
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern ushort RegisterClass(ref WNDCLASS wc);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr CreateWindowEx(uint ex, string cls, string name, uint style, int x, int y, int w, int h, IntPtr parent, IntPtr menu, IntPtr inst, IntPtr p);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr DefWindowProc(IntPtr h, uint msg, IntPtr w, IntPtr l);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr GetModuleHandle(string name);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetMessage(out MSG msg, IntPtr hwnd, uint min, uint max);
    [DllImport("user32.dll")] static extern bool TranslateMessage(ref MSG msg);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr DispatchMessage(ref MSG msg);
}
