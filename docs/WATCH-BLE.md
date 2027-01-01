# Handing the watch the Wi-Fi by Bluetooth (laptop half)

HYPERSPACE Watch, hsw/1 contract section 8. Code: `core/WatchBle.cs`. The helper (HyperCore) does one try when asked and
remembers nothing. **Off by default:** the switch "HAND MY WATCH THE WI-FI", the trusted list and the timing live on the
JavaScript side. If nobody calls the command, no Bluetooth is used.

## The command
Over the helper's normal private socket, like every other command:

    const r = await core.call('hsw.ble', { id, k2, ssid, trusted: true }, 25000);

| input | |
|---|---|
| `id` | watch id, 6 lowercase hex digits |
| `k2` | the watch's own key K2 (contract 2a) as 64 hex digits. Never K. |
| `ssid` | the exact name of the network that was checked against the trusted list |
| `trusted` | must be the boolean `true`: the caller looked, and `ssid` is on the phone link's trusted list |

`ssid` is there because the laptop can change network between the check and the sending: if it is not on exactly that network
at that moment, nothing is sent. (A name with letters outside plain English can be garbled when it was read through `netsh`:
the answer is then `other-network`.)

One call = one try of at most 18 seconds, so it also fits the 20 seconds `core.call` waits by default. One at a time.
Never put `k2` on a command line, in a log or in a message to a page.

## The answer
It never throws for its own reasons. `{ ok: true }` = the watch opened the box and is trying the network. It is only
really there once its hsw/1 connection arrives. Otherwise `{ ok: false, why, m, detail }`; `m` is a plain sentence that can be shown,
`detail` is only set with `failed` (an error type and number, never private).

| `why` | meaning | try again? |
|---|---|---|
| `no-watch` | nobody is asking nearby (the watch asks for up to 60 s at a time) | yes, later |
| `other-watch` | only somebody else's watch, or K2 is not the same on both sides | yes, later |
| `lost` | the connection broke off before everything was sent | yes |
| `no-answer` | sent, but no yes or no came back: it may have worked | wait 30 s for the watch first |
| `refused` | the watch could not open it | once; then K2 is probably out of step |
| `busy` | another try is running | after that one |
| `bluetooth-off`, `no-bluetooth` | the helper never switches Bluetooth on | when that changes |
| `no-wifi`, `other-network` | the laptop is not on that Wi-Fi now | when that changes |
| `open`, `enterprise`, `unsupported`, `own-hotspot` | not handed over, by rule | no |
| `no-password`, `needs-admin` | Windows has no saved password, or does not give it without admin rights | no |
| `not-trusted`, `bad-args` | the call was not right | no |
| `failed` | anything else | later |

## What it does, in order
1. Checks the input, and that this network may be handed over: one shared password (WPA, WPA2, WPA3 personal). Without its password.
2. Looks for a Bluetooth LE sender called `HSW` (or with our service), connects, reads its 64 bytes and checks them with K2 and the id.
3. Only then reads the saved password from Windows, seals it, wipes the bytes it can, and sends the box in pieces of at most 180 bytes.
4. Waits for the 1 or 2, and hangs up. No pairing, no window.

`ch` and `b` (channel and access point) are hints. They are **left out** when the laptop is on 5 or 6 GHz, or when Windows would
have to ask for location access to tell them: the watch must do without. The watch has only 2.4 GHz: a network that is
only on 5 GHz is sent, but the watch cannot join it.

## Checks (nothing is changed, nothing private is printed)
- `HyperCore.exe --watch-ble-selftest [vectors.txt]`: the contract's fixed values, and the whole talk with a pretend watch.
  No radio. Without a file it uses its own copy of the values. Ends with `all N passed`, exit code 0.
- `HyperCore.exe --watch-ble-check`: yes or no for this laptop: may this Wi-Fi be handed over, can its password be read, is
  Bluetooth ready, is a watch asking (listens 5 s, connects to nothing).

Not tested yet: a real transfer. It needs the watch with its new software.
