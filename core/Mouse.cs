using System.Runtime.InteropServices;
using System.Text.Json.Nodes;

namespace HyperCore;

/// PHONE MOUSE (2026-12-07): the phone moves, clicks and scrolls this laptop's mouse. Only the laptop's Node side
/// (src/phone-mouse.js) calls this, after it has checked the PHONE MOUSE switch, the paired phone's token and the
/// origin; this file only injects, and never trusts what it is given:
///   - movement, wheel and the two buttons; a place on a monitor ("a", PHONE SCREEN: a tap on the live picture), always as
///     a fraction of that monitor and never outside it; and, only when the call says keys = true (the KEYBOARD switch in
///     PHONE LINK), text and a fixed list of named keys. A key goes down and up in the same call, so none can stay stuck.
///   - every number is checked and clamped again here; an unknown button or a malformed op is skipped
///   - a button is only pressed when it is up and only released when it is down (a repeat does nothing)
///   - a button that is held with no word from the phone for 3 s is let go (a watchdog), and every exit path releases it:
///     the phone leaving, the switch going off, HyperCore being told to stop, and the process ending normally.
///     A hard kill of HyperCore (taskkill /F, power loss) cannot be caught: Windows then drops the held button itself
///     only when the session ends, so that one case can leave a button down until the next click.
/// Calls arrive one at a time and in order (the Node side keeps one call in flight), but the lock makes this safe anyway.
/// Test mode: with HS_TEST_MOUSE_LOG=<file> in the environment nothing is injected; each event is written to that file.
public static class Mouse
{
    // ---- Win32 (declared here: the ones in Native.cs are private to their class) ----
    [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx, dy; public uint mouseData, dwFlags, time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort wVk, wScan; public uint dwFlags, time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Explicit)] struct MK { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
    [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public MK u; } // (type 0 = mouse, 1 = keyboard; 40 bytes on 64-bit, as Windows expects)
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int l, t, r, b; }
    delegate bool MonProc(IntPtr mon, IntPtr dc, ref RECT r, IntPtr data);
    [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr dc, IntPtr clip, MonProc cb, IntPtr data);
    [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr ctx);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    public static readonly IntPtr PerMonitorV2 = new(-4); // physical pixels, whatever the display scaling
    [StructLayout(LayoutKind.Sequential)] struct POINT { public int x, y; }
    [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] inputs, int size);
    [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT p);
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(POINT p);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint flags);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out int pid);
    [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    [DllImport("advapi32.dll", SetLastError = true)] static extern bool OpenProcessToken(IntPtr proc, uint access, out IntPtr token);
    [DllImport("advapi32.dll", SetLastError = true)] static extern bool GetTokenInformation(IntPtr token, int cls, out int value, int len, out int ret);

    const uint MOVE = 0x1, LDOWN = 0x2, LUP = 0x4, RDOWN = 0x8, RUP = 0x10, WHEEL = 0x800, HWHEEL = 0x1000, ABS = 0x8000 | 0x4000 | MOVE; // (ABS: a place on the whole desktop, all monitors)
    const uint KEYUP = 0x2, UNICODE = 0x4, EXTENDED = 0x1;
    const int MaxText = 64;
    // the only keys a phone can name (combinations are pressed and let go as one)
    static readonly Dictionary<string, ushort[]> Named = new()
    {
        ["enter"] = new ushort[] { 0x0D }, ["back"] = new ushort[] { 0x08 }, ["tab"] = new ushort[] { 0x09 }, ["esc"] = new ushort[] { 0x1B }, ["del"] = new ushort[] { 0x2E },
        ["left"] = new ushort[] { 0x25 }, ["up"] = new ushort[] { 0x26 }, ["right"] = new ushort[] { 0x27 }, ["down"] = new ushort[] { 0x28 },
        ["home"] = new ushort[] { 0x24 }, ["end"] = new ushort[] { 0x23 }, ["pgup"] = new ushort[] { 0x21 }, ["pgdn"] = new ushort[] { 0x22 }, ["win"] = new ushort[] { 0x5B },
        ["copy"] = new ushort[] { 0x11, 0x43 }, ["cut"] = new ushort[] { 0x11, 0x58 }, ["paste"] = new ushort[] { 0x11, 0x56 }, ["undo"] = new ushort[] { 0x11, 0x5A },
        ["all"] = new ushort[] { 0x11, 0x41 }, ["save"] = new ushort[] { 0x11, 0x53 }, ["alttab"] = new ushort[] { 0x12, 0x09 },
    };
    static readonly HashSet<ushort> Ext = new() { 0x25, 0x26, 0x27, 0x28, 0x24, 0x23, 0x21, 0x22, 0x2E, 0x5B };
    const int MaxOps = 200, MaxMove = 1000, MaxWheel = 120 * 40;
    const long DeadmanMs = 3000;

    static readonly object Gate = new();
    static bool _l, _r;          // buttons this class holds down right now
    static bool _blockL, _blockR; // a press that was refused (admin window): its release is refused too
    static long _touched = Environment.TickCount64;
    static Timer _dog;
    static long _switched = long.MinValue / 2;  // when a click or key that may bring another window to the front went out
    const int SettleMs = 150, SettleMax = 1200; // Windows needs a moment before the new window IS the one in front
    static readonly HashSet<string> Stays = new() { "back", "del", "left", "up", "right", "down", "home", "end", "pgup", "pgdn", "copy", "cut", "paste", "undo", "all" };
    static readonly string TestLog = Environment.GetEnvironmentVariable("HS_TEST_MOUSE_LOG");

    static Mouse()
    {
        // normal exit (HyperCore told to stop, Windows shutting down): never leave a button down
        AppDomain.CurrentDomain.ProcessExit += (_, _) => { try { ReleaseAll("exit"); } catch { } };
    }

    /// The Hub's one entry point: mouse.do / mouse.release / mouse.alive.
    public static object Handle(string cmd, JsonObject a)
    {
        switch (cmd)
        {
            case "mouse.do": return Do(a);
            case "mouse.release": return new { ok = true, released = ReleaseAll("phone gone") };
            case "mouse.alive": lock (Gate) { _touched = Environment.TickCount64; return new { ok = true, held = Held() }; }
        }
        throw new Exception("unknown command " + cmd);
    }

    static string Held() => (_l ? "l" : "") + (_r ? "r" : "");

    static bool Num(JsonNode n, out double v)
    {
        v = 0;
        return n is JsonValue j && j.TryGetValue<double>(out v) && double.IsFinite(v);
    }
    static int Clamp(double v, int lim) => (int)Math.Clamp(Math.Round(v), -lim, lim);

    /// Every monitor in physical pixels, the main one (it sits at 0,0) first, then left to right. The order IS the monitor number.
    public static List<RECT> Monitors()
    {
        var list = new List<RECT>();
        var t = TestLog == null ? null : Environment.GetEnvironmentVariable("HS_TEST_MONITORS"); // "l,t,r,b;l,t,r,b"
        if (t != null) foreach (var m in t.Split(';')) { var v = m.Split(',').Select(int.Parse).ToArray(); list.Add(new RECT { l = v[0], t = v[1], r = v[2], b = v[3] }); }
        else
        {
            var old = SetThreadDpiAwarenessContext(PerMonitorV2);
            try { EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, (IntPtr _, IntPtr _, ref RECT r, IntPtr _) => { list.Add(r); return true; }, IntPtr.Zero); }
            finally { SetThreadDpiAwarenessContext(old); }
        }
        return list.OrderBy(m => m.l == 0 && m.t == 0 ? 0 : 1).ThenBy(m => m.l).ThenBy(m => m.t).ToList();
    }

    /// x, y = 0..1 across monitor n -> what SendInput wants (0..65535 across all monitors). False when there is no such monitor.
    static bool Place(double x, double y, int n, out int ax, out int ay)
    {
        ax = ay = 0;
        var all = Monitors();
        if (n < 0 || n >= all.Count) return false;
        var m = all[n];
        int vl = all.Min(q => q.l), vt = all.Min(q => q.t), vw = all.Max(q => q.r) - vl, vh = all.Max(q => q.b) - vt;
        if (vw <= 0 || vh <= 0) return false;
        int px = m.l + (int)Math.Min(m.r - m.l - 1, Math.Clamp(x, 0, 1) * (m.r - m.l)), py = m.t + (int)Math.Min(m.b - m.t - 1, Math.Clamp(y, 0, 1) * (m.b - m.t));
        ax = (int)((px - vl + 0.5) * 65536 / vw); ay = (int)((py - vt + 0.5) * 65536 / vh); // (the middle of the pixel, so rounding never lands next to it)
        return true;
    }

    static INPUT Key(ushort vk, ushort scan, uint flags) => new() { type = 1, u = new MK { ki = new KEYBDINPUT { wVk = vk, wScan = scan, dwFlags = flags } } };

    /// args: ops = [["a",x,y,monitor] (x, y 0..1) | ["t",text] | ["k",name] (both only with keys = true) | ["m",dx,dy] | ["w",vertical,horizontal] | ["d","l"|"r"] | ["u","l"|"r"], ...], admin = true lets a press reach a window that runs as admin
    static object Do(JsonObject a)
    {
        var ops = a["ops"] as JsonArray;
        if (ops == null) throw new Exception("no ops");
        if (ops.Count > MaxOps) throw new Exception("too many ops");
        bool admin = a["admin"] is JsonValue av && av.TryGetValue<bool>(out var ab) && ab;
        bool keys = a["keys"] is JsonValue yv && yv.TryGetValue<bool>(out var yb) && yb;
        int waited = 0, applied = 0, skipped = 0, blocked = 0;
        lock (Gate)
        {
            _touched = Environment.TickCount64;
            EnsureDog();
            var batch = new List<INPUT>();
            foreach (var node in ops)
            {
                var op = node as JsonArray;
                string k = op != null && op.Count >= 1 && op[0] is JsonValue kv && kv.TryGetValue<string>(out var ks) ? ks : null;
                if (k == "m" && op.Count == 3 && Num(op[1], out var dx) && Num(op[2], out var dy))
                {
                    int x = Clamp(dx, MaxMove), y = Clamp(dy, MaxMove);
                    if (x != 0 || y != 0) batch.Add(Mk(MOVE, x, y, 0));
                    applied++;
                }
                else if (k == "a" && op.Count == 4 && Num(op[1], out var px) && Num(op[2], out var py) && Num(op[3], out var pm))
                {
                    if (pm != Math.Floor(pm) || !Place(px, py, (int)Math.Clamp(pm, -1, 99), out int ax, out int ay)) { skipped++; continue; }
                    batch.Add(Mk(ABS, ax, ay, 0));
                    applied++;
                }
                else if ((k == "t" || k == "k") && op.Count == 2 && op[1] is JsonValue tv && tv.TryGetValue<string>(out var word))
                {
                    if (!keys) { skipped++; continue; }
                    var add = new List<INPUT>();
                    if (k == "k")
                    {
                        if (!Named.TryGetValue(word, out var vks)) { skipped++; continue; }
                        foreach (var vk in vks) add.Add(Key(vk, 0, Ext.Contains(vk) ? EXTENDED : 0));
                        foreach (var vk in vks.Reverse()) add.Add(Key(vk, 0, KEYUP | (Ext.Contains(vk) ? EXTENDED : 0)));
                    }
                    else
                    {
                        if (word.Length > MaxText) { skipped++; continue; }
                        foreach (var c in word) if (!char.IsControl(c)) { add.Add(Key(0, c, UNICODE)); add.Add(Key(0, c, UNICODE | KEYUP)); }
                    }
                    if (add.Count == 0) { skipped++; continue; }
                    if (Program.Elevated && !admin)
                    {
                        if (batch.Count > 0) { Inject(batch); batch.Clear(); } // (a click before this may have changed the window in front)
                        int rest = (int)Math.Clamp(_switched + SettleMs - Environment.TickCount64, 0, SettleMs);
                        if (rest > 0 && waited + rest > SettleMax) { blocked++; continue; }
                        if (rest > 0) { Thread.Sleep(rest); waited += rest; }
                        if (TypingIntoAdminWindow()) { blocked++; continue; }
                    }
                    batch.AddRange(add);
                    if (k == "k" ? !Stays.Contains(word) : word.Contains(' ')) _switched = Environment.TickCount64;
                    applied++;
                }
                else if (k == "w" && op.Count == 3 && Num(op[1], out var wv) && Num(op[2], out var wh))
                {
                    int v = Clamp(wv, MaxWheel), h = Clamp(wh, MaxWheel);
                    if ((v != 0 || h != 0) && Program.Elevated && !admin)
                    {
                        // the pointer must be where the phone has put it before the window under it is judged
                        if (batch.Count > 0) { Inject(batch); batch.Clear(); }
                        if (TargetIsAdminWindow()) { blocked++; continue; }
                    }
                    if (v != 0) batch.Add(Mk(WHEEL, 0, 0, v));
                    if (h != 0) batch.Add(Mk(HWHEEL, 0, 0, h));
                    applied++;
                }
                else if ((k == "d" || k == "u") && op.Count == 2 && op[1] is JsonValue bv && bv.TryGetValue<string>(out var b) && (b == "l" || b == "r"))
                {
                    bool left = b == "l", down = k == "d";
                    ref bool held = ref (left ? ref _l : ref _r);
                    ref bool refused = ref (left ? ref _blockL : ref _blockR);
                    if (down)
                    {
                        if (held || refused) { skipped++; continue; } // already down: a repeat does nothing
                        if (Program.Elevated && !admin)
                        {
                            // moves queued before this press are applied FIRST, so the check sees the pointer where it really is
                            if (batch.Count > 0) { Inject(batch); batch.Clear(); }
                            if (TargetIsAdminWindow()) { refused = true; blocked++; continue; }
                        }
                        held = true;
                        _switched = Environment.TickCount64; // (a press alone can bring another window forward)
                        batch.Add(Mk(left ? LDOWN : RDOWN, 0, 0, 0));
                    }
                    else
                    {
                        if (refused) { refused = false; continue; }
                        if (!held) { skipped++; continue; }
                        held = false;
                        _switched = Environment.TickCount64;
                        batch.Add(Mk(left ? LUP : RUP, 0, 0, 0));
                    }
                    applied++;
                }
                else skipped++;
            }
            if (batch.Count > 0) Inject(batch);
            return new { ok = true, applied, skipped, blocked, held = Held() };
        }
    }

    /// Lets go of every button this class holds. Safe to call any number of times, from any thread.
    public static string ReleaseAll(string why)
    {
        lock (Gate)
        {
            var batch = new List<INPUT>();
            if (_l) batch.Add(Mk(LUP, 0, 0, 0));
            if (_r) batch.Add(Mk(RUP, 0, 0, 0));
            string was = Held();
            _l = _r = _blockL = _blockR = false;
            if (batch.Count > 0) { Inject(batch); _switched = Environment.TickCount64; try { Log.W($"mouse: released '{was}' ({why})"); } catch { } }
            return was;
        }
    }

    static void EnsureDog()
    {
        if (_dog != null) return;
        _dog = new Timer(_ =>
        {
            try { if ((_l || _r) && Environment.TickCount64 - _touched > DeadmanMs) ReleaseAll("no word from the phone for 3 s"); } catch { }
        }, null, 500, 500);
    }

    static INPUT Mk(uint flags, int dx, int dy, int data) => new() { type = 0, u = new MK { mi = new MOUSEINPUT { dx = dx, dy = dy, mouseData = unchecked((uint)data), dwFlags = flags } } };

    static void Inject(List<INPUT> batch)
    {
        if (TestLog != null)
        {
            var lines = new List<string>();
            foreach (var i in batch)
            {
                if (i.type == 1) { var q = i.u.ki; lines.Add($"K {((q.dwFlags & KEYUP) != 0 ? "up" : "down")} {((q.dwFlags & UNICODE) != 0 ? "u" + q.wScan : "v" + q.wVk)}"); continue; }
                uint f = i.u.mi.dwFlags;
                if (f == ABS) { lines.Add($"A {i.u.mi.dx} {i.u.mi.dy}"); continue; }
                lines.Add(f == MOVE ? $"M {i.u.mi.dx} {i.u.mi.dy}" : f == WHEEL ? $"W {unchecked((int)i.u.mi.mouseData)} 0" : f == HWHEEL ? $"W 0 {unchecked((int)i.u.mi.mouseData)}"
                    : f == LDOWN ? "D l" : f == LUP ? "U l" : f == RDOWN ? "D r" : "U r");
            }
            File.AppendAllLines(TestLog, lines);
            return;
        }
        var arr = batch.ToArray();
        SendInput((uint)arr.Length, arr, Marshal.SizeOf<INPUT>());
    }

    /// Is the window under the pointer one that runs as admin? (Only asked when HyperCore itself is elevated: a normal-rights
    /// helper cannot click into an admin window anyway, Windows ignores it.) Fails CLOSED: when the window's owner can't be
    /// worked out, it counts as an admin window and the press is refused (releases always go through).
    static bool TargetIsAdminWindow()
    {
        if (TestLog != null)
        {
            var u = Environment.GetEnvironmentVariable("HS_TEST_MOUSE_ADMIN_UNDER");
            if (u == "moved") return File.ReadAllText(TestLog).Contains("M "); // an admin window sits wherever the pointer has been moved to: only true once the moves were applied
            return u == "1";
        }
        try
        {
            if (!GetCursorPos(out var p)) return true;
            return IsAdminWindow(WindowFromPoint(p));
        }
        catch { return true; }
    }
    static bool TypingIntoAdminWindow()
    {
        if (TestLog != null) return Environment.GetEnvironmentVariable("HS_TEST_MOUSE_ADMIN_UNDER") == "1";
        try { return IsAdminWindow(GetForegroundWindow()); } catch { return true; }
    }
    static bool IsAdminWindow(IntPtr h)
    {
        try
        {
            if (h == IntPtr.Zero) return true;
            var top = GetAncestor(h, 2);
            GetWindowThreadProcessId(top != IntPtr.Zero ? top : h, out int pid);
            if (pid <= 0) return true;
            if (pid == Environment.ProcessId) return false;
            var ph = OpenProcess(0x1000, false, pid); // PROCESS_QUERY_LIMITED_INFORMATION
            if (ph == IntPtr.Zero) return true;
            try
            {
                if (!OpenProcessToken(ph, 0x8, out var tok)) return true; // TOKEN_QUERY
                try { return !GetTokenInformation(tok, 20, out int elevated, 4, out _) || elevated != 0; } // TokenElevation
                finally { CloseHandle(tok); }
            }
            finally { CloseHandle(ph); }
        }
        catch { return true; }
    }
}
