/* Drawing helpers: the socket symbol, a small line, and the history chart. No dependencies. */
window.Charts = (() => {
  "use strict";

  /**
   * A wall socket seen from the front. The adapter at this computer has its holes in wire colours; a missing one is only an outline.
   * kind: "here" | "ok" | "off"
   */
  function socket(kind, size, inner) {
    const off = kind === "off", hole = c => off ? "none" : c;
    const edge = off ? 'stroke="var(--edge)" stroke-dasharray="4 4"' : 'stroke="var(--edge)"';
    const g = `<rect x="2" y="2" width="60" height="60" rx="9" fill="var(--plate)" ${edge} stroke-width="2"/>
      <circle cx="32" cy="32" r="21.5" fill="${off ? "none" : "var(--sunk)"}" ${edge} stroke-width="2"/>
      ${off ? "" : `<rect x="29" y="9" width="6" height="8" rx="1.5" fill="${kind === "here" ? "var(--earth-g)" : "var(--edge)"}"/><rect x="29" y="47" width="6" height="8" rx="1.5" fill="${kind === "here" ? "var(--earth-g)" : "var(--edge)"}"/>`}
      <circle cx="23" cy="32" r="4.2" fill="${hole(kind === "here" ? "var(--rx)" : "var(--ink)")}" ${off ? edge + ' stroke-width="1.5"' : ""}/>
      <circle cx="41" cy="32" r="4.2" fill="${hole(kind === "here" ? "var(--tx)" : "var(--ink)")}" ${off ? edge + ' stroke-width="1.5"' : ""}/>`;
    return inner ? g : `<svg class="socket" viewBox="0 0 64 64" style="width:${size / 16}rem;height:${size / 16}rem" aria-hidden="true">${g}</svg>`;
  }

  /** Round top value and step for a 0..max axis. */
  function scale(max) {
    const raw = Math.max(max, 1) / 6, pow = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map(n => n * pow).find(s => s >= raw);
    return { step, top: Math.ceil(max / step) * step };
  }

  /**
   * A gap in time (computer asleep, app closed) must not look like a measurement. Splits points where the pause is much
   * longer than the pauses next to it.
   */
  function runs(points) {
    const out = [[]];
    points.forEach((p, i) => {
      if (i) {
        const dt = p.t - points[i - 1].t;
        const before = i > 1 ? points[i - 1].t - points[i - 2].t : 0, after = i < points.length - 1 ? points[i + 1].t - p.t : 0;
        if (dt > 90000 && dt > 4 * Math.max(before, after)) out.push([]);
      }
      out[out.length - 1].push(p);
    });
    return out;
  }
  const path = (pts, X, y) => pts.map((p, i) => (i ? "L" : "M") + X(p.t).toFixed(1) + "," + y(p).toFixed(1)).join("");

  function spark(values, w, h) {
    if (values.length < 2) return "";
    const lo = Math.min(...values), hi = Math.max(...values), pad = Math.max(4, (hi - lo) * .15), span = hi - lo + 2 * pad;
    const at = (v, i) => [2 + i * (w - 6) / (values.length - 1), h - 2 - (v - lo + pad) / span * (h - 4)];
    const pts = values.map(at), last = pts[pts.length - 1];
    return `<svg class="spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true"><path d="M${pts.map(p => p[0].toFixed(1) + "," + p[1].toFixed(1)).join("L")}" fill="none" stroke="var(--soft)" stroke-width="1.5" stroke-linejoin="round"/><circle cx="${last[0]}" cy="${last[1]}" r="2.5" fill="var(--ink)"/></svg>`;
  }

  /**
   * History chart, drawn at the real size of its container so text is never stretched.
   * points: [{t, tx, rx, txMin, rxMin, txMax, rxMax}], opts: {axis, warn, from, to, notes:[{n, t, text}], fmt(v), unit, names:[tx, rx], lang}
   */
  function history(el, points, opts) {
    const W = Math.max(320, el.clientWidth), H = Math.max(160, el.clientHeight), L = 44, R = 12, T = 22, B = 26;
    const pw = W - L - R, ph = H - T - B, t0 = opts.from, span = Math.max(1, opts.to - opts.from);
    const { step, top } = opts.axis(Math.max(...points.map(p => Math.max(p.txMax, p.rxMax)), opts.warn * 1.2) * 1.05);
    const X = t => L + (t - t0) / span * pw, Y = v => T + ph - v / top * ph;
    const day = span > 20 * 3600e3;
    const clock = (t, sec) => new Date(t).toLocaleTimeString(opts.lang, { hour: "2-digit", minute: "2-digit", ...(sec ? { second: "2-digit" } : {}) });

    let grid = "";
    const every = ph / (top / step) < 26 ? 2 : 1;
    for (let v = 0, i = 0; v <= top; v += step, i++)
      if (i % every === 0) grid += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${L - 9}" y="${Y(v) + 4}" text-anchor="end">${opts.fmt(v)}</text>`;
    const n = W < 560 ? 3 : 5;
    for (let i = 0; i < n; i++) {
      const t = t0 + span * i / (n - 1);
      grid += `<text x="${X(t)}" y="${H - 5}" text-anchor="${i === 0 ? "start" : i === n - 1 ? "end" : "middle"}">${clock(t, span < 600e3)}</text>`;
    }
    const parts = runs(points);
    const band = (lo, hi, c) => parts.filter(r => r.length > 1 && r.some(p => p[hi] > p[lo])).map(r =>
      `<path d="${path(r, X, p => Y(p[hi]))}${[...r].reverse().map(p => "L" + X(p.t).toFixed(1) + "," + Y(p[lo]).toFixed(1)).join("")}Z" fill="${c}" opacity=".16"/>`).join("");
    const line = (k, c) => parts.map(r => r.length === 1 ? `<circle cx="${X(r[0].t)}" cy="${Y(r[0][k])}" r="2.5" fill="${c}"/>`
      : `<path d="${path(r, X, p => Y(p[k]))}" fill="none" stroke="${c}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`).join("");
    const warn = opts.warn > 0 && opts.warn < top ? `<line x1="${L}" x2="${W - R}" y1="${Y(opts.warn)}" y2="${Y(opts.warn)}" stroke="var(--bad)" stroke-width="1.25" stroke-dasharray="5 4"/>` : "";
    let edge = W;   // from right to left, so numbers of notes that are close together move aside instead of covering each other
    const flags = [...opts.notes].reverse().map(f => {
      const x = X(f.t), w = 10 + String(f.n).length * 7, at = Math.min(x, edge - w);
      edge = at - 2;
      return `<g class="flag"><line x1="${x}" x2="${x}" y1="${T - 4}" y2="${T + ph}" stroke="var(--accent)"/><rect x="${at}" y="${T - 20}" width="${w}" height="17" rx="2" fill="var(--accent)"/><text x="${at + w / 2}" y="${T - 7}" text-anchor="middle">${f.n}</text></g>`;
    }).join("");

    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${opts.label}">${grid}${band("rxMin", "rxMax", "var(--rx)")}${band("txMin", "txMax", "var(--tx)")}${warn}${line("rx", "var(--rx)")}${line("tx", "var(--tx)")}${flags}
      <g class="cross" visibility="hidden"><line y1="${T}" y2="${T + ph}" stroke="var(--ink)"/><circle class="a" r="4.5" fill="var(--tx)" stroke="var(--plate)" stroke-width="2"/><circle class="b" r="4.5" fill="var(--rx)" stroke="var(--plate)" stroke-width="2"/></g>
      <rect class="hit" x="${L}" y="0" width="${pw}" height="${T + ph}" fill="transparent"/></svg><div class="tip"></div>`;

    const hit = el.querySelector(".hit"), cross = el.querySelector(".cross"), tip = el.querySelector(".tip");
    const set = (node, attrs) => Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, v));
    hit.addEventListener("pointermove", ev => {
      const box = el.getBoundingClientRect(), t = t0 + (ev.clientX - box.left - L) / pw * span;
      const p = points.reduce((best, q) => Math.abs(q.t - t) < Math.abs(best.t - t) ? q : best);
      const x = X(p.t);
      cross.setAttribute("visibility", "visible");
      set(cross.querySelector("line"), { x1: x, x2: x });
      set(cross.querySelector(".a"), { cx: x, cy: Y(p.tx) }); set(cross.querySelector(".b"), { cx: x, cy: Y(p.rx) });
      const date = day ? new Date(p.t).toLocaleDateString(opts.lang, { weekday: "short" }) + " " : "";
      const val = (c, name, v) => `<div><span><i style="--c:var(--${c})"></i>${name}</span><b class="num">${opts.fmt(v)} ${opts.unit}</b></div>`;
      tip.innerHTML = `<div class="soft">${date}${clock(p.t, true)}</div>${val("tx", opts.names[0], p.tx)}${val("rx", opts.names[1], p.rx)}`;
      const left = x + 14 + tip.offsetWidth > W ? x - 14 - tip.offsetWidth : x + 14;
      tip.style.transform = `translate(${left}px, ${T + 6}px)`; tip.style.opacity = 1;
    });
    hit.addEventListener("pointerleave", () => { cross.setAttribute("visibility", "hidden"); tip.style.opacity = 0; });
  }

  return { socket, scale, runs, spark, history };
})();
