# HYPERSPACE DEEP SCAN reader (OPERATIONS > DEEP SCAN).
# Its own long-lived process, started only while DEEP SCAN is on screen (src/deepscan.js), so a slow read can
# never hold up the mic / camera helper (hw.ps1). Reads Windows performance counters straight from the
# registry-backed PerformanceCounterCategory API: no WMI, so WmiPrvSE stays quiet while a game runs.
# Protocol: "<id> deep" or "<id> static" on stdin, "<id>|<json>" on stdout.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

function Out-Reply($id, $obj) {
  $json = $obj | ConvertTo-Json -Compress -Depth 6
  [Console]::Out.WriteLine("$id|$json")
  [Console]::Out.Flush()
}

# rate counters (per second, % busy) need two samples: keep the last raw sample of every counter we read
$script:prev = @{}
function Calc($key, $sample) {
  $p = $script:prev[$key]
  $script:prev[$key] = $sample
  try {
    if ($null -ne $p) { return [double][Diagnostics.CounterSample]::Calculate($p, $sample) }
    return [double][Diagnostics.CounterSample]::Calculate($sample)
  } catch { return $null }
}
function Read-Cat($name) {
  try { return [Diagnostics.PerformanceCounterCategory]::new($name).ReadCategory() } catch { return $null }
}
# one value from a single-instance category (keys come back lower-case)
function One($data, $cat, $counter) {
  try {
    $col = $data[$counter.ToLower()]
    if ($null -eq $col) { return $null }
    foreach ($k in $col.Keys) { return Calc "$cat|$counter|$k" $col[$k].Sample }
  } catch { return $null }
}
$cores = [Environment]::ProcessorCount

