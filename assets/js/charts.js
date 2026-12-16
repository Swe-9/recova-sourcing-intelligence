// SVG charts and the shared tooltip. Each chart returns markup; interaction is wired by the caller through data attributes.

export const PALETTE = ["#0f6e84", "#f0b429", "#16849d", "#c2453a", "#6b7f8e", "#0a4554", "#8cc8d5", "#a15c07"];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const num = (v, d = 1) => Number(v).toFixed(d).replace(/\.0+$/, "");
const tipAttr = (text) => `data-tip="${esc(text)}"`;

// ------------------------------------------------------------------------------------------------
// Tooltip: any element with data-tip shows it on hover or keyboard focus. Lines are separated by "\n".
// ------------------------------------------------------------------------------------------------
let tipEl = null;
export function initTooltips() {
  if (tipEl) return;
  tipEl = document.createElement("div");
  tipEl.className = "chart-tip";
  tipEl.setAttribute("aria-hidden", "true"); // marks carry the same text in aria-label
  document.body.appendChild(tipEl);
  const show = (target, x, y) => {
    const lines = target.getAttribute("data-tip").split("\n");
    tipEl.innerHTML = `<b>${esc(lines[0])}</b>${lines.slice(1).map((l) => `<span>${esc(l)}</span>`).join("")}`;
    tipEl.classList.add("on");
    const r = tipEl.getBoundingClientRect();
    const left = Math.min(window.innerWidth - r.width - 8, Math.max(8, x - r.width / 2));
    const top = y - r.height - 14 < 8 ? y + 18 : y - r.height - 14;
    tipEl.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  };
  const hide = () => tipEl.classList.remove("on");
  document.addEventListener("pointermove", (e) => {
    const t = e.target.closest && e.target.closest("[data-tip]");
    if (t) show(t, e.clientX, e.clientY); else hide();
  });
  document.addEventListener("focusin", (e) => {
    const t = e.target.closest && e.target.closest("[data-tip]");
    if (!t) return hide();
    const r = t.getBoundingClientRect();
    show(t, r.left + r.width / 2, r.top);
  });
  document.addEventListener("focusout", hide);
  document.addEventListener("scroll", hide, true);
}

/** Make chart marks that carry data-key respond to click, Enter and Space. */
export function onActivate(root, selector, handler) {
  root.querySelectorAll(selector).forEach((el) => {
    el.addEventListener("click", () => handler(el.dataset.key, el));
    el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); handler(el.dataset.key, el); } });
  });
}

