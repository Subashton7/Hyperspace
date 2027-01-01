using System.Buffers;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.WindowsRuntime;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using System.Threading.Channels;
using System.Xml.Linq;
using Windows.Devices.Bluetooth;
using Windows.Devices.Bluetooth.Advertisement;
using Windows.Devices.Bluetooth.GenericAttributeProfile;
using Windows.Devices.Radios;
using Windows.Networking.Connectivity;

namespace HyperCore;

/// HYPERSPACE Watch, hsw/1 contract section 8: the laptop hands the Wi-Fi it is on right now to its own watch, over
/// Bluetooth LE, in a box only that watch can open. How to call it: docs/WATCH-BLE.md.
/// The key K2 comes in through the app's private socket like every other command (never a command line). K2 and the
/// Wi-Fi password are never logged, never put in an answer or an error, never written to disk. The password is asked
/// from Windows only after the watch has proven it holds K2.
public static class WatchBle
{
    const int BudgetMs = 18000;      // everything together: the app stops waiting for an answer after 20 s
    const int PerWatchMs = 9000;     // the watch itself hangs up after 10 s
    const int HelloLen = 64, ChunkMax = 180, BoxMax = 384;
    static readonly Guid Svc = new("7b1e0001-5a7c-4c1e-9d3a-68797065726b"), ChHello = new("7b1e0002-5a7c-4c1e-9d3a-68797065726b"),
        ChBox = new("7b1e0003-5a7c-4c1e-9d3a-68797065726b"), ChSay = new("7b1e0004-5a7c-4c1e-9d3a-68797065726b");
    static readonly SemaphoreSlim One = new(1, 1);

    /// A reason with fixed words. Only these reach the caller.
    sealed class No : Exception { public readonly string Why; public No(string why) : base(why) => Why = why; }

    static readonly Dictionary<string, string> Words = new()
    {
        ["bad-args"] = "The watch id, its key or the network name is missing or wrong",
        ["not-trusted"] = "This network is not on the trusted list",
        ["busy"] = "Already looking for the watch",
        ["no-wifi"] = "The laptop is not on Wi-Fi",
        ["other-network"] = "The laptop is on another Wi-Fi than the one that was approved",
        ["own-hotspot"] = "The laptop's own hotspot is not handed over",
        ["open"] = "An open network is not handed over",
        ["enterprise"] = "A network with a personal login is not handed over",
        ["unsupported"] = "This kind of Wi-Fi security is not handed over",
        ["no-password"] = "Windows has no saved password for this network",
        ["needs-admin"] = "Windows only gives the password to HYPERSPACE with admin rights",
        ["no-bluetooth"] = "This laptop has no Bluetooth that can do this",
        ["bluetooth-off"] = "Bluetooth is off on the laptop",
        ["no-watch"] = "No watch is asking for Wi-Fi nearby",
        ["other-watch"] = "A watch is asking, but it is not this one",
        ["lost"] = "The connection to the watch broke off",
        ["refused"] = "The watch did not accept it",
        ["no-answer"] = "It was sent, but the watch did not say whether it worked",
        ["failed"] = "Something went wrong",
    };

    static object Answer(string why, string detail = null) => why == null ? new { ok = true } : new { ok = false, why, m = Words[why], detail };

    // ---------------------------------------------------------------- the command

    /// hsw.ble { id, k2, ssid, trusted }. Never throws: a thrown error would be written to the log.
    public static async Task<object> Send(JsonObject a)
    {
        if (!One.Wait(0)) return Answer("busy");
        byte[] k2 = null;
        using var cts = new CancellationTokenSource(BudgetMs);
        try
        {
            string id = A.S(a, "id") ?? "", ssid = A.S(a, "ssid") ?? "", key = A.S(a, "k2") ?? "";
            if (!Regex.IsMatch(id, "^[0-9a-f]{6}\\z") || !Regex.IsMatch(key, "^[0-9a-fA-F]{64}\\z") || ssid.Length == 0) return Answer("bad-args");
            if (!A.B(a, "trusted")) return Answer("not-trusted");
            k2 = Convert.FromHexString(key);
            Wifi.Read(ssid, false); // can this network be handed over at all? (without its password)
            await RadioReady(cts.Token);
            await Search(id, k2, () => Wifi.Read(ssid, true), cts.Token);
            return Answer(null);
        }
        catch (No e) { return Answer(e.Why); }
        catch (OperationCanceledException) { return Answer("no-watch"); }
        catch (Exception e) { return Answer("failed", $"{e.GetType().Name} 0x{e.HResult:X8}"); } // (never the message)
        finally
        {
            if (k2 != null) CryptographicOperations.ZeroMemory(k2);
            One.Release();
        }
    }

    // ---------------------------------------------------------------- the box

    static byte[] Bytes(params byte[][] parts) { var r = new byte[parts.Sum(p => p.Length)]; int n = 0; foreach (var p in parts) { p.CopyTo(r, n); n += p.Length; } return r; }
    static byte[] Ascii(string s) => Encoding.ASCII.GetBytes(s);

