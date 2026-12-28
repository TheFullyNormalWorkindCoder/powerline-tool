# Changelog

All notable changes to this project. Format based on [Keep a Changelog](https://keepachangelog.com/), versions follow [SemVer](https://semver.org/).

## [1.4.0] - Unreleased

The first version that can change something on an adapter. Broadcom adapters only.

### Added
- **Control** page with firmware version, build date, chip and uptime of every adapter.
- **Restart** one adapter or all of them.
- **Lights** on or off.
- **Network password:** warns when the network still has the factory password, and sets a new one on all adapters. Nothing is written unless all of them answer first.
- **Add an adapter** over the network cable.

### Changed
- The app is no longer read-only. Everything that writes needs a second click.
- *Capture traffic* blanks network keys and device passwords before writing the file.

## [1.3.0] - 2026-12-27

### Added
- **Find a socket:** name a wall socket, measure it with eight quick scans, compare. Results are ranked by the weaker direction and kept.
- **Floor plan:** adapters can be dragged into place (or moved with the arrow keys) and rooms drawn around them. Replaces the automatic map.
- **Notes** on the history chart, to catch the appliance that disturbs a link.
- **Router check:** 20 pings to the default gateway, on request only. Says so when Windows did not use the cable.
- **Mini window** (`M`), always on top.
- History ranges up to **24 hours**, how often the link was up, its usual swing and the share of time below the limit. With *Remember readings* on, the last day is loaded back from `history.csv` after a restart.
- Settings: Mbps or MB/s, text size, hide MAC addresses, which notifications to show, quiet hours, how many slow scans in a row raise an alert, how long a silent adapter stays listed, the slowest speed as tray icon.
- The speed of the network cable is read and mentioned when it is the bottleneck.
- `tools/preview-ui.mjs` serves the interface to a browser. The demo host moved to `ui/demo.js`.

### Changed
- **New look.** The device cards, gauge and gradients are gone. The first page is a wiring diagram in the wire colours of a house installation (brown sends, blue receives, green-yellow runs while scanning), and its headline names the adapter that needs attention.
- Accent colours are plain, and the default is graphite. A saved "teal", the old default, becomes graphite.
- A slow link is reported after two scans in a row by default instead of one.
- A link that breaks is reported as "no link", no longer as "dropped to 0 Mbps".

### Fixed
- An adapter that came back after *every* adapter had disappeared was not reported.
- When only one end of a link reported 0/0, the change detector could raise a false alarm.
- A refresh in the middle of dragging a slider took the slider away.
- Diagnostics could contain raw frames, and with them whole MAC addresses, from the log. They are now cut out.
- The history chart drew a line across the time when the computer was asleep.
- Settings are written to a temporary file first, so a crash cannot leave half a file.

## [1.2.0] - 2026-10-03

### Added
- **New interface** (HTML/CSS/JS shown in a WebView2 window): sidebar navigation, health gauge with summary, device cards with animated TX/RX bars and sparklines, animated **network map**, interactive **history chart** (hover tooltip, range buttons, min/avg/max), light and dark themes, six accent colours, English and Croatian, responsive layout, reduced-motion option.
- **Memory between scans:** an adapter that stops answering stays listed as "not seen" for three scans instead of vanishing after one lost reply. Last known link speeds are kept when a reply with the speeds is lost.
- **Automatic retry:** an empty scan after adapters were seen is repeated once before it is believed.
- **Clear states for what is actually wrong:** "only the local adapter answers", "partner not answering" (listed by the local adapter but 0/0), no wired card, Npcap missing, tpPLC running at the same time. A 0/0 link is shown as "no link", not as "0 Mbps, poor", and no longer drags the average down.
- Command palette (`Ctrl+K` or `/`), pause/resume auto-refresh, quick theme switch, always-on-top, sort cards, expand/collapse all, copy summary, save history of a link as CSV, **diagnostics for a bug report** (copy or save, MAC addresses shortened), test notification, reset settings.
- `--classic` starts the previous Windows-style window; it is also used automatically if WebView2 is not available. New switches: `--accent`, `--shot`, `--devtools`.
- Tests for device memory, the scan coordinator, the UI state JSON and the new summary rules (70 in total).

### Changed
- Scanning logic moved out of the window into `ScanCoordinator` (Core), shared by both interfaces.
- Each scan gets fresh capture devices, and event handlers are removed when a scan ends. Before, they piled up on the cached device objects.
- The broadcast discovery ends 400 ms after the last reply instead of waiting the full time, so a scan takes about 0.6 s instead of 1.5 s.
- The page cannot reach the network at all (Content-Security-Policy) and may only open GitHub and npcap.com links.

### Fixed
- A scan that found only some adapters on the first try used to blank the whole list on the next empty reply.
- Log lines written from scanner threads could crash the web window ("WebView2 can only be accessed from the UI thread").

## [1.1.0] - 2026-10-01

### Added
- **Map** view: adapters as nodes, links coloured and sized by speed.
- **History** view: TX/RX chart per link with min / avg / max and a warning line.
- Link **quality rating** (Poor / Fair / Good / Excellent) and a network **summary** (devices, links, average, weakest link).
- **Notifications** when a device disappears or returns, or a link drops below a configurable threshold.
- **System tray** mode, optional **start with Windows** (minimised).
- **Dark theme** (follows Windows or set manually) and **settings** dialog.
- Optional **history log** to CSV; **JSON export**; copy summary to clipboard.
- Manual **Check for updates**, About dialog, keyboard shortcuts (`F5`, `Ctrl+1/2/3`, `Ctrl+E`, `Ctrl+,`, `Ctrl+L`, `F1`).
- Device details tooltip (firmware, network ID, TEI, role, adapter).
- Single-instance behaviour: launching twice brings the running window forward.
- Unit tests (52) for protocol parsing, change detection, history, settings; CI runs them.
- Command-line switches `--page`, `--theme`, `--minimized` next to `--demo` and `--lang`.

### Changed
- Code split into `PowerlineTool.Core` (protocol, no UI) and the WinForms app.
- Settings and device names now live in one `settings.json` (names from 1.0 are imported automatically).
- Bluetooth network adapters are skipped when scanning.

### Removed
- The (non-working for Broadcom) restart code, so the "read-only" promise is true in the code as well.

## [1.0.0] - 2026-10-01

### Added
- First release: scan local and remote adapters, TX/RX speed per link, Broadcom (TL-PA7017) support, experimental Qualcomm support, auto-refresh, rename, CSV export, traffic capture, English and Croatian UI.