/** Animate numbers in elements with data-count (and optional data-format) from zero. */
export function countUp(root, format) {
  const els = root.querySelectorAll("[data-count]");
  if (!els.length) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const start = performance.now(), dur = 700;
  const targets = [...els].map((el) => ({ el, to: Number(el.dataset.count), kind: el.dataset.format || "int", final: el.textContent }));
  const step = (t) => {
    const k = Math.min(1, (t - start) / dur), e = 1 - Math.pow(1 - k, 3);
    for (const x of targets) x.el.textContent = k >= 1 ? x.final : format(x.to * e, x.kind);
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// ------------------------------------------------------------------------------------------------
// Donut
// ------------------------------------------------------------------------------------------------
export function donut({ segments, center = {}, size = 190, thickness = 26, label = "Chart", active = "" }) {
  const total = segments.reduce((s, x) => s + Math.max(0, x.value), 0);
  const r = (size - thickness) / 2, c = 2 * Math.PI * r, cx = size / 2;
  let offset = 0;
  const arcs = total ? segments.filter((x) => x.value > 0).map((x) => {
    const len = (x.value / total) * c, gap = segments.length > 1 ? Math.min(2, len / 3) : 0;
    const el = `<circle class="c-seg ${active && active !== x.key ? "dim" : ""}" cx="${cx}" cy="${cx}" r="${r}" fill="none" stroke="${x.color}" stroke-width="${thickness}"
      stroke-dasharray="${(len - gap).toFixed(2)} ${(c - len + gap).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 ${cx} ${cx})"
      style="--len:${(len - gap).toFixed(2)};--c:${c.toFixed(2)}" ${x.key !== undefined ? `data-key="${esc(x.key)}" tabindex="0" role="button"` : 'role="img"'}
      aria-label="${esc(`${x.label}: ${x.display ?? x.value}`)}" ${tipAttr(x.tip || `${x.label}\n${x.display ?? x.value}`)}></circle>`;
    offset += len;
    return el;
  }).join("") : `<circle cx="${cx}" cy="${cx}" r="${r}" fill="none" stroke="#edf0f3" stroke-width="${thickness}"></circle>`;
  return `<div class="donut-wrap"><svg class="donut" viewBox="0 0 ${size} ${size}" style="width:${size}px;height:${size}px" role="group" aria-label="${esc(label)}">${arcs}
      <text x="50%" y="47%" text-anchor="middle" class="d-value">${esc(center.value ?? "")}</text>
      <text x="50%" y="60%" text-anchor="middle" class="d-label">${esc(center.label ?? "")}</text></svg>
    <div class="legend">${segments.map((x) => `<div class="${x.key !== undefined ? "click" : ""} ${active && active !== x.key ? "dim" : ""}" ${x.key !== undefined ? `data-key="${esc(x.key)}" tabindex="0" role="button"` : ""}>
      <i style="background:${x.color}"></i><span>${esc(x.label)}</span><b>${esc(x.display ?? x.value)}</b></div>`).join("")}</div></div>`;
}

// ------------------------------------------------------------------------------------------------
// Timeline (one bar per row between two dates, with a marker for today)
// ------------------------------------------------------------------------------------------------
export function timeline({ rows, today = new Date(), label = "Timeline" }) {
  if (!rows.length) return "";
  const day = 86400000, t = (d) => Date.parse(String(d).slice(0, 10) + "T00:00:00Z");
  const now = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  let lo = Math.min(now, ...rows.map((r) => t(r.start))), hi = Math.max(now, ...rows.map((r) => t(r.end)));
  lo -= 4 * day; hi += 6 * day;
  const W = 760, L = 210, R = 14, rowH = 34, top = 26, H = top + rows.length * rowH + 8;
  const x = (ms) => L + ((ms - lo) / (hi - lo)) * (W - L - R);
  const months = [];
  for (let d = new Date(lo); d.getTime() <= hi; d.setUTCMonth(d.getUTCMonth() + 1, 1)) months.push(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
  const fmt = (ms) => new Date(ms).toLocaleDateString("en-IN", { day: "2-digit", month: "short", timeZone: "UTC" });
  const grid = months.filter((m) => m >= lo && m <= hi).map((m) => `<line x1="${x(m)}" x2="${x(m)}" y1="${top - 6}" y2="${H - 4}" class="t-grid"></line>
    <text x="${x(m) + 4}" y="${top - 10}" class="t-axis">${new Date(m).toLocaleDateString("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" })}</text>`).join("");
  const bars = rows.map((r, i) => {
    const y = top + i * rowH, s = t(r.start), e = t(r.end), left = Math.round((e - now) / day);
    const status = left < 0 ? `closed ${-left} days ago` : left === 0 ? "due today" : `${left} days left`;
    return `<g class="t-row" data-key="${esc(r.key)}" tabindex="0" role="button" aria-label="${esc(`${r.label}, bids due ${fmt(e)}`)}"
        ${tipAttr(`${r.label}\n${r.sub || ""}\nOpened ${fmt(s)} · bids due ${fmt(e)}\n${status}`)}>
      <rect x="0" y="${y}" width="${W}" height="${rowH}" class="t-hit"></rect>
      <text x="8" y="${y + 15}" class="t-label">${esc(r.label.length > 30 ? `${r.label.slice(0, 29)}…` : r.label)}</text>
      <text x="8" y="${y + 28}" class="t-sub">${esc(r.sub || "")}</text>
      <rect x="${x(s)}" y="${y + 9}" width="${Math.max(6, x(e) - x(s))}" height="16" rx="4" fill="${r.color}" class="c-grow"></rect>
      <circle cx="${x(e)}" cy="${y + 17}" r="4.5" fill="#fff" stroke="${r.color}" stroke-width="2.5"></circle></g>`;
  }).join("");
  return `<svg class="timeline" viewBox="0 0 ${W} ${H}" role="group" aria-label="${esc(label)}">${grid}${bars}
    <line x1="${x(now)}" x2="${x(now)}" y1="${top - 4}" y2="${H - 4}" class="t-today"></line>
    <text x="${x(now)}" y="${H}" text-anchor="middle" class="t-today-label">Today</text></svg>`;
}

// ------------------------------------------------------------------------------------------------
// Scatter / bubble chart with an optional horizontal reference line
// ------------------------------------------------------------------------------------------------
export function scatter({ points, xFmt = (v) => num(v), yFmt = (v) => num(v), xLabel = "", yLabel = "", refY = null, refLabel = "", label = "Chart" }) {
  const W = 520, H = 300, L = 54, R = 18, T = 16, B = 44;
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y).concat(refY ?? []);
  let x0 = Math.min(...xs), x1 = Math.max(...xs);
  const pad = (x1 - x0) * 0.18 || x0 * 0.1 || 1; x0 -= pad; x1 += pad;
  const y1 = 100, lowY = Math.max(0, Math.floor((Math.min(...ys) - 5) / 10) * 10);
  const step = [5, 10, 20, 25, 50].find((st) => (y1 - lowY) / st <= 5) || 50, y0 = y1 - step * Math.ceil((y1 - lowY) / step);
  const sx = (v) => L + ((v - x0) / (x1 - x0)) * (W - L - R), sy = (v) => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
  const yt = []; for (let v = y0; v <= y1 + 0.01; v += step) yt.push(v);
  const xt = [0, 1, 2, 3].map((i) => x0 + ((x1 - x0) * (i + 0.5)) / 4);
  return `<svg class="scatter" viewBox="0 0 ${W} ${H}" role="group" aria-label="${esc(label)}">
    <rect x="${sx(x0)}" y="${sy(y1)}" width="${(W - L - R) / 2}" height="${(H - T - B) / 2}" class="s-zone"></rect>
    <text x="${sx(x0) + 8}" y="${sy(y1) + 16}" class="s-zone-label">Lower cost, higher compliance</text>
    ${yt.map((v) => `<line x1="${L}" x2="${W - R}" y1="${sy(v)}" y2="${sy(v)}" class="s-grid"></line><text x="${L - 8}" y="${sy(v) + 4}" text-anchor="end" class="s-axis">${num(v, 0)}</text>`).join("")}
    ${xt.map((v) => `<text x="${sx(v)}" y="${H - B + 18}" text-anchor="middle" class="s-axis">${esc(xFmt(v))}</text>`).join("")}
    ${refY !== null ? `<line x1="${L}" x2="${W - R}" y1="${sy(refY)}" y2="${sy(refY)}" class="s-ref"></line><text x="${W - R}" y="${sy(refY) - 6}" text-anchor="end" class="s-ref-label">${esc(refLabel)}</text>` : ""}
    <text x="${(L + W - R) / 2}" y="${H - 6}" text-anchor="middle" class="s-title">${esc(xLabel)}</text>
    <text transform="translate(14 ${(T + H - B) / 2}) rotate(-90)" text-anchor="middle" class="s-title">${esc(yLabel)}</text>
    ${points.map((p) => `<g class="s-pt" ${p.key !== undefined ? `data-key="${esc(p.key)}" tabindex="0" role="button"` : ""} aria-label="${esc(`${p.label}: ${xFmt(p.x)}, ${yFmt(p.y)}`)}" ${tipAttr(p.tip || `${p.label}\n${xFmt(p.x)} · ${yFmt(p.y)}`)}>
      <circle cx="${sx(p.x)}" cy="${sy(p.y)}" r="${p.r || 10}" fill="${p.color}" fill-opacity=".85" stroke="#fff" stroke-width="2" class="c-pop"></circle>
      ${p.ring ? `<circle cx="${sx(p.x)}" cy="${sy(p.y)}" r="${(p.r || 10) + 5}" fill="none" stroke="${p.color}" stroke-width="2" stroke-dasharray="3 3"></circle>` : ""}
      <text x="${sx(p.x)}" y="${sy(p.y) - (p.r || 10) - 7}" text-anchor="middle" class="s-label">${esc(p.short || p.label)}</text></g>`).join("")}</svg>`;
}

// ------------------------------------------------------------------------------------------------
// Radar chart (values 0-100), with series that can be switched on and off from the legend
// ------------------------------------------------------------------------------------------------
export function radar({ axes, series, label = "Chart", hidden = new Set() }) {
  const S = 300, c = S / 2, R = 104, n = axes.length;
  const pt = (i, v) => { const a = -Math.PI / 2 + (2 * Math.PI * i) / n; return [c + Math.cos(a) * R * (v / 100), c + Math.sin(a) * R * (v / 100)]; };
  const ring = (v) => axes.map((_, i) => pt(i, v).map((z) => z.toFixed(1)).join(",")).join(" ");
  return `<div class="radar-wrap"><svg class="radar" viewBox="0 0 ${S} ${S}" role="group" aria-label="${esc(label)}">
    ${[25, 50, 75, 100].map((v) => `<polygon points="${ring(v)}" class="r-ring"></polygon>`).join("")}
    ${axes.map((a, i) => { const [x, y] = pt(i, 100), [lx, ly] = pt(i, 122); return `<line x1="${c}" y1="${c}" x2="${x}" y2="${y}" class="r-axis"></line>
      <text x="${lx}" y="${ly + 4}" text-anchor="${Math.abs(lx - c) < 8 ? "middle" : lx > c ? "start" : "end"}" class="r-label">${esc(a)}</text>`; }).join("")}
    ${series.map((s) => `<g class="r-series ${hidden.has(s.name) ? "off" : ""}" data-series="${esc(s.name)}">
      <polygon points="${s.values.map((v, i) => pt(i, v || 0).map((z) => z.toFixed(1)).join(",")).join(" ")}" fill="${s.color}" fill-opacity=".14" stroke="${s.color}" stroke-width="2.2" class="c-pop"></polygon>
      ${s.values.map((v, i) => { const [x, y] = pt(i, v || 0); return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4" fill="${s.color}" ${tipAttr(`${s.name}\n${axes[i]}: ${num(v || 0)} / 100`)}></circle>`; }).join("")}</g>`).join("")}</svg>
    <div class="radar-legend">${series.map((s) => `<button type="button" class="chip ${hidden.has(s.name) ? "" : "on"}" data-series="${esc(s.name)}" aria-pressed="${!hidden.has(s.name)}">
      <i style="background:${s.color}"></i>${esc(s.name)}</button>`).join("")}</div></div>`;
}

// ------------------------------------------------------------------------------------------------
// Waterfall: a starting total, steps up or down, and running or final totals
// ------------------------------------------------------------------------------------------------
export function waterfall({ steps, fmt = (v) => num(v), label = "Chart" }) {
  const W = 1100, H = 290, L = 12, R = 12, T = 24, B = 58, n = steps.length, slot = (W - L - R) / n, bw = Math.min(72, slot * 0.5);
  let run = 0;
  const bars = steps.map((s) => {
    let from, to;
    if (s.kind === "start" || s.kind === "total") { from = 0; to = s.kind === "total" && s.value === undefined ? run : s.value; run = to; }
    else { from = run; to = run + s.value; run = to; }
    return { ...s, from, to };
  });
  // Steps are often small next to the totals, so the scale starts just below the lowest running total.
  const vmax = Math.max(...bars.flatMap((b) => [b.from, b.to]));
  const moves = bars.filter((b) => b.kind !== "start" && b.kind !== "total").flatMap((b) => [b.from, b.to]);
  const lowest = moves.length ? Math.min(...moves, ...bars.map((b) => b.to)) : 0;
  const floor = Math.max(0, lowest - Math.max((vmax - lowest) * 1.2, vmax * 0.02));
  const sy = (v) => T + (1 - (v - floor) / (vmax - floor || 1)) * (H - T - B);
  return `<svg class="waterfall" viewBox="0 0 ${W} ${H}" role="group" aria-label="${esc(label)}">
    <line x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}" class="w-base"></line>
    ${bars.map((b, i) => {
      const lo = Math.max(floor, Math.min(b.from, b.to)), hi = Math.max(b.from, b.to);
      const cx = L + slot * i + slot / 2, y = sy(hi), h = Math.max(2, sy(lo) - sy(hi));
      const color = b.color || (b.kind === "start" || b.kind === "total" ? "#0a4554" : b.value >= 0 ? "#c2453a" : "#157347");
      const shown = b.kind === "start" || b.kind === "total" ? fmt(b.to) : `${b.value >= 0 ? "+" : "−"}${fmt(Math.abs(b.value))}`;
      const words = String(b.label).split(" "), lines = [];
      for (const w of words) { if (lines.length && (lines[lines.length - 1] + " " + w).length <= 14) lines[lines.length - 1] += ` ${w}`; else lines.push(w); }
      return `<g ${tipAttr(`${b.label}\n${shown}${b.note ? `\n${b.note}` : ""}`)} tabindex="0" aria-label="${esc(`${b.label}: ${shown}`)}">
        ${i < n - 1 ? `<line x1="${cx + bw / 2}" x2="${cx + slot - bw / 2}" y1="${sy(b.to)}" y2="${sy(b.to)}" class="w-link"></line>` : ""}
        <rect x="${cx - bw / 2}" y="${y}" width="${bw}" height="${h}" rx="3" fill="${color}" class="c-rise"></rect>
        <text x="${cx}" y="${y - 6}" text-anchor="middle" class="w-value">${esc(shown)}</text>
        ${lines.slice(0, 3).map((l, k) => `<text x="${cx}" y="${H - B + 16 + k * 13}" text-anchor="middle" class="w-label">${esc(l)}</text>`).join("")}</g>`;
    }).join("")}</svg>${floor > 0 ? `<div class="w-foot">The scale starts at ${esc(fmt(floor))} so that small steps stay visible.</div>` : ""}`;
}

// ------------------------------------------------------------------------------------------------
// Horizontal stacked bars with clickable rows
// ------------------------------------------------------------------------------------------------
export function stackRows({ rows, segs, fmt = (v) => num(v, 0), active = "" }) {
  const max = Math.max(1, ...rows.map((r) => segs.reduce((s, g) => s + (r.values[g.key] || 0), 0)));
  return `<div class="stack-rows">${rows.map((r) => {
    const total = segs.reduce((s, g) => s + (r.values[g.key] || 0), 0);
    return `<div class="sr ${active && active !== r.key ? "dim" : ""} ${active === r.key ? "sel" : ""}" data-key="${esc(r.key)}" tabindex="0" role="button" aria-pressed="${active === r.key}"
        ${tipAttr(`${r.label}\n${segs.filter((g) => r.values[g.key]).map((g) => `${g.label}: ${fmt(r.values[g.key])}`).join("\n")}`)}>
      <span class="sr-label">${esc(r.label)}</span>
      <span class="sr-track">${segs.map((g) => (r.values[g.key] ? `<span class="c-grow" style="width:${(r.values[g.key] / max) * 100}%;background:${g.color}"></span>` : "")).join("")}</span>
      <b class="sr-total">${esc(fmt(total))}</b></div>`;
  }).join("")}</div>
  <div class="chart-legend">${segs.map((g) => `<span><i style="background:${g.color}"></i>${esc(g.label)}</span>`).join("")}</div>`;
}
