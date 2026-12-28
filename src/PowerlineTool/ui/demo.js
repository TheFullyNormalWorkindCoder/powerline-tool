/*
 * Stands in for the C# host when the page is opened in an ordinary browser, so the interface can be built without Windows or adapters.
 * Address options: ?page= ?theme= ?lang= ?accent=, ?empty (nothing answers), ?down (a partner that does not answer), ?alone, ?two (one pair only), ?warn, ?factory (factory password).
 */
window.Demo = function (params, deliver) {
  "use strict";
  const A = "AA:BB:CC:00:00:01", B = "AA:BB:CC:00:00:02", C = "AA:BB:CC:00:00:03";
  const hr = (params.get("lang") || navigator.language).startsWith("hr"), T = (en, h) => hr ? h : en;
  const names = { [A]: T("Study", "Radna soba"), [B]: T("Living room", "Dnevni boravak"), [C]: T("Bedroom", "Spavaća soba") };
  const wob = (b, k, ph) => Math.max(5, Math.round(b + Math.sin(k * .45 + ph) * b * .10 + Math.sin(k * 1.7 + ph * 3) * b * .04));
  const id = () => Math.random().toString(36).slice(2, 10), ago = min => Date.now() - min * 60000;
  const defaults = {
    autoRefresh: true, intervalSec: 10, theme: "system", language: "auto", accent: "graphite", warnBelowMbps: 50, notify: true, minimizeToTray: false, startWithWindows: false,
    logHistory: false, reduceMotion: false, alwaysOnTop: false, ui: "web", notifyDevices: true, notifyLinks: true, quietHours: false, quietFrom: "22:00", quietTo: "07:00",
    confirmScans: 2, keepMissing: 3, unit: "mbps", textSize: 100, hideMacs: false, trayNumber: false,
  };
  let tick = 0, timer = null, factory = params.has("factory");
  const details = Object.fromEntries([A, B, C].map(m => [m, { version: "3.2.4", chip: "BCM60355", built: "16 Jul 2018", startedAt: Date.now() - 31 * 36e5, ledsOn: true }]));

  const link = (peer, tx, rx) => ({ peer, peerName: names[peer], tx, rx });
  const dev = (mac, local, links) => ({ mac, name: names[mac], local, role: local ? "CCo" : "", firmware: "tpver_demo_1.0", nid: "00112233445566", control: true, factoryKey: factory, tei: local ? 1 : mac === B ? 2 : 3, nic: "Ethernet", stale: false, missed: 0, linksStale: false, lastSeen: Date.now(), links });
  function devices(k) {
    if (params.has("empty")) return [];
    const ab = wob(223, k, 0), ba = wob(145, k, 1), ac = wob(48, k, 2), ca = wob(61, k, 3);
    if (params.has("alone")) return [dev(A, true, [])];
    if (params.has("down")) return [dev(A, true, [link(B, ab, ba), link(C, 0, 0)]), dev(B, false, [link(A, ba, ab)])];
    if (params.has("two")) return [dev(A, true, [link(B, ab, ba)]), dev(B, false, [link(A, ba, ab)])];
    return [dev(A, true, [link(B, ab, ba), link(C, ac, ca)]), dev(B, false, [link(A, ba, ab)]), dev(C, false, [link(A, ca, ac)])];
  }

  const st = {
    app: { version: "1.3.0", demo: true, mini: false }, scanning: false, lastScan: Date.now(), nextScanAt: null, sniffing: false, nics: ["Ethernet"], nicSpeeds: { Ethernet: 100 }, skipped: ["Wi-Fi: not wired Ethernet"],
    warnings: params.has("empty") ? ["no_reply"] : params.has("warn") ? ["tpplc_running"] : [], devices: devices(0), history: {}, control: { busy: null, pairing: null, details },
    events: [{ ts: ago(14), kind: "DeviceAppeared", mac: C, peer: "", mbps: 0 }, { ts: ago(1.5), kind: "LinkLow", mac: A, peer: C, mbps: 46 }],
    spots: [
      { id: id(), name: T("By the bed, extension lead", "Uz krevet, produžni"), mac: C, peer: A, ts: ago(52), tx: 38, rx: 41, lowest: 22, samples: 8, lost: 1 },
      { id: id(), name: T("Behind the wardrobe", "Iza ormara"), mac: C, peer: A, ts: ago(47), tx: 64, rx: 81, lowest: 57, samples: 8, lost: 0 },
      { id: id(), name: T("Next to the door", "Kraj vrata"), mac: C, peer: A, ts: ago(41), tx: 118, rx: 132, lowest: 104, samples: 8, lost: 0 },
      { id: id(), name: T("Under the window", "Ispod prozora"), mac: C, peer: A, ts: ago(36), tx: 47, rx: 60, lowest: 41, samples: 8, lost: 0 },
    ],
    notes: [{ id: id(), ts: ago(9), text: T("Washing machine on", "Upaljena perilica") }],
    plan: {
      rooms: [[T("Living room", "Dnevni boravak"), .05, .10, .40, .50], [T("Kitchen", "Kuhinja"), .45, .10, .24, .50], [T("Bedroom", "Spavaća soba"), .69, .10, .26, .80], [T("Study", "Radna soba"), .05, .60, .64, .30]]
        .map(([name, x, y, w, h]) => ({ id: id(), name, x, y, w, h })),
      places: { [A]: [.14, .74], [B]: [.38, .24], [C]: [.87, .70] },
    },
    settings: { ...defaults },
  };
  try { Object.assign(st.settings, JSON.parse(localStorage.getItem("plt-demo") || "{}")); } catch { /* private mode */ }
  if (params.has("lang")) st.settings.language = params.get("lang");

  function record(k, time) {
    for (const l of (devices(k)[0] || { links: [] }).links) (st.history[A + "|" + l.peer] ||= []).push([time, l.tx, l.rx]);
  }
  // A day of thinned slices, then recent single scans, the same shape HistoryThinner produces.
  for (let i = 280; i >= 1; i--) for (const l of (devices(-i * 7)[0] || { links: [] }).links) {
    if (i > 100 && i < 135) continue;   // the computer was asleep
    const night = i > 60 && i < 100 ? 1.12 : 1, a = Math.round(l.tx * night), b = Math.round(l.rx * night);
    (st.history[A + "|" + l.peer] ||= []).push([ago(16 + i * 5), a, b, Math.round(a * .86), Math.round(b * .84), Math.round(a * 1.08), Math.round(b * 1.1), 30, 0]);
  }
  for (let i = 90; i >= 1; i--) record(-i, Date.now() - i * 10000);

  const emit = () => setTimeout(() => deliver({ type: "state", state: JSON.parse(JSON.stringify(st)) }), 0);
  const log = line => deliver({ type: "log", line: new Date().toLocaleTimeString() + "  " + line });
  function schedule() {
    clearTimeout(timer);
    const s = st.settings;
    st.nextScanAt = s.autoRefresh ? Date.now() + s.intervalSec * 1000 : null;
    if (s.autoRefresh) timer = setTimeout(scan, s.intervalSec * 1000);
  }
  function scan() {
    if (st.scanning) return;
    st.scanning = true; emit(); log("scan started");
    setTimeout(() => {
      tick++; st.devices = devices(tick); record(tick, Date.now());
      st.scanning = false; st.lastScan = Date.now(); schedule(); emit(); log(`found ${st.devices.length} device(s)`);
    }, 650);
  }
  const keep = () => { try { localStorage.setItem("plt-demo", JSON.stringify(st.settings)); } catch { /* private mode */ } };

  /** Something that keeps the adapters busy for a while, like the real thing. */
  function work(what, ms, done) {
    if (st.control.busy) return;
    clearTimeout(timer); st.control.busy = what;
    setTimeout(() => { st.control.busy = null; done(); scan(); }, ms);
  }
  const reboot = macs => macs.forEach(m => { details[m].startedAt = Date.now(); });

  const commands = {
    adapterInfo() { },
    restart(p) { work("restart", 2500, () => { reboot(p.macs); deliver({ type: "toast", kind: "good", title: T("Restarted: ", "Restartano: ") + p.macs.map(m => names[m]).join(", ") }); }); },
    leds(p) { work("leds", 2500, () => { reboot(p.macs); p.macs.forEach(m => { details[m].ledsOn = p.on; }); }); },
    setPassword() { work("password", 2500, () => { factory = false; deliver({ type: "password", ok: true }); }); },
    pairStart() { st.control.pairing = { step: "swap", mac: "" }; setTimeout(() => { if (st.control.pairing) { st.control.pairing = { step: "found", mac: "AA:BB:CC:00:00:04" }; emit(); } }, 3000); },
    pairWrite() { work("pair", 900, () => { st.control.pairing.step = "back"; setTimeout(() => { if (st.control.pairing) { st.control.pairing.step = "done"; emit(); } }, 3000); }); },
    pairCancel() { st.control.pairing = null; },
    ready() { schedule(); emit(); },
    scan,
    settings(p) { Object.assign(st.settings, p.settings); keep(); schedule(); },
    resetSettings() { st.settings = { ...defaults }; keep(); schedule(); },
    rename(p) { names[p.mac] = p.name; st.devices.forEach(d => { if (d.mac === p.mac) d.name = p.name; d.links.forEach(l => { if (l.peer === p.mac) l.peerName = p.name; }); }); },
    clearHistory() { st.history = {}; },
    mini(p) { st.app.mini = p.on; },
    addSpot(p) { st.spots = st.spots.filter(s => s.mac !== p.mac || s.name.toLowerCase() !== p.name.toLowerCase()).concat({ ...p, id: id(), ts: Date.now() }); },
    removeSpot(p) { st.spots = st.spots.filter(s => s.id !== p.id); },
    addNote(p) { st.notes.push({ id: id(), ts: Date.now(), text: p.text }); },
    removeNote(p) { st.notes = st.notes.filter(n => n.id !== p.id); },
    place(p) { st.plan.places[p.mac] = [p.x, p.y]; },
    putRoom(p) { const r = st.plan.rooms.find(r => r.id === p.id); if (r) Object.assign(r, p); else st.plan.rooms.push({ ...p, id: id() }); },
    removeRoom(p) { st.plan.rooms = st.plan.rooms.filter(r => r.id !== p.id); },
    clearPlan() { st.plan = { rooms: [], places: {} }; },
    copy(p) { try { navigator.clipboard.writeText(p.text).catch(() => { }); } catch { /* not allowed here */ } },
    checkUpdates() { deliver({ type: "update", newer: false }); },
    checkRouter() { setTimeout(() => deliver({ type: "router", report: { router: "192.168.1.1", via: "Ethernet", wired: true, sent: 20, lost: 0, avgMs: 3.8, worstMs: 11, jitterMs: 1.7 } }), 1200); },
    export(p) { deliver({ type: "saved", path: "powerline." + p.format }); },
    saveText(p) { deliver({ type: "saved", path: p.filename }); },
    testNotification() { deliver({ type: "toast", kind: "info", title: "Test" }); },
    sniff(p) { st.sniffing = p.on; deliver({ type: "sniff", on: p.on }); },
    open(p) { window.open(p.url, "_blank"); },
  };
  return (cmd, p) => { if (commands[cmd]) { commands[cmd](p); if (cmd !== "scan" && cmd !== "ready") emit(); } };
};
