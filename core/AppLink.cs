using System.Diagnostics;
using System.Text.Json.Nodes;

namespace HyperCore;

/// What AppLink needs of the Hub; the self-test hands in a pretend one.
public interface IHub
{
    void Start();
    Task<object> Dispatch(string cmd, JsonObject a);
    void Shutdown();
}
/// The real one, passed on as it is: Hub.cs is fan code and knows nothing of this file. (Its own hsw.cable lines are never reached any more.)
public sealed class RealHub(Hub hub) : IHub
{
    public Hub Hub => hub;
    public void Start() => hub.Start();
    public Task<object> Dispatch(string cmd, JsonObject a) => hub.Dispatch(cmd, a);
    public void Shutdown() => hub.Shutdown();
}

/// The app's connection from hello to goodbye, while the Hub may still be on its way. Building the Hub asks Windows for the fan
/// hardware (WMI), and that once took 2 minutes and 25 seconds. The watch's cable needs nothing of it, so:
///   - the Hub is built on the main thread, as always; meanwhile a thread of its own reads what the app says
///   - hsw.cable.start / send / stop are done at once
///   - everything else waits in line and starts in the order it came. What sets the fans or the power mode is also FINISHED in that order,
///     so an older setting can never land on top of a newer one
/// The app leaves (closed, killed, swapped for its other copy):
///   - the cable is free at once, whatever the Hub is doing: the next HyperCore needs that port
///   - Hub not ready and no admin rights: nothing here could ever have touched a fan. Just go.
///   - Hub not ready and admin: wait for it, never Start() it, then the normal Shutdown(). An earlier copy that was killed may have left
///     the fans on a fixed speed without an owner, and this one is the only one that knows how to give them back (see Hub.HandFansOver).
///   - What was still waiting in line is dropped: nobody is there to get the answer, and a fan setting must not go in while leaving.
/// Start() and Shutdown() are both called by the main thread only, so they never run at the same time, and Shutdown() runs once.
public sealed class AppLink
{
    public Func<IHub> Make;
    public Action<IHub> Built = _ => { };          // for the crash / exit handlers
    public Action<object> Send;
    public bool Elevated;
    public Func<string, JsonObject, object> Cable = WatchCable.Handle;
    public Action CableEnd = WatchCable.End;       // lets go of the port, for good
    public Action Leave = () => Environment.Exit(0);

    readonly object _l = new();
    readonly List<JsonObject> _line = new();
    bool _ready, _gone, _built;

    /// Returns when the app is gone and the hardware is back in a safe state.
    public void Serve(TextReader from)
    {
        var clock = Stopwatch.StartNew();
        var reader = new Thread(() => Read(from)) { IsBackground = true, Name = "app" };
        reader.Start();
        var hub = Make();                          // (throws = the process ends, as before: the app starts a new one)
        bool start;
        lock (_l) { _built = true; start = !_gone; }
        Built(hub);
        if (start)
        {
            hub.Start();
            List<JsonObject> line;
            lock (_l) { line = _gone ? new() : new(_line); _line.Clear(); _ready = true; Release(hub, line); }
            Log.W($"ready after {clock.ElapsedMilliseconds} ms ({line.Count} waited)");
            Send(new { ev = "core.ready", data = new { ms = clock.ElapsedMilliseconds } });
        }
        else Log.W($"the app left before the hardware was ready ({clock.ElapsedMilliseconds} ms)");
        reader.Join();
        hub.Shutdown();
    }

    void Read(TextReader from)
    {
        try
        {
            string line;
            while ((line = from.ReadLine()) != null)
            {
                JsonObject msg;
                try { msg = JsonNode.Parse(line) as JsonObject; } catch { continue; }
                if (msg == null) continue;
                if (IsCable(msg)) { ThreadPool.QueueUserWorkItem(_ => { _ = Handle(null, msg); }); continue; }
                lock (_l)
                {
                    if (!_ready) { _line.Add(msg); continue; }
                }
                ThreadPool.QueueUserWorkItem(_ => { _ = Handle(_hub, msg); });
            }
        }
        catch (IOException) { }
        catch (Exception e) { Log.W("read loop: " + e); }
        bool built;
        lock (_l) { _gone = true; built = _built; _line.Clear(); }
        try { CableEnd(); } catch { }
        if (!built && !Elevated) { Log.W("the app left before the hardware was ready, no admin rights: nothing to give back"); Leave(); }
    }

