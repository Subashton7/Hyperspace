using System.Collections.Concurrent;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json.Nodes;
using Microsoft.Win32;
using Microsoft.Win32.SafeHandles;

namespace HyperCore;

/// HYPERSPACE Watch, hsw/1 contract section 10 (TEST MODE): packets over the watch's USB cable. This file only carries
/// packets; who the watch is, the keys and everything sealed are the app's (modules/watch/cable.js + hsw.js).
///
///   hsw.cable.start { hello, known, again }   look for the watch from now on; hello = the text of our 'H' packet ("HSWLAPTOP 1 ...").
///                               known = ids of the watches that are linked here (6 hex each), again = LOOK AGAIN was pressed: listen
///                               once more to what was left alone. Safe to call again and again. Answers { on, open, now }.
///   hsw.cable.send  { p: [[type, base64], ...] }   whole packets, in this order. The caller waits for the answer before the
///                               next call: calls are handled on several threads and could overtake each other.
///   hsw.cable.stop              lets go of the port before it answers
///   events "hsw.cable"          { st: "open" | "closed" | "left", why }, { p: [type, base64] }, a 'B' also with chip = which chip this is
///                               (see ChipOf; "" = can't tell), { st: "out", chip } = a watch that had talked was unplugged, and, only when it changes,
///                               { st: "now", why }: none (nothing plugged in) busy (another program has the port) fault (Windows can't open
///                               it) listen (open, no watch heard yet) open (a watch talks) silent (a known watch says nothing: listened to
///                               again every 10 s) other (something unknown says nothing: left alone) restarts (opening it restarts it)
///
/// Rules: only a serial port of USB 303A:1001 that is plugged in right now. DTR and RTS stay off (on that chip they are the
/// reset and "start in download mode" lines). After opening it only LISTENS until a good 'B' came; none in time = close it
/// and leave that device alone until it is plugged in again or the person presses LOOK AGAIN, so somebody else's ESP32 is never written
/// to. 'H' is answered here and not by the app, whose main thread can be busy for longer than the 3.5 s a watch waits.
/// Only a KNOWN watch is listened to again by itself: one that said a good 'B' in this run, or whose chip number (its USB serial number)
/// gives the id of a watch that is linked here. For 1.8 s out of every 12, because that long the port is taken: an upload that has begun
/// holds the port itself and is not disturbed, and when it restarts the board the port is left alone for 8 s more.
/// An 'O' the app does not take up within 3 s, and a session that is running when HyperCore stops, end with 'C' "wait": the watch then
/// tries again instead of counting a failure. The device names here hold the chip's number: never in a log, an event or an answer.
/// A port that is open but has gone silent for 15 s (the laptop slept, Windows lost the device under it) is closed and opened anew.
/// One thread owns the port: the app's calls only ever put something in a queue. No packet's content is ever logged.
public static class WatchCable
{
    public const int MaxPayload = 512;
    const int MaxQueue = 256, LoopMs = 8;

    /// What the loop needs from Windows; the self-test hands in a pretend one.
    public interface IPort : IDisposable
    {
        int Read(byte[] buf);                 // what is there, waiting a few ms at most; 0 = nothing; throws when it is unplugged
        void Write(byte[] buf, int n);        // all of it, or it throws
    }
    public sealed class PortBusy : IOException { }  // Open: another program has it (anything else = Windows can't open it)
    /// One plugged-in device: Windows' name for it, its COM name, and the watch id that goes with its chip number ("" = can't tell).
    public readonly record struct Dev(string Id, string Port, string Wid, string Serial = "");
    public sealed class Env
    {
        public Func<List<Dev>> Find = FindPorts;
        public Func<string, IPort> Open = name => new Win32Port(name);
        public Action<object> Say = o => Program.Event("hsw.cable", o);
        public int ListenMs = 6000, KnownListenMs = 20000, ScanMs = 1000, RetryMs = 2000, BackMs = 5000, BeatMs = 200;
        public int AgainMs = 10000, AgainListenMs = 1800, QuietMs = 6000, AnswerMs = 3000, BoardMs = 8000, ReopenMs = 15000, OutMs = 4000;
    }

    // ---------- packets ----------
    static readonly uint[] Table = MakeTable();
    static uint[] MakeTable()
    {
        var t = new uint[256];
        for (uint i = 0; i < 256; i++) { uint c = i; for (int k = 0; k < 8; k++) c = (c & 1) != 0 ? 0xEDB88320u ^ (c >> 1) : c >> 1; t[i] = c; }
        return t;
    }
    public static uint Crc(ReadOnlySpan<byte> b) { uint c = 0xFFFFFFFF; foreach (var x in b) c = Table[(c ^ x) & 255] ^ (c >> 8); return ~c; }

    public static byte[] Pack(byte type, byte[] p)
    {
        if (p.Length > MaxPayload) throw new ArgumentException("packet too long");
        var b = new byte[p.Length + 9];
        b[0] = 0xC5; b[1] = 0x5A; b[2] = type; b[3] = (byte)p.Length; b[4] = (byte)(p.Length >> 8);
        p.CopyTo(b, 5);
        BitConverter.TryWriteBytes(b.AsSpan(5 + p.Length), Crc(b.AsSpan(2, 3 + p.Length)));
        return b;
    }

