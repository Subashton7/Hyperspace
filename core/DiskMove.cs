using System.Runtime.InteropServices;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Win32.SafeHandles;

namespace HyperCore;

/// `--diskmove`: moves folders and files to another drive for the STORAGE map. Its own short-lived process, not as admin.
/// stdin line 1 = the job: { "do": "look" | "move" | "tidy", "items": [{ "from", "to" }], "reserve": bytes }. While moving, the line
/// "cancel" (or HYPERSPACE going away) stops it. stdout = JSON lines.
///
/// The rule: the original is only deleted after every byte of the copy was read back and compared. In order, per item:
///   1. look: refuse links (junctions, symlinks), anything unreadable, anything already at the destination
///   2. copy to "<to>.hs-moving" (never overwrites), read the copy back from the drive itself and compare it
///   3. rename the original to "<from>.hs-old" (Windows refuses if a program has something in it open) and check that
///      nothing in it changed since step 1
///   4. rename the copy to its real name, rename the original to "<from>.hs-delete", delete that
/// The endings say what a power cut left behind: .hs-moving = half a copy, throw away if the original is
/// there; .hs-old = the whole original, put back; .hs-delete = what is left of an original whose checked copy is in place.
/// "tidy" does that, and when in doubt deletes nothing.
static class DiskMove
{
    const string Moving = ".hs-moving", Old = ".hs-old", Done = ".hs-delete";

