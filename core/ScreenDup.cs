using System.Runtime.InteropServices;
using Vortice.Direct3D;
using Vortice.Direct3D11;
using Vortice.DXGI;

namespace HyperCore;

/// The fast way to take the picture for Screen.cs: Windows' desktop duplication. It hands over the finished desktop from the graphics card
/// (a few ms; the old way, BitBlt, takes 60 to 80 on this laptop) and can wait for the next change instead of looking again and again.
/// Anything unusual (a turned or HDR screen, a driver that says no) = Take returns false and Screen.cs uses BitBlt. Always called under Screen's lock.
static class ScreenDup
{
    static ID3D11Device _dev; static ID3D11DeviceContext _ctx; static IDXGIOutputDuplication _dup; static ID3D11Texture2D _stage;
    static Mouse.RECT _of; static bool _has; static long _notBefore;
    static readonly bool Off = Environment.GetEnvironmentVariable("HS_SCREEN_GDI") == "1"; // (tests compare the two ways)

    public static void Close()
    {
        try { _dup?.Dispose(); } catch { } try { _stage?.Dispose(); } catch { } try { _ctx?.Dispose(); } catch { } try { _dev?.Dispose(); } catch { }
        _dup = null; _stage = null; _ctx = null; _dev = null; _has = false;
    }

    static bool Open(Mouse.RECT m)
    {
        Close();
        if (Environment.TickCount64 < _notBefore) return false;
        _notBefore = Environment.TickCount64 + 3000; // (it failed: not again for a moment)
        DXGI.CreateDXGIFactory1(out IDXGIFactory1 f).CheckError();
        using (f)
            for (uint i = 0; f.EnumAdapters1(i, out IDXGIAdapter1 ad).Success; i++)
                using (ad)
                    for (uint j = 0; ad.EnumOutputs(j, out IDXGIOutput o).Success; j++)
                        using (o)
                        {
                            var d = o.Description; var c = d.DesktopCoordinates;
                            if (!d.AttachedToDesktop || c.Left != m.l || c.Top != m.t || c.Right != m.r || c.Bottom != m.b) continue;
                            if (d.Rotation is not (ModeRotation.Identity or ModeRotation.Unspecified)) return false;
                            D3D11.D3D11CreateDevice(ad, DriverType.Unknown, DeviceCreationFlags.BgraSupport, new[] { FeatureLevel.Level_11_0 }, out _dev, out _ctx).CheckError();
                            using var o1 = o.QueryInterface<IDXGIOutput1>();
                            _dup = o1.DuplicateOutput(_dev);
                            if ((uint)_dup.Description.ModeDescription.Format != 87) { Close(); return false; } // (not plain 8-bit BGRA: HDR)
                            _of = m; _notBefore = 0;
                            return true;
                        }
        return false;
    }

    /// Fills raw with the part (sx, sy, sw, sh) of monitor m, without the pointer. waitMs: how long to wait for something new on the screen.
    /// fresh = false: nothing new came, the pixels are the ones from before.
    public static bool Take(Mouse.RECT m, int sx, int sy, int sw, int sh, byte[] raw, int waitMs, out bool fresh)
    {
        fresh = false;
        if (Off) return false;
        try
        {
            if (_dup == null || _of.l != m.l || _of.t != m.t || _of.r != m.r || _of.b != m.b) if (!Open(m)) return false;
            // the first picture comes at once; after that everything that is ready is taken, so the newest one counts
            for (int n = 0; n < 6; n++)
            {
                uint ms = !_has ? 120u : fresh ? 0u : (uint)Math.Max(0, waitMs);
                var r = _dup.AcquireNextFrame(ms, out var info, out IDXGIResource res);
                if (r.Failure)
                {
                    if ((uint)r.Code == 0x887A0027) break; // DXGI_ERROR_WAIT_TIMEOUT: nothing new
                    Close(); return false;                 // (the screen changed size, another desktop, the card was reset: opened again next time)
                }
                try
                {
                    if (info.LastPresentTime != 0 || !_has)
                    {
                        using var tex = res.QueryInterface<ID3D11Texture2D>();
                        var d = tex.Description;
                        if (d.Width != (uint)(m.r - m.l) || d.Height != (uint)(m.b - m.t)) { Close(); return false; }
                        _stage ??= _dev.CreateTexture2D(new Texture2DDescription { Width = d.Width, Height = d.Height, MipLevels = 1, ArraySize = 1, Format = d.Format, SampleDescription = new SampleDescription(1, 0), Usage = ResourceUsage.Staging, CPUAccessFlags = CpuAccessFlags.Read });
                        _ctx.CopyResource(_stage, tex);
                        if (info.LastPresentTime != 0) _has = true;
                    }
                    fresh = true; // (or only the pointer moved: it is drawn in afterwards)
                }
                finally { res?.Dispose(); _dup?.ReleaseFrame(); } // (null: the size changed and Close() ran just above)
            }
            if (!_has) return false; // (a screen that hasn't drawn anything yet)
            var map = _ctx.Map(_stage, 0, MapMode.Read);
            try { for (int y = 0; y < sh; y++) Marshal.Copy(map.DataPointer + (nint)((long)(sy + y) * map.RowPitch + sx * 4L), raw, y * sw * 4, sw * 4); }
            finally { _ctx.Unmap(_stage, 0); }
            return true;
        }
        catch (Exception e) { try { Log.W("screen: fast capture failed, using the slow one: " + e.Message); } catch { } Close(); _notBefore = Environment.TickCount64 + 30000; return false; }
    }
}
