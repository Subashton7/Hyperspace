using System.Diagnostics;

namespace HyperCore;

/// The fan part of HYPERSPACE's core on a thread of its own: read, check who has the fans, drive, heartbeat. Once a second.
/// It used to sit in the telemetry loop, behind the performance counters, the graphics card and the line to the app. A
/// frozen window that reads nothing filled that line after a few minutes, and the fans stopped following the heat.
public sealed class FanLoop
{
    readonly Acer _acer;
    readonly FanController _fans;
    readonly Overheat _overheat;
    volatile bool _run = true;
    /// the fan health check is setting speeds itself: leave the fans alone meanwhile (it watches the heat too)
    public volatile bool Pause;

    public FanLoop(Acer acer, FanController fans, Overheat overheat)
    {
        _acer = acer; _fans = fans; _overheat = overheat;
        _fans.Every = 1;
        _fans.MayWrite = () => FanOwner.Mine;
        if (Program.Elevated) try { FanGuard.Remember(); } catch { } // (its file may be needed for the guard)
    }

    // ----- readings: ours for everybody, and the two that telemetry has at hand -----
    readonly object _l = new();
    (int? cpuT, int? gpuT, int? cpuRpm, int? gpuRpm) _last;
    int? _cpu2, _gpu2; double _toldAt = -100;
    public (int? cpuT, int? gpuT, int? cpuRpm, int? gpuRpm) Last { get { lock (_l) return _last; } }
    /// telemetry's own readings: the processor's from LibreHardwareMonitor (second choice), the graphics card's from NVIDIA (first choice)
    public void Tell(int? cpu, int? gpu) { lock (_l) { _cpu2 = cpu; _gpu2 = gpu; _toldAt = FanSafe.Clock; } }

    public string Who => FanOwner.Mine ? "hyperspace" : FanOwner.CoreHas ? "another copy of HyperCore" : Regulator.Alive ? "regulator" : "laptop";

    public void Start()
    {
        if (Program.Elevated)
        {
            // Windows ends this program at a shutdown without a word: a fixed speed would last into the restart
            WindowsNews.OnSessionEnd("HyperspaceCoreFans", () => { FanSafe.Say("session ending: handing the fans back"); GiveBack(); });
            WindowsNews.OnSleep(on => { FanSafe.Say(on ? "the laptop goes to sleep: its own control has the fans" : "awake again"); _fans.Sleep(on); });
        }
        new Thread(Loop) { IsBackground = true, Name = "fans", Priority = ThreadPriority.Highest }.Start();
    }

    void Loop()
    {
        if (Program.Elevated) FanSafe.GoFirst(false);
        double askAgain = 0; bool had = false; int asleep = 0; string who = null;
        while (_run)
        {
            var sw = Stopwatch.StartNew();
            try
            {
                if (!_acer.Ok && Program.Elevated && FanSafe.Clock >= askAgain) { _acer.Reconnect(); askAgain = FanSafe.Clock + 30; }
                int? c2, g2; lock (_l) { bool fresh = FanSafe.Clock - _toldAt < 5; c2 = fresh ? FanSafe.Sane(_cpu2) : null; g2 = fresh ? FanSafe.Sane(_gpu2) : null; }
                bool ok = _acer.Ok;
                int? cpuT = (ok ? FanSafe.Sane(_acer.Sensor(0x01)) : null) ?? c2, gpuT = g2 ?? (ok ? FanSafe.Sane(_acer.Sensor(0x0A)) : null);
                int? cpuRpm = ok ? _acer.Sensor(0x02) : null, gpuRpm = ok ? _acer.Sensor(0x06) : null;
                lock (_l) _last = (cpuT, gpuT, cpuRpm, gpuRpm);

                if (ok && Program.Elevated) FanGuard.Ensure();
                bool step = _run && ok && Program.Elevated && FanOwner.Step(), mine = step && !FanGuard.Preparing;
                if (ok && Program.Elevated)
                {
                    var now = mine ? "this copy has the fans" : step ? "waiting a moment for the fan guard" : FanOwner.Mine ? "waiting for the background regulator to let go" : "another copy of HyperCore has the fans: leaving them alone";
                    if (now != who) FanSafe.Say(who = now);
                }
                // (from the speed the fans spin at now, as the regulator does: they may be on full speed because it is hot)
                if (mine && !had) { had = true; FanGuard.Beat(); _fans.Seed(cpuT, gpuT, cpuRpm, gpuRpm); _fans.Reassert(); }
                if (!Pause)
                {
                    _overheat.Tick(cpuT, gpuT); // (first: too hot goes to full speed in this very round)
                    if (mine) _fans.Tick(cpuT, gpuT, cpuRpm, gpuRpm);
                }
                if (mine && (Pause || _fans.Healthy)) FanGuard.Beat();
                // told to sleep and never told to wake up? two minutes of being awake say enough (asleep, this loop doesn't run)
                if (Regulator.Testing) { bool z = File.Exists(Path.Combine(Regulator.TestDir, "sleep")); if (z != _fans.Asleep) _fans.Sleep(z); }
                else if (!_fans.Asleep) asleep = 0;
                else if (++asleep > 120) { asleep = 0; _fans.Sleep(false); }
            }
            catch (Exception e) { FanSafe.Say("fan loop: " + e); }
            var rest = FanSafe.Ms(1) - (int)sw.ElapsedMilliseconds;
            if (rest > 0) Thread.Sleep(rest);
        }
    }

    readonly object _back = new();
    volatile bool _gone; // handed over or back already: nothing (process exit included) touches them again

    /// HYPERSPACE closes: stop driving the fans where they are and give them straight to the background regulator, which
    /// drives the same saved setting. Only when it doesn't answer do they go to the laptop's own control. Never leaves a
    /// fixed speed without a confirmed owner.
    public void Close()
    {
        _run = false;
        if (_gone) return;
        if (!Program.Elevated || !_acer.Ok) { FanOwner.Release(); return; }
        try
        {
            if (FanOwner.OtherCore) { _gone = true; FanSafe.Say("another copy of HyperCore has the fans: left alone"); return; }
            if (_fans.Freeze() && Regulator.HandOver())
            {
                _gone = true;
                FanSafe.Say("fans handed straight to the background regulator");
                return;
            }
        }
        catch (Exception e) { FanSafe.Say("handing the fans over: " + e.Message); }
        GiveBack();
        FanOwner.Release();
    }

    /// Fans to the laptop's own control, from any thread, any number of times, never throws: the normal close above, the
    /// crash and exit handlers, Windows shutting down. Has a time limit so a stuck call can't keep a dying program alive.
    public void GiveBack()
    {
        _run = false;
        if (_gone || !Program.Elevated || !_acer.Ok) return;
        if (!Monitor.TryEnter(_back, FanSafe.Ms(16))) return;
        try
        {
            if (_gone) return;
            // somebody else drives them by now: hands off
            bool Ours() => FanOwner.Mine || !(FanOwner.CoreHas || Regulator.Drives);
            bool ok = false;
            if (Ours())
            {
                var t = new Thread(() => { try { ok = _fans.Restore(4, Ours); } catch { } }) { IsBackground = true, Name = "fans-back" };
                t.Start();
                t.Join(FanSafe.Ms(15));
            }
            _gone = ok || !Ours(); // (not confirmed: the next handler tries again, and the guard after that)
            FanSafe.Say(ok ? "fans back with the laptop's own control" : _gone ? "somebody else has the fans by now: left alone" : "fans NOT confirmed back with the laptop: the fan guard has to do it");
        }
        catch { }
        finally { Monitor.Exit(_back); }
    }
}