    [DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CopyFileExW(string from, string to, ProgressFn fn, IntPtr data, ref int cancel, uint flags);
    delegate uint ProgressFn(long total, long done, long streamSize, long streamDone, uint stream, uint reason, IntPtr a, IntPtr b, IntPtr data);
    [DllImport("kernel32", SetLastError = true)] static extern bool GetFileInformationByHandle(SafeFileHandle h, out FileInfoByHandle i);
    [StructLayout(LayoutKind.Sequential, Pack = 4)] struct FileInfoByHandle { public uint Attr; public long Created, Accessed, Written; public uint Volume, SizeHigh, SizeLow, Links, IdHigh, IdLow; }

    sealed class Problem(string m) : Exception(m) { }
    sealed class Stopped : Exception { }
    sealed record Entry(string Rel, bool Dir, long Size, long Written, FileAttributes Attr);
    sealed class Look { public List<Entry> All = []; public long Bytes; public int Files, Programs, Shared; public bool Code; }

    static int _cancel; static long _total, _moved; static long _lastSay; static string _now = "";
    static string L(string p) => p.StartsWith(@"\\") ? p : @"\\?\" + p; // long paths
    static bool There(string p) => File.Exists(L(p)) || Directory.Exists(L(p)) || new FileInfo(L(p)).LinkTarget != null;
    static bool IsDir(string p) => (File.GetAttributes(L(p)) & FileAttributes.Directory) != 0;
    static void Say(object o) { try { lock (Console.Out) { Console.WriteLine(JsonSerializer.Serialize(o)); Console.Out.Flush(); } } catch (IOException) { _cancel = 1; } }

    public static int Run()
    {
        Console.SetIn(new StreamReader(Console.OpenStandardInput(), new System.Text.UTF8Encoding(false))); // no console window here, so its encoding can't be set; answers are plain ASCII JSON
        JsonNode job;
        try { job = JsonNode.Parse(Console.In.ReadLine() ?? ""); } catch { Say(new { error = "bad job" }); return 2; }
        var items = job["items"].AsArray().Select(i => (from: Path.GetFullPath((string)i["from"]), to: (string)i["to"] is { } t ? Path.GetFullPath(t) : null)).ToList();
        long reserve = (long?)job["reserve"] ?? 0;
        if ((string)job["do"] == "look") return LookOnly(items);
        // one at a time, also across a HYPERSPACE that was closed while its helper was still finishing
        using var one = new Mutex(false, "HYPERSPACE-DiskMove");
        try { if (!one.WaitOne(20000)) { Say(new { done = true, error = "another move is still finishing. Try again in a minute", stopped = false }); return 1; } } catch (AbandonedMutexException) { }
        switch ((string)job["do"])
        {
            case "tidy": foreach (var (from, to) in items) Say(new { from, to, tidy = Tidy(from, to) }); return 0;
            case "move": break;
            default: Say(new { error = "bad job" }); return 2;
        }
        new Thread(() => { while (Console.In.ReadLine() is { } l) if (l.Trim() == "cancel") break; _cancel = 1; }) { IsBackground = true }.Start();
        var looks = new List<Look>();
        try
        {
            foreach (var (from, to) in items) { CheckPlaces(from, to); looks.Add(Walk(from)); }
            _total = looks.Sum(l => l.Bytes);
            foreach (var g in items.Zip(looks).GroupBy(x => Path.GetPathRoot(x.First.to).ToUpperInvariant()))
                if (new DriveInfo(g.Key).AvailableFreeSpace - g.Sum(x => x.Second.Bytes) < reserve) throw new Problem("not enough free space on the other drive");
        }
        catch (Stopped) { Say(new { done = true, error = (string)null, stopped = true }); return 0; }
        catch (Exception e) { Say(new { done = true, error = Plain(e), stopped = false }); return 1; }
        string error = null; bool stopped = false;
        for (int i = 0; i < items.Count && error == null && !stopped; i++)
        {
            var (from, to) = items[i];
            try
            {
                var left = MoveOne(from, to, looks[i]);
                Say(new { item = i, from, to, bytes = looks[i].Bytes, files = looks[i].Files, left });
            }
            catch (Stopped) { stopped = true; }
            catch (Exception e) { error = Plain(e); Say(new { item = i, from, to, error }); }
        }
        Say(new { done = true, error, stopped });
        return error != null ? 1 : 0;
    }
    static string Plain(Exception e) => e switch
    {
        Problem => e.Message,
        UnauthorizedAccessException => "Windows does not allow it: " + e.Message.Replace(@"\\?\", ""),
        _ => e.Message.Replace(@"\\?\", ""),
    };

    // ---------- 1. look ----------
    static int LookOnly(List<(string from, string to)> items)
    {
        var all = new List<object>(); var ids = new Dictionary<(uint, ulong), (uint links, int seen, long size)>();
        foreach (var (from, to) in items)
        {
            try
            {
                if (to != null) CheckPlaces(from, to);
                var l = Walk(from, ids);
                all.Add(new { from, to, bytes = l.Bytes, files = l.Files, programs = l.Programs, code = l.Code, dir = IsDir(from) });
            }
            catch (Exception e) { all.Add(new { from, to, error = Plain(e) }); }
        }
        // a file that keeps another name somewhere outside this pile frees nothing when its name here goes
        long stays = ids.Values.Where(v => v.seen < v.links).Sum(v => v.size), twice = ids.Values.Sum(v => v.size * (v.seen - 1));
        Say(new { items = all, stays, twice });
        return 0;
    }
    static void CheckPlaces(string from, string to)
    {
        if (Path.GetPathRoot(from).Equals(from, StringComparison.OrdinalIgnoreCase)) throw new Problem("a whole drive can't be moved");
        if (!There(from)) throw new Problem("it is not there any more");
        if (Path.GetPathRoot(from).Equals(Path.GetPathRoot(to), StringComparison.OrdinalIgnoreCase)) throw new Problem("it is already on that drive");
        if (There(to)) throw new Problem($"there is already something called \"{Path.GetFileName(to)}\" at the new place");
        foreach (var x in new[] { from + Old, from + Done, to + Moving }) if (There(x)) throw new Problem("an earlier move of this was cut off: tidy that up first");
        // no link anywhere on the way there or on the way to the original: what the map shows is what gets touched
        foreach (var start in new[] { from, to })
            for (var d = Path.GetDirectoryName(start); d != null; d = Path.GetDirectoryName(d))
            {
                if (Directory.Exists(L(d)) && Surrogate(new DirectoryInfo(L(d)))) throw new Problem($"\"{d}\" is a signpost to another folder");
                if (There(Path.Combine(d, ".git"))) throw new Problem($"\"{Path.GetFileName(d)}\" is a code project, and its parts have to stay together");
            }
    }
    static bool Surrogate(FileSystemInfo i) => (i.Attributes & FileAttributes.ReparsePoint) != 0 && i.LinkTarget != null;

    static Look Walk(string root, Dictionary<(uint, ulong), (uint links, int seen, long size)> ids = null)
    {
        var l = new Look();
        void File_(FileInfo f, string rel)
        {
            if ((f.Attributes & FileAttributes.ReparsePoint) != 0) throw new Problem($"\"{rel}\" is a signpost or a cloud file, not a normal file");
            if ((f.Attributes & FileAttributes.Encrypted) != 0) throw new Problem($"\"{rel}\" is encrypted by Windows");
            l.All.Add(new Entry(rel, false, f.Length, f.LastWriteTimeUtc.Ticks, f.Attributes)); l.Files++; l.Bytes += f.Length;
            if (f.Extension.Equals(".exe", StringComparison.OrdinalIgnoreCase) || f.Extension.Equals(".dll", StringComparison.OrdinalIgnoreCase)) l.Programs++;
            if (ids == null || f.Length == 0) return;
            try
            {
                using var h = File.OpenHandle(f.FullName, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
                if (GetFileInformationByHandle(h, out var i) && i.Links > 1)
                {
                    var key = (i.Volume, ((ulong)i.IdHigh << 32) | i.IdLow); l.Shared++;
                    ids[key] = ids.TryGetValue(key, out var v) ? (v.links, v.seen + 1, v.size) : (i.Links, 1, f.Length);
                }
            }
            catch (IOException) { throw new Problem($"\"{rel}\" is in use by a program"); }
        }
        void Folder(DirectoryInfo d, string rel)
        {
            if (Surrogate(d)) throw new Problem($"\"{(rel == "" ? d.Name : rel)}\" in it is a signpost to another folder, so it stays where it is");
            l.All.Add(new Entry(rel, true, 0, 0, d.Attributes));
            foreach (var e in d.EnumerateFileSystemInfos("*", new EnumerationOptions { AttributesToSkip = 0, IgnoreInaccessible = false }))
            {
                if (_cancel != 0) throw new Stopped();
                var r = rel == "" ? e.Name : rel + "\\" + e.Name;
                if (e.Name.Equals(".git", StringComparison.OrdinalIgnoreCase)) l.Code = true;
                if (e is DirectoryInfo sub) Folder(sub, r); else File_((FileInfo)e, r);
            }
        }
        if (IsDir(root)) Folder(new DirectoryInfo(L(root)), ""); else File_(new FileInfo(L(root)), "");
        return l;
    }

    // ---------- 2 to 4. the move ----------
    static string In(string root, string rel) => rel == "" ? root : root + "\\" + rel;
    static int MoveOne(string from, string to, Look look)
    {
        string half = to + Moving, old = from + Old, gone = from + Done;
        bool dir = look.All[0].Dir, made = false;
        long before = _moved;
        var parents = new List<string>(); // folders made on the way there: taken away again if it fails and they are empty
        try
        {
            for (var p = Path.GetDirectoryName(to); p != null && !Directory.Exists(L(p)); p = Path.GetDirectoryName(p)) parents.Add(p);
            Directory.CreateDirectory(L(Path.GetDirectoryName(to)));
            foreach (var e in look.All)
            {
                if (_cancel != 0) throw new Stopped();
                if (e.Dir) { Directory.CreateDirectory(L(In(half, e.Rel))); made = true; continue; }
                made = true;
                CopyAndCompare(In(from, e.Rel), In(half, e.Rel), e);
            }
            foreach (var e in Enumerable.Reverse(look.All)) if (e.Dir) // deepest first, so writing into a folder doesn't touch its dates again
            {
                var a = new DirectoryInfo(L(In(from, e.Rel))); var b = new DirectoryInfo(L(In(half, e.Rel)));
                b.CreationTimeUtc = a.CreationTimeUtc; b.LastWriteTimeUtc = a.LastWriteTimeUtc;
                b.Attributes = a.Attributes & (FileAttributes.Hidden | FileAttributes.System | FileAttributes.ReadOnly | FileAttributes.Directory);
            }
        }
        catch { if (made) Wipe(half); DropEmpty(parents); _moved = before; throw; }

        // set the original aside
        try { Rename(from, old, dir); }
        catch (Exception) { Wipe(half); DropEmpty(parents); throw new Problem($"\"{Path.GetFileName(from)}\" is in use by a program. Close it and try again. Nothing was moved"); }
        try
        {
            if (!dir) using (File.OpenHandle(L(old), FileMode.Open, FileAccess.Read, FileShare.Delete)) { } // a single file can be renamed while a program has it open: not any more
            var again = Walk(old);
            if (!Same(look.All, again.All)) throw new Problem($"\"{Path.GetFileName(from)}\" changed while it was being copied. Nothing was moved");
            Rename(half, to, dir);
        }
        catch (Exception e)
        {
            try { Rename(old, from, dir); }
            catch (Exception) { throw new Problem($"\"{Path.GetFileName(from)}\" is whole, but could not get its name back yet. Press TIDY UP"); } // the copy stays too
            Wipe(half); DropEmpty(parents);
            if (e is IOException) throw new Problem($"\"{Path.GetFileName(from)}\" is in use by a program. Close it and try again. Nothing was moved");
            throw;
        }
        FlushFolder(Path.GetDirectoryName(to));
        try { Rename(old, gone, dir); }
        catch { return -1; } // both are complete: the copy at its new place, the original as .hs-old (tidy puts its name back)
        return Wipe(gone);
    }
    static bool Same(List<Entry> a, List<Entry> b)
    {
        if (a.Count != b.Count) return false;
        var x = a.ToDictionary(e => e.Rel, StringComparer.Ordinal);
        return b.All(e => x.TryGetValue(e.Rel, out var o) && o.Dir == e.Dir && o.Size == e.Size && o.Written == e.Written);
    }
    static void Rename(string a, string b, bool dir)
    {
        for (int i = 0; ; i++) // a virus scanner can hold a fresh file for a moment
            try { if (dir) Directory.Move(L(a), L(b)); else File.Move(L(a), L(b)); return; }
            catch (Exception e) when (i < 8 && e is IOException or UnauthorizedAccessException) { Thread.Sleep(150); }
    }

    static void CopyAndCompare(string a, string b, Entry e)
    {
        _now = Path.GetFileName(a);
        // held open so no program can write to it while it is copied and compared
        SafeFileHandle src;
        try { src = File.OpenHandle(L(a), FileMode.Open, FileAccess.Read, FileShare.Read); }
        catch (IOException) { throw new Problem($"\"{_now}\" is in use by a program. Close it and try again. Nothing was moved"); }
        using (src)
        {
            if (RandomAccess.GetLength(src) != e.Size) throw new Problem($"\"{_now}\" changed. Nothing was moved");
            long start = _moved;
            ProgressFn fn = (_, done, _, _, _, _, _, _, _) => { _moved = start + done / 2; Tell(); return _cancel != 0 ? 1u : 0u; };
            // CopyFileEx keeps the dates, the attributes and the extra streams (such as "this came from the internet")
            bool ok = CopyFileExW(L(a), L(b), fn, IntPtr.Zero, ref _cancel, 0x1 /* fail if it exists */);
            int err = Marshal.GetLastWin32Error();
            GC.KeepAlive(fn);
            if (!ok) { if (_cancel != 0) throw new Stopped(); throw new Problem(err == 112 ? "the other drive is full. Nothing was moved" : $"\"{_now}\" could not be copied ({new System.ComponentModel.Win32Exception(err).Message})"); }
            var at = File.GetAttributes(L(b));
            if ((at & FileAttributes.ReadOnly) != 0) File.SetAttributes(L(b), at & ~FileAttributes.ReadOnly);
            Compare(src, b, e.Size, start);
            if ((at & FileAttributes.ReadOnly) != 0) File.SetAttributes(L(b), at);
            _moved = start + e.Size;
        }
    }
    // reads the copy back past Windows' memory cache (from the drive itself) next to the original
    static unsafe void Compare(SafeFileHandle src, string b, long size, long start)
    {
        const int N = 4 << 20;
        using (var w = File.OpenHandle(L(b), FileMode.Open, FileAccess.ReadWrite, FileShare.Read)) RandomAccess.FlushToDisk(w);
        using var dst = File.OpenHandle(L(b), FileMode.Open, FileAccess.Read, FileShare.Read, (FileOptions)0x20000000 /* no buffering */);
        if (RandomAccess.GetLength(dst) != size) throw new Problem($"the copy of \"{_now}\" is not the same size. Nothing was moved");
        byte* pa = (byte*)NativeMemory.AlignedAlloc(N, 4096), pb = (byte*)NativeMemory.AlignedAlloc(N, 4096);
        try
        {
            for (long at = 0; at < size;)
            {
                if (_cancel != 0) throw new Stopped();
                int want = (int)Math.Min(N, size - at), got = 0;
                while (got < want) { int r = RandomAccess.Read(src, new Span<byte>(pa + got, want - got), at + got); if (r == 0) break; got += r; }
                int back = RandomAccess.Read(dst, new Span<byte>(pb, N), at); // whole aligned blocks only; short at the end of the file
                if (got != want || back < want || !new Span<byte>(pa, want).SequenceEqual(new Span<byte>(pb, want))) throw new Problem($"the copy of \"{_now}\" is not identical. Nothing was moved");
                at += want; _moved = start + size / 2 + at / 2; Tell();
            }
        }
        finally { NativeMemory.AlignedFree(pa); NativeMemory.AlignedFree(pb); }
    }
    static void Tell()
    {
        long t = Environment.TickCount64;
        if (t - _lastSay < 200) return;
        _lastSay = t; Say(new { moved = _moved, total = _total, now = _now });
    }

    // ---------- clearing up: only ever a name this file made ----------
    static int Wipe(string p)
    {
        if (!(p.EndsWith(Moving) || p.EndsWith(Done))) throw new InvalidOperationException("not ours to delete");
        int left = 0;
        void Del(string x)
        {
            try
            {
                var at = File.GetAttributes(L(x));
                if ((at & FileAttributes.Directory) == 0) { if ((at & FileAttributes.ReadOnly) != 0) File.SetAttributes(L(x), FileAttributes.Normal); File.Delete(L(x)); return; }
                if ((at & FileAttributes.ReparsePoint) == 0) foreach (var e in Directory.GetFileSystemEntries(L(x))) Del(e); // a link: only the link itself goes
                if ((at & FileAttributes.ReadOnly) != 0) File.SetAttributes(L(x), at & ~FileAttributes.ReadOnly);
                Directory.Delete(L(x), false);
            }
            catch { left++; }
        }
        if (There(p)) Del(p);
        return left;
    }
    static void DropEmpty(List<string> parents) { foreach (var p in parents) try { Directory.Delete(L(p), false); } catch { return; } }

    // -> "back" (the original is in its old place), "moved" (the copy is in its new place), "both", "away" (a drive is not
    // connected: nothing touched), "stuck" (nothing deleted: look again later), "lost". Deletes a copy only next to a whole
    // original, and the rest of an original only when everything still in it is at the new place too.
    static string Tidy(string from, string to)
    {
        try
        {
            if (!Directory.Exists(Path.GetPathRoot(from)) || !Directory.Exists(Path.GetPathRoot(to))) return "away";
            bool sign = Directory.Exists(L(from)) && Surrogate(new DirectoryInfo(L(from))), orig = There(from) && !sign;
            if (There(from + Old))
            {
                if (There(from)) return "stuck";
                Rename(from + Old, from, IsDir(from + Old)); orig = true;
            }
            if (There(from + Done))
            {
                if (orig) return "stuck";
                if (!There(to) && There(to + Moving)) Rename(to + Moving, to, IsDir(to + Moving)); // its real name got lost in a power cut
                if (!There(to) || !Covers(from + Done, to)) return "stuck"; // another stick on this letter? part of the original may be gone already
                return Wipe(from + Done) == 0 ? "moved" : "stuck";
            }
            if (There(to + Moving)) { if (!orig) return "stuck"; if (Wipe(to + Moving) > 0) return "stuck"; }
            return orig ? There(to) ? "both" : "back" : There(to) ? "moved" : "lost";
        }
        catch { return "stuck"; }
    }
    static bool Covers(string part, string whole) => Walk(part).All.All(e => { var p = L(In(whole, e.Rel)); return e.Dir ? Directory.Exists(p) : File.Exists(p) && new FileInfo(p).Length == e.Size && Twins(In(part, e.Rel), p); });
    static bool Twins(string a, string b) // every byte
    {
        using var x = File.OpenRead(L(a)); using var y = File.OpenRead(L(b));
        byte[] p = new byte[1 << 20], q = new byte[1 << 20];
        for (; ; ) { int n = x.ReadAtLeast(p, p.Length, false), m = y.ReadAtLeast(q, q.Length, false); if (n != m || !p.AsSpan(0, n).SequenceEqual(q.AsSpan(0, m))) return false; if (n == 0) return true; }
    }

    [DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true)] static extern SafeFileHandle CreateFileW(string n, uint access, uint share, IntPtr sec, uint disp, uint flags, IntPtr tmpl);
    [DllImport("kernel32")] static extern bool FlushFileBuffers(SafeFileHandle h);
    static void FlushFolder(string p) { using var h = CreateFileW(L(p), 0x40000000, 7, IntPtr.Zero, 3, 0x02000000, IntPtr.Zero); if (!h.IsInvalid) FlushFileBuffers(h); } // the new name itself on the drive, as far as Windows lets us
}
