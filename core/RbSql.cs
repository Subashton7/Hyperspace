using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Security.Principal;

namespace HyperCore;

/// Starts SQLCipher (rekordbox's database engine), the only native DLL HyperCore brings along. The DLL sits inside HyperCore.exe
/// as a resource and is unpacked here, by full path. It must never go back to .NET's own unpacking
/// (IncludeNativeLibrariesForSelfExtract): that puts it in the user's Temp folder at every start, reuses whatever is already there, and
/// looks in that folder first for EVERY Windows DLL the core calls, so any program could plant one and have it run as admin.
/// scripts/build-core.js refuses to finish a build that would unpack anything; scripts/test-core-library.js shows the difference.
static class RbSql
{
    static readonly object L = new();
    static bool _ready;

    /// as admin (HYPERSPACE itself was started as admin): only from the folder that only admins can write to
    internal static string Folder(bool elevated) => elevated ? TaskSetup.SafeDir : UserDir;
    internal static string UserDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "HYPERSPACE", "native");

    // asked from Windows itself: Program.Elevated is only filled in on some of the ways to start
    static bool IsElevated() { using var me = WindowsIdentity.GetCurrent(); return new WindowsPrincipal(me).IsInRole(WindowsBuiltInRole.Administrator); }

    public static void Init()
    {
        lock (L)
        {
            if (_ready) return;
            var dll = Unpack(Folder(IsElevated()));
            NativeLibrary.SetDllImportResolver(typeof(SQLitePCL.SQLite3Provider_e_sqlcipher).Assembly,
                (name, _, _) => name == "e_sqlcipher" ? NativeLibrary.Load(dll) : IntPtr.Zero);
            _ready = true;
        }
        SQLitePCL.Batteries_V2.Init();
    }

    /// writes the DLL unless exactly this one is there already; the name carries its fingerprint, so versions never clash
    internal static string Unpack(string dir)
    {
        using var s = Assembly.GetExecutingAssembly().GetManifestResourceStream("e_sqlcipher.dll") ?? throw new Exception("the database engine is missing from this build");
        var want = new byte[s.Length];
        s.ReadExactly(want);
        var hash = SHA256.HashData(want);
        var file = Path.Combine(dir, $"e_sqlcipher-{Convert.ToHexString(hash)[..16]}.dll");
        bool Good() { try { return SHA256.HashData(File.ReadAllBytes(file)).AsSpan().SequenceEqual(hash); } catch { return false; } }
        if (Good()) return file;
        Directory.CreateDirectory(dir);
        var tmp = file + "." + Environment.ProcessId + ".tmp";
        File.WriteAllBytes(tmp, want);
        try { File.Move(tmp, file, true); }
        catch { try { File.Delete(tmp); } catch { } if (!Good()) throw; } // (another HyperCore was quicker)
        return file;
    }
}