    /// Finds the packets between the watch's log lines. A wrong length or checksum costs one byte, never a good packet behind it.
    public sealed class Reader
    {
        readonly byte[] _b = new byte[4096]; int _n;
        public void Feed(byte[] src, int len, Action<byte, byte[]> got)
        {
            int at = 0;
            while (at < len)
            {
                int take = Math.Min(len - at, _b.Length - _n);
                Buffer.BlockCopy(src, at, _b, _n, take); _n += take; at += take;
                Scan(got);
            }
        }
        void Scan(Action<byte, byte[]> got)
        {
            int i = 0;
            while (i < _n)
            {
                if (_b[i] != 0xC5) { i++; continue; }
                if (_n - i < 5) { if (_n - i > 1 && _b[i + 1] != 0x5A) { i++; continue; } break; }
                int len = _b[i + 3] | _b[i + 4] << 8;
                if (_b[i + 1] != 0x5A || len > MaxPayload || "BHODCA".IndexOf((char)_b[i + 2]) < 0) { i++; continue; }
                if (_n - i < len + 9) break;
                if (BitConverter.ToUInt32(_b, i + 5 + len) != Crc(_b.AsSpan(i + 2, 3 + len))) { i++; continue; }
                got(_b[i + 2], _b.AsSpan(i + 5, len).ToArray());
                i += len + 9;
            }
            if (i > 0) { Buffer.BlockCopy(_b, i, _b, 0, _n - i); _n -= i; }
        }
    }
    static readonly System.Text.RegularExpressions.Regex HelloRe = new(@"^HSWCABLE 1 [0-9a-f]{6} [\x21-\x7e]{1,16} [\x21-\x7e]{1,16}$");
    static bool GoodB(byte t, byte[] p) => t == 'B' && p.Length <= 80 && HelloRe.IsMatch(Encoding.ASCII.GetString(p));

    // ---------- the one thread ----------
    sealed class Loop
    {
        readonly Env _e; readonly Thread _t; readonly ManualResetEventSlim _halt = new(false);
        readonly ConcurrentQueue<byte[]> _q = new();
        volatile byte[] _hello; volatile bool _open, _again; volatile string _now = ""; volatile string[] _linked = Array.Empty<string>();
        public Loop(Env e, byte[] hello, string[] linked = null) { _e = e; _hello = hello; if (linked != null) _linked = linked; _t = new Thread(Run) { IsBackground = true, Name = "watch-cable" }; _t.Start(); }
        public bool Open => _open;
        public string Now => _now;
        public void Hello(byte[] h, string[] linked = null) { _hello = h; if (linked != null) _linked = linked; }
        public void Again() => _again = true;
        public bool Send(List<byte[]> l) { if (!_open || _q.Count + l.Count > MaxQueue) return false; foreach (var b in l) _q.Enqueue(b); return true; }
        public void Stop() { _halt.Set(); if (Thread.CurrentThread != _t) _t.Join(3000); }
        void Tell(string now) { if (now == _now) return; _now = now; Log.W("watch cable: " + now); _e.Say(new { st = "now", why = now }); }

        void Run()
        {
            var alone = new Dictionary<string, (string why, long next)>(); // left alone: "silent" (a known watch: again at next) | "other" | "restarts"
            var known = new HashSet<string>();             // had a good 'B' in this run: a restarted watch may take a while to say it again
            var pause = new Dictionary<string, (long until, string why)>(); // not again before this moment, and what that is called meanwhile
            var broke = new Dictionary<string, (long at, int n)>();
            var busy = new Dictionary<string, long>();     // when another program had it last
            var were = new HashSet<string>();              // there at the last look
            var watches = new Dictionary<string, (string chip, long gone)>(); // said a good 'B': which chip, and since when it isn't there
            long T() => Environment.TickCount64;
            // opening it is what restarts it: one more such time, and after three it is left alone
            bool Broke(string d, int lo)
            {
                int n = Math.Max(lo, broke.TryGetValue(d, out var b) && T() - b.at < 60000 ? b.n + 1 : 1);
                broke[d] = (T(), n);
                if (n < 3) return false;
                alone[d] = ("restarts", 0); _e.Say(new { st = "left", why = "restarts" }); return true;
            }
            // Unplugged = not there for a moment, not just a board that started again.
            void Out(List<Dev> now)
            {
                foreach (var k in watches.Keys.ToList())
                {
                    if (now.Any(d => d.Id == k)) { watches[k] = (watches[k].chip, 0); continue; }
                    if (watches[k].gone == 0) watches[k] = (watches[k].chip, T());
                    else if (T() - watches[k].gone >= _e.OutMs) { _e.Say(new { st = "out", watches[k].chip }); watches.Remove(k); }
                }
            }
            while (!_halt.IsSet)
            {
                List<Dev> now; bool looked = true;
                try { now = _e.Find(); } catch { now = new(); looked = false; }
                if (looked) Out(now);
                if (_again)
                {
                    _again = false; alone.Clear(); pause.Clear();
                    foreach (var d in broke.Keys.ToList()) broke[d] = (broke[d].at, Math.Min(broke[d].n, 2)); // (one that restarts gets one more try, not three)
                }
                bool Known(Dev d) => known.Contains(d.Id) || (d.Wid != "" && _linked.Contains(d.Wid));
                now = now.OrderByDescending(Known).ToList();   // the watch of this laptop first, whatever else is plugged in
                // Plugged in again = it was really gone at one look. A device that vanished right after WE opened it is not forgiven that
                // way (see Broke): it would be restarted by us over and over.
                foreach (var d in alone.Keys.Where(d => !now.Any(x => x.Id == d) && !(broke.TryGetValue(d, out var b) && b.n >= 3 && T() - b.at < 60000)).ToList()) alone.Remove(d);
                // Another program had it a moment ago and now it is new here: an upload restarts the board, more than once. Stay out of its way.
                foreach (var d in now) if (!were.Contains(d.Id) && busy.TryGetValue(d.Id, out var had) && T() - had < 15000) pause[d.Id] = (T() + _e.BoardMs, "busy");
                were = now.Select(d => d.Id).ToHashSet();
                foreach (var d in now)
                {
                    if (_halt.IsSet) break;
                    string dev = d.Id; bool know = Known(d), again = false;
                    if (alone.TryGetValue(dev, out var left)) { if (left.why != "silent" || !know || T() < left.next) continue; again = true; }
                    if (pause.TryGetValue(dev, out var p0) && T() < p0.until) continue;
                    IPort p;
                    try { p = _e.Open(d.Port); }
                    catch (PortBusy) { busy[dev] = T(); pause[dev] = (T() + _e.RetryMs, "busy"); continue; } // an upload or a serial window has it
                    catch { pause[dev] = (T() + _e.RetryMs, "fault"); continue; }
                    if (!again) Tell("listen");                // (every 10 s "listening" and back would be noise)
                    long from = T(); bool said, booted;
                    string why;
                    try { why = Talk(p, again ? _e.AgainListenMs : known.Contains(dev) ? _e.KnownListenMs : _e.ListenMs, d.Serial, out said, out booted); } finally { try { p.Dispose(); } catch { } }
                    if (said) { known.Add(dev); alone.Remove(dev); watches[dev] = (ChipOf(_hello, d.Serial), 0); if (why == "lost") try { Out(_e.Find()); } catch { } }
                    if (why == "stop") break;
                    if (why == "quiet") { alone[dev] = ("silent", T() + _e.RetryMs); continue; } // (a fresh port in a moment, then every 10 s: it is a known one)
                    if (why == "silent")
                    {
                        if (booted && Broke(dev, 0)) continue; // it started up right after we opened it, and says nothing
                        alone[dev] = (know ? "silent" : "other", T() + _e.AgainMs);
                        if (!again) _e.Say(new { st = "left", why = "silent" });
                        continue;
                    }
                    pause[dev] = (T() + _e.RetryMs, "listen");
                    // it broke off. Three times within a few seconds of opening: opening is what breaks it, so stop doing that
                    if (T() - from < _e.BackMs && !said) Broke(dev, 0);
                }
                if (_halt.IsSet) break;
                Tell(now.Count == 0 ? "none" : alone.TryGetValue(now[0].Id, out var l) ? l.why : pause.TryGetValue(now[0].Id, out var w) ? w.why : "listen");
                _halt.Wait(_e.ScanMs);
            }
        }

