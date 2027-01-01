using System.Diagnostics;
using HyperCore;
// the real core/SafeCopy.cs on a throwaway folder (args[0]), with Windows' own ping.exe / where.exe as the "old" and "new" helper
var dir = args[0]; var sys = Environment.SystemDirectory; string oldExe = Path.Combine(sys, "ping.exe"), newExe = Path.Combine(sys, "where.exe"), exe = Path.Combine(dir, "HyperCore.exe");
int bad = 0; void Ok(string n, bool v) { Console.WriteLine((v ? "ok    " : "FAIL  ") + n); if (!v) bad++; }
bool Same(string a, string b) => File.ReadAllBytes(a).AsSpan().SequenceEqual(File.ReadAllBytes(b));
int Olds() => Directory.GetFiles(dir, "HyperCore.old-*.exe").Length;
SafeCopy.Into(dir, oldExe); Ok("first install", Same(exe, oldExe) && Olds() == 0);
using var p = Process.Start(new ProcessStartInfo(exe, "-n 20 127.0.0.1") { CreateNoWindow = true, UseShellExecute = false, RedirectStandardOutput = true })!;
Thread.Sleep(500);
try
{
    SafeCopy.Into(dir, newExe); Ok("replaced while the old one runs", Same(exe, newExe) && Olds() == 1 && !p.HasExited);
    bool threw = false; using (File.Open(exe, FileMode.Open, FileAccess.Read, FileShare.Read | FileShare.Delete)) try { SafeCopy.Into(dir, Path.Combine(dir, "missing.exe")); } catch { threw = true; }
    Ok("a failed copy says so and leaves the program in place", threw && File.Exists(exe) && Same(exe, newExe));
}
finally { p.Kill(); p.WaitForExit(); }
Thread.Sleep(300); SafeCopy.Into(dir, oldExe); Ok("next time the leftover is cleaned up", Same(exe, oldExe) && Olds() == 0);
// somebody reads the file for a moment and lets nobody rename it: wait for it (2026-12-25: gave up, and the fans were without their regulator)
var busy = File.Open(exe, FileMode.Open, FileAccess.Read, FileShare.Read); new Thread(() => { Thread.Sleep(1500); busy.Dispose(); }).Start();
SafeCopy.Into(dir, newExe); Ok("waits for a program that is reading it", Same(exe, newExe));
return bad;
