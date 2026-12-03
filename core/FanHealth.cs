using System.Runtime.InteropServices;
using System.Text.Json.Nodes;

namespace HyperCore;

/// Fan health check (dust / fan wear): sets both fans to a few fixed speeds for a few seconds each, reads the RPM, and
/// compares it with the first check ever made on this laptop (saved as the baseline). A fan that spins clearly slower
/// at the same setting than it used to (more than 15%) gets flagged.
///
/// Run by the background regulator about once a week (idle, cool, on AC, not at night), or on request by HYPERSPACE's
/// admin core (FANS > HYPERCORE > RUN CHECK NOW). Safety: the fans never go below 30% (never stopped), it stops at once
/// when anything gets warm, a full-screen game starts or HYPERSPACE's core wants the fans, and the fans always go
/// back to the laptop's own firmware control at the end. Results live in fan-health.json next to regulator.json
/// (Program Files\HYPERSPACE Core: admins write, everyone reads).
static class FanHealth
{
    static readonly int[] Steps = { 30, 60, 100 };
    const double WarnDrop = 0.15;
    static int _busy;

    public static string FileIn(string dir) => Path.Combine(dir, "fan-health.json");
    static long Now => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();

    public static JsonObject Read(string dir)
    {
        try
        {
            var f = new FileInfo(FileIn(dir));
            if (!f.Exists || f.Length > 64_000) return new JsonObject();
            return JsonNode.Parse(File.ReadAllText(f.FullName)) as JsonObject ?? new JsonObject();
        }
        catch { return new JsonObject(); }
    }

    static void Save(string dir, JsonObject j)
    {
        try
        {
            Directory.CreateDirectory(dir);
            var f = FileIn(dir);
            File.WriteAllText(f + ".tmp", j.ToJsonString());
            File.Move(f + ".tmp", f, true);
        }
        catch { }
    }

    static long L(JsonNode n) { try { return n is JsonValue v && v.TryGetValue<double>(out var d) ? (long)d : 0; } catch { return 0; } }

    /// weekly: the last finished check is a week old (or there is none) and nothing was tried in the last 6 hours
    public static bool Due(string dir)
    {
        var j = Read(dir);
        long now = Now, last = L(j["last"]?["t"]), tried = L(j["tried"]);
        return now - last > 7L * 24 * 3600_000 && now - tried > 6L * 3600_000;
    }

    [DllImport("shell32.dll")] static extern int SHQueryUserNotificationState(out int state);
    /// QUNS_RUNNING_D3D_FULL_SCREEN = 3: an exclusive full-screen game
    public static bool Game() { try { SHQueryUserNotificationState(out var q); return q == 3; } catch { return false; } }

    static JsonObject R(string status, string text) => new() { ["t"] = Now, ["status"] = status, ["text"] = text };