    volatile IHub _hub;
    static string Cmd(JsonObject m) => m["cmd"] is JsonValue v && v.TryGetValue<string>(out var s) ? s : null;
    static bool IsCable(JsonObject m) => Cmd(m)?.StartsWith("hsw.cable.", StringComparison.Ordinal) == true;
    static bool InTurn(JsonObject m) => Cmd(m) is "fans.set" or "overheat.set" or "power.set" or "preset.apply" or "overheat.simulate";

    // (under the lock, so nothing that comes in now can start before these)
    void Release(IHub hub, List<JsonObject> line)
    {
        _hub = hub;
        var turn = line.Where(InTurn).ToList();
        bool turnOn = false;
        foreach (var m in line)
        {
            if (!InTurn(m)) { ThreadPool.QueueUserWorkItem(_ => { _ = Handle(hub, m); }); continue; }
            if (turnOn) continue;
            turnOn = true;
            ThreadPool.QueueUserWorkItem(async _ => { foreach (var x in turn) await Handle(hub, x); });
        }
    }

    async Task Handle(IHub hub, JsonObject msg)
    {
        int id = 0;
        try { id = msg["id"]?.GetValue<int>() ?? 0; } catch { }
        var cmd = Cmd(msg);
        var a = msg["args"] as JsonObject ?? new JsonObject();
        try
        {
            var data = IsCable(msg) ? Cable(cmd, a) : await hub.Dispatch(cmd, a);
            Send(new { id, ok = true, data });
        }
        catch (Exception e)
        {
            Log.W($"{cmd}: {e}");
            Send(new { id, ok = false, error = e.Message });
        }
    }

    // ---------- `--app-link-selftest`: a pretend app, a pretend Hub that takes long, pretend fans. Touches no hardware and no port. ----------
    sealed class Pretend : IHub
    {
        public readonly List<string> Did = new(); public int Starts, Ends; public bool EndedBeforeStarted; volatile bool _in;
        void Note(string s) { lock (Did) Did.Add(s); }
        public void Start() { _in = true; Thread.Sleep(30); Starts++; _in = false; }
        public void Shutdown() { if (_in) EndedBeforeStarted = true; Ends++; }
        public async Task<object> Dispatch(string cmd, JsonObject a) { if (cmd == "fans.set") await Task.Delay(A.I(a, "wait")); Note(cmd + A.I(a, "n")); return new { n = A.I(a, "n") }; }
        public string All() { lock (Did) return string.Join(",", Did); }
    }
    sealed class Pipe : TextReader
    {
        readonly System.Collections.Concurrent.BlockingCollection<string> _q = new();
        public void Say(string cmd, object args = null, int id = 1) => _q.Add(System.Text.Json.JsonSerializer.Serialize(new { id, cmd, args }));
        public void Raw(string s) => _q.Add(s);
        public void End() => _q.CompleteAdding();
        public override string ReadLine() => _q.TryTake(out var s, -1) ? s : null;
    }

