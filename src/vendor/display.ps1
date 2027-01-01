# DISPLAY widget helper (src/display.js). One request per line on stdin: "<id> list [full]" | "<id> set <key> <code> <value>" | "<id> panel <key> <percent>" | "<id> off"
# Answers "<id>|<json>". External monitors are read and set over DDC/CI (Windows' own dxva2.dll), the laptop screen over WMI.
# "list" only READS: brightness of every screen; "full" adds the feature list (slow, ~6 s the first time), contrast, volume, input, power. Codes: 10 brightness, 12 contrast, 62 speaker volume, 60 input, D6 power.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
Add-Type -TypeDefinition @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text; using System.Threading;
public class HsMon { public string Id; public IntPtr H; }
public static class HsDdc {
  [StructLayout(LayoutKind.Sequential)] struct RECT { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct MIX { public int cb; public RECT m, w; public uint f; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dev; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct DD { public int cb; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string name; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string str; public uint flags; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string id; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string key; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode, Pack = 1)] struct PM { public IntPtr h; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string d; }
  delegate bool EnumCb(IntPtr h, IntPtr dc, IntPtr r, IntPtr p);
  [DllImport("user32")] static extern bool EnumDisplayMonitors(IntPtr dc, IntPtr clip, EnumCb cb, IntPtr p);
  [DllImport("user32", CharSet = CharSet.Unicode)] static extern bool GetMonitorInfoW(IntPtr h, ref MIX m);
  [DllImport("user32", CharSet = CharSet.Unicode)] static extern bool EnumDisplayDevicesW(string dev, uint i, ref DD d, uint f);
  [DllImport("user32")] static extern bool PostMessageW(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("dxva2")] static extern bool GetNumberOfPhysicalMonitorsFromHMONITOR(IntPtr h, out uint n);
  [DllImport("dxva2")] static extern bool GetPhysicalMonitorsFromHMONITOR(IntPtr h, uint n, [Out] PM[] a);
  [DllImport("dxva2")] static extern bool DestroyPhysicalMonitor(IntPtr h);
  [DllImport("dxva2")] static extern bool GetVCPFeatureAndVCPFeatureReply(IntPtr h, byte c, IntPtr t, out uint cur, out uint max);
  [DllImport("dxva2")] static extern bool SetVCPFeature(IntPtr h, byte c, uint v);
  [DllImport("dxva2")] static extern bool GetCapabilitiesStringLength(IntPtr h, out uint n);
  [DllImport("dxva2", CharSet = CharSet.Ansi)] static extern bool CapabilitiesRequestAndCapabilitiesReply(IntPtr h, StringBuilder s, uint n);
  public static List<HsMon> Open() {
    var o = new List<HsMon>();
    EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, (h, dc, r, p) => {
      var mi = new MIX(); mi.cb = Marshal.SizeOf(typeof(MIX)); uint n;
      if (!GetMonitorInfoW(h, ref mi)) return true;
      var ids = new List<string>();
      for (uint i = 0; i < 8; i++) { var d = new DD(); d.cb = Marshal.SizeOf(typeof(DD)); if (!EnumDisplayDevicesW(mi.dev, i, ref d, 1)) break; if ((d.flags & 1) != 0) ids.Add(d.id); }
      PM[] a = new PM[0];
      if (GetNumberOfPhysicalMonitorsFromHMONITOR(h, out n) && n > 0) { a = new PM[n]; if (!GetPhysicalMonitorsFromHMONITOR(h, n, a)) a = new PM[0]; }
      for (int i = 0; i < Math.Max(ids.Count, a.Length); i++) o.Add(new HsMon { Id = i < ids.Count ? ids[i] : mi.dev + "#" + i, H = i < a.Length ? a[i].h : IntPtr.Zero });
      return true;
    }, IntPtr.Zero);
    return o;
  }
  public static void Close(List<HsMon> l) { foreach (var m in l) if (m.H != IntPtr.Zero) DestroyPhysicalMonitor(m.H); }
  public static int[] Read(IntPtr h, byte c) { for (int i = 0; i < 3; i++) { uint v, m; if (GetVCPFeatureAndVCPFeatureReply(h, c, IntPtr.Zero, out v, out m)) return new int[] { (int)v, (int)m }; Thread.Sleep(60); } return null; }
  public static bool Write(IntPtr h, byte c, uint v) { for (int i = 0; i < 3; i++) { if (SetVCPFeature(h, c, v)) return true; Thread.Sleep(60); } return false; }
  public static string Caps(IntPtr h) { for (int i = 0; i < 2; i++) { uint n; if (GetCapabilitiesStringLength(h, out n) && n > 0 && n < 8192) { var s = new StringBuilder((int)n + 1); if (CapabilitiesRequestAndCapabilitiesReply(h, s, n)) return s.ToString(); } Thread.Sleep(80); } return ""; }
  public static void ScreensOff() { PostMessageW((IntPtr)0xFFFF, 0x0112, (IntPtr)0xF170, (IntPtr)2); }
}
'@
$caps = @{}
# "\\?\DISPLAY#DELA0DC#5&106c5e0d&0&UID4352#{guid}" and WMI's "DISPLAY\DELA0DC\5&106c5e0d&0&UID4352_0" name the same screen
function KeyOf($id) { $p = ([string]$id) -split '#'; if ($p.Count -ge 3) { ($p[1] + '/' + $p[2]).ToUpper() } else { [string]$id } }
function WmiKey($n) { (($n -replace '^DISPLAY\\', '') -replace '_\d+$', '' -replace '\\', '/').ToUpper() }
function List($full) {
  $names = @{}; $panel = @{}
  try { Get-CimInstance -Namespace root/wmi WmiMonitorID | ForEach-Object { $names[(WmiKey $_.InstanceName)] = (-join ($_.UserFriendlyName | Where-Object { $_ } | ForEach-Object { [char]$_ })).Trim() } } catch {}
  try { Get-CimInstance -Namespace root/wmi WmiMonitorBrightness | Where-Object Active | ForEach-Object { $panel[(WmiKey $_.InstanceName)] = [int]$_.CurrentBrightness } } catch {}
  $out = @(); $mons = [HsDdc]::Open()
  try {
    foreach ($m in $mons) {
      $k = KeyOf $m.Id; $s = [ordered]@{ key = $k; name = [string]$names[$k]; kind = 'none' }
      if ($panel.ContainsKey($k)) { $s.kind = 'panel'; $s.brightness = @($panel[$k], 100) }
      elseif ($m.H -ne [IntPtr]::Zero) {
        $b = [HsDdc]::Read($m.H, 0x10)
        if ($b) {
          $s.kind = 'ddc'; $s.brightness = $b
          if (-not $full) { $out += $s; continue }
          if (-not $caps[$k]) { $caps[$k] = [HsDdc]::Caps($m.H) }
          $s.caps = $caps[$k]
          foreach ($f in @(@('contrast', 0x12), @('volume', 0x62), @('input', 0x60), @('power', 0xD6))) {
            if ($s.caps -and $s.caps -notmatch ('(?i)vcp\(.*\b' + $f[1].ToString('X2'))) { continue }
            $r = [HsDdc]::Read($m.H, $f[1]); if ($r) { $s[$f[0]] = $r }
          }
        }
      }
      $out += $s
    }
  } finally { [HsDdc]::Close($mons) }
  @{ ok = $true; screens = @($out) }
}
while ($null -ne ($line = [Console]::In.ReadLine())) {
  $a = $line.Trim() -split ' '
  if ($a.Count -lt 2) { continue }
  try {
    switch ($a[1]) {
      'list' { $r = List ($a[2] -eq 'full') }
      'off' { [HsDdc]::ScreensOff(); $r = @{ ok = $true } }
      'panel' {
        $n = 0
        Get-CimInstance -Namespace root/wmi WmiMonitorBrightnessMethods | Where-Object { (WmiKey $_.InstanceName) -eq $a[2] } | ForEach-Object { $null = Invoke-CimMethod -InputObject $_ -MethodName WmiSetBrightness -Arguments @{ Timeout = [uint32]0; Brightness = [byte][int]$a[3] }; $n++ }
        if ($n) { $r = @{ ok = $true } } else { $r = @{ ok = $false; error = 'that screen is not connected any more' } }
      }
      'set' {
        $mons = [HsDdc]::Open(); $r = @{ ok = $false; error = 'that screen is not connected any more' }
        try { foreach ($m in $mons) { if ((KeyOf $m.Id) -eq $a[2] -and $m.H -ne [IntPtr]::Zero) { if ([HsDdc]::Write($m.H, [Convert]::ToByte($a[3], 16), [uint32]$a[4])) { $r = @{ ok = $true } } else { $r = @{ ok = $false; error = 'the monitor did not answer' } } } } } finally { [HsDdc]::Close($mons) }
      }
      default { $r = @{ ok = $false; error = 'unknown request' } }
    }
  } catch { $r = @{ ok = $false; error = $_.Exception.Message } }
  [Console]::Out.WriteLine($a[0] + '|' + (ConvertTo-Json $r -Depth 6 -Compress))
}