    static readonly ECCurve X25519 = ECCurve.CreateFromFriendlyName("curve25519");
    static byte[] PublicOf(ECDiffieHellman k) => k.ExportParameters(false).Q.X;

    /// X25519 by Windows itself. An unusable public key (the shared secret would be all zero) is refused.
    static byte[] Shared(ECDiffieHellman mine, byte[] theirs)
    {
        byte[] s;
        try
        {
            using var o = ECDiffieHellman.Create(new ECParameters { Curve = X25519, Q = new ECPoint { X = theirs, Y = new byte[32] } });
            using var pub = o.PublicKey;
            s = mine.DeriveRawSecretAgreement(pub);
        }
        catch (Exception e) when (e is CryptographicException or PlatformNotSupportedException) { throw new No("other-watch"); } // (Windows says "not supported" for an all-zero key)
        if (s.Length != 32 || s.All(b => b == 0)) throw new No("other-watch");
        return s;
    }

    static byte[] HelloMac(byte[] k2, string wid, byte[] nWephW) => HMACSHA256.HashData(k2, Bytes(Ascii("hsw1 b1" + wid), nWephW))[..16];

    static bool HelloOk(byte[] k2, string wid, byte[] hello) =>
        hello.Length == HelloLen && CryptographicOperations.FixedTimeEquals(hello.AsSpan(48), HelloMac(k2, wid, hello[..48]));

    static byte[] BoxKey(byte[] shared, byte[] k2, byte[] nWephW, byte[] ephL)
    {
        var ikm = Bytes(shared, k2);
        try { return HKDF.DeriveKey(HashAlgorithmName.SHA256, ikm, 32, SHA256.HashData(Bytes(nWephW, ephL)), Ascii("hsw1 ble")); }
        finally { CryptographicOperations.ZeroMemory(ikm); }
    }

    /// ephL (32) | nonce (12) | sealed text | tag (16)
    static byte[] Box(ECDiffieHellman mine, byte[] k2, string wid, byte[] hello, byte[] plain, byte[] nonce)
    {
        byte[] ephL = PublicOf(mine), shared = Shared(mine, hello[16..48]), key = BoxKey(shared, k2, hello[..48], ephL);
        try
        {
            byte[] ct = new byte[plain.Length], tag = new byte[16];
            using var g = new AesGcm(key, 16);
            g.Encrypt(nonce, plain, ct, tag, Ascii("hsw1 b2" + wid));
            return Bytes(ephL, nonce, ct, tag);
        }
        finally { CryptographicOperations.ZeroMemory(shared); CryptographicOperations.ZeroMemory(key); }
    }

    /// Length first (2 bytes, little endian), then the box, in pieces of at most `size` bytes.
    static IEnumerable<byte[]> Chunks(byte[] box, int size) =>
        Bytes(new[] { (byte)box.Length, (byte)(box.Length >> 8) }, box).Chunk(Math.Clamp(size, 20, ChunkMax));

    static readonly JsonWriterOptions Plain = new() { Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping };

    /// {"s":...,"p":...,"ch":6,"b":"aabbccddeeff"}; ch and b are only hints and are left out when not known.
    static byte[] Note(Wifi w)
    {
        var buf = new ArrayBufferWriter<byte>(BoxMax * 2); // (big enough that it never grows and leaves a copy behind)
        using (var j = new Utf8JsonWriter(buf, Plain))
        {
            j.WriteStartObject();
            j.WriteString("s", w.Ssid);
            j.WriteString("p", w.Password);
            if (w.Channel > 0) j.WriteNumber("ch", w.Channel);
            if (w.Bssid != null) j.WriteString("b", w.Bssid);
            j.WriteEndObject();
        }
        var r = buf.WrittenSpan.ToArray();
        buf.Clear(); // (this wipes it)
        return r;
    }

    // ---------------------------------------------------------------- the talk with one watch

    interface ILink
    {
        int Piece { get; }
        Task<byte[]> Hello(CancellationToken ct);
        Task Write(byte[] piece, CancellationToken ct);
        Task<byte> Said(CancellationToken ct);
    }

    /// Checks that it really is the watch, and only then asks for the network (with its password) and sends it.
    static async Task Talk(ILink link, string wid, byte[] k2, Func<Wifi> network, CancellationToken ct)
    {
        var hello = await link.Hello(ct);
        if (!HelloOk(k2, wid, hello)) throw new No("other-watch");
        using var mine = ECDiffieHellman.Create(X25519);
        byte[] plain = Note(network()), box;
        try { box = Box(mine, k2, wid, hello, plain, RandomNumberGenerator.GetBytes(12)); }
        finally { CryptographicOperations.ZeroMemory(plain); }
        if (box.Length > BoxMax) throw new No("unsupported");

        var pieces = Chunks(box, link.Piece).ToList();
        for (int i = 0; i < pieces.Count; i++)
        {
            try { await link.Write(pieces[i], ct); }
            // the last piece may have arrived even though its receipt did not: it must not count as "nothing sent"
            catch (Exception) when (i == pieces.Count - 1) { throw new No("no-answer"); }
        }
        byte said;
        try { said = await link.Said(ct); }
        catch (Exception) { throw new No("no-answer"); }
        if (said != 1) throw new No("refused");
    }