function Get-Deep {
  $out = @{ ok = $true; t = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); first = ($script:prev.Count -eq 0) }

  # ---------- memory: where every byte of RAM is right now ----------
  try {
    $m = Read-Cat 'Memory'
    if ($m) {
      $out.mem = @{
        avail = One $m 'mem' 'Available Bytes'
        free = One $m 'mem' 'Free & Zero Page List Bytes'
        standbyNormal = One $m 'mem' 'Standby Cache Normal Priority Bytes'
        standbyReserve = One $m 'mem' 'Standby Cache Reserve Bytes'
        standbyCore = One $m 'mem' 'Standby Cache Core Bytes'
        modified = One $m 'mem' 'Modified Page List Bytes'
        committed = One $m 'mem' 'Committed Bytes'
        commitLimit = One $m 'mem' 'Commit Limit'
        pagedPool = One $m 'mem' 'Pool Paged Bytes'
        nonPagedPool = One $m 'mem' 'Pool Nonpaged Bytes'
        cacheBytes = One $m 'mem' 'Cache Bytes'
        driverRes = One $m 'mem' 'System Driver Resident Bytes'
        codeRes = One $m 'mem' 'System Code Resident Bytes'
        faults = One $m 'mem' 'Page Faults/sec'
        hardFaults = One $m 'mem' 'Page Reads/sec'
        pagesIn = One $m 'mem' 'Pages Input/sec'
        pagesOut = One $m 'mem' 'Pages Output/sec'
        standbyLife = One $m 'mem' 'Long-Term Average Standby Cache Lifetime (s)'
      }
    }
  } catch { $out.memErr = "$($_.Exception.Message)" }

  try {
    $pf = Read-Cat 'Paging File'
    if ($pf) {
      $list = @()
      $col = $pf['% usage']; $pk = $pf['% usage peak']
      foreach ($k in $col.Keys) { if ($k -eq '_total') { continue }; $list += @{ name = $k; pct = (Calc "pf|$k" $col[$k].Sample); peak = (Calc "pfp|$k" $pk[$k].Sample) } }
      $out.pagefile = $list
    }
  } catch { }

  # ---------- processes: RAM split (private vs shared), disk, threads ----------
  $names = @{}
  try {
    $p = Read-Cat 'Process'
    if ($p) {
      $ids = $p['id process']; $ws = $p['working set']; $wsp = $p['working set - private']; $pb = $p['private bytes']
      $cpu = $p['% processor time']; $io = $p['io data bytes/sec']; $pf2 = $p['page faults/sec']; $th = $p['thread count']; $hc = $p['handle count']
      $rows = New-Object System.Collections.Generic.List[object]
      $compressed = $null
      foreach ($k in $ids.Keys) {
        if ($k -eq '_total' -or $k -eq 'idle') { continue }
        $procId = [int]$ids[$k].RawValue
        $nm = $k -replace '#\d+$', ''
        $names[$procId] = $nm
        $c = Calc "pc|$k|$procId" $cpu[$k].Sample
        $i = Calc "pio|$k|$procId" $io[$k].Sample
        $f = Calc "ppf|$k|$procId" $pf2[$k].Sample
        $w = [double]$ws[$k].RawValue
        if ($nm -eq 'memory compression') { $compressed = $w }
        # pid, name, private working set (RAM only this app uses), working set (incl. shared), commit (promised),
        # CPU % of the whole processor, disk+network bytes/s, page faults/s, threads, handles
        $rows.Add([pscustomobject]@{ pid = $procId; name = $nm; priv = [double]$wsp[$k].RawValue; ws = $w; commit = [double]$pb[$k].RawValue; cpu = [math]::Round(($c / $cores), 2); io = [double]$i; faults = [double]$f; th = [int]$th[$k].RawValue; h = [int]$hc[$k].RawValue })
      }
      $out.procCount = $rows.Count
      $out.handles = ($rows | Measure-Object -Property h -Sum).Sum
      $out.compressed = $compressed
      $out.procs = @($rows | Sort-Object -Property priv -Descending | Select-Object -First 120)
      $out.ioProcs = @($rows | Where-Object { $_.io -gt 0 } | Sort-Object -Property io -Descending | Select-Object -First 8)
      # busiest by processor (a small app can use a lot of CPU and still sit outside the top 120 by memory)
      $out.topCpu = @($rows | Where-Object { $_.cpu -gt 0.05 } | Sort-Object -Property cpu -Descending | Select-Object -First 12)
    }
  } catch { $out.procErr = "$($_.Exception.Message)" }

  # ---------- graphics: which engine each app uses (3D / video decode / encode / copy / compute) ----------
  try {
    $g = Read-Cat 'GPU Engine'
    if ($g) {
      $col = $g['utilization percentage']
      $eng = @{}   # "luid|engId" -> @{ type; sum }
      $apps = @{}  # "pid|luid" -> @{ type -> pct }: one row per app per chip (a game can draw on the card and show through the built-in chip)
      $rx = [regex]'^pid_(\d+)_luid_(0x[0-9a-f]+_0x[0-9a-f]+)_phys_\d+_eng_(\d+)_engtype_(.*)$'
      foreach ($k in $col.Keys) {
        $mm = $rx.Match($k)
        if (-not $mm.Success) { continue }
        $v = Calc "ge|$k" $col[$k].Sample
        if ($null -eq $v) { $v = 0 }
        $procId = [int]$mm.Groups[1].Value; $luid = $mm.Groups[2].Value; $type = $mm.Groups[4].Value
        if ($type -eq '') { $type = 'other' }
        $ek = "$luid|$($mm.Groups[3].Value)"
        if (-not $eng.ContainsKey($ek)) { $eng[$ek] = @{ luid = $luid; type = $type; sum = 0.0 } }
        $eng[$ek].sum += $v
        if ($v -gt 0.05) {
          $ak = "$procId|$luid"
          if (-not $apps.ContainsKey($ak)) { $apps[$ak] = @{ pid = $procId; luid = $luid; eng = @{} } }
          $prevV = $apps[$ak].eng[$type]; if ($null -eq $prevV) { $prevV = 0 }
          $apps[$ak].eng[$type] = [math]::Round([math]::Min(100, $prevV + $v), 1)
        }
      }
      $ad = @{}
      foreach ($e in $eng.Values) {
        if (-not $ad.ContainsKey($e.luid)) { $ad[$e.luid] = @{ luid = $e.luid; eng = @{} } }
        $cur = $ad[$e.luid].eng[$e.type]; if ($null -eq $cur) { $cur = 0 }
        $ad[$e.luid].eng[$e.type] = [math]::Round([math]::Max($cur, [math]::Min(100, $e.sum)), 1)
      }
      # graphics memory per adapter and per app
      $am = Read-Cat 'GPU Adapter Memory'
      if ($am) {
        foreach ($k in $am['dedicated usage'].Keys) {
          $luid = ($k -replace '^luid_', '' -replace '_phys_\d+$', '')
          if (-not $ad.ContainsKey($luid)) { $ad[$luid] = @{ luid = $luid; eng = @{} } }
          $ad[$luid].ded = [double]$am['dedicated usage'][$k].RawValue
          $ad[$luid].shared = [double]$am['shared usage'][$k].RawValue
        }
      }
      $pm = Read-Cat 'GPU Process Memory'
      $pmem = @{}
      if ($pm) {
        $rx2 = [regex]'^pid_(\d+)_luid_(0x[0-9a-f]+_0x[0-9a-f]+)'
        foreach ($k in $pm['dedicated usage'].Keys) {
          $mm = $rx2.Match($k); if (-not $mm.Success) { continue }
          $ak = "$([int]$mm.Groups[1].Value)|$($mm.Groups[2].Value)"
          $d = [double]$pm['dedicated usage'][$k].RawValue; $s = [double]$pm['shared usage'][$k].RawValue
          if (-not $pmem.ContainsKey($ak)) { $pmem[$ak] = @(0.0, 0.0) }
          $pmem[$ak][0] += $d; $pmem[$ak][1] += $s
        }
      }
      $alist = @()
      foreach ($ak in @($apps.Keys) + @($pmem.Keys | Where-Object { -not $apps.ContainsKey($_) -and $pmem[$_][0] -gt 64MB })) {
        $a = $apps[$ak]; $kp = $ak -split '\|'; $procId = [int]$kp[0]
        $alist += @{ pid = $procId; name = $names[$procId]; luid = $kp[1]; eng = $(if ($a) { $a.eng } else { @{} }); ded = $(if ($pmem[$ak]) { $pmem[$ak][0] } else { 0 }); shared = $(if ($pmem[$ak]) { $pmem[$ak][1] } else { 0 }) }
      }
      $out.gpu = @{ adapters = @($ad.Values); apps = @($alist | Sort-Object -Property { ($_.eng.Values | Measure-Object -Sum).Sum + $_.ded / 1GB } -Descending | Select-Object -First 24) }
    }
  } catch { $out.gpuErr = "$($_.Exception.Message)" }

  # ---------- processor internals ----------
  try {
    $pi = Read-Cat 'Processor Information'
    if ($pi) {
      $get = { param($c) try { Calc "pi|$c" $pi[$c]['_total'].Sample } catch { $null } }
      $out.cpu = @{
        perfPct = & $get '% processor performance'
        freq = & $get 'processor frequency'
        maxPct = & $get '% of maximum frequency'
        dpc = & $get '% dpc time'
        intr = & $get '% interrupt time'
        intrPerSec = & $get 'interrupts/sec'
        parked = & $get 'parking status'
      }
    }
    $sy = Read-Cat 'System'
    if ($sy) {
      $out.sys = @{
        ctx = One $sy 'sys' 'Context Switches/sec'
        queue = One $sy 'sys' 'Processor Queue Length'
        syscalls = One $sy 'sys' 'System Calls/sec'
        processes = One $sy 'sys' 'Processes'
        threads = One $sy 'sys' 'Threads'
        upSec = One $sy 'sys' 'System Up Time'
      }
    }
  } catch { }

  # ---------- drives ----------
  try {
    $pd = Read-Cat 'PhysicalDisk'
    if ($pd) {
      $list = @()
      foreach ($k in $pd['disk read bytes/sec'].Keys) {
        if ($k -eq '_total') { continue }
        $idle = Calc "pdi|$k" $pd['% idle time'][$k].Sample
        $list += @{
          name = $k
          read = Calc "pdr|$k" $pd['disk read bytes/sec'][$k].Sample
          write = Calc "pdw|$k" $pd['disk write bytes/sec'][$k].Sample
          busy = $(if ($null -ne $idle) { [math]::Max(0, [math]::Min(100, 100 - $idle)) } else { $null })
          queue = Calc "pdq|$k" $pd['current disk queue length'][$k].Sample
          lat = Calc "pdl|$k" $pd['avg. disk sec/transfer'][$k].Sample
        }
      }
      $out.disks = $list
    }
  } catch { }

  # ---------- network adapters (bytes per second, no per-app split: Windows keeps that elsewhere) ----------
  try {
    $ni = Read-Cat 'Network Interface'
    if ($ni) {
      $list = @()
      foreach ($k in $ni['bytes received/sec'].Keys) {
        if ($k -match 'isatap|teredo|6to4|loopback|pseudo') { continue }
        $bw = [double]$ni['current bandwidth'][$k].RawValue
        $list += @{ name = $k; rx = Calc "nr|$k" $ni['bytes received/sec'][$k].Sample; tx = Calc "nt|$k" $ni['bytes sent/sec'][$k].Sample; bw = $bw }
      }
      $out.net = $list
    }
  } catch { }

  # forget samples of counters that weren't read this time (ended processes), so the table can't grow forever
  if ($script:prev.Count -gt 6000) { $script:prev = @{} }
  $out
}

