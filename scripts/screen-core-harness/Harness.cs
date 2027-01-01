using System.Text.Json;
using System.Text.Json.Nodes;
namespace HyperCore
{
    static class Program { public static bool Elevated = Environment.GetEnvironmentVariable("HS_TEST_ELEVATED") == "1"; }
    static class Log { public static void W(string s) => Console.Error.WriteLine(s); }
}
static class Harness
{
    // stdin: {"id":1,"cmd":"screen.grab","args":{...}} per line; stdout: {"id":1,"ok":true,"data":...} (what src/core.js speaks)
    static int Main()
    {
        Console.InputEncoding = new System.Text.UTF8Encoding(false); Console.OutputEncoding = new System.Text.UTF8Encoding(false);
        string line;
        while ((line = Console.In.ReadLine()) != null)
        {
            var msg = JsonNode.Parse(line);
            int id = msg["id"].GetValue<int>();
            var cmd = (string)msg["cmd"];
            var a = msg["args"] as JsonObject ?? new JsonObject();
            string o;
            try { o = JsonSerializer.Serialize(new { id, ok = true, data = cmd.StartsWith("screen.") ? HyperCore.Screen.Handle(cmd, a) : HyperCore.Mouse.Handle(cmd, a) }); }
            catch (Exception e) { o = JsonSerializer.Serialize(new { id, ok = false, error = e.Message }); }
            Console.Out.WriteLine(o);
        }
        return 0;
    }
}