    // ---------------------------------------------------------------- Bluetooth

    static async Task RadioReady(CancellationToken ct)
    {
        var ad = await BluetoothAdapter.GetDefaultAsync().AsTask(ct).WaitAsync(ct);
        if (ad == null || !ad.IsLowEnergySupported || !ad.IsCentralRoleSupported) throw new No("no-bluetooth");
        var radio = await ad.GetRadioAsync().AsTask(ct).WaitAsync(ct);
        if (radio == null || radio.State != RadioState.On) throw new No("bluetooth-off"); // (never switched on from here)
    }

    static async Task Search(string wid, byte[] k2, Func<Wifi> network, CancellationToken ct)
    {
        var tries = new System.Collections.Concurrent.ConcurrentDictionary<ulong, int>(); // address -> times tried; a stranger's watch is not asked twice
        string worst = "no-watch";
        while (true)
        {
            (ulong addr, BluetoothAddressType type) at;
            try { at = await Find(a => tries.GetValueOrDefault(a, 0) < 2, ct); }
            catch (OperationCanceledException) { throw new No(worst); }
            tries[at.addr] = tries.GetValueOrDefault(at.addr, 0) + 1;
            using var one = CancellationTokenSource.CreateLinkedTokenSource(ct);
            one.CancelAfter(PerWatchMs);
            try
            {
                using var link = new Gatt();
                await link.Open(at.addr, at.type, one.Token);
                await Talk(link, wid, k2, network, one.Token);
                return;
            }
            catch (No e) when (e.Why == "other-watch") { tries[at.addr] = 2; if (worst == "no-watch") worst = "other-watch"; }
            catch (No e) when (e.Why != "lost") { throw; }
            catch (Exception) { worst = "lost"; } // out of reach for a moment: once more while there is time
        }
    }

    static async Task<(ulong, BluetoothAddressType)> Find(Func<ulong, bool> want, CancellationToken ct)
    {
        var found = new TaskCompletionSource<(ulong, BluetoothAddressType)>(TaskCreationOptions.RunContinuationsAsynchronously);
        var w = new BluetoothLEAdvertisementWatcher { ScanningMode = BluetoothLEScanningMode.Active };
        w.Received += (_, e) =>
        {
            if ((e.Advertisement.LocalName == "HSW" || e.Advertisement.ServiceUuids.Contains(Svc)) && want(e.BluetoothAddress))
                found.TrySetResult((e.BluetoothAddress, e.BluetoothAddressType));
        };
        w.Stopped += (_, e) => { if (e.Error != BluetoothError.Success) found.TrySetException(new No("bluetooth-off")); };
        w.Start();
        try { return await found.Task.WaitAsync(ct); }
        finally { try { w.Stop(); } catch { } }
    }

    /// One real connection. No pairing is ever asked for: the watch's characteristics are open, the box is what protects.
    sealed class Gatt : ILink, IDisposable
    {
        BluetoothLEDevice _dev;
        GattSession _session;
        GattDeviceService _svc;
        GattCharacteristic _hello, _box, _say;
        readonly TaskCompletionSource<byte> _said = new(TaskCreationOptions.RunContinuationsAsynchronously);

        public int Piece => Math.Min(ChunkMax, (_session?.MaxPduSize ?? 23) - 3);

        public async Task Open(ulong addr, BluetoothAddressType type, CancellationToken ct)
        {
            _dev = await BluetoothLEDevice.FromBluetoothAddressAsync(addr, type).AsTask(ct).WaitAsync(ct) ?? throw new No("lost");
            _session = await GattSession.FromDeviceIdAsync(_dev.BluetoothDeviceId).AsTask(ct).WaitAsync(ct);
            var s = await _dev.GetGattServicesForUuidAsync(Svc, BluetoothCacheMode.Uncached).AsTask(ct).WaitAsync(ct);
            Good(s.Status);
            foreach (var extra in s.Services.Skip(1)) extra.Dispose();
            _svc = s.Services.FirstOrDefault() ?? throw new No("other-watch");
            var all = await _svc.GetCharacteristicsAsync(BluetoothCacheMode.Uncached).AsTask(ct).WaitAsync(ct);
            Good(all.Status);
            GattCharacteristic Get(Guid g) => all.Characteristics.FirstOrDefault(c => c.Uuid == g) ?? throw new No("other-watch");
            (_hello, _box, _say) = (Get(ChHello), Get(ChBox), Get(ChSay));
        }

        static void Good(GattCommunicationStatus s) { if (s != GattCommunicationStatus.Success) throw new No("lost"); }

