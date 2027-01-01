using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json.Nodes;

namespace HyperCore;

/// PHONE SCREEN (2026-12-22): a picture of one monitor (or a part of it, when the phone is zoomed in) for the phone's SCREEN page.
/// Only src/phone-screen.js calls this, after its switch and the paired phone's token are checked. Nothing is ever written to
/// disk: a picture lives in memory until the next one replaces it, and "screen.end" drops it.
///   screen.list -> { mons: [[width, height], ...] }        (the same order as Mouse.Monitors)
///   screen.grab { mon, x, y, w, h (0..1 of the monitor), ow (width wanted), q (JPEG quality), full, wait (ms to hold on for a change) }
///     -> { same: true, fast }                               nothing changed since the last picture (fast: it did hold on for `wait`)
///      | { secure: true }                                   Windows shows its lock screen or an admin prompt: nobody may see that
///      | { ow, oh, x, y, w, h, jpg }                        only the part that changed, in pixels of the ow x oh picture
public static class Screen
{
    [StructLayout(LayoutKind.Sequential)] struct POINT { public int x, y; }
    [StructLayout(LayoutKind.Sequential)] struct CURSORINFO { public int cbSize, flags; public IntPtr hCursor; public POINT pt; }
    [StructLayout(LayoutKind.Sequential)] struct ICONINFO { public bool fIcon; public int xHotspot, yHotspot; public IntPtr hbmMask, hbmColor; }
    [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr h);
    [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr h, IntPtr dc);
    [DllImport("gdi32.dll")] static extern bool BitBlt(IntPtr d, int x, int y, int w, int h, IntPtr s, int sx, int sy, uint rop);
    [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr o);
    [DllImport("user32.dll")] static extern bool GetCursorInfo(ref CURSORINFO ci);
    [DllImport("user32.dll")] static extern bool GetIconInfo(IntPtr icon, out ICONINFO ii);
    [DllImport("user32.dll")] static extern bool DrawIconEx(IntPtr dc, int x, int y, IntPtr icon, int w, int h, uint step, IntPtr brush, uint flags);
    [DllImport("user32.dll", SetLastError = true)] static extern IntPtr OpenInputDesktop(uint flags, bool inherit, uint access);
    [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr d);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool GetUserObjectInformation(IntPtr o, int idx, StringBuilder s, int len, out int need);

    const uint SRCCOPY = 0x00CC0020;
    static readonly object Gate = new();
    static byte[] _prev, _raw, _prevRaw; static string _key; // the last picture (as sent, and at full size), and what it was a picture of
    static readonly ImageCodecInfo Jpeg = ImageCodecInfo.GetImageEncoders().First(c => c.FormatID == ImageFormat.Jpeg.Guid);

    public static object Handle(string cmd, JsonObject a)
    {
        switch (cmd)
        {
            case "screen.list": return new { mons = Mouse.Monitors().Select(m => new[] { m.r - m.l, m.b - m.t }).ToArray() };
            case "screen.end": lock (Gate) { _prev = _raw = _prevRaw = null; _key = null; ScreenDup.Close(); return new { ok = true }; }
            case "screen.grab": lock (Gate) return Grab(a);
        }
        throw new Exception("unknown command " + cmd);
    }

    static double D(JsonObject a, string k, double d) => a[k] is JsonValue v && v.TryGetValue<double>(out var n) && double.IsFinite(n) ? n : d;

    // the lock screen, the sign-in screen and the admin prompt live on another desktop that no ordinary program may read
    static bool Secure()
    {
        var d = OpenInputDesktop(0, false, 1);
        if (d == IntPtr.Zero) return true;
        try { var s = new StringBuilder(64); return !GetUserObjectInformation(d, 2, s, 128, out _) || s.ToString() != "Default"; }
        finally { CloseDesktop(d); }
    }