    /// `abort` returns a reason to stop right now (or null). Returns the result (status ok | warn | baseline | stopped | error).
    public static JsonObject Run(Acer acer, string dir, Func<string> abort, Action<string> log, bool manual)
    {
        if (Interlocked.Exchange(ref _busy, 1) == 1) return R("error", "a check is already running");
        try
        {
            if (acer == null || !acer.Ok) return R("error", "can't reach the Acer fan controls");
            var j = Read(dir);
            j["tried"] = Now;
            Save(dir, j);
            int? c0 = acer.Sensor(0x01), g0 = acer.Sensor(0x0A);
            if (c0 == null || g0 == null) return Stopped(dir, j, "can't read the temperatures", log);
            if (c0 >= 70 || g0 >= 65) return Stopped(dir, j, $"too warm to test right now (cpu {c0}°C, gpu {g0}°C)", log);
            if (Game()) return Stopped(dir, j, "a full-screen game is running", log);

            string why = null;
            var cpu = new List<int>(); var gpu = new List<int>();
            string Check()
            {
                var a = abort?.Invoke();
                if (a != null) return a;
                int? c = acer.Sensor(0x01), g = acer.Sensor(0x0A);
                if (c == null || g == null) return "lost the temperature readings"; // can't watch for heat: don't keep fixed speeds
                if (c >= 80 || g >= 75) return $"it got warm (cpu {c}°C, gpu {g}°C)";
                if (Game()) return "a full-screen game started";
                return null;
            }
            log?.Invoke($"fan health check{(manual ? " (asked for)" : "")}: {string.Join("/", Steps)}%");
            try
            {
                if (!acer.SetFanBehavior(Acer.FanCustom, Acer.FanCustom)) return Stopped(dir, j, "the fans refused custom speeds: " + acer.Error, log);
                foreach (var pct in Steps) // never below 30%: the fans are never stopped
                {
                    acer.SetFanSpeed(Acer.CpuFan, pct);
                    acer.SetFanSpeed(Acer.GpuFan, pct);
                    for (int k = 0; k < 24 && why == null; k++) { Thread.Sleep(250); if (k % 4 == 3) why = Check(); } // 6 s to settle
                    if (why != null) break;
                    int cs = 0, gs = 0, n = 0;
                    for (int k = 0; k < 3; k++)
                    {
                        var c = acer.Sensor(0x02); var g = acer.Sensor(0x06);
                        if (c != null && g != null) { cs += c.Value; gs += g.Value; n++; }
                        Thread.Sleep(400);
                    }
                    if ((why = abort?.Invoke()) != null) break;
                    if (n == 0) { why = "can't read the fan speeds"; break; }
                    cpu.Add(cs / n); gpu.Add(gs / n);
                }
            }
            finally // always back to the laptop's own control (a second try if the first is refused)
            {
                if (!acer.SetFanBehavior(Acer.FanAuto, Acer.FanAuto)) { Thread.Sleep(300); acer.SetFanBehavior(Acer.FanAuto, Acer.FanAuto); }
            }
            if (why != null) return Stopped(dir, j, "stopped early: " + why, log);

            JsonArray Arr(List<int> l) => new(l.Select(x => (JsonNode)x).ToArray());
            var res = R("ok", "");
            res["steps"] = new JsonArray(Steps.Select(x => (JsonNode)x).ToArray());
            res["cpu"] = Arr(cpu); res["gpu"] = Arr(gpu); res["manual"] = manual;

            int[] B(string k) { try { return (j["baseline"]?[k] as JsonArray)?.Select(x => (int)x).ToArray(); } catch { return null; } }
            var bc = B("cpu"); var bg = B("gpu");
            var bs = B("steps");
            if (bc == null || bg == null || bs == null || !bs.SequenceEqual(Steps) || bc.Length != Steps.Length || bg.Length != Steps.Length)
            {
                j["baseline"] = new JsonObject { ["t"] = Now, ["steps"] = res["steps"].DeepClone(), ["cpu"] = Arr(cpu), ["gpu"] = Arr(gpu) };
                res["status"] = "baseline";
                res["text"] = $"first check saved as this laptop's baseline (cpu fan {cpu[^1]} rpm, gpu fan {gpu[^1]} rpm at 100%)";
            }
            else
            {
                // average shortfall over the speeds; a fan that reads 0 rpm where it used to spin counts as a full drop
                double Drop(int[] b, List<int> n) { var d = new List<double>(); for (int i = 0; i < b.Length; i++) if (b[i] > 0) d.Add((b[i] - n[i]) / (double)b[i]); return d.Count == 0 ? 0 : d.Average(); }
                double dc = Drop(bc, cpu), dg = Drop(bg, gpu);
                bool dead = cpu.Where((v, i) => v == 0 && bc[i] > 0).Any() || gpu.Where((v, i) => v == 0 && bg[i] > 0).Any();
                res["dropCpu"] = Math.Round(dc * 100); res["dropGpu"] = Math.Round(dg * 100);
                string Pct(double d) => (d > 0 ? "-" : "+") + Math.Abs(Math.Round(d * 100)) + "%";
                var since = DateTimeOffset.FromUnixTimeMilliseconds(L(j["baseline"]?["t"])).LocalDateTime.ToString("yyyy-MM-dd");
                if (dead || dc > WarnDrop || dg > WarnDrop)
                {
                    var which = dead ? "a fan barely spins" : dc >= dg ? $"the cpu fan spins {Math.Round(dc * 100)}% slower" : $"the gpu fan spins {Math.Round(dg * 100)}% slower";
                    res["status"] = "warn";
                    res["text"] = $"possible dust / fan wear: {which} than at the first check ({since}). Clean the vents, or have the fan looked at.";
                }
                else res["text"] = $"fans healthy · cpu fan {Pct(dc)}, gpu fan {Pct(dg)} vs the first check ({since})";
            }
            j["last"] = res;
            j.Remove("stopped");
            Save(dir, j);
            log?.Invoke("fan health: " + res["text"]);
            return res;
        }
        catch (Exception e) { return R("error", e.Message); }
        finally { _busy = 0; }
    }

    static JsonObject Stopped(string dir, JsonObject j, string why, Action<string> log)
    {
        var r = R("stopped", why);
        j["stopped"] = r.DeepClone();
        Save(dir, j);
        log?.Invoke("fan health: " + why);
        return r;
    }
}