        public async Task<byte[]> Hello(CancellationToken ct)
        {
            var r = await _hello.ReadValueAsync(BluetoothCacheMode.Uncached).AsTask(ct).WaitAsync(ct);
            Good(r.Status);
            // its answer can come right after the last piece: listen before anything is sent
            _say.ValueChanged += (_, e) => { if (e.CharacteristicValue.Length > 0) _said.TrySetResult(e.CharacteristicValue.ToArray()[0]); };
            Good(await _say.WriteClientCharacteristicConfigurationDescriptorAsync(GattClientCharacteristicConfigurationDescriptorValue.Notify).AsTask(ct).WaitAsync(ct));
            return r.Value.ToArray();
        }

        public async Task Write(byte[] piece, CancellationToken ct)
        {
            Good(await _box.WriteValueAsync(piece.AsBuffer(), GattWriteOption.WriteWithResponse).AsTask(ct).WaitAsync(ct));
        }

        public Task<byte> Said(CancellationToken ct) => _said.Task.WaitAsync(ct);

        public void Dispose() // Windows hangs up once nothing holds on to the watch any more
        {
            try { _svc?.Dispose(); } catch { }
            try { _session?.Dispose(); } catch { }
            try { _dev?.Dispose(); } catch { }
        }
    }

    // ---------------------------------------------------------------- the Wi-Fi the laptop is on

    sealed class Wifi
    {
        public string Ssid, Password, Bssid; // Password only when asked for; Bssid as 12 hex digits
        public int Channel;

        /// The network named `ssid`, if the laptop is on it right now and it may be handed over. Windows' own list of
        /// saved networks is used; nothing here makes Windows ask for location access.
        public static Wifi Read(string ssid, bool withPassword)
        {
            var on = Connected();
            if (on.Count == 0) throw new No("no-wifi");
            var c = on.FirstOrDefault(x => x.ssid == ssid);
            if (c.ssid == null) throw new No("other-network");
            if (WlanOpenHandle(2, IntPtr.Zero, out _, out var h) != 0) throw new No("no-wifi");
            try
            {
                var (state, about) = Adapter(h, c.adapter);
                if (state != 1) throw new No("no-wifi");
                // the laptop's own hotspot runs on a made-up adapter, never on the one that joins networks
                if (about.Contains("Wi-Fi Direct", StringComparison.OrdinalIgnoreCase) || about.Contains("Hosted Network", StringComparison.OrdinalIgnoreCase)) throw new No("own-hotspot");
                foreach (var name in Profiles(h, c.adapter))
                {
                    var xml = Profile(h, c.adapter, name, false);
                    if (xml == null || SsidOf(xml) != ssid) continue;
                    Judge(xml, c.auth);
                    var w = new Wifi { Ssid = ssid };
                    if (!withPassword) return w;
                    w.Password = PasswordOf(Profile(h, c.adapter, name, true));
                    Hints(h, c.adapter, w);
                    return w;
                }
                throw new No("no-password");
            }
            finally { WlanCloseHandle(h, IntPtr.Zero); }
        }

        /// The Wi-Fi names the laptop is on. (GetConnectedSsid is the way Microsoft names for apps without location access.)
        public static List<(string ssid, Guid adapter, NetworkAuthenticationType auth)> Connected()
        {
            var r = new List<(string, Guid, NetworkAuthenticationType)>();
            foreach (var p in NetworkInformation.GetConnectionProfiles())
            {
                if (!p.IsWlanConnectionProfile || p.GetNetworkConnectivityLevel() == NetworkConnectivityLevel.None || p.NetworkAdapter == null) continue;
                var s = p.WlanConnectionProfileDetails.GetConnectedSsid();
                if (!string.IsNullOrEmpty(s)) r.Add((s, p.NetworkAdapter.NetworkAdapterId, p.NetworkSecuritySettings.NetworkAuthenticationType));
            }
            return r;
        }

        static XElement El(XElement x, string name) => x?.Descendants().FirstOrDefault(e => e.Name.LocalName == name);

        static string SsidOf(XElement xml)
        {
            var s = El(xml, "SSID");
            var hex = El(s, "hex")?.Value;
            if (string.IsNullOrEmpty(hex)) return El(s, "name")?.Value;
            try { return new UTF8Encoding(false, true).GetString(Convert.FromHexString(hex)); } catch { return null; }
        }