    public static int SelfTest()
    {
        Log.Off = true;
        int n = 0; void Ok(bool c, string m) { n++; if (!c) throw new Exception("FAILED: " + m); }
        bool Until(Func<bool> f, int ms = 4000) { long e = Environment.TickCount64 + ms; while (Environment.TickCount64 < e) { if (f()) return true; Thread.Sleep(3); } return f(); }
        try
        {
            (AppLink l, Pipe p, Pretend h, List<string> said, ManualResetEventSlim build, Thread t, int[] c) Go(bool elevated)
            {
                var said = new List<string>(); var build = new ManualResetEventSlim(false); var h = new Pretend(); var p = new Pipe(); var c = new int[3]; // cable calls, cable ends, leaves
                var l = new AppLink { Make = () => { build.Wait(); return h; }, Elevated = elevated, Send = o => { lock (said) said.Add(System.Text.Json.JsonSerializer.Serialize(o)); },
                    Cable = (cmd, a) => { Interlocked.Increment(ref c[0]); return new { cmd }; }, CableEnd = () => c[1]++, Leave = () => c[2]++ };
                var t = new Thread(() => l.Serve(p)) { IsBackground = true }; t.Start();
                return (l, p, h, said, build, t, c);
            }
            string Text(List<string> s) { lock (s) return string.Join("\n", s); }

            // the Hub is slow: the cable works, the rest waits and then runs in order
            var x = Go(true);
            x.p.Raw("not json"); x.p.Raw("[1]"); x.p.Raw("{\"id\":5}");
            x.p.Say("fans.set", new { n = 1, wait = 60 }, 11); x.p.Say("a", new { n = 1 }, 12); x.p.Say("hsw.cable.start", new { hello = "x" }, 13); x.p.Say("fans.set", new { n = 2, wait = 1 }, 14); x.p.Say("overheat.set", new { n = 3 }, 15); x.p.Say("hsw.cable.stop", null, 16);
            Ok(Until(() => x.c[0] == 2), "the cable's commands are done while the Hub is being built");
            Ok(Until(() => Text(x.said).Contains("\"id\":16")) && Text(x.said).Contains("\"id\":13"), "and answered");
            Thread.Sleep(60); Ok(x.h.All() == "" && x.h.Starts == 0 && !Text(x.said).Contains("\"id\":11"), "nothing else ran before the Hub was there");
            x.build.Set(); Ok(Until(() => x.h.All().Contains("overheat.set3")), "then the ones that waited run");
            Ok(string.Join(",", x.h.All().Split(',').Where(s => s != "a1" && s != "0")) == "fans.set1,fans.set2,overheat.set3", "fan settings one after the other, a slow old one never lands on top of a new one: " + x.h.All());
            Ok(Until(() => Text(x.said).Contains("core.ready")), "the app hears it is ready"); x.p.Say("b", new { n = 9 }, 20); Ok(Until(() => x.h.All().Contains("b9")), "and new ones run at once");
            x.p.End(); Ok(x.t.Join(15000) && x.h.Starts == 1 && x.h.Ends == 1 && x.c[1] == 1 && x.c[2] == 0, "the app leaves: one shutdown");
            // the app leaves before the Hub is there, with admin rights: the port at once, the Hub is waited for, never started, shut down once
            x = Go(true); x.p.Say("fans.set", new { n = 1 }); x.p.End(); Ok(Until(() => x.c[1] == 1), "the cable is free although the Hub is not there yet"); Thread.Sleep(40); Ok(x.t.IsAlive && x.h.Ends == 0, "it waits for the Hub: the fans may need giving back");
            x.build.Set(); Ok(x.t.Join(15000) && x.h.Starts == 0 && x.h.Ends == 1 && x.h.All() == "" && x.c[2] == 0, "never started, no setting went in, shut down once");
            // without admin rights there is nothing to give back
            x = Go(false); x.p.End(); Ok(Until(() => x.c[2] == 1) && x.c[1] == 1 && x.h.Ends == 0, "no admin rights: gone at once, after the port"); x.build.Set(); x.t.Join(15000);
            // the app leaves around the very moment the Hub gets ready
            for (int i = 0; i < 25; i++)
            {
                x = Go(true); x.p.Say("fans.set", new { n = 1 }); var y = x; var a = new Thread(() => { Thread.Sleep(i % 5); y.p.End(); }); a.Start(); Thread.Sleep(i % 7); x.build.Set();
                Ok(x.t.Join(15000) && x.h.Ends == 1 && x.h.Starts <= 1 && !x.h.EndedBeforeStarted, $"start and shutdown never at the same time, one shutdown ({i}: {x.t.IsAlive} {x.h.Starts} {x.h.Ends} {x.h.EndedBeforeStarted})");
            }
            n += FanTest(Ok);
            Console.WriteLine($"app link: {n} checks, all passed"); return 0;
        }
        catch (Exception e) { Console.WriteLine(e.Message); return 1; }
    }

    /// The real Hub with pretend fans (Acer.Fake: every write is only a log line) that was built and never started.
    static int FanTest(Action<bool, string> ok)
    {
        if (Program.IsAdmin()) { Console.WriteLine("(fan part skipped: not as admin)"); return 0; }
        var log = new List<string>(); Acer.Fake = id => id is 0x02 or 0x06 ? 3000 : 50; Acer.FakeLog = s => log.Add(s);
        // (the _TEST names, so a real background regulator never hears of this; no such field any more = no test)
        var names = typeof(Regulator).GetField("_test", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Static) ?? throw new Exception("FAILED: Regulator has no test names");
        names.SetValue(null, Path.GetTempPath()); Program.ForceElevated();
        var h = new Hub(); ok(log.Count == 0, "building the Hub writes nothing to the fans");
        h.Shutdown(); ok(log.Count(s => s.StartsWith("SetGamingFanBehavior")) == 1, "never started, nobody has the fans: they go to the laptop's own control (" + string.Join(" ", log) + ")");
        h.HandFansBack(); ok(log.Count(s => s.StartsWith("SetGamingFanBehavior")) == 1, "once");
        return 0;
    }
}
