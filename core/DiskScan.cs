using System.Collections.Concurrent;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;

namespace HyperCore;

/// `--diskscan <drive or folder> --out <file.json>`: reads how big everything is, for the STORAGE map. READ-ONLY: it
/// opens folders for listing, never a file, and changes nothing. Runs as its own short-lived process, not as admin.
///   * sizes are what the drive really gives up (allocated), so cloud placeholders count as nothing
///   * a file with several names (hard links) counts ONCE, at its alphabetically first name; "h" = bytes shared that way
///   * links to other folders (junctions, symlinks) are listed in "links" [[path, target], ...] and never walked, so nothing counts twice
///   * a folder or file under the threshold is folded into its parent's "r": [type, bytes, files]
/// stdout: one JSON line about every half second { files, dirs, bytes, top: [[name, bytes], ...] }, last line { done: true, ... }.
static unsafe class DiskScan
{
    // ---------- types: the same order as TYPES in modules/storage/logic.js ----------
    const int Other = 6, TypeCount = 7;
    static readonly Dictionary<string, byte> TypeOf = MakeTypes();
    static Dictionary<string, byte> MakeTypes()
    {
        var d = new Dictionary<string, byte>(StringComparer.OrdinalIgnoreCase);
        void Add(byte t, string list) { foreach (var x in list.Split(' ')) d[x] = t; }
        Add(0, "mp4 mov mkv avi webm wmv m4v mpg mpeg mts m2ts flv 3gp vob mxf dxv braw r3d insv");
        Add(1, "jpg jpeg png gif webp bmp tif tiff heic heif raw cr2 cr3 nef arw dng psd psb svg ico exr tga hdr dds avif kra xcf");
        Add(2, "mp3 wav flac aif aiff m4a aac ogg opus wma alac mid midi als alp adg asd nki ncw sf2 vst3");
        Add(3, "exe dll sys msi msix appx pak ucas utoc vpk bsp wad bundle assets resource ress sarc sga forge archive big rpf esm bsa ba2 node pyd so lib pdb winmd drv ocx cab msp msu etl");
        Add(4, "pdf doc docx xls xlsx ppt pptx txt md rtf csv json xml yml yaml html htm css js mjs cjs ts tsx jsx py cs cpp c h hpp java rs go sh ps1 bat ino map sql db sqlite blend toe tox log odt ods epub lua glsl");
        Add(5, "zip 7z rar gz tar xz bz2 zst iso img vhd vhdx vmdk qcow2 wim esd dmg bak tgz asar whl nupkg jar crx pack");
        return d;
    }
    public static byte Classify(string name)
    {
        int i = name.LastIndexOf('.');
        return i > 0 && TypeOf.TryGetValue(name[(i + 1)..], out var t) ? t : (byte)Other;
    }