        /// Only networks with one shared password. Both the saved profile and the live connection have to say so.
        public static void Judge(XElement xml, NetworkAuthenticationType live)
        {
            var sec = El(xml, "security");
            string auth = El(sec, "authentication")?.Value ?? "", cipher = El(sec, "encryption")?.Value ?? "", oneX = El(sec, "useOneX")?.Value ?? "";
            if (oneX.Trim() is "true" or "1" || El(sec, "OneX") != null || auth is "WPA" or "WPA2" or "WPA3" or "WPA3ENT" or "WPA3ENT192") throw new No("enterprise");
            if (auth is "OWE" || (auth is "" or "open" && cipher is "" or "none")) throw new No("open");
            if (auth is not ("WPAPSK" or "WPA2PSK" or "WPA3SAE")) throw new No("unsupported"); // WEP and the like
            switch (live)
            {
                case NetworkAuthenticationType.WpaPsk: case NetworkAuthenticationType.RsnaPsk: case NetworkAuthenticationType.Wpa3Sae: return;
                case NetworkAuthenticationType.None: case NetworkAuthenticationType.Open80211: case NetworkAuthenticationType.Owe: throw new No("open");
                case NetworkAuthenticationType.Wpa: case NetworkAuthenticationType.Rsna: case NetworkAuthenticationType.Wpa3: throw new No("enterprise");
                default: throw new No("unsupported");
            }
        }

        public static string PasswordOf(XElement xml)
        {
            var k = El(xml, "sharedKey");
            var p = El(k, "keyMaterial")?.Value;
            if (string.IsNullOrEmpty(p)) throw new No("no-password");
            if (El(k, "protected")?.Value.Trim() is not ("false" or "0")) throw new No("needs-admin"); // Windows gave it sealed
            return p;
        }

        // ----- wlanapi -----
        static (int state, string about) Adapter(IntPtr h, Guid id)
        {
            if (WlanEnumInterfaces(h, IntPtr.Zero, out var list) != 0) throw new No("no-wifi");
            try
            {
                for (int i = 0, n = Marshal.ReadInt32(list); i < n; i++)
                {
                    var at = list + 8 + i * 532; // GUID, 256 characters, state
                    if (Marshal.PtrToStructure<Guid>(at) == id) return (Marshal.ReadInt32(at, 528), Marshal.PtrToStringUni(at + 16) ?? "");
                }
            }
            finally { WlanFreeMemory(list); }
            throw new No("own-hotspot"); // connected, but not one of the adapters that join networks
        }

        static List<string> Profiles(IntPtr h, Guid id)
        {
            var r = new List<string>();
            if (WlanGetProfileList(h, ref id, IntPtr.Zero, out var list) != 0) return r;
            try { for (int i = 0, n = Marshal.ReadInt32(list); i < n; i++) r.Add(Marshal.PtrToStringUni(list + 8 + i * 516)); } // 256 characters, flags
            finally { WlanFreeMemory(list); }
            return r;
        }

        static XElement Profile(IntPtr h, Guid id, string name, bool plain)
        {
            uint flags = plain ? 4u : 0u; // WLAN_PROFILE_GET_PLAINTEXT_KEY
            if (WlanGetProfile(h, ref id, name, IntPtr.Zero, out var p, ref flags, out _) != 0) return null;
            try { return XElement.Parse(Marshal.PtrToStringUni(p)); }
            catch (System.Xml.XmlException) { return null; }
            finally
            {
                if (plain) for (int i = 0; Marshal.ReadInt16(p, i) != 0; i += 2) Marshal.WriteInt16(p, i, 0);
                WlanFreeMemory(p);
            }
        }

        /// Channel and access point, so the watch finds it faster. Only on 2.4 GHz (the watch has no 5 GHz), and only
        /// when Windows allows it without asking the user anything.
        static void Hints(IntPtr h, Guid id, Wifi w)
        {
            try
            {
                if (Windows.Security.Authorization.AppCapabilityAccess.AppCapability.Create("wiFiControl").CheckAccess()
                    != Windows.Security.Authorization.AppCapabilityAccess.AppCapabilityAccessStatus.Allowed) return;
                if (WlanQueryInterface(h, ref id, 8, IntPtr.Zero, out _, out var c, IntPtr.Zero) != 0) return; // channel number
                int ch = Marshal.ReadInt32(c); WlanFreeMemory(c);
                if (ch is < 1 or > 14) return;
                if (WlanQueryInterface(h, ref id, 7, IntPtr.Zero, out _, out var a, IntPtr.Zero) != 0) return; // current connection
                var mac = new byte[6]; Marshal.Copy(a + 560, mac, 0, 6); WlanFreeMemory(a); // state, mode, 256 characters, SSID, kind
                (w.Channel, w.Bssid) = (ch, Convert.ToHexString(mac).ToLowerInvariant());
            }
            catch { } // (only hints)
        }

        const string D = "wlanapi.dll";
        [DllImport(D)] static extern int WlanOpenHandle(uint ver, IntPtr r, out uint got, out IntPtr h);
        [DllImport(D)] static extern int WlanCloseHandle(IntPtr h, IntPtr r);
        [DllImport(D)] static extern int WlanEnumInterfaces(IntPtr h, IntPtr r, out IntPtr list);
        [DllImport(D)] static extern int WlanGetProfileList(IntPtr h, ref Guid id, IntPtr r, out IntPtr list);
        [DllImport(D, CharSet = CharSet.Unicode)] static extern int WlanGetProfile(IntPtr h, ref Guid id, string name, IntPtr r, out IntPtr xml, ref uint flags, out uint access);
        [DllImport(D)] static extern int WlanQueryInterface(IntPtr h, ref Guid id, int op, IntPtr r, out int size, out IntPtr data, IntPtr kind);
        [DllImport(D)] static extern void WlanFreeMemory(IntPtr p);
    }