    static object Grab(JsonObject a)
    {
        if (Secure()) { _prev = _raw = _prevRaw = null; _key = null; ScreenDup.Close(); return new { secure = true }; }
        var mons = Mouse.Monitors();
        if (mons.Count == 0) throw new Exception("no monitor");
        int mon = (int)Math.Clamp(D(a, "mon", 0), 0, mons.Count - 1);
        var m = mons[mon];
        int mw = m.r - m.l, mh = m.b - m.t;
        double fw = Math.Clamp(D(a, "w", 1), 0.02, 1), fh = Math.Clamp(D(a, "h", 1), 0.02, 1);
        double fx = Math.Clamp(D(a, "x", 0), 0, 1 - fw), fy = Math.Clamp(D(a, "y", 0), 0, 1 - fh);
        int sx = (int)(fx * mw), sy = (int)(fy * mh), sw = Math.Clamp((int)Math.Round(fw * mw), 8, mw - sx), sh = Math.Clamp((int)Math.Round(fh * mh), 8, mh - sy);
        int ow = Math.Min(sw, (int)Math.Clamp(D(a, "ow", 1280), 160, 2560)); // (never bigger than the real pixels: the phone enlarges for free)
        int oh = Math.Max(8, (int)Math.Round((double)sh * ow / sw));
        long q = (long)Math.Clamp(D(a, "q", 60), 20, 90);
        bool full = a["full"] is JsonValue fv && fv.TryGetValue<bool>(out var fb) && fb;
        var key = $"{mon}/{m.l},{m.t},{mw},{mh}/{sx},{sy},{sw},{sh}/{ow}x{oh}";

        var sw0 = System.Diagnostics.Stopwatch.StartNew();
        int size = sw * sh * 4;
        if (_raw == null || _raw.Length != size) _raw = new byte[size];
        var old = Mouse.SetThreadDpiAwarenessContext(Mouse.PerMonitorV2);
        bool fast;
        try
        {
            // wait: how long to hold on for a change (only when there is a picture to compare with, or nothing would ever be sent)
            int wait = !full && _key == key ? (int)Math.Clamp(D(a, "wait", 0), 0, 250) : 0;
            if (fast = ScreenDup.Take(m, sx, sy, sw, sh, _raw, wait, out _)) Pointer(_raw, m.l + sx, m.t + sy, sw, sh);
            else
            {
                using var shot = new Bitmap(sw, sh, PixelFormat.Format32bppRgb);
                Draw(shot, m.l + sx, m.t + sy, sw, sh);
                var bits = shot.LockBits(new Rectangle(0, 0, sw, sh), ImageLockMode.ReadOnly, PixelFormat.Format32bppRgb);
                try { for (int y = 0; y < sh; y++) Marshal.Copy(bits.Scan0 + y * bits.Stride, _raw, y * sw * 4, sw * 4); }
                finally { shot.UnlockBits(bits); }
            }
        }
        finally { Mouse.SetThreadDpiAwarenessContext(old); }
        if (Secure()) { _prev = _raw = _prevRaw = null; _key = null; ScreenDup.Close(); return new { secure = true }; } // (locked while it was looking)
        double tDraw = sw0.Elapsed.TotalMilliseconds;
        bool known = !full && _key == key && _prevRaw != null && _prevRaw.Length == size && _prev != null;
        if (known && _raw.AsSpan().SequenceEqual(_prevRaw)) return new { same = true, fast };
        (_raw, _prevRaw) = (_prevRaw, _raw);

