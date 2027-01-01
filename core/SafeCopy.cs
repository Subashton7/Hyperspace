namespace HyperCore;

/// Puts a new HyperCore.exe over the installed one, also while that one is running (the fan regulator uses the same file):
/// Windows lets a running program be renamed, just not overwritten. Tested by scripts/safecopy-harness on throwaway folders.
public static class SafeCopy
{
    /// Another HyperCore reading the file (it takes its fingerprint at every start, seconds on a busy laptop) stopped the
    /// swap at most starts: wait for it instead of giving up.
    public static string Into(string dir, string from)
    {
        for (int i = 0; ; i++)
            try { return Once(dir, from); }
            catch (IOException e) when (i < 20 && (e.HResult & 0xFFFF) is 32 or 33) { Thread.Sleep(500); } // in use / locked
    }

    /// opened so that others may still rename or replace it
    public static FileStream Read(string file) => new(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, 1 << 16);

    static string Once(string dir, string from)
    {
        Directory.CreateDirectory(dir);
        var exe = Path.Combine(dir, "HyperCore.exe");
        if (string.Equals(from, exe, StringComparison.OrdinalIgnoreCase)) return exe;
        try { File.Copy(from, exe, true); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException && File.Exists(exe))
        {
            var aside = Path.Combine(dir, $"HyperCore.old-{DateTime.Now:yyyyMMddHHmmssfff}.exe");
            File.Move(exe, aside);
            try { File.Copy(from, exe, true); }
            catch { try { File.Delete(exe); } catch { } File.Move(aside, exe); throw; } // (never left without one)
        }
        // only now that the new one is in place: older copies that are not running any more
        foreach (var f in Directory.GetFiles(dir, "HyperCore.old-*.exe")) try { File.Delete(f); } catch { } // (left from last time, not running any more)
        return exe;
    }
}