    // ---------------------------------------------------------------- `--watch-ble-check`: what this laptop can do

    /// Says yes or no only: never a network name, never a password. Listens 5 s for a watch, connects to nothing.
    public static int Check()
    {
        void Line(string what, Func<string> f)
        {
            string s;
            try { s = f(); } catch (No e) { s = $"no ({e.Why}: {Words[e.Why]})"; } catch (Exception e) { s = $"no ({e.GetType().Name} 0x{e.HResult:X8})"; }
            Console.WriteLine($"{what}: {s}");
        }
        Program.CheckElevated();
        Console.WriteLine($"admin rights: {(Program.Elevated ? "yes" : "no")}");
        var on = Wifi.Connected().Select(x => x.ssid).FirstOrDefault() ?? "-";
        Line("this Wi-Fi may be handed over", () => { Wifi.Read(on, false); return "yes"; });
        Line("its saved password can be read", () => { var w = Wifi.Read(on, true); return $"yes (channel hint {(w.Channel > 0 ? "yes" : "no")}, fits in the box {(Note(w).Length <= BoxMax - 60 ? "yes" : "no")})"; });
        Line("Bluetooth ready", () => { RadioReady(CancellationToken.None).GetAwaiter().GetResult(); return "yes"; });
        Line("a watch is asking right now", () =>
        {
            using var c = new CancellationTokenSource(5000);
            try { Find(_ => true, c.Token).GetAwaiter().GetResult(); return "yes"; } catch (OperationCanceledException) { return "no"; }
        });
        return 0;
    }

    // ---------------------------------------------------------------- `--watch-ble-selftest [vectors.txt]`

    // The contract's fixed test values (hyperspace-watch contract/vectors.txt): made-up keys, no secrets.
    const string Vectors = """
        ephW 79a631eede1bf9c98f12032cdeadd0e7a079398fc786b88cc846ec89af85a51a
        ephL 493e82fc74464a59268817623d2053c5eb8e2cc4a988b4fee179ec6b010d531d
        shared dcd77236231add34de0561c47859a65d304f2a8550e8df98df053cf5dfabea0b
        K2 a4e47ea8eb62d1cf1b37db0fdac9b46f727af75e23a30e5b57461ae91aa14cb5
        b1 101112131415161718191a1b1c1d1e1f79a631eede1bf9c98f12032cdeadd0e7a079398fc786b88cc846ec89af85a51a782549a6c92911fc882d32dc065fc590
        bkey b6dad62a472878eada44c2d0eae2ec2d1ffd63ab97ae6859b7617154c98c463f
        box 493e82fc74464a59268817623d2053c5eb8e2cc4a988b4fee179ec6b010d531d303132333435363738393a3b64662dd7d3e844868fd76065f8ff4df880c3e07a77ac06ac214d9b27e2b8753dec110cf0f3120fd9dbbea053005ebffab80dbce2f1201e8d8d8f0ca301181bbb28e622dd
        """;

    static byte[] Seq(int from, int n) => Enumerable.Range(from, n).Select(i => (byte)i).ToArray();

    static ECDiffieHellman Fixed(byte[] d)
    {
        d[0] &= 248; d[31] = (byte)(d[31] & 127 | 64); // X25519 does this itself; Windows wants it done already
        var k = ECDiffieHellman.Create();
        k.ImportParameters(new ECParameters { Curve = X25519, D = d, Q = new ECPoint { X = new byte[32], Y = new byte[32] } });
        return k;
    }

    /// The watch's half, played in memory the way its own software does it: one box per hello, 1 = opened, 2 = refused.
    sealed class PretendWatch : ILink
    {
        readonly byte[] _k2, _nW = RandomNumberGenerator.GetBytes(16);
        readonly string _wid;
        readonly ECDiffieHellman _eph = ECDiffieHellman.Create(X25519);
        readonly TaskCompletionSource<byte> _said = new();
        readonly List<byte> _in = new();
        int _want;
        public int Pieces, Largest;
        public string Got;                           // the opened text
        public Func<byte[], byte[]> Spoil = x => x;  // damage on the way
        public bool Silent, DropAtEnd, ZeroKey;
        public int Piece { get; init; } = ChunkMax;
        public PretendWatch(byte[] k2, string wid) { _k2 = k2; _wid = wid; }

        public Task<byte[]> Hello(CancellationToken ct)
        {
            var b = Bytes(_nW, ZeroKey ? new byte[32] : PublicOf(_eph));
            return Task.FromResult(Bytes(b, HelloMac(_k2, _wid, b)));
        }