        static readonly byte[] BootText = Encoding.ASCII.GetBytes("ESP-ROM:"); // the first thing this chip says when it starts

        string Talk(IPort p, int listenMs, string serial, out bool said, out bool booted)
        {
            var rd = new Reader(); var buf = new byte[4096]; bool good = false, boot = false; long lastB = long.MinValue / 2; long from = Environment.TickCount64;
            string why = null; var tail = new byte[BootText.Length]; int sid = -1, dead = -1; long owed = 0; // the running session; one we ended ourselves; since when the app owes it an answer
            byte[] Wait() => Pack((byte)'C', new[] { (byte)sid }.Concat(Encoding.ASCII.GetBytes("wait")).ToArray());
            void Got(byte t, byte[] d)
            {
                if (GoodB(t, d))
                {
                    // a real watch says it once a second; a device that shouts doesn't get to keep the app busy
                    if (Environment.TickCount64 - lastB < _e.BeatMs) return;
                    lastB = Environment.TickCount64;
                    if (!good) { good = true; while (_q.TryDequeue(out _)) { } _open = true; Log.W("watch cable: a watch answered"); _e.Say(new { st = "open", why = "" }); }
                    Tell("open");
                    _q.Enqueue(_hello);
                }
                else if (!good || t == 'B' || t == 'H') return;
                if (t == 'O' && d.Length > 0) { sid = d[0]; dead = -1; owed = Environment.TickCount64; }
                if (t == 'C' && d.Length > 0 && d[0] == sid) { sid = -1; owed = 0; }
                var pk = new[] { ((char)t).ToString(), Convert.ToBase64String(d) };
                // (a 'B' with another id than this chip's own: no chip goes with it, and nothing is ever linked by itself then)
                if (t == 'B') _e.Say(new { p = pk, chip = WidOf(serial) == Encoding.ASCII.GetString(d, 11, 6) ? ChipOf(_hello, serial) : "" });
                else _e.Say(new { p = pk });
            }
            void Put(byte[] b) // one packet of ours
            {
                if (b[2] is (byte)'D' or (byte)'C')
                {
                    if (b.Length < 10 || b[5] == dead) return;
                    if (b[5] == sid) { owed = 0; if (b[2] == 'C') sid = -1; }
                }
                p.Write(b, b.Length);
            }
            try
            {
                while (why == null)
                {
                    if (_halt.IsSet)
                    {
                        why = "stop";
                        // what the app said last (a 'C') still goes out, and a session nobody ended is told to come back
                        if (good) { while (_q.TryDequeue(out var b)) if (b[2] != 'H') Put(b); if (sid >= 0) p.Write(Wait(), Wait().Length); }
                        break;
                    }
                    int n = p.Read(buf);
                    if (n > 0)
                    {
                        if (!good && !boot) { var see = tail.Concat(buf.Take(n)).ToArray(); boot = see.AsSpan().IndexOf(BootText) >= 0; tail = see[^BootText.Length..]; }
                        rd.Feed(buf, n, Got);
                    }
                    long t = Environment.TickCount64;
                    if (good)
                    {
                        while (_q.TryDequeue(out var b)) Put(b);
                        if (sid >= 0 && owed > 0 && t - owed > _e.AnswerMs) { p.Write(Wait(), Wait().Length); dead = sid; sid = -1; owed = 0; Log.W("watch cable: the app was busy, the watch tries again"); }
                        if (t - lastB > _e.QuietMs) Tell("silent"); // (the port stays open for now: heard again the moment it says 'B')
                        if (t - lastB > _e.ReopenMs) why = "quiet";
                    }
                    else if (t - from > listenMs) why = "silent";
                }
            }
            catch { why = "lost"; }
            said = good; booted = boot;
            if (_open) { _open = false; while (_q.TryDequeue(out _)) { } Log.W("watch cable: closed (" + why + ")"); _e.Say(new { st = "closed", why }); }
            return why;
        }
    }

