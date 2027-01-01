using System.Text.Json;
using System.Text.Json.Nodes;
namespace HyperCore
{
    static class Program { public static bool Elevated = Environment.GetEnvironmentVariable("HS_TEST_ELEVATED") == "1"; }
    static class Log { public static void W(string s) => Console.Error.WriteLine(s); }
}
static class Harness
{
    // stdin: {"id":1,"cmd":"mouse.do","args":{...}} per line; stdout: {"id":1,"ok":true,"data":...} (what src/core.js speaks)
    static int Main()
    {
        string line;
        while ((line = Console.In.ReadLine()) != null)
        {
            var msg = JsonNode.Parse(line);
            int id = msg["id"].GetValue<int>();
            ThreadPool.QueueUserWorkItem(_ =>
            {
                string o;
                try { o = JsonSerializer.Serialize(new { id, ok = true, data = HyperCore.Mouse.Handle((string)msg["cmd"], msg["args"] as JsonObject ?? new JsonObject()) }); }
                catch (Exception e) { o = JsonSerializer.Serialize(new { id, ok = false, error = e.Message }); }
                lock (Console.Out) Console.Out.WriteLine(o);
            });
        }
        return 0; // (stdin closed = HyperCore told to stop: ProcessExit releases)
    }
}