        public Task Write(byte[] p, CancellationToken ct)
        {
            Pieces++; Largest = Math.Max(Largest, p.Length);
            p = Spoil(p);
            if (_want == 0) { _want = p[0] | p[1] << 8; p = p[2..]; }
            _in.AddRange(p);
            if (_in.Count < _want) return Task.CompletedTask;
            if (DropAtEnd) throw new IOException("gone");
            if (!Silent) _said.TrySetResult(Open(_in.ToArray()) ? (byte)1 : (byte)2);
            return Task.CompletedTask;
        }

        bool Open(byte[] box)
        {
            try
            {
                if (_want is < 61 or > BoxMax || box.Length != _want) return false;
                var key = BoxKey(Shared(_eph, box[..32]), _k2, Bytes(_nW, PublicOf(_eph)), box[..32]);
                var plain = new byte[box.Length - 60];
                using var g = new AesGcm(key, 16);
                g.Decrypt(box.AsSpan(32, 12), box.AsSpan(44, plain.Length), box.AsSpan(box.Length - 16), plain, Ascii("hsw1 b2" + _wid));
                Got = Encoding.UTF8.GetString(plain);
                return true;
            }
            catch (Exception) { return false; }
        }

        public Task<byte> Said(CancellationToken ct) => _said.Task.WaitAsync(ct);
    }