        var now = ow == sw && oh == sh ? (byte[])_prevRaw.Clone() : Shrink(_prevRaw, sw, sh, ow, oh);
        var box = new Rectangle(0, 0, ow, oh);
        if (known && !Changed(_prev, now, ow, oh, out box)) { _prev = now; return new { same = true, fast }; }
        _prev = now; _key = key;
        using var bmp = new Bitmap(ow, oh, PixelFormat.Format32bppRgb);
        {
            var bits = bmp.LockBits(new Rectangle(0, 0, ow, oh), ImageLockMode.WriteOnly, PixelFormat.Format32bppRgb);
            try { for (int y = 0; y < oh; y++) Marshal.Copy(now, y * ow * 4, bits.Scan0 + y * bits.Stride, ow * 4); }
            finally { bmp.UnlockBits(bits); }
        }
        double tDiff = sw0.Elapsed.TotalMilliseconds;
        using var ms = new MemoryStream();
        using (var ep = new EncoderParameters(1))
        {
            ep.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, q);
            if (box.Width == ow && box.Height == oh) bmp.Save(ms, Jpeg, ep);
            else { using var part = bmp.Clone(box, PixelFormat.Format24bppRgb); part.Save(ms, Jpeg, ep); }
        }
        if (Environment.GetEnvironmentVariable("HS_TEST_SCREEN_TIMES") != null) Log.W($"take {tDraw:0} compare+shrink {tDiff - tDraw:0} jpeg {sw0.Elapsed.TotalMilliseconds - tDiff:0} box {box.Width}x{box.Height} at {box.X},{box.Y}");
        return new { ow, oh, x = box.X, y = box.Y, w = box.Width, h = box.Height, jpg = Convert.ToBase64String(ms.GetBuffer(), 0, (int)ms.Length) };
    }

    static bool Cursor(out IntPtr cur, out int x, out int y)
    {
        cur = IntPtr.Zero; x = y = 0;
        var ci = new CURSORINFO { cbSize = Marshal.SizeOf<CURSORINFO>() };
        if (!GetCursorInfo(ref ci) || (ci.flags & 1) == 0 || ci.hCursor == IntPtr.Zero || !GetIconInfo(ci.hCursor, out var ii)) return false;
        if (ii.hbmMask != IntPtr.Zero) DeleteObject(ii.hbmMask);
        if (ii.hbmColor != IntPtr.Zero) DeleteObject(ii.hbmColor);
        cur = ci.hCursor; x = ci.pt.x - ii.xHotspot; y = ci.pt.y - ii.yHotspot;
        return true;
    }
    // the pointer, drawn into the pixels (only the little square around it goes through Windows' drawing)
    static void Pointer(byte[] raw, int ox, int oy, int w, int h)
    {
        if (!Cursor(out var cur, out int cx, out int cy)) return;
        const int S = 128;
        int l = Math.Max(0, cx - ox), t = Math.Max(0, cy - oy), r = Math.Min(w, cx - ox + S), b = Math.Min(h, cy - oy + S);
        if (r <= l || b <= t) return;
        using var bmp = new Bitmap(r - l, b - t, PixelFormat.Format32bppRgb);
        void Copy(bool back)
        {
            var bits = bmp.LockBits(new Rectangle(0, 0, r - l, b - t), back ? ImageLockMode.ReadOnly : ImageLockMode.WriteOnly, PixelFormat.Format32bppRgb);
            try
            {
                for (int y = 0; y < b - t; y++)
                {
                    int at = ((t + y) * w + l) * 4; var p = bits.Scan0 + y * bits.Stride;
                    if (back) Marshal.Copy(p, raw, at, (r - l) * 4); else Marshal.Copy(raw, at, p, (r - l) * 4);
                }
            }
            finally { bmp.UnlockBits(bits); }
        }
        Copy(false);
        using (var g = Graphics.FromImage(bmp)) { var dc = g.GetHdc(); try { DrawIconEx(dc, cx - ox - l, cy - oy - t, cur, 0, 0, 0, IntPtr.Zero, 3); } finally { g.ReleaseHdc(dc); } }
        Copy(true);
    }

    static void Draw(Bitmap bmp, int x, int y, int w, int h)
    {
        IntPtr scr = GetDC(IntPtr.Zero);
        if (scr == IntPtr.Zero) throw new Exception("no screen");
        using var g = Graphics.FromImage(bmp);
        IntPtr dst = g.GetHdc();
        try
        {
            bool ok = BitBlt(dst, 0, 0, w, h, scr, x, y, SRCCOPY);
            if (!ok) throw new Exception("Windows gave no picture of the screen");
            if (Cursor(out var cur, out int cx, out int cy)) DrawIconEx(dst, cx - x, cy - y, cur, 0, 0, 0, IntPtr.Zero, 3);
        }
        finally
        {
            g.ReleaseHdc(dst); ReleaseDC(IntPtr.Zero, scr);
        }
    }

    // Smaller by averaging: every pixel of the result is the mean of the area it stands for, so thin lines and small text survive.
    // (Windows' own smooth shrink took about 50 ms for a 1920 x 1080 screen; this is a few.) First each row, then the columns.
    static byte[] Shrink(byte[] src, int w, int h, int ow, int oh)
    {
        var (xs, xw) = Weights(w, ow); var (ys, yw) = Weights(h, oh);
        var mid = new byte[ow * h * 4]; var dst = new byte[ow * oh * 4];
        var opt = new ParallelOptions { MaxDegreeOfParallelism = Math.Clamp(Environment.ProcessorCount / 2, 1, 4) };
        Parallel.For(0, h, opt, y =>
        {
            var s = src.AsSpan(y * w * 4, w * 4); var d = mid.AsSpan(y * ow * 4, ow * 4);
            for (int x = 0; x < ow; x++)
            {
                int b = 0, g = 0, r = 0, p = xs[x] * 4;
                foreach (int k in xw[x]) { b += s[p] * k; g += s[p + 1] * k; r += s[p + 2] * k; p += 4; }
                d[x * 4] = (byte)(b >> 12); d[x * 4 + 1] = (byte)(g >> 12); d[x * 4 + 2] = (byte)(r >> 12);
            }
        });
        Parallel.For(0, oh, opt, y =>
        {
            int n = ow * 4; var sum = new int[n];
            for (int i = 0; i < yw[y].Length; i++) { int k = yw[y][i]; var s = mid.AsSpan((ys[y] + i) * n, n); for (int j = 0; j < n; j++) sum[j] += s[j] * k; }
            var d = dst.AsSpan(y * n, n);
            for (int j = 0; j < n; j++) d[j] = (byte)(sum[j] >> 12);
        });
        return dst;
    }
    // which source pixels make up each result pixel, and how much each counts (always 4096 together)
    static (int[] from, int[][] w) Weights(int n, int o)
    {
        var from = new int[o]; var ws = new int[o][]; double step = (double)n / o;
        for (int i = 0; i < o; i++)
        {
            double a = i * step, b = Math.Min(n, a + step); int f = (int)a, l = Math.Min(n - 1, (int)Math.Ceiling(b - 1e-9) - 1), left = 4096, big = 0;
            var w = new int[l - f + 1];
            for (int j = 0; j < w.Length; j++) { w[j] = (int)((Math.Min(b, f + j + 1) - Math.Max(a, f + j)) / (b - a) * 4096); left -= w[j]; if (w[j] > w[big]) big = j; }
            w[big] += left; from[i] = f; ws[i] = w;
        }
        return (from, ws);
    }

    // the smallest box around everything that is different (on a 16-pixel grid, so the JPEG squares line up)
    static bool Changed(byte[] a, byte[] b, int w, int h, out Rectangle box)
    {
        var pa = MemoryMarshal.Cast<byte, int>(a.AsSpan()); var pb = MemoryMarshal.Cast<byte, int>(b.AsSpan());
        int top = -1, bottom = -1, left = w, right = -1;
        for (int y = 0; y < h; y++)
        {
            var ra = pa.Slice(y * w, w); var rb = pb.Slice(y * w, w);
            int same = ra.CommonPrefixLength(rb);
            if (same == w) continue;
            if (top < 0) top = y; bottom = y;
            if (same < left) left = same;
            for (int x = w - 1; x > right; x--) if (ra[x] != rb[x]) { right = x; break; }
        }
        box = default;
        if (top < 0) return false;
        left &= ~15; top &= ~15; right = Math.Min(w, (right | 15) + 1); bottom = Math.Min(h, (bottom | 15) + 1);
        box = new Rectangle(left, top, right - left, bottom - top);
        return true;
    }
}
