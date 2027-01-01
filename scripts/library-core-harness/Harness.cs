using System.Buffers.Binary;
using System.Diagnostics;
using System.Runtime.InteropServices;
using HyperCore;
using Microsoft.Data.Sqlite;

// core/Library.cs + DropModel.cs + RbSql.cs on a made-up rekordbox library in a throwaway folder (HS_TEST_LIB_DIR): never the real one.
// Used by scripts/test-core-library.js. It has no hardware code in it at all.
var dir = Environment.GetEnvironmentVariable("HS_TEST_LIB_DIR") ?? throw new Exception("HS_TEST_LIB_DIR");
Library.RbDir = Path.Combine(dir, "rekordbox"); DropModel.Dir = Path.Combine(dir, "data"); RbSql.UserDir = Path.Combine(dir, "native");
if (args.Contains("--make")) { Made.Up(); return 0; }
if (args.Contains("--folders")) { Console.WriteLine(RbSql.Folder(true)); Console.WriteLine(RbSql.Folder(false)); return 0; }
if (args.Contains("--where")) // which files a Windows DLL and the database really came from
{
    try { Net.GetNumberOfInterfaces(out _); } catch (EntryPointNotFoundException) { }
    try { if (args.Contains("--old")) SQLitePCL.Batteries_V2.Init(); else RbSql.Init(); } catch (Exception e) { Console.WriteLine("sqlite: " + e.Message); }
    foreach (ProcessModule m in Process.GetCurrentProcess().Modules)
        if (m.ModuleName.ToLowerInvariant() is var n && (n == "iphlpapi.dll" || n.StartsWith("e_sqlcipher"))) Console.WriteLine(m.FileName);
    return 0;
}
return args.Contains("--lib-serve") ? Library.Serve() : 1;

static class Net { [DllImport("iphlpapi.dll")] public static extern uint GetNumberOfInterfaces(out uint n); }

static class Made
{
    public static void Up()
    {
        Directory.CreateDirectory(Path.Combine(Library.RbDir, "share", "a"));
        RbSql.Init();
        using var c = new SqliteConnection($"Data Source={Path.Combine(Library.RbDir, "master.db")};Pooling=False");
        c.Open();
        void X(string sql) { using var k = c.CreateCommand(); k.CommandText = sql; k.ExecuteNonQuery(); }
        X("PRAGMA key = '402fd482c38817c35ffa8ffb8c7d93143b749e7d315df7a81732a1ff43608497';");
        X(@"CREATE TABLE djmdColor(ID, ColorCode, Commnt); CREATE TABLE djmdCue(ContentID, InMsec, OutMsec, Kind, ColorTableIndex, Comment, rb_local_deleted);
            CREATE TABLE djmdContent(ID, FolderPath, Title, ArtistID, AlbumID, GenreID, BPM, KeyID, Length, Rating, ColorID, DJPlayCount, ImagePath, AnalysisDataPath, FileType,
              BitRate, SampleRate, ReleaseYear, Commnt, DateCreated, LabelID, RemixerID, FileSize, rb_local_deleted);
            CREATE TABLE djmdArtist(ID, Name); CREATE TABLE djmdAlbum(ID, Name); CREATE TABLE djmdGenre(ID, Name); CREATE TABLE djmdLabel(ID, Name); CREATE TABLE djmdKey(ID, ScaleName);
            CREATE TABLE djmdPlaylist(ID, Name, ParentID, Attribute, Seq, rb_local_deleted); CREATE TABLE djmdSongPlaylist(PlaylistID, ContentID, TrackNo, rb_local_deleted);
            CREATE TABLE djmdHistory(ID, Name, DateCreated, rb_local_deleted); CREATE TABLE djmdSongHistory(HistoryID, ContentID, TrackNo, rb_local_deleted);
            INSERT INTO djmdArtist VALUES(7, 'Café Ünïcode'); INSERT INTO djmdKey VALUES(1, '4A');
            INSERT INTO djmdContent(ID, FolderPath, Title, ArtistID, KeyID, BPM, Length, AnalysisDataPath, rb_local_deleted) VALUES('101', 'C:/nowhere/made-up.mp3', 'Made up', 7, 1, 14000, 110, '/a/ONE.DAT', 0);
            INSERT INTO djmdCue VALUES('101', 1000, NULL, 0, 0, 'intro', 0);
            INSERT INTO djmdPlaylist VALUES('5', 'Set', 'root', 0, 1, 0); INSERT INTO djmdSongPlaylist VALUES('5', '101', 1, 0);");
        // 64 bars at 140 BPM, quiet for 32 and loud after: a drop at bar 32
        const int bars = 64; double beat = 60000 / 140.0;
        var grid = new byte[bars * 4 * 8];
        for (int i = 0; i < bars * 4; i++)
        {
            BinaryPrimitives.WriteUInt16BigEndian(grid.AsSpan(i * 8), (ushort)(i % 4 + 1)); BinaryPrimitives.WriteUInt16BigEndian(grid.AsSpan(i * 8 + 2), 14000);
            BinaryPrimitives.WriteUInt32BigEndian(grid.AsSpan(i * 8 + 4), (uint)Math.Round(i * beat));
        }
        int n = (int)(bars * 4 * beat * 0.15); var wave = new byte[n * 2];
        for (int i = 0; i < n; i++) BinaryPrimitives.WriteUInt16BigEndian(wave.AsSpan(i * 2), (ushort)((i < n / 2 ? 1 : 7) << 13 | 2 << 10 | 2 << 7 | (i < n / 2 ? 6 : 30) << 2));
        File.WriteAllBytes(Path.Combine(Library.RbDir, "share", "a", "ONE.DAT"), Anlz("PQTZ", grid, bars * 4));
        File.WriteAllBytes(Path.Combine(Library.RbDir, "share", "a", "ONE.EXT"), Anlz("PWV5", wave, n));
    }
    static byte[] Anlz(string tag, byte[] body, int count)
    {
        var f = new byte[12 + 24 + body.Length]; void U(int at, int v) => BinaryPrimitives.WriteInt32BigEndian(f.AsSpan(at), v);
        "PMAI"u8.CopyTo(f); U(4, 12); U(8, f.Length); System.Text.Encoding.ASCII.GetBytes(tag).CopyTo(f, 12); U(16, 24); U(20, 24 + body.Length); U(32, count); body.CopyTo(f, 36);
        return f;
    }
}
namespace HyperCore
{
    static class Log { public static void W(string s) { } }
    static class TaskSetup { public static string SafeDir => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "HYPERSPACE Core"); }
}
