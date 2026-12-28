/* Powerline Tool interface. Talks to the C# host through window.chrome.webview; in an ordinary browser demo.js plays the host. */
(() => {
  "use strict";

  const host = window.chrome && window.chrome.webview;
  const params = new URLSearchParams(location.search);
  const $ = (s, e = document) => e.querySelector(s);
  const $$ = (s, e = document) => [...e.querySelectorAll(s)];
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const REPO = "https://github.com/TheFullyNormalWorkindCoder/powerline-tool";
  const PAGES = ["devices", "finder", "map", "history", "control", "settings"];

  // ---------------------------------------------------------------- state
  let S = null;                       // latest state from the host
  let page = params.get("page") || "devices";
  const open = new Set();             // adapters whose details are unfolded
  let renaming = null, sort = "default";
  let histKey = null, histRange = "30m";
  let router = null, routerBusy = false;
  let activityOpen = false, asking = null;   // asking: the button waiting for its second click
  const logLines = [];
  let lastEvent = null, waiting = false, pointerDown = false;
  const widths = new Map();           // bar key -> last width, so bars grow from where they were

  const send = (() => {
    const demo = host ? null : window.Demo(params, m => receive(m));
    return (cmd, data = {}) => host ? host.postMessage({ cmd, ...data }) : demo(cmd, data);
  })();

  // ---------------------------------------------------------------- words and numbers
  function lang() {
    const l = (S && S.settings.language) || params.get("lang") || "auto";
    return l === "en" || l === "hr" ? l : (navigator.language || "en").toLowerCase().startsWith("hr") ? "hr" : "en";
  }
  function t(key, ...a) {
    const s = I18N[lang()][key] ?? I18N.en[key] ?? key;
    return s.replace(/\{(\d)\}/g, (m, i) => a[i] ?? m);
  }
  const mbs = () => S.settings.unit === "mbs";
  const unit = () => mbs() ? "MB/s" : "Mbps";
  /** A rate in the chosen unit. Rates are always kept in Mbps. */
  const num = v => mbs() ? (v / 8).toLocaleString(lang(), { maximumFractionDigits: v < 80 ? 1 : 0 }) : String(Math.round(v));
  /** An axis up to max Mbps whose steps are round numbers in the chosen unit. */
  const axisTo = max => { const k = mbs() ? 8 : 1, { step, top } = Charts.scale(max / k); return { step: step * k, top: top * k }; };
  const speed = v => num(v) + " " + unit();
  const quality = v => v >= 200 ? "excellent" : v >= 100 ? "good" : v >= 50 ? "fair" : "poor";
  const macText = m => S.settings.hideMacs ? m.slice(0, 8) + ":··:··:··" : m;
  const defaultName = mac => "Device_" + mac.split(":").slice(-2).join("").toLowerCase();
  function nameOf(mac) {
    const d = S.devices.find(x => x.mac === mac);
    if (d) return d.name;
    for (const x of S.devices) for (const l of x.links) if (l.peer === mac && l.peerName) return l.peerName;
    return defaultName(mac);
  }
  function ago(ts) {
    if (!ts) return t("dev.never");
    const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
    return s < 3 ? t("time.now") : s < 60 ? t("time.s", s) : s < 3600 ? t("time.m", Math.floor(s / 60)) : s < 172800 ? t("time.h", Math.floor(s / 3600)) : t("time.d", Math.floor(s / 86400));
  }
  const agoTag = ts => `<span data-ago="${ts || 0}"></span>`;

  // ---------------------------------------------------------------- icons
  const ICONS = {
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.3-4.3"/>', pause: '<path d="M8.5 5v14M15.5 5v14"/>', play: '<path d="M7 4.5l12 7.5-12 7.5z"/>',
    alert: '<path d="M12 3.5l9.5 17h-19z"/><path d="M12 10v5M12 17.8v.01"/>', check: '<path d="M5 12.5l4.5 4.5L19 7"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>',
    mini: '<path d="M3 5h18v14H3z"/><path d="M12 12h9v7h-9z" fill="currentColor"/>',
  };
  const icon = n => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`;
  const act = (name, data = {}) => `data-act="${name}"` + Object.entries(data).map(([k, v]) => ` data-${k}="${esc(v)}"`).join("");
  const button = (name, label, data, cls = "") => `<button type="button" class="btn ${cls}" ${act(name, data)}>${esc(label)}</button>`;
  /** A button that destroys something asks once more, in place. */
  const careful = (name, label, question, data = {}) => { const ask = asking === name + (data.mac || ""); return `<button type="button" class="btn ${ask ? "ask" : ""}" ${act(name, { careful: 1, ...data })} ${S.control.busy ? "disabled" : ""}>${esc(ask ? question : label)}</button>`; };

  // ---------------------------------------------------------------- the network
  const isDown = l => l.tx === 0 && l.rx === 0;   // an adapter reports 0/0 for a partner it lists but cannot reach
  const pairKey = (a, b) => a < b ? a + "|" + b : b + "|" + a;

  /** Every link once, seen from this computer's side: a is the nearer end, tx goes from a to b. */
  function links() {
    const map = new Map();
    for (const d of S.devices) for (const l of d.links) {
      const key = pairKey(d.mac, l.peer), have = map.get(key);
      const rec = { key, a: d.mac, b: l.peer, tx: l.tx, rx: l.rx, min: Math.min(l.tx, l.rx), down: isDown(l), old: d.stale || d.linksStale };
      if (!have) map.set(key, rec);
      else if (have.down && !rec.down) map.set(key, { ...rec, a: have.a, b: have.b, tx: l.rx, rx: l.tx });
    }
    return [...map.values()];
  }
  const local = () => S.devices.find(d => d.local) || S.devices[0];
  const device = mac => S.devices.find(d => d.mac === mac);
  /** What to call a link in a sentence: the far adapter if this computer is one end, otherwise both. */
  const linkName = l => l.a === (local() || {}).mac ? nameOf(l.b) : nameOf(l.a) + " – " + nameOf(l.b);

  function verdict() {
    const all = links();
    if (!all.length) return { kind: "alone" };
    const down = all.find(l => l.down), up = all.filter(l => !l.down);
    if (down) return { kind: "down", link: down };
    const worst = up.reduce((m, l) => l.min < m.min ? l : m);
    return { kind: worst.min >= 100 ? "good" : worst.min >= 50 ? "fair" : "poor", link: worst };
  }

  /** History of a link as seen from a: thinned slices and single scans in one shape. */
  function series(a, b) {
    const swap = a > b;
    return (S.history[pairKey(a, b)] || []).map(r => {
      const [t, x, y, xl = x, yl = y, xh = x, yh = y, n = 1, down = (x === 0 && y === 0) ? 1 : 0] = r;
      return swap ? { t, tx: y, rx: x, txMin: yl, rxMin: xl, txMax: yh, rxMax: xh, n, down } : { t, tx: x, rx: y, txMin: xl, rxMin: yl, txMax: xh, rxMax: yh, n, down };
    });
  }

  // ---------------------------------------------------------------- page: adapters
  function pageDevices() {
    if (!S.devices.length) return S.lastScan || S.warnings.includes("npcap_missing") ? pageEmpty() : `<h1>${t("empty.first")}</h1><p class="lede">${t("empty.first.s")}</p>`;
    const v = verdict(), who = v.link ? esc(linkName(v.link)) : "";
    const sub = v.kind === "good" || v.kind === "fair" || v.kind === "poor" ? [who, speed(v.link.min)] : [];
    const all = links();
    const sorter = all.length > 2 ? `<label>${t("sort.label")}<select data-pick="sort">${["default", "name", "speed"].map(o => `<option value="${o}" ${o === sort ? "selected" : ""}>${t("sort." + o)}</option>`).join("")}</select></label>` : "<span></span>";
    const cable = Math.min(...Object.values(S.nicSpeeds || {}));
    return `<h1>${t(`v.${v.kind}.t`, who)}</h1><p class="lede">${t(`v.${v.kind}.s`, ...sub)}</p>
      <div style="margin-top:1.5rem">${boards(all)}</div>
      <div class="under">${sorter}<div class="row">${button("copy-summary", t("tools.copy"), {}, "quiet")}${button("export", t("tools.csv"), { format: "csv" }, "quiet")}${button("export", t("tools.json"), { format: "json" }, "quiet")}</div></div>
      <div class="facts"><div class="said"><p>${t("fact.half")}</p>${cable <= 100 && all.some(l => l.min > cable) ? `<p>${t("fact.cable", cable)}</p>` : ""}${factoryKey() ? `<p>${t("fact.factory")} <button type="button" class="link" ${act("page", { page: "control" })}>${t("fact.factoryBtn")}</button></p>` : ""}</div>${routerBox()}</div>`;
  }

  /** One wiring board per adapter that links start from; normally just the one at this computer. */
  function boards(all) {
    const top = axisTo(Math.max(...all.map(l => Math.max(l.tx, l.rx)), 100) * 1.12);
    const root = local(), groups = new Map([[root.mac, []]]);
    for (const l of all) { if (!groups.has(l.a)) groups.set(l.a, []); groups.get(l.a).push(l); }
    const linked = new Set(all.flatMap(l => [l.a, l.b]));
    for (const d of S.devices) if (d !== root && !linked.has(d.mac)) groups.get(root.mac).push({ key: d.mac, a: root.mac, b: d.mac, silent: true, down: true });
    return [...groups].map(([mac, list], i) => {
      if (sort === "name") list.sort((x, y) => nameOf(x.b).localeCompare(nameOf(y.b), lang()));
      if (sort === "speed") list.sort((x, y) => (x.down ? -1 : x.min) - (y.down ? -1 : y.min));
      return (i === 1 ? `<h2 class="section" style="margin-bottom:.75rem">${t("board.others")}</h2>` : "") + board(mac, list, top, i === 0);
    }).join("");
  }

  function board(mac, list, axis, here) {
    const d = device(mac), one = list.length === 1 && here;
    const at = v => v / axis.top * 100, warn = S.settings.warnBelowMbps;
    const ticks = [];
    for (let v = 0; v <= axis.top; v += axis.step) ticks.push(v);
    const source = `<div class="src"><button type="button" class="plain" ${act("toggle", { mac })} aria-expanded="${open.has(mac)}" aria-label="${esc(t("dev.details", nameOf(mac)))}">
        ${Charts.socket(d && d.stale ? "off" : here ? "here" : "ok", 46)}<span class="who"><span class="name">${esc(nameOf(mac))}</span><small>${d && d.stale ? t("q.stale") : t(here ? "board.here" : "board.source")}</small></span></button>
      ${list.length ? `<div class="legend"><span><i style="--c:var(--tx)"></i>${t("board.send")}</span><span><i style="--c:var(--rx)"></i>${t("board.recv")}</span>${warn < axis.top ? `<span><i class="dash" style="--c:var(--bad)"></i>${t("board.warn", speed(warn))}</span>` : ""}</div>` : ""}</div>
      ${open.has(mac) ? details(mac, null, "src-details") : ""}`;
    if (!list.length) return `<section class="board">${source}</section>`;
    return `<section class="board ${one ? "one" : ""}">${source}
      <div class="runs"><div class="ticks">${ticks.slice(1).map(v => `<u style="left:${at(v)}%"></u>`).join("")}${warn < axis.top ? `<u class="warn" style="left:${at(warn)}%"></u>` : ""}</div>
        ${list.map((l, i) => run(l, axis, i === list.length - 1)).join("")}</div>
      <div class="axis">${ticks.filter(v => Math.abs(at(v) - at(warn)) > 7 || warn >= axis.top).map(v => `<span style="left:${at(v)}%">${num(v)}</span>`).join("")}${warn < axis.top ? `<span style="left:${at(warn)}%;color:var(--bad)">${num(warn)}</span>` : ""}<span class="unit">${unit()}</span></div>
    </section>`;
  }

  function run(l, axis, last) {
    const d = device(l.b), off = l.down, q = off ? "down" : quality(l.min);
    const wire = (dir, v) => `<div class="wire ${dir}"><div class="scale">${off ? "" : `<div class="in"><i data-w="${(v / axis.top * 100).toFixed(2)}" data-key="${esc(l.key + dir)}"></i><b>${num(v)}</b></div>`}</div></div>`;
    const recent = off ? [] : series(l.a, l.b).slice(-30).map(p => Math.min(p.tx, p.rx));
    const status = l.old || (d && d.stale) ? `<span class="soft">${t("q.stale")}</span>` : `<span class="mark ${q}">${t(l.silent ? "board.nolinks" : "q." + q)}</span>`;
    return `<div class="run ${off ? "off" : ""} ${l.old ? "old" : ""} ${last ? "last" : ""}"><div class="wires">${wire("tx", l.tx)}${wire("rx", l.rx)}${off && !l.silent ? `<span class="gone">${t("board.nolink")}</span>` : ""}
        <div class="end"><button type="button" class="plain" ${act("toggle", { mac: l.b })} aria-expanded="${open.has(l.b)}" aria-label="${esc(t("dev.details", nameOf(l.b)))}">${Charts.socket(off && !l.silent ? "off" : "ok", 46)}
          <span class="who"><span class="name">${esc(nameOf(l.b))}</span><small>${status}</small></span>${Charts.spark(recent, 52, 24)}</button></div></div>
      ${open.has(l.b) ? details(l.b, l) : ""}</div>`;
  }

  function details(mac, l, cls = "") {
    const d = device(mac);
    const item = (k, v) => v === "" || v == null ? "" : `<div><dt>${t(k)}</dt><dd>${v}</dd></div>`;
    const facts = item("dev.mac", esc(macText(mac))) + (d ? item("dev.firmware", esc(d.firmware)) + item("dev.nid", S.settings.hideMacs ? "" : esc(d.nid)) + item("dev.tei", d.tei || "") + item("dev.role", esc(d.role)) + item("dev.via", esc(d.nic)) + item("dev.seen", agoTag(d.lastSeen)) : "");
    const rename = renaming === mac
      ? `<form class="inline" data-form="rename" data-mac="${esc(mac)}"><input class="field" name="name" maxlength="40" value="${esc(nameOf(mac))}" aria-label="${t("dev.name")}" autocomplete="off"><button class="btn main">${t("btn.save")}</button>${button("rename-cancel", t("btn.cancel"))}</form>`
      : `<div class="row">${button("rename", t("dev.rename"), { mac })}${button("copy", t("dev.copyMac"), { text: mac })}${l && (S.history[l.key] || []).length ? button("history-for", t("dev.history"), { key: l.key }) : ""}${l && l.a === local().mac ? button("find-for", t("dev.find"), { mac }) : ""}${d && d.control ? button("page", t("dev.control"), { page: "control" }) : ""}</div>`;
    return `<div class="details ${cls}"><dl>${facts}</dl>${d && d.linksStale ? `<p class="soft">${t("dev.old")}</p>` : ""}${rename}</div>`;
  }

  function routerBox() {
    const ms = v => v < 1 ? t("router.sub1") : v.toLocaleString(lang(), { maximumFractionDigits: 1 }) + " ms";
    let text = `<p>${t("router.d")}</p>`;
    if (router) {
      const r = router.report, who = r && esc(r.router);
      const msg = !r ? t("router.none") : r.lost === r.sent ? t("router.dead", who, r.sent) : t(r.lost ? "router.lossy" : "router.ok", who, ms(r.avgMs), ms(r.worstMs), r.sent, r.lost);
      text = `<p class="result">${msg}</p>${r && r.via && !r.wired ? `<p class="result">${t("router.wifi", esc(r.via))}</p>` : ""}`;
    }
    return `<div class="router"><h2>${t("router.t")}</h2>${text}<button type="button" class="btn" ${act("router")} ${routerBusy ? "disabled" : ""}>${t(routerBusy ? "router.busy" : "router.run")}</button></div>`;
  }

  function pageEmpty() {
    return `<h1>${t("empty.t")}</h1><p class="lede">${t("empty.s")}</p><ol class="steps">${[1, 2, 3, 4].map(n => `<li><span>${t("empty.c" + n)}</span></li>`).join("")}</ol>
      <div class="row">${button("scan", t("btn.scan"), {}, "main")}${S.warnings.includes("npcap_missing") ? button("open", t("empty.npcap"), { url: "https://npcap.com" }) : ""}</div>`;
  }

  // ---------------------------------------------------------------- page: find a socket
  const NEED = 8;
  const F = { mac: null, place: "", run: null, wait: null, seen: 0 };
  const median = a => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); };
  const candidates = () => { const me = local(); return me ? [...new Set([...links().filter(l => l.a === me.mac).map(l => l.b), ...S.devices.filter(d => d !== me).map(d => d.mac), ...(F.mac ? [F.mac] : [])])] : F.mac ? [F.mac] : []; };
  /** The link to the adapter being moved, or null when the latest scan has no fresh reading of it. */
  const reading = () => { const me = local(); return (me && !me.stale && links().find(l => l.a === me.mac && l.b === F.mac && !l.down && !l.old)) || null; };

  function pageFinder() {
    const can = candidates();
    const head = `<h1>${t("find.t")}</h1><p class="lede">${t("find.s")}</p>`;
    if (!can.length) return head + `<p style="margin-top:1.5rem">${t("find.none")}</p>`;
    if (!can.includes(F.mac)) { const w = verdict().link; F.mac = w && can.includes(w.b) ? w.b : can[0]; }
    const now = reading(), r = F.run;
    const live = now ? `${Charts.socket("ok", 72)}<div><div class="big">${num(now.min)}<small>${unit()}</small></div><div><span class="mark ${quality(now.min)}">${t("q." + quality(now.min))}</span>, ${t("find.weaker")}</div></div>`
      : `${Charts.socket("off", 72)}<p>${t("find.waiting")}</p>`;
    const which = can.length > 1 ? `<div><label for="fMac">${t("find.which")}</label><select id="fMac" data-pick="finder" ${r ? "disabled" : ""}>${can.map(m => `<option value="${esc(m)}" ${m === F.mac ? "selected" : ""}>${esc(nameOf(m))}</option>`).join("")}</select></div>` : "";
    const form = r
      ? `<div><p>${esc(r.place)}</p><p class="soft" style="margin:.2rem 0 .5rem">${t("find.busy", r.tx.length + r.lost, NEED)}</p><div class="progress"><i style="width:${(r.tx.length + r.lost) / NEED * 100}%"></i></div></div>${button("find-cancel", t("btn.cancel"))}`
      : `<form data-form="measure"><label for="fPlace">${t("find.place")}</label><input id="fPlace" name="place" class="field" maxlength="60" required placeholder="${t("find.ph")}" value="${esc(F.place)}" autocomplete="off"><button class="btn main" style="margin-top:.75rem">${t("find.measure")}</button></form>`;
    const mine = S.spots.filter(s => s.mac === F.mac).sort((a, b) => Math.min(b.tx, b.rx) - Math.min(a.tx, a.rx));
    const max = Math.max(1, ...mine.map(s => Math.max(s.tx, s.rx)));
    const bar = (c, v) => `<div><i style="--c:var(--${c});width:${v / max * 80}%"></i>${num(v)}</div>`;
    const list = mine.length ? `<ol class="ranks">${mine.map((s, i) => {
      const dead = !s.tx && !s.rx, extra = [s.lost ? t("find.lost", s.lost, s.samples) : "", dead ? "" : t("find.low", speed(s.lowest))].filter(Boolean).join(", ");
      return `<li><div><div class="name">${esc(s.name)}</div><small class="soft">${i === 0 && mine.length > 1 && !dead ? `<span class="best">${t("find.best")}</span>, ` : ""}${agoTag(s.ts)}<br>${extra}</small></div>
        ${dead ? `<span class="soft">${t("find.nolink")}</span>` : `<div class="pair">${bar("tx", s.tx)}${bar("rx", s.rx)}</div>`}
        <button type="button" class="btn quiet only" ${act("spot-delete", { id: s.id })} aria-label="${esc(t("btn.delete") + ": " + s.name)}" title="${t("btn.delete")}">${icon("x")}</button></li>`;
    }).join("")}</ol>` : `<p class="soft" style="margin-top:.5rem">${t("find.empty")}</p>`;
    return `${head}<div class="probe" style="margin-top:1.5rem"><div class="stack">${which}${form}</div><div class="live">${live}</div></div>
      <div class="section"><div class="head" style="margin:0"><h2>${t("find.results")}</h2>${mine.length ? `<div class="legend"><span><i style="--c:var(--tx)"></i>${t("board.send")}</span><span><i style="--c:var(--rx)"></i>${t("board.recv")}</span><span>${unit()}</span></div>` : ""}</div>${list}</div>`;
  }

  /** Called with every finished scan: feeds a running measurement and keeps scans coming while this page is open. */
  function finderScan() {
    const fresh = S.lastScan && S.lastScan !== F.seen;
    if (fresh) {
      F.seen = S.lastScan;
      const r = F.run;
      if (r) {
        const now = reading();
        if (now) { r.tx.push(now.tx); r.rx.push(now.rx); } else r.lost++;
        if (r.tx.length + r.lost >= NEED) {
          const any = r.tx.length > 0, tx = any ? median(r.tx) : 0, rx = any ? median(r.rx) : 0;
          send("addSpot", { name: r.place, mac: F.mac, peer: local() ? local().mac : "", tx, rx, lowest: any ? Math.min(...r.tx, ...r.rx) : 0, samples: NEED, lost: r.lost });
          toast(any ? "good" : "bad", t("find.saved", r.place, any ? speed(Math.min(tx, rx)) : t("find.nolink")));
          F.run = null; F.place = "";
        }
      }
    }
    const wanted = F.run || (page === "finder" && !document.hidden);
    if (wanted && !S.scanning && !F.wait) F.wait = setTimeout(() => { F.wait = null; send("scan"); }, F.run ? 700 : 2000);
  }

  // ---------------------------------------------------------------- page: floor plan
  const plan = { sel: null, drag: null, grew: false };
  function pageMap() {
    const room = S.plan.rooms.find(r => r.id === plan.sel);
    const tools = room ? `<form class="row" data-form="room"><input class="field" name="name" maxlength="40" value="${esc(room.name)}" aria-label="${t("plan.roomName")}" autocomplete="off"><button class="btn">${t("btn.save")}</button>${button("room-delete", t("btn.delete"))}</form>`
      : `<div class="row">${button("room-add", t("plan.addRoom"))}${S.plan.rooms.length || Object.keys(S.plan.places).length ? careful("plan-clear", t("plan.reset"), t("plan.resetQ")) : ""}</div>`;
    return `<div class="head"><div><h1>${t("plan.t")}</h1><p class="lede">${t(S.devices.length ? "plan.s" : "plan.empty")}</p></div>${tools}</div><div class="plan" id="plan" data-v="${S.lastScan}"></div>`;
  }

  function planNodes() {
    const all = links(), macs = [...new Set([...S.devices.map(d => d.mac), ...all.flatMap(l => [l.a, l.b])])], me = (local() || {}).mac, rest = macs.filter(m => m !== me).sort();
    const places = {};
    macs.forEach(m => { const i = rest.indexOf(m); places[m] = S.plan.places[m] || (m === me ? [.16, .5] : [.8, (i + 1) / (rest.length + 1)]); });
    return { all, macs, me, places };
  }

  function drawPlan() {
    const el = $("#plan"); if (!el) return;
    const W = el.clientWidth, H = el.clientHeight, { all, macs, me, places } = planNodes();
    const at = m => [places[m][0] * W, places[m][1] * H];
    const rooms = S.plan.rooms.map(r => {
      const x = r.x * W, y = r.y * H, w = r.w * W, h = r.h * H, sel = r.id === plan.sel;
      return `<g class="room ${sel ? "sel" : ""}" data-room="${esc(r.id)}"><rect class="body" x="${x}" y="${y}" width="${w}" height="${h}"/>${sel ? `<rect class="grip" x="${x + w - 7}" y="${y + h - 7}" width="14" height="14"/>` : ""}</g>`;
    }).join("");
    const roomNames = S.plan.rooms.map(r => `<text class="roomname" x="${r.x * W + 12}" y="${r.y * H + 23}">${esc(r.name)}</text>`).join("");
    let cables = "", tags = "";
    for (const l of all) {
      // Links leaving the same adapter get a lane each, so they do not lie on top of one another.
      const siblings = all.filter(o => o.a === l.a), lane = (siblings.indexOf(l) - (siblings.length - 1) / 2) * Math.min(20, 40 / siblings.length);
      let [x1, y1] = at(l.a); const [x2, y2] = at(l.b), flat = Math.abs(x2 - x1) >= Math.abs(y2 - y1);
      if (flat) y1 += lane; else x1 += lane;
      const dx = x2 - x1, dy = y2 - y1, sx = Math.sign(dx) || 1, sy = Math.sign(dy) || 1;
      // Two conductors side by side, running along the walls: one straight stretch, one bend, one straight stretch.
      const cable = o => {
        const k = -sx * sy * o, r = Math.min(14, Math.abs(dx) / 2, Math.abs(dy) / 2);
        return flat ? `M${x1},${y1 + o}H${x2 + k - sx * r}Q${x2 + k},${y1 + o} ${x2 + k},${y1 + o + sy * r}V${y2}` : `M${x1 + o},${y1}V${y2 + k - sy * r}Q${x1 + o},${y2 + k} ${x1 + o + sx * r},${y2 + k}H${x2}`;
      };
      const width = v => Math.min(9, 2 + v / 45), wa = width(l.tx), wb = width(l.rx), gap = (wa + wb) / 4 + 1.5;
      cables += l.down ? `<path d="${cable(0)}" fill="none" stroke="var(--edge)" stroke-width="2.5" stroke-dasharray="6 6"/>`
        : `<g opacity="${l.old ? .45 : 1}"><path d="${cable(-gap)}" fill="none" stroke="var(--tx)" stroke-width="${wa}"/><path d="${cable(gap)}" fill="none" stroke="var(--rx)" stroke-width="${wb}"/></g>`;
      const text = l.down ? t("board.nolink") : `${num(l.tx)} / ${num(l.rx)}`, w = text.length * 7.6 + 18;
      const [mx, my] = flat ? [x1 + dx * .5, y1] : [x1, y1 + dy * .5];
      tags += `<g class="tag" transform="translate(${mx},${my})"><title>${esc(nameOf(l.a))} – ${esc(nameOf(l.b))}</title><rect x="${-w / 2}" y="-12" width="${w}" height="24" rx="3"/><text y="5" text-anchor="middle">${text}</text></g>`;
    }
    const nodes = macs.map(m => {
      const [x, y] = at(m), d = device(m);
      return `<g class="node" data-mac="${esc(m)}" tabindex="0" role="button" aria-label="${esc(t("plan.node", nameOf(m)))}" transform="translate(${x},${y})"><rect class="ring" x="-29" y="-29" width="58" height="58" rx="10"/><g transform="translate(-24,-24) scale(.75)">${Charts.socket(!d || d.stale ? "off" : m === me ? "here" : "ok", 0, true)}</g><text y="44" text-anchor="middle">${esc(nameOf(m))}</text></g>`;
    }).join("");
    const focus = document.activeElement && document.activeElement.closest && document.activeElement.closest(".node");
    const mac = focus && focus.dataset.mac;
    el.innerHTML = `<svg>${rooms}${cables}${roomNames}${tags}${nodes}</svg>`;
    if (mac) { const n = $$(".node", el).find(n => n.dataset.mac === mac); if (n) n.focus({ preventScroll: true }); }
  }

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  document.addEventListener("pointerdown", ev => {
    pointerDown = true;
    const el = ev.target.closest("#plan"); if (!el || ev.button !== 0) return;
    const node = ev.target.closest(".node"), room = ev.target.closest(".room"), box = el.getBoundingClientRect();
    const p = { x: ev.clientX / box.width, y: ev.clientY / box.height };
    if (node) {
      const m = node.dataset.mac;
      plan.drag = { mac: m, p, from: planNodes().places[m], box };
    } else if (room) {
      const r = S.plan.rooms.find(r => r.id === room.dataset.room);
      const changed = plan.sel !== r.id; plan.sel = r.id;
      plan.drag = { room: r, size: ev.target.classList.contains("grip"), p, from: { ...r }, box };
      if (changed) { render(true); }
    } else if (plan.sel) { plan.sel = null; render(true); }
    if (plan.drag) ev.preventDefault();
  });
  document.addEventListener("pointermove", ev => {
    const g = plan.drag; if (!g) return;
    const dx = ev.clientX / g.box.width - g.p.x, dy = ev.clientY / g.box.height - g.p.y;
    if (g.mac) S.plan.places[g.mac] = [clamp(g.from[0] + dx, .04, .96), clamp(g.from[1] + dy, .07, .9)];
    else if (g.size) { g.room.w = clamp(g.from.w + dx, .08, 1 - g.from.x); g.room.h = clamp(g.from.h + dy, .1, 1 - g.from.y); }
    else { g.room.x = clamp(g.from.x + dx, 0, 1 - g.from.w); g.room.y = clamp(g.from.y + dy, 0, 1 - g.from.h); }
    g.moved = true; drawPlan();
  });
  function endPointer() {
    pointerDown = false;
    const g = plan.drag; plan.drag = null;
    if (g && g.moved) {
      if (g.mac) { const [x, y] = S.plan.places[g.mac]; send("place", { mac: g.mac, x, y }); }
      else { const { id, name, x, y, w, h } = g.room; send("putRoom", { id, name, x, y, w, h }); }
    }
    if (waiting) setTimeout(() => render(), 0);
  }
  document.addEventListener("pointerup", endPointer);
  document.addEventListener("pointercancel", endPointer);

  // ---------------------------------------------------------------- page: history
  const RANGES = [["5m", 300e3], ["30m", 1800e3], ["2h", 7200e3], ["24h", 86400e3]];

  function historyView() {
    const keys = Object.keys(S.history).filter(k => S.history[k].length).sort();
    if (!keys.length) return null;
    if (!keys.includes(histKey)) { const w = verdict(); histKey = w.link && keys.includes(w.link.key) ? w.link.key : keys[0]; }
    const orient = k => { const [x, y] = k.split("|"), me = (local() || {}).mac; return y === me ? [y, x] : [x, y]; };
    const [a, b] = orient(histKey), all = series(a, b), to = all[all.length - 1].t, from = to - RANGES.find(r => r[0] === histRange)[1];
    const points = all.filter(p => p.t >= from);
    const notes = S.notes.filter(n => n.ts >= from && n.ts <= Date.now()).sort((x, y) => x.ts - y.ts).map((n, i) => ({ ...n, n: i + 1 }));
    // When there is less data than the range asks for, start at the first reading instead of leaving the left side empty.
    const start = points.length ? Math.max(from, points[0].t) : from;
    return { keys, orient, a, b, points, notes, from: start, to: Math.max(to, ...notes.map(n => n.ts)) };
  }

  function pageHistory() {
    const h = historyView();
    if (!h) return `<h1>${t("hist.none")}</h1><p class="lede">${t("hist.none.s")}</p>`;
    const { points } = h, warn = S.settings.warnBelowMbps;
    const pick = `<select data-pick="link" aria-label="${t("hist.link")}">${h.keys.map(k => { const [x, y] = h.orient(k); return `<option value="${esc(k)}" ${k === histKey ? "selected" : ""}>${esc(nameOf(x))} – ${esc(nameOf(y))}</option>`; }).join("")}</select>`;
    const seg = `<div class="seg" role="group" aria-label="${t("hist.range")}">${RANGES.map(([id]) => `<button type="button" ${act("range", { range: id })} aria-pressed="${id === histRange}">${t("hist." + id)}</button>`).join("")}</div>`;
    const enough = points.length >= 2;
    let stats = "";
    if (enough) {
      const n = points.reduce((s, p) => s + p.n, 0), down = points.reduce((s, p) => s + p.down, 0), up = Math.max(1, n - down), last = points[points.length - 1];
      const mean = k => points.reduce((s, p) => s + p[k] * (p.n - p.down), 0) / up;
      const line = (k, c, label) => `<tr><td><span class="legend" style="color:inherit"><span><i style="--c:var(--${c})"></i>${label}</span></span></td><td>${num(last[k])}</td><td>${num(mean(k))}</td><td>${num(Math.min(...points.map(p => p[k + "Min"])))}</td><td>${num(Math.max(...points.map(p => p[k + "Max"])))}</td></tr>`;
      const live = points.filter(p => p.n > p.down), low = live.map(p => Math.min(p.tx, p.rx)), m = low.reduce((s, v) => s + v, 0) / Math.max(1, low.length);
      const swing = Math.sqrt(low.reduce((s, v) => s + (v - m) ** 2, 0) / Math.max(1, low.length));
      const under = live.filter(p => Math.min(p.tx, p.rx) < warn).reduce((s, p) => s + p.n - p.down, 0) / up * 100;
      stats = `<div><table><thead><tr><th>${unit()}</th><th>${t("hist.now")}</th><th>${t("hist.avg")}</th><th>${t("hist.min")}</th><th>${t("hist.max")}</th></tr></thead><tbody>${line("tx", "tx", t("board.send"))}${line("rx", "rx", t("board.recv"))}</tbody></table>
        <ul class="said-list"><li>${t("hist.up", down ? Math.min(99.9, 100 - down / n * 100).toLocaleString(lang(), { maximumFractionDigits: 1 }) : 100, n)}</li>${live.length ? `<li>${t("hist.swing", speed(swing))}</li>` : ""}${under >= 1 ? `<li>${t("hist.under", speed(warn), Math.round(under))}</li>` : ""}</ul></div>`;
    }
    const bands = points.some(p => p.n > 1);
    const legend = `<div class="legend"><span><i style="--c:var(--tx)"></i>${t("board.send")}</span><span><i style="--c:var(--rx)"></i>${t("board.recv")}</span>${bands ? `<span><i class="band" style="--c:var(--ink)"></i>${t("hist.band")}</span>` : ""}<span><i class="dash" style="--c:var(--bad)"></i>${t("board.warn", speed(warn))}</span></div>`;
    const notes = `<div><h2>${t("note.t")}</h2><p class="soft">${t("note.s")}</p><form class="inline" data-form="note"><input class="field" name="text" maxlength="120" required placeholder="${t("note.ph")}" aria-label="${t("note.t")}" autocomplete="off"><button class="btn">${t("note.add")}</button></form>
      ${h.notes.length ? `<ul class="notes">${h.notes.map(n => `<li><span class="n">${n.n}</span><span class="txt">${esc(n.text)}</span><time>${new Date(n.ts).toLocaleTimeString(lang(), { hour: "2-digit", minute: "2-digit" })}</time><button type="button" class="btn quiet only" ${act("note-delete", { id: n.id })} aria-label="${esc(t("btn.delete") + ": " + n.text)}" title="${t("btn.delete")}">${icon("x")}</button></li>`).join("")}</ul>` : `<p class="soft" style="margin-top:.75rem">${t("note.empty")}</p>`}</div>`;
    return `<div class="head"><h1>${t("hist.t")}</h1><div class="row">${pick}${seg}</div></div>
      <div class="chartbox">${legend}${enough ? `<div class="chart" id="chart" data-v="${points.length}/${points[points.length - 1].t}/${h.notes.length}/${unit()}/${warn}"></div>` : `<p style="padding:4rem 0;text-align:center">${t("hist.few")}</p>`}</div>
      <div class="under"><div class="row soft">${S.settings.logHistory ? "" : `${t("hist.keep")} <button type="button" class="link" ${act("set", { key: "logHistory", val: "true" })}>${t("hist.keepBtn")}</button>`}</div><div class="row">${button("history-csv", t("hist.csv"), {}, "quiet")}${careful("clear-history", t("hist.clear"), t("hist.clearQ"))}</div></div>
      <div class="below">${stats}${notes}</div>`;
  }

  function drawChart() {
    const el = $("#chart"), h = el && historyView(); if (!h || h.points.length < 2) return;
    Charts.history(el, h.points, { from: h.from, to: h.to, axis: axisTo, warn: S.settings.warnBelowMbps, notes: h.notes.map(n => ({ n: n.n, t: Math.max(h.from, n.ts) })), fmt: num, unit: unit(), names: [t("board.send"), t("board.recv")], lang: lang(), label: esc(`${t("hist.t")}: ${nameOf(h.a)} – ${nameOf(h.b)}`) });
  }

  // ---------------------------------------------------------------- page: settings
  const SWATCH = { graphite: ["#2B3034", "#E4E8E7"], blue: ["#1F5FA8", "#8DC1F2"], green: ["#1F6E3A", "#86CF98"], orange: ["#8E4A20", "#E3A173"], violet: ["#5B4A9C", "#BFB2F2"], pink: ["#A32D62", "#F0A0C0"] };
  const rangeText = (key, v) => key === "intervalSec" ? v + " s" : key === "warnBelowMbps" ? speed(v) : +v === 1 ? t("set.scans1") : t("set.scans", v);

  function pageSettings() {
    const s = S.settings, dark = document.documentElement.dataset.theme === "dark";
    const opt = (label, ctl, desc = "", cls = "") => `<div class="opt ${cls}"><div>${label}${desc ? `<div class="d">${desc}</div>` : ""}</div><div class="ctl">${ctl}</div></div>`;
    const sw = (key, label, desc, cls) => opt(`<label for="s-${key}">${t(label)}</label>`, `<span class="rocker"><input type="checkbox" role="switch" id="s-${key}" data-set="${key}" ${(key === "sniff" ? S.sniffing : key === "classicUi" ? s.ui === "classic" : s[key]) ? "checked" : ""}><i></i></span>`, desc && t(desc), cls);
    const seg = (key, items) => `<div class="seg" role="group">${items.map(([v, label]) => `<button type="button" ${act("set", { key, val: v })} aria-pressed="${String(s[key]) === String(v)}">${label}</button>`).join("")}</div>`;
    const range = (key, label, min, max, step, desc, cls) => opt(`<label for="s-${key}">${t(label)}</label>`, `<input type="range" id="s-${key}" data-set="${key}" min="${min}" max="${max}" step="${step}" value="${s[key]}"><output>${rangeText(key, s[key])}</output>`, desc && t(desc), cls);
    const time = (key, label) => `<input type="time" class="field" data-set="${key}" value="${s[key]}" aria-label="${t(label)}">`;
    const group = (title, rows) => `<section class="group"><h2>${t(title)}</h2><div>${rows.join("")}</div></section>`;
    const off = s.notify ? "sub" : "sub dim", keys = (...k) => k.map(x => `<kbd>${x}</kbd>`).join(" ");
    return `<h1 style="margin-bottom:1rem">${t("set.t")}</h1>
      ${group("set.look", [
      opt(t("set.theme"), seg("theme", ["system", "light", "dark"].map(v => [v, t("set.theme." + v)]))),
      opt(t("set.accent"), `<div class="dots">${Object.entries(SWATCH).map(([a, c]) => `<button type="button" style="--c:${c[dark ? 1 : 0]}" ${act("set", { key: "accent", val: a })} aria-pressed="${s.accent === a}" aria-label="${t("accent." + a)}" title="${t("accent." + a)}"></button>`).join("")}</div>`),
      opt(t("set.text"), seg("textSize", [90, 100, 115, 130, 150].map(v => [v, v + "%"]))),
      opt(t("set.language"), seg("language", [["auto", t("set.language.auto")], ["en", "English"], ["hr", "Hrvatski"]])),
      opt(t("set.unit"), seg("unit", [["mbps", "Mbps"], ["mbs", "MB/s"]]), t("set.unit.d")),
      sw("hideMacs", "set.hideMacs", "set.hideMacs.d"), sw("reduceMotion", "set.motion")])}
      ${group("set.scan", [
      sw("autoRefresh", "set.auto"), range("intervalSec", "set.interval", 3, 120, 1, "", s.autoRefresh ? "sub" : "sub dim"),
      range("keepMissing", "set.keep", 1, 20, 1, "set.keep.d"), sw("logHistory", "set.log", "set.log.d")])}
      ${group("set.notices", [
      range("warnBelowMbps", "set.warn", 10, 300, 5), sw("notify", "set.notify", "set.notify.d"), sw("notifyDevices", "set.nDev", "", off), sw("notifyLinks", "set.nLink", "", off),
      range("confirmScans", "set.confirm", 1, 5, 1, "set.confirm.d", off), sw("quietHours", "set.quiet", "set.quiet.d", off),
      s.quietHours ? opt(t("set.quiet.from"), `${time("quietFrom", "set.quiet.from")} ${t("set.quiet.to")} ${time("quietTo", "set.quiet.to")}`, "", off) : "",
      opt(t("set.test"), button("test-notify", t("set.testBtn")), "", off)])}
      ${group("set.win", [
      sw("minimizeToTray", "set.tray", "set.tray.d"), sw("trayNumber", "set.trayNo", "set.trayNo.d"), sw("startWithWindows", "set.startup"), sw("alwaysOnTop", "set.top"),
      opt(t("set.folder"), button("open-folder", t("btn.openFolder")))])}
      ${group("set.help", [
      opt(t("set.diag"), button("copy-diag", t("btn.copy")) + button("save-diag", t("btn.save")), t("set.diag.d")), sw("sniff", "set.sniff", "set.sniff.d"), sw("classicUi", "set.classic", "set.classic.d"),
      opt(t("set.reset"), careful("reset-settings", t("set.reset"), t("set.resetQ")), t("set.reset.d"))])}
      ${group("set.keys", SHORTCUTS.map(([k, label]) => opt(t(label), keys(...k))))}`;
  }
  const SHORTCUTS = [[["F5", "R"], "sc.scan"], [["1", "–", "6"], "sc.pages"], [["Ctrl K", "/"], "sc.palette"], [["L"], "sc.log"], [["M"], "sc.mini"], [["?"], "sc.help"]];

  // ---------------------------------------------------------------- page: control
  const M = { password: "", sent: "", done: "", askedAt: -1, wait: null };
  const mine = () => S.devices.filter(d => d.control);
  const factoryKey = () => S.devices.some(d => d.factoryKey);

  /** "3 h", for how long an adapter has been running. */
  function since(ts) {
    const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
    return s < 60 ? t("for.s", s) : s < 3600 ? t("for.m", Math.floor(s / 60)) : s < 172800 ? t("for.h", Math.floor(s / 3600)) : t("for.d", Math.floor(s / 86400));
  }

  function pageControl() {
    const list = mine(), c = S.control;
    if (!list.length && !c.pairing) return `<h1>${t("nav.control")}</h1><p class="lede">${t(S.devices.length ? "ctl.unsupported" : "ctl.none")}</p>`;
    const open = factoryKey(), quiet = list.filter(d => d.stale), me = (local() || {}).mac, off = c.busy ? "disabled" : "";
    const row = d => {
      const i = c.details[d.mac];
      const facts = i ? [t("ctl.fw", esc(i.version)), i.chip && esc(i.chip), i.built && t("ctl.built", new Date(i.built).toLocaleDateString(lang(), { year: "numeric", month: "short", day: "numeric" }))].filter(Boolean).join(", ") + `<br>${t("ctl.up", `<span data-since="${i.startedAt}"></span>`)}` : d.stale ? t("q.stale") : esc(d.firmware);
      return `<li>${Charts.socket(d.stale ? "off" : d.mac === me ? "here" : "ok", 46)}<div class="who"><span class="name">${esc(d.name)}</span><small>${facts}</small></div><div class="row">
        ${i && i.ledsOn != null ? careful(i.ledsOn ? "leds-off" : "leds-on", t(i.ledsOn ? "ctl.ledsOff" : "ctl.ledsOn"), t("ctl.restartsQ"), { mac: d.mac }) : ""}${careful("restart", t("ctl.restart"), t("ctl.restartQ"), { mac: d.mac })}</div></li>`;
    };
    const many = list.length > 1, lit = list.map(d => (c.details[d.mac] || {}).ledsOn);
    const all = many ? `<div class="row">${lit.includes(true) ? careful("leds-off", t("ctl.allOff"), t("ctl.allQ")) : lit.includes(false) ? careful("leds-on", t("ctl.allOn"), t("ctl.allQ")) : ""}${careful("restart", t("ctl.allRestart"), t("ctl.allQ"))}</div>` : "";
    const sure = asking === "password";
    const password = M.done ? `<p>${t("pw.done")}</p><p class="secret">${esc(M.done)}</p><div class="row">${button("copy", t("btn.copy"), { text: M.done })}${button("pw-hide", t("pw.hide"))}</div>`
      : `<form data-form="password"><label for="fPw">${t("pw.label")}</label><div class="inline"><input id="fPw" name="password" class="field num" required minlength="12" maxlength="64" pattern="[ -~]{12,64}" title="${t("pw.rule")}" value="${esc(M.password)}" autocomplete="off" spellcheck="false" ${off}>${button("pw-suggest", t("pw.suggest"))}</div>
        <p class="soft" style="margin:.4rem 0 .9rem">${t("pw.rule")}</p>${quiet.length ? `<p style="margin-bottom:.9rem">${t("pw.quiet", esc(quiet.map(d => d.name).join(", ")))}</p>` : ""}${sure ? `<p style="margin-bottom:.9rem">${t("pw.write")}</p>` : ""}<button class="btn ${sure ? "ask" : "main"}" ${off || (quiet.length ? "disabled" : "")}>${t(sure ? "pw.sure" : "pw.set", list.length)}</button></form>`;
    return `<h1>${t(open ? "ctl.open.t" : "ctl.own.t")}</h1><p class="lede">${t(open ? "ctl.open.s" : "ctl.own.s")}</p>
      ${c.busy ? `<div class="banner calm"><p>${t("busy." + c.busy)}</p></div>` : ""}
      <div class="section"><div class="head" style="margin:0"><h2>${t("ctl.adapters")}</h2>${all}</div><ul class="adapters">${list.map(row).join("")}</ul>
        <p class="soft" style="margin-top:.6rem;max-width:44rem">${t("ctl.ledsNote")} ${t("ctl.fwNote")} <button type="button" class="link" ${act("open", { url: "https://www.tp-link.com/support/download/tl-pa7017/" })}>${t("ctl.fwBtn")}</button></p></div>
      <div class="twin section"><div><h2>${t("pw.t")}</h2><p class="soft" style="margin:.25rem 0 .9rem">${t("pw.s")}</p>${password}</div><div><h2>${t("pair.t")}</h2>${pairBox(c.pairing, off)}</div></div>`;
  }

  function pairBox(p, off) {
    if (!p) return `<p class="soft" style="margin:.25rem 0 .9rem">${t("pair.s")}</p><button type="button" class="btn" ${act("pair-start")} ${off}>${t("pair.start")}</button>`;
    const at = { swap: 0, found: 1, back: 2, done: 3 }[p.step], name = p.mac ? esc(nameOf(p.mac)) : "";
    const steps = ["pair.1", "pair.2", "pair.3"].map((k, i) => `<li class="${i < at ? "past" : i === at ? "now" : ""}"><div>${t(k)}${i === at && at === 0 ? `<p class="soft">${t("pair.looking")}</p>` : ""}${i === 1 && at === 1 ? `<p>${t("pair.found", name, esc(macText(p.mac)))}</p><button type="button" class="btn main" ${act("pair-write")} ${off}>${t("pair.write")}</button>` : ""}${i === 2 && at === 2 ? `<p class="soft">${t("pair.wait")}</p>` : ""}</div></li>`).join("");
    return `<ol class="pairing">${steps}</ol>${at === 3 ? `<p style="margin-bottom:.9rem"><b>${t("pair.done", name)}</b></p>` : ""}${button("pair-cancel", t(at === 3 ? "pair.finish" : "btn.cancel"))}`;
  }

  /** Asks for details that are missing, and keeps scans coming while an adapter is being paired. */
  function controlScan() {
    if (S.control.busy || S.scanning) return;
    if (page === "control" && M.askedAt !== S.lastScan && mine().some(d => !d.stale && !S.control.details[d.mac])) { M.askedAt = S.lastScan; send("adapterInfo"); }
    const p = S.control.pairing;
    if (p && p.step !== "done" && !M.wait) M.wait = setTimeout(() => { M.wait = null; send("scan"); }, 2000);
  }

  /** 20 letters and digits that are hard to mix up, about 100 bits. */
  function suggestPassword() {
    const abc = "abcdefghjkmnpqrstuvwxyz23456789"; let out = "";
    while (out.length < 20) for (const b of crypto.getRandomValues(new Uint8Array(32))) if (b < 248 && out.length < 20) out += abc[b % 31];
    return out.match(/.{5}/g).join("-");
  }
  const macsOf = d => d.mac ? [d.mac] : mine().filter(x => !x.stale).map(x => x.mac);

  // ---------------------------------------------------------------- page: about
  function pageAbout() {
    const lic = [["SharpPcap 6.3.0", "MIT"], ["PacketDotNet 1.4.7", "MPL-2.0"], ["Microsoft.Web.WebView2", "BSD (Microsoft)"], [".NET 8", "MIT"], ["Npcap", t("about.npcap")]];
    return `<div class="about">${Charts.socket("here", 112)}<div><h1>Powerline Tool</h1><p class="soft" style="margin:.2rem 0 .9rem">${t("about.version", esc(S.app.version))}</p><p>${t("about.tag")} ${t("about.unofficial")}</p><p>${t("about.readonly")}</p><p>${t("about.privacy")}</p>
      <div class="row" style="margin-top:1.1rem">${button("check-updates", t("btn.checkUpdates"))}${button("open", t("about.github"), { url: REPO })}${button("open", t("about.issues"), { url: REPO + "/issues/new/choose" })}</div></div></div>
      <h2>${t("about.licenses")}</h2><table style="max-width:32rem;margin-top:.5rem"><tbody>${lic.map(([n, l]) => `<tr><td>${n}</td><td style="font-family:inherit;font-size:inherit">${l}</td></tr>`).join("")}</tbody></table>`;
  }

  // ---------------------------------------------------------------- mini window
  function pageMini() {
    const all = links();
    const rows = all.map(l => `<div class="mini-run"><div class="who"><span class="name">${esc(linkName(l))}</span><small class="mark ${l.down ? "down" : quality(l.min)}">${t("q." + (l.down ? "down" : quality(l.min)))}</small></div>${l.down ? "" : `<div class="v"><span style="--c:var(--tx)" title="${t("board.send")}">${num(l.tx)}</span><span style="--c:var(--rx)" title="${t("board.recv")}">${num(l.rx)}</span></div>`}</div>`).join("");
    return `${rows || `<p>${t(S.devices.length ? "v.alone.t" : "empty.t")}</p>`}<div class="mini-foot"><span class="soft">${agoTag(S.lastScan)}</span><div class="row">${button("scan", t("btn.scan"))}${button("mini", t("btn.full"))}</div></div>`;
  }

  // ---------------------------------------------------------------- frame around the pages
  function renderFrame() {
    const s = S.settings;
    put("#bar", `<div class="brand">${Charts.socket("here", 30)}</div>
      <nav class="tabs">${PAGES.map(p => `<button type="button" class="tab" ${act("page", { page: p })} ${page === p ? 'aria-current="page"' : ""}>${t("nav." + p)}</button>`).join("")}</nav>
      <div class="right"><button type="button" class="btn quiet" ${act("palette")} title="${t("btn.search")} (Ctrl K)" aria-label="${t("btn.search")}">${icon("search")}</button>
        <button type="button" class="btn quiet" ${act("mini")} title="${t("btn.mini")} (M)" aria-label="${t("btn.mini")}">${icon("mini")}</button>
        <button type="button" class="btn" ${act("auto")} title="${s.autoRefresh ? t("btn.pause.t") : t("btn.resume.t", s.intervalSec)}" aria-label="${s.autoRefresh ? t("btn.pause.t") : t("btn.resume.t", s.intervalSec)}">${icon(s.autoRefresh ? "pause" : "play")}<span>${t(s.autoRefresh ? "btn.pause" : "btn.resume")}</span></button>
        <button type="button" class="btn main" ${act("scan")} ${S.scanning ? "disabled" : ""}>${t(S.scanning ? "btn.scanning" : "btn.scan")}</button></div>`);
    $("#earth").classList.toggle("on", S.scanning);
    put("#status", `<span id="clock"></span><span class="grow">${S.nics.length ? t("status.cards", S.nics.map(n => esc(n) + (S.nicSpeeds && S.nicSpeeds[n] ? ` (${S.nicSpeeds[n]} Mbps)` : "")).join(", ")) : ""}</span>
      ${S.app.demo ? `<span>${t("status.demo")}</span>` : ""}<button type="button" ${act("activity")} aria-expanded="${activityOpen}">${t("btn.activity")}</button><button type="button" ${act("page", { page: "about" })}>${t("nav.about")}</button>`);
    const w = S.warnings, note = (k, ...a) => `<div class="banner">${icon("alert")}<p><b>${t(`warn.${k}.t`)}</b> ${t(`warn.${k}.d`, ...a)}</p>${k === "npcap" ? button("open", t("empty.npcap"), { url: "https://npcap.com" }) : ""}</div>`;
    put("#banners", (w.includes("npcap_missing") ? note("npcap") : "") + (w.includes("tpplc_running") ? note("tpplc") : "")
      + (!S.devices.length && w.includes("no_nic") ? note("no_nic") : "") + (!S.devices.length && w.includes("no_reply") ? note("no_reply", S.skipped.map(esc).join(", ") || t("warn.none")) : ""));
  }

  function renderActivity() {
    const el = $("#activity"); el.hidden = !activityOpen; if (!activityOpen) return;
    const ev = [...S.events].reverse();
    put("#activity", `<div><h2>${t("act.events")}</h2>${ev.length ? `<ul>${ev.map(e => `<li><time>${new Date(e.ts).toLocaleTimeString(lang(), { hour: "2-digit", minute: "2-digit" })}</time><span>${esc(eventText(e))}</span></li>`).join("")}</ul>` : `<p class="soft">${t("act.none")}</p>`}</div><div><h2>${t("act.log")}</h2><pre></pre></div>`);
    const pre = $("pre", el); pre.textContent = logLines.slice(-200).join("\n"); pre.parentElement.scrollTop = pre.parentElement.scrollHeight;
  }

  /** Replaces the content only when it changed, and puts the keyboard focus back where it was. */
  function put(sel, html) {
    const el = $(sel); if (el._html === html) return false;
    const f = document.activeElement, had = f && el.contains(f) ? JSON.stringify(f.dataset) : null;
    el._html = html; el.innerHTML = html;
    if (had && had !== "{}") { const again = $$("button, input, select", el).find(b => JSON.stringify(b.dataset) === had); if (again) again.focus({ preventScroll: true }); }
    return true;
  }

  const VIEWS = { devices: pageDevices, finder: pageFinder, map: pageMap, history: pageHistory, control: pageControl, settings: pageSettings, about: pageAbout };

  function render(force) {
    if (!S) return;
    look(); renderFrame(); renderActivity();
    // Never pull a field or a slider out from under the user; the page catches up when they are done.
    const f = document.activeElement, typing = f && $("#page").contains(f) && (f.tagName === "SELECT" || (f.tagName === "INPUT" && !/checkbox|range/.test(f.type)));
    if (!force && (typing || pointerDown)) { waiting = true; tick(); return; }
    waiting = false;
    const changed = put("#page", (S.app.mini ? pageMini : VIEWS[page])());
    if (changed) {
      const bars = $$("#page i[data-w]");
      bars.forEach(b => { const w = widths.get(b.dataset.key); b.style.width = (w ?? 0) + "%"; b.nextElementSibling.style.left = (w ?? 0) + "%"; });
      if (bars.length) { void $("#page").offsetWidth; bars.forEach(b => { const w = b.dataset.w; widths.set(b.dataset.key, w); b.style.width = w + "%"; b.nextElementSibling.style.left = w + "%"; }); }
      drawChart();
    }
    drawPlan(); tick();
  }
  new ResizeObserver(() => { if (S && !plan.drag) { drawChart(); drawPlan(); } }).observe($("#main"));
  document.addEventListener("focusout", () => setTimeout(() => { if (waiting) render(); }, 0));

  function look() {
    const s = S.settings, th = params.get("theme") || s.theme, root = document.documentElement;
    root.dataset.theme = th === "dark" || (th === "system" && matchMedia("(prefers-color-scheme: dark)").matches) ? "dark" : "light";
    root.dataset.accent = params.get("accent") || s.accent;
    root.lang = lang(); root.style.fontSize = 16 * s.textSize / 100 + "px";
    fit();
    document.body.classList.toggle("reduce-motion", s.reduceMotion); document.body.classList.toggle("mini", S.app.mini);
  }
  function fit() {
    const rem = innerWidth / parseFloat(document.documentElement.style.fontSize || 16), c = document.documentElement.classList;
    c.toggle("mid", rem <= 62); c.toggle("small", rem <= 48);
  }
  addEventListener("resize", fit);
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => render());

  /** Once a second: everything that only changes because time passes. */
  function tick() {
    if (!S) return;
    $$("[data-ago]").forEach(e => { e.textContent = ago(+e.dataset.ago); });
    $$("[data-since]").forEach(e => { e.textContent = since(+e.dataset.since); });
    const c = $("#clock"); if (!c) return;
    const next = S.nextScanAt && S.settings.autoRefresh ? Math.max(0, Math.ceil((S.nextScanAt - Date.now()) / 1000)) : null;
    c.textContent = S.scanning ? t("status.scanning") : !S.lastScan ? t("status.never") : t("status.updated", ago(S.lastScan)) + (next != null && page !== "finder" ? ", " + t("status.next", next) : "");
  }
  setInterval(tick, 1000);

  // ---------------------------------------------------------------- toasts and events
  function toast(kind, title, text, action) {
    const el = document.createElement("div"); el.className = "toast " + kind;
    el.innerHTML = `${icon(kind === "bad" || kind === "warn" ? "alert" : "check")}<div><b>${esc(title)}</b>${text ? `<div>${esc(text)}</div>` : ""}${action ? `<button type="button" class="link" ${act("open", { url: action.url })}>${action.label}</button>` : ""}</div>`;
    $("#toasts").append(el); while ($("#toasts").children.length > 4) $("#toasts").firstChild.remove();
    setTimeout(() => el.remove(), action ? 15000 : 5000);
  }
  const KINDS = { DeviceAppeared: "ev.appeared", DeviceLost: "ev.lost", LinkLow: "ev.low", LinkDown: "ev.down", LinkRecovered: "ev.recovered" };
  const eventText = e => e.kind === "LinkDown" ? t("ev.down", nameOf(e.mac), nameOf(e.peer)) : e.peer ? t(KINDS[e.kind], nameOf(e.mac), nameOf(e.peer), speed(e.mbps)) : t(KINDS[e.kind], nameOf(e.mac));
  const isBad = e => /Lost|Low|Down/.test(e.kind);

  // ---------------------------------------------------------------- text for the clipboard
  function summaryText() {
    const out = [`Powerline Tool ${S.app.version}, ${new Date().toLocaleString(lang())}`];
    for (const l of links()) out.push(l.down ? `${nameOf(l.a)} – ${nameOf(l.b)}: ${t("board.nolink")}` : `${nameOf(l.a)} – ${nameOf(l.b)}: TX ${num(l.tx)}, RX ${num(l.rx)} ${unit()} (${t("q." + quality(l.min))})`);
    for (const d of S.devices) out.push(`${d.name}: ${macText(d.mac)}${d.firmware ? ", " + d.firmware : ""}`);
    return out.join("\n");
  }
  /** What to paste into a GitHub issue. In English, and MAC addresses keep only the manufacturer part. */
  function diagnosticsText() {
    const mask = s => s.replace(/((?:[0-9A-Fa-f]{2}[:-]){3})(?:[0-9A-Fa-f]{2}[:-]){2}[0-9A-Fa-f]{2}/g, "$1xx:xx:xx"), s = S.settings;
    const out = [`Powerline Tool ${S.app.version}${S.app.demo ? " (demo)" : ""}`, `UI language: ${lang()}, system: ${navigator.language}`,
      `Network cards used: ${S.nics.map(n => `${n} ${(S.nicSpeeds || {})[n] || "?"} Mbps`).join(", ") || "-"}`, `Skipped: ${S.skipped.join("; ") || "-"}`, `Warnings: ${S.warnings.join(", ") || "-"}`,
      `Last scan: ${S.lastScan ? new Date(S.lastScan).toISOString() : "-"}, auto-scan: ${s.autoRefresh ? s.intervalSec + " s" : "off"}`, `Adapters: ${S.devices.length}`];
    for (const d of S.devices) {
      out.push(`- ${d.mac}${d.local ? " local" : ""}${d.stale ? " stale" : ""} fw=${d.firmware || "-"} tei=${d.tei} role=${d.role || "-"}`);
      for (const l of d.links) out.push(`    -> ${l.peer} TX ${l.tx} RX ${l.rx}`);
    }
    // Log lines carry whole frames as hex, addresses and network ID included, so those are cut out altogether.
    return mask([...out, "", "Log (last lines):", ...logLines.slice(-25).map(x => x.replace(/[0-9A-Fa-f]{24,}/g, "<frame>"))].join("\n"));
  }
  function historyCsv() {
    const h = historyView(); if (!h) return;
    const rows = ["time,from,to,tx_mbps,rx_mbps", ...h.points.map(p => [new Date(p.t).toISOString(), h.a, h.b, p.tx, p.rx].join(","))];
    send("saveText", { filename: "powerline-history.csv", filter: "CSV|*.csv", content: rows.join("\r\n") + "\r\n" });
  }

  // ---------------------------------------------------------------- actions
  function set(key, val) { S.settings[key] = val; send("settings", { settings: { [key]: val } }); render(); }
  function go(p) { page = p; asking = null; F.place = M.password = ""; render(true); $("#main").scrollTop = 0; finderScan(); if (p === "control" && !S.control.busy) send("adapterInfo"); }
  function copy(text) { send("copy", { text }); toast("good", t("toast.copied")); }
  const nextTheme = () => set("theme", document.documentElement.dataset.theme === "dark" ? "light" : "dark");

  const ACTIONS = {
    page: d => go(d.page),
    scan: () => send("scan"),
    auto: () => set("autoRefresh", !S.settings.autoRefresh),
    palette: () => openPalette(),
    mini: () => send("mini", { on: !S.app.mini }),
    activity: () => { activityOpen = !activityOpen; renderFrame(); renderActivity(); tick(); },
    toggle: d => { if (open.has(d.mac)) { open.delete(d.mac); if (renaming === d.mac) renaming = null; } else open.add(d.mac); render(true); },
    rename: d => { renaming = d.mac; render(true); const i = $('[data-form="rename"] input'); i.focus(); i.select(); },
    "rename-cancel": () => { renaming = null; render(true); },
    copy: d => copy(d.text),
    "copy-summary": () => copy(summaryText()),
    "copy-diag": () => copy(diagnosticsText()),
    "save-diag": () => send("saveText", { filename: "powerline-diagnostics.txt", filter: "Text|*.txt", content: diagnosticsText() }),
    export: d => send("export", { format: d.format }),
    "history-for": d => { histKey = d.key; go("history"); },
    "find-for": d => { if (!F.run) F.mac = d.mac; go("finder"); },
    "find-cancel": () => { F.run = null; render(true); },
    "spot-delete": d => send("removeSpot", { id: d.id }),
    router: () => { routerBusy = true; send("checkRouter"); render(); },
    range: d => { histRange = d.range; render(true); },
    "history-csv": () => historyCsv(),
    "clear-history": () => send("clearHistory"),
    "note-delete": d => send("removeNote", { id: d.id }),
    "room-add": () => { plan.grew = true; const n = S.plan.rooms.length; send("putRoom", { name: t("plan.room") + " " + (n + 1), x: .36 + (n % 4) * .04, y: .3 + (n % 4) * .05, w: .26, h: .36 }); },
    "room-delete": () => { const id = plan.sel; plan.sel = null; send("removeRoom", { id }); },
    "plan-clear": () => { plan.sel = null; send("clearPlan"); },
    restart: d => send("restart", { macs: macsOf(d) }),
    "leds-on": d => send("leds", { macs: macsOf(d), on: true }),
    "leds-off": d => send("leds", { macs: macsOf(d), on: false }),
    "pw-suggest": () => { M.password = suggestPassword(); render(true); },
    "pw-hide": () => { M.done = ""; render(true); },
    "pair-start": () => send("pairStart"),
    "pair-write": () => send("pairWrite"),
    "pair-cancel": () => send("pairCancel"),
    set: d => set(d.key, d.key === "textSize" ? +d.val : d.val === "true" ? true : d.val),
    open: d => send("open", { url: d.url }),
    "open-folder": () => send("openFolder"),
    "check-updates": () => send("checkUpdates"),
    "test-notify": () => send("testNotification"),
    "reset-settings": () => send("resetSettings"),
  };

  document.addEventListener("click", ev => {
    if (ev.target.id === "overlay") return closeOverlay();
    const el = ev.target.closest("[data-act]");
    const name = el && el.dataset.act, key = el && name + (el.dataset.mac || "");
    if (asking && key !== asking && !ev.target.closest('[data-form="password"] button:not([type])')) { asking = null; if (!el) render(); }
    if (!el || !S) return;
    if (el.dataset.careful && asking !== key) { asking = key; render(true); return; }
    asking = null; ACTIONS[name](el.dataset);
  });

  document.addEventListener("submit", ev => {
    ev.preventDefault();
    const f = ev.target, value = n => f.elements[n].value.trim();
    document.activeElement.blur();
    switch (f.dataset.form) {
      case "rename": { const name = value("name"); renaming = null; if (name) send("rename", { mac: f.dataset.mac, name }); render(true); break; }
      case "measure": if (value("place")) { F.run = { place: value("place"), tx: [], rx: [], lost: 0 }; F.seen = S.lastScan; render(true); finderScan(); } break;
      case "password": M.password = value("password"); if (asking === "password") { asking = null; M.sent = M.password; send("setPassword", { password: M.sent }); } else asking = "password"; render(true); break;
      case "note": if (value("text")) { send("addNote", { text: value("text") }); f.reset(); } break;
      case "room": { const r = S.plan.rooms.find(r => r.id === plan.sel); if (r) { r.name = value("name"); send("putRoom", { id: r.id, name: r.name, x: r.x, y: r.y, w: r.w, h: r.h }); } plan.sel = null; render(true); break; }
    }
  });

  document.addEventListener("input", ev => {
    const el = ev.target;
    if (el.type === "range") el.nextElementSibling.textContent = rangeText(el.dataset.set, el.value);
    if (el.id === "fPlace") F.place = el.value;
    if (el.id === "fPw") { M.password = el.value; if (asking === "password") asking = null; }
  });
  document.addEventListener("change", ev => {
    const el = ev.target, pick = el.dataset.pick, key = el.dataset.set;
    if (pick === "sort") { sort = el.value; el.blur(); render(true); }
    else if (pick === "link") { histKey = el.value; el.blur(); render(true); }
    else if (pick === "finder") { F.mac = el.value; el.blur(); render(true); }
    else if (key === "sniff") send("sniff", { on: el.checked });
    else if (key === "classicUi") set("ui", el.checked ? "classic" : "web");
    else if (key && (el.type !== "time" || el.value)) set(key, el.type === "checkbox" ? el.checked : el.type === "range" ? +el.value : el.value);
  });

  // ---------------------------------------------------------------- command palette and shortcuts
  let palSel = 0, palText = "", cameFrom = null;
  function commands() {
    const A = ACTIONS, s = S.settings;
    return [
      [t("btn.scan"), "F5", A.scan], ...PAGES.map((p, i) => [t("nav." + p), String(i + 1), () => go(p)]), [t("nav.about"), "", () => go("about")],
      [t(s.autoRefresh ? "btn.pause.t" : "btn.resume.t", s.intervalSec), "", A.auto], [t(S.app.mini ? "btn.full" : "btn.mini"), "M", A.mini], [t("set.top"), "", () => set("alwaysOnTop", !s.alwaysOnTop)],
      [t("cmd.theme"), "", nextTheme], [t("cmd.unit"), "", () => set("unit", mbs() ? "mbps" : "mbs")], [t("set.hideMacs"), "", () => set("hideMacs", !s.hideMacs)],
      [t("router.run"), "", () => { go("devices"); A.router(); }], [t("tools.copy"), "", A["copy-summary"]], [t("tools.csv"), "", () => A.export({ format: "csv" })], [t("tools.json"), "", () => A.export({ format: "json" })],
      [t("set.diag"), "", A["copy-diag"]], [t("btn.activity"), "L", A.activity], [t("btn.openFolder"), "", A["open-folder"]], [t("btn.checkUpdates"), "", A["check-updates"]], [t("sc.help"), "?", showKeys],
    ];
  }
  const fold = s => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");
  const found = () => commands().filter(c => fold(palText).split(/\s+/).every(w => fold(c[0]).includes(w)));

  function sheet(html, label) {
    cameFrom = document.activeElement; const o = $("#overlay");
    o.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="${label}" tabindex="-1">${html}</div>`; o.hidden = false; return o.firstChild;
  }
  function closeOverlay() { const o = $("#overlay"); if (o.hidden) return; o.hidden = true; o.innerHTML = ""; if (cameFrom && cameFrom.isConnected) cameFrom.focus({ preventScroll: true }); }
  function showKeys() { sheet(`<div class="pad"><h2 style="margin-bottom:.9rem">${t("sc.help")}</h2><div class="keys">${SHORTCUTS.map(([k, l]) => `<div><span>${t(l)}</span><span>${k.map(x => `<kbd>${x}</kbd>`).join(" ")}</span></div>`).join("")}</div></div>`, t("sc.help")).focus(); }
  function openPalette() {
    if (!S) return;
    palText = ""; palSel = 0;
    const el = sheet(`<input role="combobox" aria-expanded="true" aria-controls="palList" placeholder="${t("cmd.ph")}" aria-label="${t("btn.search")}" autocomplete="off" spellcheck="false"><ul id="palList" role="listbox"></ul>`, t("btn.search")), input = $("input", el);
    const fill = () => {
      const list = found(); palSel = clamp(palSel, 0, Math.max(0, list.length - 1));
      $("#palList").innerHTML = list.map((c, i) => `<li role="option" id="pal${i}" data-i="${i}" aria-selected="${i === palSel}"><span>${esc(c[0])}</span>${c[1] ? `<kbd>${c[1]}</kbd>` : ""}</li>`).join("") || `<li>${t("cmd.none")}</li>`;
      input.setAttribute("aria-activedescendant", "pal" + palSel); const s = $("#pal" + palSel); if (s) s.scrollIntoView({ block: "nearest" });
    };
    const choose = i => { const c = found()[i]; if (c) { closeOverlay(); c[2](); } };
    input.addEventListener("input", () => { palText = input.value.trim(); palSel = 0; fill(); });
    input.addEventListener("keydown", e => {
      const n = found().length || 1;
      if (e.key === "ArrowDown") palSel = (palSel + 1) % n; else if (e.key === "ArrowUp") palSel = (palSel - 1 + n) % n; else if (e.key === "Enter") { e.preventDefault(); return choose(palSel); } else return;
      e.preventDefault(); fill();
    });
    $("#palList").addEventListener("click", e => { const li = e.target.closest("[data-i]"); if (li) choose(+li.dataset.i); });
    fill(); input.focus();
  }

  document.addEventListener("keydown", ev => {
    if (!S) return;
    if (ev.key === "Escape") { if (!$("#overlay").hidden) closeOverlay(); else if (renaming) ACTIONS["rename-cancel"](); else if (plan.sel) { plan.sel = null; render(true); } else if (activityOpen) ACTIONS.activity(); return; }
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "k") { ev.preventDefault(); return $("#overlay").hidden ? openPalette() : closeOverlay(); }
    if (ev.key === "F5") { ev.preventDefault(); return send("scan"); }
    if (!$("#overlay").hidden || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const node = ev.target.closest && ev.target.closest(".node"), move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[ev.key];
    if (node && move) {
      ev.preventDefault();
      const mac = node.dataset.mac, [x, y] = planNodes().places[mac], nx = clamp(x + move[0] * .02, .04, .96), ny = clamp(y + move[1] * .03, .07, .9);
      S.plan.places[mac] = [nx, ny]; send("place", { mac, x: nx, y: ny }); return drawPlan();
    }
    if (/INPUT|SELECT/.test(ev.target.tagName) && ev.target.type !== "checkbox") return;
    const k = ev.key.toLowerCase();
    if (k === "/") { ev.preventDefault(); openPalette(); } else if (k === "?") showKeys(); else if (k === "r") send("scan"); else if (k === "l") ACTIONS.activity(); else if (k === "m") ACTIONS.mini();
    else if (k >= "1" && k <= String(PAGES.length)) go(PAGES[k - 1]);
  });

  // ---------------------------------------------------------------- messages from the host
  function receive(m) {
    switch (m.type) {
      case "state": {
        const rooms = S ? S.plan.rooms.length : 0, drag = plan.drag && S.plan;
        S = m.state; if (drag) S.plan = drag;   // a push in the middle of a drag must not move things back
        if (plan.grew && S.plan.rooms.length > rooms) { plan.grew = false; plan.sel = S.plan.rooms[S.plan.rooms.length - 1].id; }
        const newest = Math.max(0, ...S.events.map(e => e.ts));
        if (lastEvent !== null) S.events.filter(e => e.ts > lastEvent).forEach(e => toast(isBad(e) ? "bad" : "good", eventText(e)));
        lastEvent = newest;
        finderScan(); controlScan(); render(); break;
      }
      case "page": if (VIEWS[m.page]) { page = m.page; if (S) go(page); } break;
      case "log": logLines.push(m.line); if (logLines.length > 600) logLines.splice(0, 200); if (activityOpen && S) renderActivity(); break;
      case "password": if (m.ok) { M.done = M.sent; M.password = ""; } M.sent = ""; render(true); break;
      case "router": router = { report: m.report }; routerBusy = false; render(); break;
      case "toast": toast(m.kind || "good", m.title, m.text); break;
      case "saved": toast("good", t("toast.saved"), m.path); break;
      case "sniff": toast("good", t(m.on ? "toast.sniffOn" : "toast.sniffOff")); break;
      case "update":
        if (m.error) toast("warn", t("toast.updateFail"), m.error);
        else if (m.newer) toast("good", t("toast.update", m.tag), "", { url: REPO + "/releases/latest", label: t("toast.get") });
        else toast("good", t("toast.upToDate"));
        break;
    }
  }
  if (!VIEWS[page]) page = "devices";
  if (host) host.addEventListener("message", e => receive(e.data));
  document.addEventListener("visibilitychange", () => { if (S) finderScan(); });
  send("ready");
})();