# one-time facts: RAM sticks, slots, graphics chips, page file size (CIM, a few hundred ms, cached by deepscan.js)
function Get-Static {
  $o = @{ ok = $true }
  try {
    $o.sticks = @(Get-CimInstance Win32_PhysicalMemory | ForEach-Object {
      @{ size = [double]$_.Capacity; speed = $_.Speed; conf = $_.ConfiguredClockSpeed; maker = "$($_.Manufacturer)".Trim(); part = "$($_.PartNumber)".Trim(); slot = "$($_.DeviceLocator)".Trim(); bank = "$($_.BankLabel)".Trim(); type = $_.SMBIOSMemoryType; width = $_.DataWidth; volt = $_.ConfiguredVoltage }
    })
  } catch { }
  try { $a = Get-CimInstance Win32_PhysicalMemoryArray | Select-Object -First 1; $o.slots = $a.MemoryDevices; $o.maxRam = [double]$a.MaxCapacityEx * 1024 } catch { }
  try { $o.gpus = @(Get-CimInstance Win32_VideoController | ForEach-Object { @{ name = $_.Name; ram = [double]$_.AdapterRAM; driver = $_.DriverVersion; res = "$($_.CurrentHorizontalResolution)x$($_.CurrentVerticalResolution)"; hz = $_.CurrentRefreshRate } }) } catch { }
  try { $o.pagefiles = @(Get-CimInstance Win32_PageFileUsage | ForEach-Object { @{ name = $_.Name; sizeMb = $_.AllocatedBaseSize; usedMb = $_.CurrentUsage; peakMb = $_.PeakUsage } }) } catch { }
  try { $cs = Get-CimInstance Win32_ComputerSystem; $o.installed = [double]$cs.TotalPhysicalMemory; $o.model = "$($cs.Manufacturer) $($cs.Model)".Trim() } catch { }
  try { $c = Get-CimInstance Win32_Processor | Select-Object -First 1; $o.cpu = @{ name = "$($c.Name)".Trim(); cores = $c.NumberOfCores; threads = $c.NumberOfLogicalProcessors; maxMhz = $c.MaxClockSpeed; l2 = $c.L2CacheSize; l3 = $c.L3CacheSize } } catch { }
  $o
}

while ($null -ne ($line = [Console]::In.ReadLine())) {
  $parts = $line.Trim() -split ' ', 2
  if ($parts.Count -lt 2) { continue }
  $id = $parts[0]
  try {
    switch ($parts[1]) {
      'deep'   { Out-Reply $id (Get-Deep) }
      'static' { Out-Reply $id (Get-Static) }
      default  { Out-Reply $id @{ ok = $false; error = 'unknown command' } }
    }
  } catch { Out-Reply $id @{ ok = $false; error = "$($_.Exception.Message)" } }
}