    // ---------- Windows ----------
    [DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr CreateFileW(string n, uint access, uint share, IntPtr sec, uint disp, uint flags, IntPtr tmpl);
    [DllImport("kernel32", SetLastError = true)] static extern bool GetFileInformationByHandleEx(IntPtr h, int cls, byte* buf, uint n);
    [DllImport("kernel32")] static extern bool CloseHandle(IntPtr h);
    const uint AttrDir = 0x10, AttrReparse = 0x400, NameSurrogate = 0x20000000; // the tag bit of "this is really somewhere else"
    const int BufSize = 262144;

    struct Big { public string Name; public long Size, Id; public byte Type; }
    sealed class Dir
    {
        public Dir Parent; public string Name; public Dir[] Kids = []; public List<Big> Files; 
        public long Total, Shared; public int Count; public long[] Bytes; public int[] Files_; public bool Denied;
        public string Path { get { if (Parent == null) return Name; var p = Parent.Path; return p.EndsWith('\\') ? p + Name : p + "\\" + Name; } }
        public void Grow(long bytes, int files) { for (var d = this; d != null; d = d.Parent) { Interlocked.Add(ref d.Total, bytes); Interlocked.Add(ref d.Count, files); } }
    }
    readonly record struct Twin(long Id, Dir At, string Name, long Size, byte Type);

    static readonly ConcurrentStack<Dir> Todo = new();
    static readonly ConcurrentDictionary<long, Twin> Seen = new();
    static readonly ConcurrentBag<Twin> Twins = [];
    static readonly ConcurrentBag<string> Links = [];
    static int _pending; static long _dirs, _denied, _threshold; static bool _ids;

    public static int Run(string[] args)
    {
        string root = After(args, "--diskscan"), outFile = After(args, "--out");
        if (root == null || outFile == null || !Directory.Exists(root)) { Console.WriteLine("{\"error\":\"that drive is not there\"}"); return 2; }
        root = Path.GetFullPath(root);
        var drive = new DriveInfo(Path.GetPathRoot(root));
        bool whole = root.Equals(drive.Name, StringComparison.OrdinalIgnoreCase);
        long used = drive.TotalSize - drive.TotalFreeSpace;
        _ids = drive.DriveFormat == "NTFS"; // other formats have no dependable file numbers (and no hard links)
        _threshold = long.TryParse(After(args, "--min"), out var min) ? min : Math.Max(1 << 20, used / 100000);
        try { using var me = Process.GetCurrentProcess(); me.PriorityClass = ProcessPriorityClass.BelowNormal; } catch { }

        var top = new Dir { Name = root };
        Todo.Push(top); _pending = 1;
        var clock = Stopwatch.StartNew();
        int n = Math.Clamp(Environment.ProcessorCount - 2, 2, 14);
        var threads = Enumerable.Range(0, n).Select(_ => { var t = new Thread(Work) { IsBackground = true }; t.Start(); return t; }).ToList();
        while (Volatile.Read(ref _pending) > 0)
        {
            Thread.Sleep(clock.ElapsedMilliseconds < 1000 ? 50 : 500);
            if (clock.ElapsedMilliseconds < 400) continue;
            var now = top.Kids.Select(k => (k.Name, k.Total)).Where(k => k.Total > 0).OrderByDescending(k => k.Total).Take(40).Select(k => new object[] { k.Name, k.Total });
            if (!Say(new { files = top.Count, dirs = Interlocked.Read(ref _dirs), bytes = Interlocked.Read(ref top.Total), top = now })) return 3; // nobody listens any more
        }
        threads.ForEach(t => t.Join());
        SettleTwins();

        long free = drive.TotalFreeSpace;
        var tmp = outFile + ".tmp";
        using (var fs = File.Create(tmp))
        using (var w = new Utf8JsonWriter(fs, new JsonWriterOptions { SkipValidation = true, MaxDepth = 2000 }))
        {
            w.WriteStartObject();
            w.WriteString("root", root); w.WriteString("fs", drive.DriveFormat); w.WriteString("label", drive.VolumeLabel); w.WriteNumber("size", drive.TotalSize); w.WriteNumber("free", free);
            w.WriteNumber("at", DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()); w.WriteNumber("denied", _denied); w.WriteNumber("min", _threshold); w.WriteBoolean("whole", whole);
            w.WriteNumber("took", clock.ElapsedMilliseconds);
            w.WriteStartArray("links");
            foreach (var l in Links.Order())
            {
                string to = null; try { to = new DirectoryInfo(l).ResolveLinkTarget(true)?.FullName; } catch { }
                if (to != null) { w.WriteStartArray(); w.WriteStringValue(l); w.WriteStringValue(to.Replace(@"\\?\", "")); w.WriteEndArray(); }
            }
            w.WriteEndArray();
            w.WritePropertyName("tree"); Write(w, top);
            w.WriteEndObject();
        }
        File.Move(tmp, outFile, true);
        Say(new { done = true, files = top.Count, dirs = _dirs, bytes = top.Total, denied = _denied, ms = clock.ElapsedMilliseconds });
        return 0;
    }
    static string After(string[] a, string k) { int i = Array.IndexOf(a, k); return i >= 0 && i + 1 < a.Length ? a[i + 1] : null; }
    static bool Say(object o) { try { Console.WriteLine(JsonSerializer.Serialize(o)); Console.Out.Flush(); return true; } catch (IOException) { return false; } }

    static void Work()
    {
        var buf = (byte*)NativeMemory.AlignedAlloc(BufSize, 8);
        var spin = new SpinWait();
        while (Volatile.Read(ref _pending) > 0)
        {
            if (!Todo.TryPop(out var d)) { spin.SpinOnce(); continue; }
            try { One(d, buf); } catch { d.Denied = true; Interlocked.Increment(ref _denied); }
            Interlocked.Decrement(ref _pending);
        }
        NativeMemory.AlignedFree(buf);
    }

    static void One(Dir d, byte* buf)
    {
        Interlocked.Increment(ref _dirs);
        var path = d.Path;
        var h = CreateFileW(path.StartsWith(@"\\") ? path : @"\\?\" + path, 1, 7, IntPtr.Zero, 3, 0x02000000, IntPtr.Zero); // list only, share everything
        if (h == -1) { d.Denied = true; Interlocked.Increment(ref _denied); return; }
        var kids = new List<Dir>(); long sum = 0; int files = 0;
        try
        {
            int cls = 11; bool any = false; // FileIdBothDirectoryRestartInfo, then FileIdBothDirectoryInfo
            while (GetFileInformationByHandleEx(h, cls, buf, BufSize))
            {
                cls = 10; any = true;
                for (byte* p = buf; ;)
                {
                    uint next = *(uint*)p, attr = *(uint*)(p + 56), tag = *(uint*)(p + 64);
                    var name = new string((char*)(p + 104), 0, *(int*)(p + 60) / 2);
                    if (name != "." && name != "..")
                    {
                        bool link = (attr & AttrReparse) != 0 && (tag & NameSurrogate) != 0;
                        if ((attr & AttrDir) != 0) { if (link) Links.Add(path.TrimEnd('\\') + "\\" + name); else kids.Add(new Dir { Parent = d, Name = name }); }
                        else if (!link) { files++; sum += Add(d, name, *(long*)(p + 48), *(long*)(p + 96)); }
                    }
                    if (next == 0) break;
                    p += next;
                }
            }
            if (!any && Marshal.GetLastWin32Error() is not (18 or 2 or 0)) (kids, files, sum) = Plain(d, path); // a drive format without that call
        }
        finally { CloseHandle(h); }
        d.Kids = [.. kids];
        d.Grow(sum, files);
        if (kids.Count == 0) return;
        Interlocked.Add(ref _pending, kids.Count);
        foreach (var k in kids) Todo.Push(k);
    }
    static (List<Dir>, int, long) Plain(Dir d, string path)
    {
        var kids = new List<Dir>(); int files = 0; long sum = 0;
        foreach (var e in new DirectoryInfo(path).EnumerateFileSystemInfos())
        {
            if (e.LinkTarget != null) continue;
            if (e is DirectoryInfo) kids.Add(new Dir { Parent = d, Name = e.Name }); else { files++; sum += Add(d, e.Name, ((FileInfo)e).Length, 0); }
        }
        return (kids, files, sum);
    }

    static long Add(Dir d, string name, long size, long id)
    {
        var type = Classify(name);
        (d.Bytes ??= new long[TypeCount])[type] += size; (d.Files_ ??= new int[TypeCount])[type]++;
        if (size >= _threshold) (d.Files ??= []).Add(new Big { Name = name, Size = size, Id = id, Type = type });
        if (_ids && size > 0) { var t = new Twin(id, d, name, size, type); if (!Seen.TryAdd(id, t)) Twins.Add(t); }
        return size;
    }

    // one file, several names: keep the size at the alphabetically first name and take it off the others
    static void SettleTwins()
    {
        foreach (var g in Twins.GroupBy(t => t.Id))
        {
            var all = g.Append(Seen[g.Key]).Select(t => (t, path: t.At.Path + "\\" + t.Name)).OrderBy(x => x.path, StringComparer.OrdinalIgnoreCase).Select(x => x.t).ToList();
            foreach (var t in all) for (var d = t.At; d != null; d = d.Parent) d.Shared += t.Size;
            foreach (var t in all.Skip(1))
            {
                t.At.Grow(-t.Size, 0); t.At.Bytes[t.Type] -= t.Size; t.At.Files_[t.Type]--;
                int i = t.At.Files?.FindIndex(f => f.Id == t.Id && f.Name == t.Name) ?? -1;
                if (i >= 0) t.At.Files.RemoveAt(i);
            }
        }
    }

    // { n: name, s: bytes, c: files, k: [folders and big files, big first], r: [[type, bytes, files], ...], h: shared, x: could not be read }
    // a big file is { n, s, t: type }
    static (long[], int[]) Write(Utf8JsonWriter w, Dir d)
    {
        var bytes = new long[TypeCount]; var count = new int[TypeCount];
        void Fold(Dir x) { if (x.Bytes != null) for (int i = 0; i < TypeCount; i++) { bytes[i] += x.Bytes[i]; count[i] += x.Files_[i]; } }
        void FoldAll(Dir x) { Fold(x); foreach (var k in x.Kids) FoldAll(k); }
        w.WriteStartObject();
        w.WriteString("n", d.Name); w.WriteNumber("s", d.Total); w.WriteNumber("c", d.Count);
        if (d.Shared > 0) w.WriteNumber("h", d.Shared);
        if (d.Denied) w.WriteNumber("x", 1);
        Fold(d);
        var big = d.Kids.Where(k => k.Total >= _threshold).Select(k => (size: k.Total, dir: k, file: default(Big)))
            .Concat((d.Files ?? []).Select(f => (size: f.Size, dir: (Dir)null, file: f))).OrderByDescending(x => x.size).ToList();
        foreach (var k in d.Kids) if (k.Total < _threshold) FoldAll(k);
        if (big.Count > 0)
        {
            w.WriteStartArray("k");
            foreach (var (_, dir, f) in big)
            {
                if (dir != null) { Write(w, dir); continue; }
                bytes[f.Type] -= f.Size; count[f.Type]--;
                w.WriteStartObject(); w.WriteString("n", f.Name); w.WriteNumber("s", f.Size); w.WriteNumber("t", f.Type); w.WriteEndObject();
            }
            w.WriteEndArray();
        }
        if (bytes.Any(b => b > 0))
        {
            w.WriteStartArray("r");
            for (int i = 0; i < TypeCount; i++) if (bytes[i] > 0) { w.WriteStartArray(); w.WriteNumberValue(i); w.WriteNumberValue(bytes[i]); w.WriteNumberValue(count[i]); w.WriteEndArray(); }
            w.WriteEndArray();
        }
        w.WriteEndObject();
        return (bytes, count);
    }
}
