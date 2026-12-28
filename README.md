<div align="center">

<img src="docs/icon.png" width="96" alt="Powerline Tool icon">

# Powerline Tool

**A small, reliable Windows replacement for TP-Link's tpPLC utility.**
Find your powerline adapters, watch the real speed of every link, and get told when one drops.

[![build](https://github.com/TheFullyNormalWorkindCoder/powerline-tool/actions/workflows/build.yml/badge.svg)](https://github.com/TheFullyNormalWorkindCoder/powerline-tool/actions/workflows/build.yml)
[![release](https://img.shields.io/github/v/release/TheFullyNormalWorkindCoder/powerline-tool?color=0E7C8A)](https://github.com/TheFullyNormalWorkindCoder/powerline-tool/releases/latest)
[![downloads](https://img.shields.io/github/downloads/TheFullyNormalWorkindCoder/powerline-tool/total?color=2EB872)](https://github.com/TheFullyNormalWorkindCoder/powerline-tool/releases)
![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11-0E7C8A)
![.NET](https://img.shields.io/badge/.NET-8-512BD4)
![License](https://img.shields.io/badge/license-MIT-2EB872)

English · [Hrvatski](README.hr.md)

<img src="docs/screenshot.png" width="800" alt="Adapters page: a wiring diagram from this computer's socket to every other adapter, wire length showing the speed">

</div>

> **Unofficial project.** This is an independent, community tool. It is **not made, endorsed, supported or affiliated with TP-Link** in any way. "TP-Link" and "tpPLC" are trademarks of their owners and are used here only to say which hardware and which program this tool is compatible with or replaces.

> Every screenshot here uses `--demo` mode (fake devices), so you can try the whole interface without any hardware.

<table>
<tr>
<td width="50%"><img src="docs/screenshot-finder.png" alt="Find a socket page"><br><sub><b>Find a socket</b>: move an adapter around, measure every socket, see which one won</sub></td>
<td width="50%"><img src="docs/screenshot-map.png" alt="Floor plan"><br><sub><b>Floor plan</b>: draw your rooms and drag the adapters to where they are</sub></td>
</tr>
<tr>
<td><img src="docs/screenshot-history.png" alt="Speed history with a note"><br><sub><b>History</b>: the last 24 hours, with your own notes on the chart</sub></td>
<td><img src="docs/screenshot-settings.png" alt="Settings page in the dark theme"><br><sub><b>Settings</b>, dark theme. Follows Windows or set by hand</sub></td>
</tr>
</table>

## New in 1.4

A **Control** page: restart adapters, switch their lights, set your own network password, pair a new adapter over the cable, and see firmware, chip and uptime. The app now also tells you when the network still has the factory password. [Changelog](CHANGELOG.md)

## Why

tpPLC regularly fails to see adapters that are plugged in and working, gets stuck after a few scans, and needs a restart to recover. Powerline Tool does the same core job in a simpler way:

- **Scans every Ethernet card at once** (virtual, VPN and Wi-Fi adapters are skipped, and it tells you which and why), so it never "picks the wrong card".
- **Retries and remembers.** A lost reply does not make the adapter vanish: it stays on screen as "not seen" for a few scans, and an empty scan is repeated once before it is believed.
- **Talks to adapters directly** (raw Ethernet frames through Npcap). There is no background helper process that can get out of sync with the window.
- **Says what is wrong.** "Only the local adapter answers", "partner not answering", "tpPLC is running at the same time", "Npcap missing": an empty screen always comes with a reason.
- **Asks before it changes anything.** Scanning only reads. Restart, lights, password and pairing happen when you press their button and confirm. It never installs firmware.
- **No telemetry, no accounts.** It goes online only for "Check for updates", and only when you click it. "Check the router" pings your own router, also only on a click.

## Features

**See your network**
- A **wiring diagram** instead of a list: wires run from this computer's socket to every other adapter, brown for sending, blue for receiving, and their length is the speed on one common scale
- The headline names the problem ("Bedroom has a weak link"), with what to try
- Local **and remote** adapters, firmware, network ID, and which card each was found on
- A link the local adapter lists but that does not answer is shown as **no link**, not as "0 Mbps"
- Tells you when the **network cable** is the bottleneck, not the powerline link

**Make it faster**
- **Find a socket**: name a socket, press Measure, and eight quick scans give its typical and lowest speed. Results are ranked and kept
- **Notes on the history chart**: write down "washing machine on" and see whether the line drops at that moment
- **Router check**: 20 pings show the delay and loss of the whole path, and warn you if Windows used Wi-Fi instead of the cable
- **Floor plan** with your own rooms; drag adapters with the mouse or the arrow keys
- **Mini window** that stays on top while you walk around with a laptop

**Control the adapters** (Broadcom only)
- **Restart** one or all, and see how long each has been running
- **Lights** on or off. The adapter restarts to apply it, as with tpPLC
- **Network password**: warns about the factory password, suggests a strong one, writes it to the far adapters first and the near one last, and waits until all are back. The app does not store it. The same password works in tpPLC
- **Add an adapter** over the network cable, with no Pair button and no password to type
- **Firmware** version, build date and chip. Installing firmware is left to TP-Link's tool, because a failed update can ruin an adapter

**Keep an eye on it**
- **Auto-scan**; pause and resume with one click
- **Notifications** when an adapter disappears or returns, or a link breaks or falls below your limit. Choose which ones, how many slow scans in a row it takes, and **quiet hours**
- **System tray**, optionally with the slowest link's speed as the icon; optional **start with Windows** and **always on top**
- Optional **log** to CSV; the last 24 hours are loaded back after a restart

**Handy**
- Rename adapters, sort, **copy a text summary**, export **CSV / JSON**, save a link's history as CSV
- **Command palette** (`Ctrl+K` or `/`) and keyboard shortcuts
- **Diagnostics for a bug report** in one click (versions, cards, results, log; MAC addresses shortened)
- Light / dark theme, five text sizes, **Mbps or MB/s**, hidden MAC addresses for screenshots, English / Croatian, reduced motion
- Single instance: launching it twice just brings the first window forward
- Built-in **traffic capture** that makes adding new adapter models possible ([CONTRIBUTING](CONTRIBUTING.md))

## Supported hardware

| Chipset family | Protocol | Status |
|---|---|---|
| Broadcom BCM60xxx (e.g. **TP-Link TL-PA7017**) | EtherType `0x8912` | ✅ Tested |
| Qualcomm Atheros (AR7400 / QCA7420 / QCA7500 …) | HomePlug AV `0x88E1` | ⚠️ Implemented from public documentation, **not tested on real hardware** |

Other TP-Link models probably use one of these two families, but that is a guess. If you try it on another adapter, please [open an issue](https://github.com/TheFullyNormalWorkindCoder/powerline-tool/issues/new/choose) and say what happened (the *Diagnostics* button in Settings gives you the text to paste).

## What has been tested (and what has not)

Everything below was tested by **one person on one PC**. Treat anything not in the first table as unverified.

**Test setup:** Windows 11 Home (build 26300), Npcap 1.89, one pair of **TP-Link TL-PA7017** adapters (Broadcom, firmware id `tpver_701E14_190426_901`), the PC connected to the local adapter through a 100 Mbps unmanaged switch.

| Verified on the real hardware above | |
|---|---|
| Finding the local and the remote adapter, reading the firmware id | ✅ (repeated scans, headless and in the window) |
| TX / RX link speeds | ✅ matched tpPLC within the normal fluctuation (about 210 in tpPLC vs 212 and 223 in this tool, read at different moments) |
| The interface of 1.2 running in WebView2 against the real adapters: local adapter, firmware, names imported from version 1.0, and the "only the local adapter answers" state | ✅ |
| Concurrent scanners (two instances of the scanner at once) | ✅ no interference |
| The classic window (`--classic`) | ✅ live scan in 1.1; the classic window since then only started in `--demo` mode |

| Tested only with fake data (`--demo`), in a browser with demo data, or in unit tests | |
|---|---|
| The interface of 1.3: wiring diagram, find a socket, floor plan, history and notes, settings, mini window | demo data, in a browser and in the real window |
| 1.3 on a real TL-PA7017 pair: scanning, both speeds, adapter names, the Adapters page | ✅ |
| Find a socket while moving a real adapter | not tested |
| Control page: firmware, chip, uptime; lights off and on; restart of each adapter | ✅ on a real TL-PA7017 pair, each change read back. Adapters were back in about 7 seconds |
| Network password | writing a key was tested on the pair **with the key it already had**. Changing to a different one: only unit tests and demo data |
| Add an adapter | reading the network key was tested on the pair; the rest only in unit tests and demo data |
| Router check | run on a real network, over the cable and over Wi-Fi (which it noticed and said so) |
| The "link down" view (a partner the local adapter lists with 0/0 that never answers) | simulated in a browser; on the real network the adapter showed this for a short while, before the view existed |
| A two-adapter network drawn by the **new** interface from live data | the live two-adapter reading was verified headless; at the moment the new window was run, the remote adapter did not answer |
| Device memory, retry, change detection, history store, settings file, CSV format, JSON state | unit tests (127, together with adapter control, alerts, quiet hours, notebook and thinning of long histories), using frames and values modelled on the capture, not live traffic |

| **Not tested** | |
|---|---|
| Qualcomm Atheros adapters (the `0x88E1` code path) | never run against real hardware |
| Any adapter model other than the TL-PA7017; more than two adapters on a real network | not tested |
| Windows 10, ARM64, other display scaling, other Npcap versions, machines without the WebView2 runtime (should fall back to the classic window) | not tested |
| Wi-Fi adapters | skipped by design; not tested |
| Tray notifications, quiet hours in practice, the speed as tray icon, minimise to tray, start with Windows, single-instance wake-up, always on top | not tested |
| Export and save buttons end to end, *Check for updates* against the live GitHub API | not tested manually |
| Croatian interface in the new window on a Croatian Windows | seen in screenshots only |
| The downloadable single-file `.exe` built by GitHub Actions | the author has not run it |

Found something that behaves differently? Please [open an issue](https://github.com/TheFullyNormalWorkindCoder/powerline-tool/issues/new/choose).

## Install

1. Install **[Npcap](https://npcap.com)** (needed to send and receive raw Ethernet frames). Defaults are fine.
2. Download `Powerline-Tool-win-x64.exe` from the [latest release](https://github.com/TheFullyNormalWorkindCoder/powerline-tool/releases/latest) and run it. .NET is bundled.
3. The modern interface uses the **Microsoft Edge WebView2 runtime**, which ships with Windows 11 and most up-to-date Windows 10. If it is missing, the app opens the classic window instead.
4. Close tpPLC while using this tool, because two programs querying the adapters can interfere with each other. The app warns you if it sees tpPLC running.

Connect the computer to a powerline adapter with a network cable. Being behind an unmanaged switch is fine.

**Verify the download** (optional): each release lists a SHA-256 hash.

```powershell
(Get-FileHash .\Powerline-Tool-win-x64.exe -Algorithm SHA256).Hash
```

Windows SmartScreen may warn about an unsigned app from an unknown publisher; choose *More info → Run anyway* if the hash matches.

## Usage

| Action | How |
|---|---|
| Scan now | **Scan**, `F5` or `R` |
| Switch page | tabs, or `1` to `6` |
| Find any command | `Ctrl+K` or `/` |
| Rename, copy MAC, history of an adapter | click the adapter in the diagram |
| Mini window | `M` |
| What changed, and the technical log | *Activity* in the status bar, or `L` |
| Shortcut help | `?` |

Command-line switches: `--demo` (fake devices), `--lang=en` or `--lang=hr`, `--theme=light` or `--theme=dark`, `--accent=graphite|blue|green|orange|violet|pink`, `--page=devices|finder|map|history|control|settings|about`, `--minimized`, `--classic`, `--devtools`, `--shot=file.png` (save a picture of the window and exit).

Files live in `%APPDATA%\PowerlineTool`: `settings.json` (settings and adapter names), `notebook.json` (measured sockets, notes, floor plan), `WebView2\` (the web view's profile) and, if enabled, `history.csv`.

## Troubleshooting

**"No powerline adapter found"** (the screen lists these steps too)
1. Is **Npcap** installed?
2. Is **tpPLC closed**? Quit it from the tray too.
3. Is the computer connected to the adapter with a **cable** (not Wi-Fi) and is the link light on?
4. Open the activity panel (`L`) and press **Scan**. If frames arrive but nothing is recognised, your model speaks a variant of the protocol this tool does not know yet. Use *Capture traffic* in Settings and attach the file to an [adapter report](https://github.com/TheFullyNormalWorkindCoder/powerline-tool/issues/new/choose).

**"Only the local adapter answers"** The adapter plugged into this PC replies, but no partner does. Check that the other adapter is powered, paired and in a wall socket (not an extension lead), then press Scan again.

**Speeds look different from tpPLC.** Both read link rates from the adapter, and powerline rates fluctuate with electrical noise from second to second.

## Build from source

Requires the [.NET 8 SDK](https://dotnet.microsoft.com/download).

```powershell
dotnet build -c Release
dotnet test  -c Release                       # parsing, memory, retry, change detection, history, settings, UI state
dotnet run --project src/PowerlineTool -- --demo
```

The interface is plain HTML/CSS/JS in `src/PowerlineTool/ui` and is compiled into the exe. Opened in an ordinary browser it runs on demo data (`ui/demo.js`), so you can work on it without Windows or hardware: `node tools/preview-ui.mjs`, then add for example `?theme=dark&lang=hr&page=map` to the address. `?down`, `?alone`, `?empty`, `?two` and `?warn` show the less happy states.

Single self-contained executable:

```powershell
dotnet publish src/PowerlineTool -c Release -r win-x64 --self-contained true `
  -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:EnableCompressionInSingleFile=true
```

Regenerate the screenshots: `powershell -File tools/make-screenshots.ps1`.

## How it works

The adapters answer a handful of management messages sent as raw Ethernet frames. The Broadcom protocol was worked out by capturing what tpPLC sends on the author's own network and from the public documentation of the [pla-util](https://github.com/serock/pla-util) project. Everything that is known, and everything that is still a guess, is written down in **[docs/PROTOCOL.md](docs/PROTOCOL.md)**; the code layout and how the web interface talks to C# are in **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**.

## Known limitations

- Windows only (Npcap + WebView2/WinForms).
- Which adapter is "local" is decided with a heuristic that matched tpPLC on the tested pair, but is not proven in general.
- Speeds are shown as the adapter reports them (`value & 0x3FFF`). They matched tpPLC (about 210 Mbps vs 212) on the tested pair, but the meaning of the high bits is a guess.
- A partner that never answers the first discovery is only known by the MAC address the local adapter lists, so it is shown without firmware.
- No firmware update and no power-saving control. Restart, lights, password and pairing work on Broadcom adapters only, and not in the classic window.
- An adapter hands its network key to any computer connected to it by cable. The password keeps out strangers on the mains wiring, not people in your home network.
- The Qualcomm code path has never run against a real adapter.

## Third-party components

| Component | Licence | Notes |
|---|---|---|
| [SharpPcap](https://github.com/chmorgan/sharppcap) 6.3.0 | MIT | Raw packet access |
| [PacketDotNet](https://github.com/dotpcap/packetnet) 1.4.7 | MPL-2.0 | Pulled in by SharpPcap; used **unmodified**, its source is at the link |
| [Microsoft.Web.WebView2](https://www.nuget.org/packages/Microsoft.Web.WebView2) 1.0.2903.40 | Microsoft BSD-style licence | Shows the interface; the WebView2 *runtime* is a Windows component and is not bundled |
| .NET 8 runtime | MIT | Bundled inside the single-file `.exe` |
| [Npcap](https://npcap.com) | Npcap licence | **Not** bundled; you install it yourself |

The interface itself uses no external fonts, scripts, icons or images. Its lettering is Bahnschrift, which comes with Windows.

## Contributing

Testing on other adapter models is the most valuable help. See [CONTRIBUTING.md](CONTRIBUTING.md). Changes are listed in the [CHANGELOG](CHANGELOG.md); security reports go through [SECURITY.md](SECURITY.md).

## Disclaimer

Not affiliated with, endorsed by, or supported by TP-Link. "TP-Link" and "tpPLC" are trademarks of their respective owners. This project contains no TP-Link code or assets. Protocol details were observed from network traffic on the author's own devices for the purpose of interoperability. Use at your own risk.

## License

[MIT](LICENSE)