    public static int SelfTest(string[] args)
    {
        int n = 0, bad = 0;
        void Ok(string what, bool ok) { n++; if (!ok) bad++; Console.WriteLine($"{(ok ? "PASS" : "FAIL")}  {what}"); }
        int at = Array.IndexOf(args, "--watch-ble-selftest");
        string text = Vectors;
        if (at + 1 < args.Length) { text = File.ReadAllText(args[at + 1]); Console.WriteLine("values from the contract's file"); }
        var v = text.Split('\n').Select(l => l.Trim()).Where(l => l.Length > 0 && l[0] != '#').ToDictionary(l => l[..l.LastIndexOf(' ')], l => Convert.FromHexString(l[(l.LastIndexOf(' ') + 1)..]));

        // 1. the contract's fixed values
        const string wid = "c7773f";
        byte[] k2 = v["K2"], hello = v["b1"], nonce = Seq(0x30, 12);
        using (ECDiffieHellman w = Fixed(Seq(0x40, 32)), l = Fixed(Seq(0x80, 32)))
        {
            Ok("ephW, ephL", PublicOf(w).SequenceEqual(v["ephW"]) && PublicOf(l).SequenceEqual(v["ephL"]));
            Ok("shared, from both sides", Shared(l, v["ephW"]).SequenceEqual(v["shared"]) && Shared(w, v["ephL"]).SequenceEqual(v["shared"]));
            Ok("b1 (what the watch shows)", HelloOk(k2, wid, hello) && Bytes(Seq(0x10, 16), v["ephW"], HelloMac(k2, wid, hello[..48])).SequenceEqual(hello));
            Ok("bkey", BoxKey(v["shared"], k2, hello[..48], v["ephL"]).SequenceEqual(v["bkey"]));
            var plain = Note(new Wifi { Ssid = "net", Password = "password", Channel = 6, Bssid = "aabbccddeeff" });
            Ok("the text in the box", Encoding.UTF8.GetString(plain) == "{\"s\":\"net\",\"p\":\"password\",\"ch\":6,\"b\":\"aabbccddeeff\"}");
            Ok("box", Box(l, k2, wid, hello, plain, nonce).SequenceEqual(v["box"]));
        }

        // 2. the whole talk with a pretend watch
        var net = new Wifi { Ssid = "Café \"5\" \\ 東京", Password = "p\"a\\ss wörd'<&>", Channel = 11, Bssid = "001122334455" };
        int asked = 0;
        string Run(PretendWatch p, Wifi w = null, string id = wid, int ms = 300)
        {
            asked = 0;
            using var c = new CancellationTokenSource(ms);
            try { Talk(p, id, k2, () => { asked++; return w ?? net; }, c.Token).GetAwaiter().GetResult(); return "ok"; }
            catch (No e) { return e.Why; }
        }
        var pw = new PretendWatch(k2, wid);
        Ok("a watch opens it and says yes", Run(pw) == "ok");
        var j = pw.Got == null ? null : JsonNode.Parse(pw.Got);
        Ok("name and password arrive exactly", (string)j?["s"] == net.Ssid && (string)j?["p"] == net.Password && (int?)j?["ch"] == 11 && (string)j?["b"] == net.Bssid);
        Ok("200 more with fresh keys each time", Enumerable.Range(0, 200).All(_ => Run(new PretendWatch(k2, wid)) == "ok"));
        pw = new PretendWatch(k2, wid) { Piece = 20 };
        Ok("small pieces work too, never larger than allowed", Run(pw) == "ok" && pw.Largest == 20 && pw.Pieces > 5);
        pw = new PretendWatch(k2, wid) { Piece = 500 };
        Ok("never more than 180 bytes a piece", Run(pw, new Wifi { Ssid = new string('"', 32), Password = new string('\\', 63), Channel = 11, Bssid = net.Bssid }) == "ok" && pw.Largest == ChunkMax);
        Ok("no hints: ch and b stay out", Run(pw = new PretendWatch(k2, wid), new Wifi { Ssid = "a", Password = "12345678" }) == "ok" && pw.Got == "{\"s\":\"a\",\"p\":\"12345678\"}");
        Ok("another key: refused before the password is asked for", Run(new PretendWatch(Seq(1, 32), wid)) == "other-watch" && asked == 0);
        Ok("another watch id: the same", Run(new PretendWatch(k2, "aaaaaa")) == "other-watch" && asked == 0);
        Ok("an all-zero key from the watch is refused, nothing sent", Run(pw = new PretendWatch(k2, wid) { ZeroKey = true }) == "other-watch" && pw.Pieces == 0);
        Ok("one changed byte: the watch refuses", Run(new PretendWatch(k2, wid) { Spoil = p => { p[^1] ^= 1; return p; } }) == "refused");
        Ok("a silent watch: stops waiting", Run(new PretendWatch(k2, wid) { Silent = true }) == "no-answer");
        Ok("connection lost on the last piece: not sent a second time", Run(new PretendWatch(k2, wid) { DropAtEnd = true }) == "no-answer");
        Ok("too long for the box: not sent", Run(pw = new PretendWatch(k2, wid), new Wifi { Ssid = "a", Password = new string('x', 400) }) == "unsupported" && pw.Pieces == 0);

        // 3. which networks may be handed over (made-up profiles)
        string Judge(string auth, string cipher, string oneX = "false", NetworkAuthenticationType live = NetworkAuthenticationType.RsnaPsk)
        {
            try { Wifi.Judge(Made(auth, cipher, oneX), live); return "ok"; } catch (No e) { return e.Why; }
        }
        XElement Made(string auth, string cipher, string oneX = "false", string sealedKey = "false") => XElement.Parse(
            $"<WLANProfile xmlns=\"http://www.microsoft.com/networking/WLAN/profile/v1\"><MSM><security><authEncryption><authentication>{auth}</authentication><encryption>{cipher}</encryption><useOneX>{oneX}</useOneX></authEncryption>" +
            $"<sharedKey><keyType>passPhrase</keyType><protected>{sealedKey}</protected><keyMaterial>made-up</keyMaterial></sharedKey></security></MSM></WLANProfile>");
        Ok("password networks: yes", Judge("WPA2PSK", "AES") == "ok" && Judge("WPAPSK", "TKIP") == "ok" && Judge("WPA3SAE", "AES", live: NetworkAuthenticationType.Wpa3Sae) == "ok");
        Ok("open: no", Judge("open", "none") == "open" && Judge("OWE", "AES") == "open" && Judge("WPA2PSK", "AES", live: NetworkAuthenticationType.Open80211) == "open");
        Ok("802.1X: no", Judge("WPA2", "AES", "true") == "enterprise" && Judge("WPA2", "AES") == "enterprise" && Judge("WPA3ENT192", "GCMP256") == "enterprise" && Judge("WPA2PSK", "AES", live: NetworkAuthenticationType.Rsna) == "enterprise");
        Ok("WEP: no", Judge("open", "WEP") == "unsupported" && Judge("shared", "WEP") == "unsupported");
        Ok("a password Windows keeps sealed counts as none", Wifi.PasswordOf(Made("WPA2PSK", "AES")) == "made-up" && Throws(() => Wifi.PasswordOf(Made("WPA2PSK", "AES", "false", "true"))) == "needs-admin");
        static string Throws(Action f) { try { f(); return null; } catch (No e) { return e.Why; } }

        // 4. the command itself says no before it touches anything
        string Cmd(string json) { var o = JsonSerializer.SerializeToNode(Send(JsonNode.Parse(json).AsObject()).GetAwaiter().GetResult()); return (string)o["why"] ?? "ok"; }
        var good = $"\"id\":\"{wid}\",\"k2\":\"{Convert.ToHexString(k2)}\",\"ssid\":\"no such network \\u0001\"";
        Ok("not on the trusted list: no", Cmd($"{{{good}}}") == "not-trusted" && Cmd($"{{{good},\"trusted\":false}}") == "not-trusted" && Cmd($"{{{good},\"trusted\":\"yes\"}}") == "not-trusted");
        Ok("missing or wrong input: no", Cmd("{\"trusted\":true}") == "bad-args" && Cmd("{\"id\":\"C7773F\",\"k2\":\"00\",\"ssid\":\"x\",\"trusted\":true}") == "bad-args");
        Ok("another network than the approved one: no", Cmd($"{{{good},\"trusted\":true}}") is "other-network" or "no-wifi");

        Console.WriteLine(bad == 0 ? $"all {n} passed" : $"{bad} of {n} failed");
        return bad == 0 ? 0 : 1;
    }
}