    // ---------- the app's calls ----------
    static readonly object L = new();
    static Loop _loop; static bool _ended;
    static string[] Ids(JsonNode n) => (n as JsonArray)?.Select(x => x is JsonValue v && v.TryGetValue<string>(out var t) ? t : "").Where(t => System.Text.RegularExpressions.Regex.IsMatch(t, "^[0-9a-f]{6}$")).Take(16).ToArray();

    public static object Handle(string cmd, JsonObject a)
    {
        lock (L)
        {
            switch (cmd)
            {
                case "hsw.cable.start":
                    {
                        var h = (string)a["hello"] ?? "";
                        if (!System.Text.RegularExpressions.Regex.IsMatch(h, @"^HSWLAPTOP 1 [0-9a-f]{8} [\x21-\x7e]{1,32}$")) throw new Exception("bad hello");
                        var pk = Pack((byte)'H', Encoding.ASCII.GetBytes(h));
                        if (_ended) throw new Exception("stopping"); // (a call that was still in line when the app left)
                        if (_loop == null) _loop = new Loop(new Env(), pk, Ids(a["known"])); else { _loop.Hello(pk, Ids(a["known"])); if (A.B(a, "again")) _loop.Again(); }
                        return new { on = true, open = _loop.Open, now = _loop.Now };
                    }
                case "hsw.cable.stop": Stop(); return new { on = false, open = false };
                case "hsw.cable.send": return new { ok = _loop != null && _loop.Send(Packets(a["p"] as JsonArray)) };
                default: throw new Exception("unknown command");
            }
        }
    }
    static List<byte[]> Packets(JsonArray l)
    {
        var o = new List<byte[]>();
        if (l == null || l.Count > 64) throw new Exception("bad packets");
        foreach (var x in l)
        {
            var t = (string)x[0];
            if (t is not ("D" or "C")) throw new Exception("bad packet type"); // ('H' is ours, the others only ever come from the watch)
            o.Add(Pack((byte)t[0], Convert.FromBase64String((string)x[1])));
        }
        return o;
    }
    /// The port is free again before this returns.
    public static void Stop() { lock (L) { var l = _loop; _loop = null; l?.Stop(); } }
    /// HyperCore stops (the app left): the same, and nothing opens it again.
    public static void End() { lock (L) { _ended = true; Stop(); } }

    // ---------- which port ----------
    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)] static extern int CM_Locate_DevNodeW(out int inst, string id, int flags);

    /// Plugged in right now, USB 303A:1001, with a COM name. The registry also keeps every one that was ever plugged in, and
    /// Windows gives their COM number to other devices later, so "present" is asked for each. Opens nothing.
    public static List<Dev> FindPorts()
    {
        var o = new List<Dev>();
        using var usb = Registry.LocalMachine.OpenSubKey(@"SYSTEM\CurrentControlSet\Enum\USB");
        if (usb == null) return o;
        foreach (var k in usb.GetSubKeyNames())
        {
            if (!k.StartsWith("VID_303A&PID_1001", StringComparison.OrdinalIgnoreCase)) continue;
            using var kind = usb.OpenSubKey(k); if (kind == null) continue;
            foreach (var i in kind.GetSubKeyNames())
            {
                string id = $@"USB\{k}\{i}";
                if (CM_Locate_DevNodeW(out int inst, id, 0) != 0) continue; // 0 = CM_LOCATE_DEVNODE_NORMAL: only devices that are there
                using var prm = kind.OpenSubKey(i + @"\Device Parameters");
                if (prm?.GetValue("PortName") is string n && System.Text.RegularExpressions.Regex.IsMatch(n, @"^COM\d{1,3}$")) { var ser = Serial(inst, i); o.Add(new(id, n, WidOf(ser), ser)); }
            }
        }
        return o;
    }
    [DllImport("cfgmgr32.dll")] static extern int CM_Get_Parent(out int parent, int inst, int flags);
    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)] static extern int CM_Get_Device_IDW(int inst, StringBuilder b, int len, int flags);
    // The COM port is one part of the USB device; the serial number stands in the name of the whole, one step up.
    static string Serial(int inst, string own)
    {
        if (own.Contains(':')) return own;
        var b = new StringBuilder(256);
        if (CM_Get_Parent(out int up, inst, 0) != 0 || CM_Get_Device_IDW(up, b, b.Capacity, 0) != 0) return "";
        var id = b.ToString();
        return id.StartsWith(@"USB\VID_303A&PID_1001\", StringComparison.OrdinalIgnoreCase) ? id[(id.LastIndexOf('\\') + 1)..] : "";
    }
    /// Which chip is on the cable, for the app to recognise it by: 16 hex made from its whole number and this laptop's own id, so what is
    /// kept and passed on is neither the number itself nor the same on another laptop. "" = this device has no such number.
    public static string ChipOf(byte[] hello, string serial)
    {
        if (WidOf(serial) == "" || hello == null || hello.Length < 5 + 20) return "";
        var lid = Encoding.ASCII.GetString(hello, 5 + 12, 8); // ("HSWLAPTOP 1 <8 hex> ...", inside its packet)
        return Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(Encoding.ASCII.GetBytes("hsw chip " + lid + " " + serial.ToUpperInvariant()))).ToLowerInvariant()[..16];
    }
    /// This chip's USB serial number is its network number (AA:BB:CC:DD:EE:FF), and the watch makes its id out of that in exactly this way
    /// (net_watch.cpp, s_wid). Boards of one batch can share an id, so it only ever means "listen again", never "talk to it".
    public static string WidOf(string serial)
    {
        if (!System.Text.RegularExpressions.Regex.IsMatch(serial ?? "", "^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$")) return "";
        var m = serial.Split(':').Select(x => Convert.ToInt32(x, 16)).ToArray();
        return ((m[4] ^ m[1]) << 16 | (m[3] ^ m[0]) << 8 | m[2]).ToString("x6");
    }

    // ---------- the real port ----------
    sealed class Win32Port : IPort
    {
        [StructLayout(LayoutKind.Sequential)] struct DCB { public int Len, Baud; public uint Flags; public ushort R0, XonLim, XoffLim; public byte Bits, Parity, Stop; public byte Xon, Xoff, Err, Eof, Evt; public ushort R1; }
        [StructLayout(LayoutKind.Sequential)] struct Timeouts { public uint ReadGap, ReadPer, ReadAll, WritePer, WriteAll; }
        [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern SafeFileHandle CreateFileW(string n, uint access, uint share, IntPtr sec, uint how, uint flags, IntPtr t);
        [DllImport("kernel32.dll", SetLastError = true)] static extern bool GetCommState(SafeFileHandle h, ref DCB d);
        [DllImport("kernel32.dll", SetLastError = true)] static extern bool SetCommState(SafeFileHandle h, ref DCB d);
        [DllImport("kernel32.dll", SetLastError = true)] static extern bool SetCommTimeouts(SafeFileHandle h, ref Timeouts t);
        [DllImport("kernel32.dll", SetLastError = true)] static extern bool EscapeCommFunction(SafeFileHandle h, uint f);
        [DllImport("kernel32.dll", SetLastError = true)] static extern bool ClearCommError(SafeFileHandle h, out uint err, IntPtr stat);
        [DllImport("kernel32.dll", SetLastError = true)] static extern bool ReadFile(SafeFileHandle h, byte[] b, int n, out int got, IntPtr o);
        [DllImport("kernel32.dll", SetLastError = true)] static extern unsafe bool WriteFile(SafeFileHandle h, byte* b, int n, out int put, IntPtr o);
        const uint CLRRTS = 4, CLRDTR = 6;
        readonly SafeFileHandle _h;

        public Win32Port(string name)
        {
            _h = CreateFileW(@"\\.\" + name, 0xC0000000, 0, IntPtr.Zero, 3, 0, IntPtr.Zero); // nobody else at the same time
            if (_h.IsInvalid) { int e = Marshal.GetLastWin32Error(); throw e is 5 or 32 ? new PortBusy() : new IOException("port"); } // 5 = access denied: that is what "in use" is for a port
            try
            {
                // RTS first, then DTR, each by itself: RTS on with DTR off, even for a moment, is what restarts this chip
                EscapeCommFunction(_h, CLRRTS); EscapeCommFunction(_h, CLRDTR);
                var d = new DCB { Len = Marshal.SizeOf<DCB>() };
                if (!GetCommState(_h, ref d)) throw new IOException("state");
                d.Baud = 115200; d.Bits = 8; d.Parity = 0; d.Stop = 0;
                d.Flags = 1; // fBinary alone: DTR and RTS "disabled", no flow control, nothing replaced or dropped
                if (!SetCommState(_h, ref d)) throw new IOException("state");
                // a read returns as soon as something is there, or after LoopMs; a write gives up after a second (a watch that hangs)
                var t = new Timeouts { ReadGap = uint.MaxValue, ReadPer = uint.MaxValue, ReadAll = LoopMs, WritePer = 0, WriteAll = 1000 };
                if (!SetCommTimeouts(_h, ref t)) throw new IOException("timeouts");
            }
            catch { _h.Dispose(); throw; }
        }
        public int Read(byte[] b)
        {
            if (!ReadFile(_h, b, b.Length, out int n, IntPtr.Zero)) throw new IOException("read");
            if (n == 0 && !ClearCommError(_h, out _, IntPtr.Zero)) throw new IOException("gone"); // (an unplugged port may read as "nothing")
            return n;
        }
        public unsafe void Write(byte[] b, int n)
        {
            fixed (byte* p = b) for (int at = 0; at < n;) { if (!WriteFile(_h, p + at, n - at, out int put, IntPtr.Zero) || put <= 0) throw new IOException("write"); at += put; }
        }
        public void Dispose() => _h.Dispose();
    }

    // ---------- `--watch-cable-selftest`: everything above with a pretend port. Opens no real one. ----------
    sealed class FakePort : IPort
    {
        public readonly ConcurrentQueue<byte[]> In = new(); public readonly List<byte> Out = new(); public volatile bool Pulled, Closed;
        public int Read(byte[] b) { if (Pulled) throw new IOException("gone"); if (!In.TryDequeue(out var x)) { Thread.Sleep(2); return 0; } x.CopyTo(b, 0); return x.Length; }
        public void Write(byte[] b, int n) { if (Pulled) throw new IOException("gone"); lock (Out) Out.AddRange(b.Take(n)); }
        public void Dispose() => Closed = true;
        public List<(char t, byte[] d)> Said() { var l = new List<(char, byte[])>(); byte[] o; lock (Out) o = Out.ToArray(); new Reader().Feed(o, o.Length, (t, d) => l.Add(((char)t, d))); return l; }
    }
    public static int SelfTest()
    {
        Log.Off = true;
        int n = 0; void Ok(bool c, string m) { n++; if (!c) throw new Exception("FAILED: " + m); }
        bool Until(Func<bool> f, int ms = 4000) { long e = Environment.TickCount64 + 3 * ms; while (Environment.TickCount64 < e) { if (f()) return true; Thread.Sleep(3); } return f(); }
        byte[] A(string s) => Encoding.ASCII.GetBytes(s);
        try
        {
            Ok(Crc(A("123456789")) == 0xCBF43926, "CRC32 is the usual one");
            Ok(Marshal.SizeOf(typeof(Win32Port).GetNestedType("DCB", System.Reflection.BindingFlags.NonPublic)) == 28, "DCB is 28 bytes");
            // the reader: log text, a false start, a broken packet, then good ones, in pieces of every size
            var rnd = new Random(7); var want = new List<string>(); var all = new List<byte>();
            for (int i = 0; i < 300; i++)
            {
                var p = new byte[rnd.Next(0, 513)]; rnd.NextBytes(p); var k = Pack((byte)"BDCA"[i % 4], p);
                if (i % 3 == 0) all.AddRange(A("[wifi] still looking\r\n"));
                if (i % 5 == 0) all.AddRange(new byte[] { 0xC5, 0xC5, 0x5A, (byte)'D', 0x10, 0 });
                if (i % 7 == 0) { var bad = (byte[])k.Clone(); bad[^1] ^= 1; all.AddRange(bad); }
                all.AddRange(k); want.Add($"{(char)k[2]}{Convert.ToBase64String(p)}");
            }
            all.AddRange(A(new string('x', 600)));
            foreach (int step in new[] { 1, 7, 64, 511, 4096 })
            {
                var got = new List<string>(); var r = new Reader(); var arr = all.ToArray();
                for (int i = 0; i < arr.Length; i += step) { var c = arr.AsSpan(i, Math.Min(step, arr.Length - i)).ToArray(); r.Feed(c, c.Length, (t, d) => got.Add($"{(char)t}{Convert.ToBase64String(d)}")); }
                Ok(want.All(got.Contains) && got.Where(want.Contains).SequenceEqual(want), $"every good packet, in order, {step} at a time");
            }

            var ports = new ConcurrentQueue<FakePort>(); FakePort cur = null; int opens = 0; bool there = true, busy = false; var said = new ConcurrentQueue<string>();
            Env E() => new() { Find = () => there ? new() { new("dev", "COM99", "c7773f") } : new(), Open = _ => { if (busy) throw new PortBusy(); opens++; return cur = new FakePort(); },
                Say = o => said.Enqueue(System.Text.Json.JsonSerializer.Serialize(o)), ListenMs = 300, KnownListenMs = 900, ScanMs = 20, RetryMs = 40, BackMs = 200, BeatMs = 20, AgainMs = 200, AgainListenMs = 80, QuietMs = 250, AnswerMs = 250, BoardMs = 900, ReopenMs = 600000, OutMs = 100 };
            string Nows() => string.Join(" ", said.Where(x => x.Contains("\"now\"")).Select(x => (string)JsonNode.Parse(x)["why"]));
            var hello = Pack((byte)'H', A("HSWLAPTOP 1 a1b2c3d4 DEMO")); var B = Pack((byte)'B', A("HSWCABLE 1 c7773f 1.0.0 -"));
            // another gadget: listened to, never written to, then left alone until it was unplugged
            var lp = new Loop(E(), hello);
            Ok(Until(() => cur != null), "opened"); cur.In.Enqueue(A("hello from some other board\r\n")); cur.In.Enqueue(Pack((byte)'B', A("HSWCABLE 2 nonsense")));
            Ok(!lp.Send(new() { hello }), "nothing can be sent before a watch answered");
            Ok(Until(() => cur.Closed), "closed when it stays silent"); Ok(cur.Out.Count == 0, "and not one byte was written");
            Thread.Sleep(450); Ok(opens == 1, "left alone: not listened to again by itself"); Ok(Until(() => lp.Now == "other") && Nows() == "listen other", "said once: " + Nows());
            lp.Again(); Ok(Until(() => opens == 2), "LOOK AGAIN: once more"); Ok(Until(() => cur.Closed) && cur.Out.Count == 0, "still only listened to"); Thread.Sleep(450); Ok(opens == 2, "and left alone again"); opens = 1;
            there = false; Ok(Until(() => lp.Now == "none"), "unplugged"); there = true; Ok(Until(() => opens == 2), "plugged in again: tried again"); Ok(Until(() => Nows().EndsWith("other none listen")), "unplugged, plugged in: " + Nows());
            // the watch
            cur.In.Enqueue(A("boot\r\n")); cur.In.Enqueue(B);
            Ok(Until(() => lp.Open), "a good B opens it"); Ok(Until(() => cur.Said().Count == 1 && cur.Said()[0].t == 'H'), "H is the answer");
            cur.In.Enqueue(Pack((byte)'O', new byte[81])); Ok(Until(() => said.Any(x => x.Contains("[\"O\""))), "its packets reach the app");
            var many = Enumerable.Range(0, 60).Select(i => Pack((byte)'D', new byte[] { 1, (byte)i })).ToList();
            Ok(lp.Send(many) && Until(() => cur.Said().Count == 61), "sent"); Ok(cur.Said().Skip(1).Select(x => (int)x.d[1]).SequenceEqual(Enumerable.Range(0, 60)), "in order");
            // unplugged and back: a known watch gets more time to say B again
            var first = cur; first.Pulled = true; Ok(Until(() => !lp.Open && first.Closed), "unplugged"); Ok(Until(() => cur != first), "opened again");
            Thread.Sleep(450); Ok(!cur.Closed, "a watch that starts up may take longer"); cur.In.Enqueue(B); Ok(Until(() => lp.Open), "back");
            // a device that shouts is not answered every time
            Thread.Sleep(60); int h0 = cur.Said().Count(x => x.t == 'H'); for (int i = 0; i < 500; i++) cur.In.Enqueue(B); Ok(Until(() => cur.In.IsEmpty) && cur.Said().Count(x => x.t == 'H') - h0 < 100, "shouting is not answered");
            // stop lets go before it returns
            var last = cur; lp.Stop(); Ok(last.Closed && !lp.Open, "stop closes the port"); Ok(said.Last().Contains("stop"), "and says so");
            NewTests(Ok, Until, E, hello, B, said, () => cur, () => opens, v => there = v, v => busy = v, Nows);
            // another program has the port: only tried again later
            cur = null; opens = 0; busy = true; lp = new Loop(E(), hello); Thread.Sleep(150); Ok(opens == 0 && lp.Now == "busy", "busy, and the app knows"); busy = false; Ok(Until(() => opens == 1), "free again"); lp.Stop();
            // a board that restarts whenever it is opened: three times and never again
            opens = 0; there = true; var env = E(); env.Open = _ => { opens++; return cur = new FakePort { Pulled = true }; }; lp = new Loop(env, hello);
            Ok(Until(() => said.Any(x => x.Contains("restarts"))), "noticed"); int was = opens; Thread.Sleep(200); there = false; Thread.Sleep(60); there = true; Thread.Sleep(200); Ok(opens == was && was == 3, "no endless restarts"); lp.Stop();
            // what the app may send
            foreach (var bad in new[] { "[[\"H\",\"\"]]", "[[\"O\",\"AA==\"]]", "null" }) { bool no = false; try { Packets(JsonNode.Parse(bad) as JsonArray); } catch { no = true; } Ok(no, "refused: " + bad); }
            Console.WriteLine($"watch cable: {n} checks, all passed"); return 0;
        }
        catch (Exception e) { Console.WriteLine(e.Message); return 1; }
    }

    static void NewTests(Action<bool, string> Ok, Func<Func<bool>, int, bool> until, Func<Env> E, byte[] hello, byte[] B, ConcurrentQueue<string> said, Func<FakePort> cur, Func<int> opens, Action<bool> there, Action<bool> busy, Func<string> Nows)
    {
        bool Until(Func<bool> f, int ms = 4000) => until(f, ms);
        Loop lp;
        string Reason(FakePort p) => p.Said().Where(x => x.t == 'C').Select(x => x.d[0] + Encoding.ASCII.GetString(x.d, 1, x.d.Length - 1)).LastOrDefault();
        byte[] Pk(char t, params byte[] d) => Pack((byte)t, d);
        void Halt(FakePort q) { lp.Stop(); Until(() => q.Closed); } // (Stop() waits 3 s at most; a very busy laptop can need longer to run that thread)
        Ok(WidOf("30:ED:A0:01:02:03") == "ef31a0" && WidOf("") == "" && WidOf("6&12345678&0&0000") == "", "the watch's id from the chip's number");
        // a watch that is linked here (its chip number says so) but keeps quiet: again and again, short, never written to, no noise
        said.Clear(); int o0 = opens(); lp = new Loop(E(), hello, new[] { "c7773f" });
        Ok(Until(() => lp.Now == "silent"), "silent"); Ok(Until(() => opens() >= o0 + 4), "listened to again by itself"); Ok(cur().Out.Count == 0, "without a byte to it");
        Ok(Nows() == "listen silent" && said.Count(x => x.Contains("left")) == 1, "said once: " + Nows());
        Ok(Until(() => !cur().Closed), "open"); cur().In.Enqueue(B); Ok(Until(() => lp.Open || !cur().Closed && Again(cur(), B)), "heard"); Ok(Until(() => lp.Open && lp.Now == "open"), "TEST MODE on again: heard");
        // it goes quiet while the port is open, and talks again
        Ok(Until(() => lp.Now == "silent"), "no B for a while: the app knows"); Ok(lp.Open && !cur().Closed, "the port stays open"); cur().In.Enqueue(B); Ok(Until(() => lp.Now == "open"), "and back");
        // the app takes no notice of a new session: the watch hears "wait", and a late answer is not sent after it
        var p = cur(); p.In.Enqueue(Pk('O', new byte[] { 7 }.Concat(new byte[80]).ToArray())); Ok(Until(() => Reason(p) == "7wait"), "the app is busy: wait"); int d0 = p.Said().Count(x => x.t == 'D');
        lp.Send(new() { Pk('D', 7, 1), Pk('C', 7, 65) }); Thread.Sleep(60); Ok(p.Said().Count(x => x.t == 'D') == d0 && Reason(p) == "7wait", "too late counts for nothing");
        p.In.Enqueue(B); p.In.Enqueue(Pk('O', new byte[] { 8 }.Concat(new byte[80]).ToArray())); Ok(Until(() => said.Count(x => x.Contains("[\"O\"")) >= 2), "O"); lp.Send(new() { Pk('D', 8, 1) }); Thread.Sleep(350); Ok(Reason(p) == "7wait", "answered in time: nothing said");
        // stopping with a session running: "wait"; one the app ended itself keeps the app's word
        p.In.Enqueue(B); Thread.Sleep(40); Halt(p); Ok(p.Closed && Reason(p) == "8wait", "HyperCore stops: the watch may come back at once (" + Reason(p) + " " + p.Closed + ")");
        lp = new Loop(E(), hello); Ok(Until(() => cur() != p), "opened"); p = cur(); p.In.Enqueue(B); Ok(Until(() => lp.Open), "open"); p.In.Enqueue(Pk('O', new byte[] { 9 }.Concat(new byte[80]).ToArray())); Ok(Until(() => said.Count(x => x.Contains("[\"O\"")) >= 3), "O");
        lp.Send(new() { Pk('C', 9, (byte)'o', (byte)'f', (byte)'f') }); Halt(p); Ok(Reason(p) == "9off", "TEST MODE off: said before the port is shut (" + Reason(p) + ")");
        // an upload: busy, then the board restarts under it. Kept away from for a while, also when it is free for a moment
        said.Clear(); busy(true); lp = new Loop(E(), hello, new[] { "c7773f" }); Ok(Until(() => lp.Now == "busy"), "busy"); int o1 = opens(); there(false); Ok(Until(() => lp.Now == "none"), "gone"); busy(false); there(true); Thread.Sleep(300); Ok(opens() == o1, "not in the middle of an upload"); Ok(Until(() => opens() == o1 + 1), "afterwards yes"); lp.Stop();
        // Windows can't open it
        var env = E(); env.Open = _ => throw new IOException("x"); lp = new Loop(env, hello); Ok(Until(() => lp.Now == "fault"), "fault"); lp.Stop();
        // a known one that starts up every time it is opened, without vanishing: not every 10 seconds for ever
        int boots = 0; env = E(); env.Open = _ => { boots++; var q = new FakePort(); q.In.Enqueue(Encoding.ASCII.GetBytes("ESP-RO")); q.In.Enqueue(Encoding.ASCII.GetBytes("M:esp32s3-20210327\r\n")); return q; };
        lp = new Loop(env, hello, new[] { "c7773f" }); Ok(Until(() => lp.Now == "restarts", 8000), "it restarts because we open it"); Thread.Sleep(500); Ok(boots == 3, "three times, then never again: " + boots); lp.Again(); Ok(Until(() => boots == 4), "again"); Thread.Sleep(1500); Ok(boots == 4, "LOOK AGAIN: one more try"); lp.Stop();
        // two devices: the watch first, and its state is the one that counts
        var order = new ConcurrentQueue<string>(); env = E(); env.Find = () => new() { new("a", "COM1", ""), new("b", "COM2", "c7773f") }; env.Open = n => { order.Enqueue(n); return new FakePort(); };
        lp = new Loop(env, hello, new[] { "c7773f" }); Ok(Until(() => order.Count >= 2) && order.First() == "COM2", "the linked watch first"); Ok(Until(() => lp.Now == "silent"), "not \"other\""); lp.Stop();
        // which chip it is: a mark of its own, only with the id that goes with that chip, and "out" when it is really unplugged
        said.Clear(); const string ser = "30:ED:A0:01:02:03"; const string W = "ef31a0"; var hers = Pack((byte)'B', Encoding.ASCII.GetBytes("HSWCABLE 1 " + W + " 1.0.0 -")); bool plugged = true; FakePort c = null; int o2 = 0;
        env = E(); env.Find = () => plugged ? new() { new("x", "COM3", W, ser) } : new(); env.Open = _ => { o2++; return c = new FakePort(); };
        string mark = ChipOf(hello, ser); Ok(mark.Length == 16 && mark != ChipOf(Pack((byte)'H', Encoding.ASCII.GetBytes("HSWLAPTOP 1 a1b2c3d5 DEMO")), ser) && mark != ChipOf(hello, "30:ED:A0:01:02:04") && ChipOf(hello, "x") == "", "the chip's mark: this chip, this laptop");
        lp = new Loop(env, hello); Ok(Until(() => c != null), "opened"); c.In.Enqueue(hers); Ok(Until(() => said.Any(x => x.Contains("\"chip\":\"" + mark + "\""))), "the mark comes with 'B'");
        said.Clear(); Thread.Sleep(60); c.In.Enqueue(B); Ok(Until(() => said.Any(x => x.Contains("\"chip\":\"\""))) && !said.Any(x => x.Contains(mark)), "another id than the chip's: no mark");
        said.Clear(); c.Pulled = true; Thread.Sleep(300); Ok(!said.Any(x => x.Contains("\"out\"")), "it only started again: not unplugged"); Ok(Until(() => lp.Open || !c.Closed && Again(c, hers)), "back");
        plugged = false; c.Pulled = true; Ok(Until(() => said.Any(x => x.Contains("\"out\"") && x.Contains(mark))), "unplugged: said"); Thread.Sleep(200); Ok(said.Count(x => x.Contains("\"out\"")) == 1, "once"); lp.Stop();
        Ok(!said.Any(x => x.Contains("30:ED")), "never the number itself");
        // the laptop slept: the port is there but dead, nothing comes any more and nothing fails. A fresh one does it, without a button
        plugged = true; c = null; o2 = 0; env.ReopenMs = 500; env.QuietMs = 150; lp = new Loop(env, hello, new[] { W }); Ok(Until(() => c != null), "opened"); c.In.Enqueue(hers); Ok(Until(() => lp.Open), "open"); var dead = c;
        Ok(Until(() => dead.Closed), "a dead port is let go of"); Ok(Until(() => c != dead && !c.Closed), "and opened anew"); Ok(Until(() => lp.Open || !c.Closed && Again(c, hers)), "heard again"); Ok(Until(() => lp.Now == "open") && o2 >= 2, "connected again by itself"); lp.Stop();
        // the names of the devices hold the chip's number
        Ok(!said.Any(x => !x.Contains("\"p\"") && (x.Contains("dev") || x.Contains("c7773f") || x.Contains(W))), "no id in any state"); said.Clear();
        bool Again(FakePort q, byte[] b) { q.In.Enqueue(b); return false; }
    }
}
