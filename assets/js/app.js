// Recova Sourcing Intelligence - application shell, routing and views.
import * as store from "./store.js";
import { analyse, mergedSettings } from "./engine.js";
import { answer, DEFAULT_GEMINI_MODEL, ASSISTANT_DEFAULTS, hasSavedSettings, listModels, assistantOn, assistantLabel, loadSettings, companyAccountStatus, saveSettings, testConnection } from "./assistant.js";
import { buildReport, downloadBlob, exportJson, exportPdfFile, exportXlsx } from "./report.js";
import { BRAND, CATEGORIES, EVENT_STATUSES, WORKSPACE_URL } from "./config.js";
import { fetchRetry, shortMoney } from "./utils.js";
import { countUp, initTooltips, onActivate } from "./charts.js";
import { createTour } from "./tour.js";
import { bidCalendar, complianceDonut, costWaterfall, CRITERIA, discrepancyBars, priceTechScatter, savingsWaterfall, scoreRadar, statusDonut, whatIf } from "./visuals.js";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const state = {
  route: { view: "events" }, projects: [], project: null, documents: [], analysis: null, messages: [], report: null,
  service: loadSettings(), company: { configured: false }, priceMode: "rate", techFilter: "all", statusFilter: "",
  evQuery: "", evSort: { key: "", dir: 1 }, renderSeq: 0, radarHidden: new Set(), costVendor: null,
  disc: { severity: new Set(["high", "medium", "low"]), vendor: "", category: "", q: "" },
};
const ACCEPT = ".pdf,.xlsx,.xlsm,.xls,.csv,.tsv,.docx,.txt,.md";
const TYPE_LABEL = { boq: "BOQ", quotation: "Quotation", specification: "Specification", other: "Other" };
const TABS = [["summary", "Summary"], ["documents", "Documents"], ["commercial", "Commercial"], ["technical", "Technical"],
  ["discrepancies", "Discrepancies"], ["savings", "Savings"], ["ask", "Ask"], ["report", "Report"], ["criteria", "Settings"]];
const TODAY = new Date();

// ------------------------------------------------------------------------------------------------
// Icons (inline SVG, 24px grid)
// ------------------------------------------------------------------------------------------------
const ICONS = {
  events: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  plug: '<path d="M9 2v5M15 2v5M6 7h12v4a6 6 0 0 1-12 0zM12 17v5"/>',
  db: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
  chevron: '<path d="M9 6l6 6-6 6"/>',
  upload: '<path d="M12 15V3M7 8l5-5 5 5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.9-3M4 4v4h4M4 13a8 8 0 0 0 14.9 3M20 20v-4h-4"/>',
  spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M6 6l1 14a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-14"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  minus: '<path d="M6 12h12"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  print: '<path d="M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v7H6z"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  msg: '<path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  play: '<circle cx="12" cy="12" r="9"/><path d="M10 8.5v7l5.5-3.5z"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
};
const icon = (n, cls = "") => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] || ""}</svg>`;

// ------------------------------------------------------------------------------------------------
// Helpers
// ------------------------------------------------------------------------------------------------
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
function money(v, ccy) {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return "—";
  ccy = ccy || (state.analysis && state.analysis.base_currency) || "INR";
  try { return new Intl.NumberFormat(ccy === "INR" ? "en-IN" : "en-US", { style: "currency", currency: ccy, maximumFractionDigits: 0 }).format(v); } catch (_) { return `${ccy} ${Math.round(v).toLocaleString()}`; }
}
const fmt = (v, d = 1) => (v === null || v === undefined || Number.isNaN(Number(v)) ? "—" : Number(v).toLocaleString("en-IN", { maximumFractionDigits: d }));
const pct = (v, d = 1) => (v === null || v === undefined ? "—" : `${Number(v).toFixed(d)}%`);
const badge = (cls, text, plain = false) => `<span class="badge b-${esc(cls)} ${plain ? "plain" : ""}">${esc(text)}</span>`;
const statusBadge = (s) => `<span class="badge status-${esc((s || "Draft").toLowerCase().replace(/\s+/g, "-"))}">${esc(s || "Draft")}</span>`;
const vkey = (id) => String(id);
const dateFmt = (iso) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—");
const daysBetween = (iso) => Math.round((Date.parse(iso) - Date.UTC(TODAY.getFullYear(), TODAY.getMonth(), TODAY.getDate())) / 86400000);
const initials = (s) => String(s || "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("");
const plural = (n, w, p = `${w}s`) => `${n} ${n === 1 ? w : p}`;
function scoreBar(v) {
  if (v === null || v === undefined) return '<span class="muted">—</span>';
  const c = v >= 80 ? "ok" : v >= 60 ? "warn" : "bad";
  return `<div class="score-cell"><div class="bar ${c}"><span style="width:${Math.max(2, Math.min(100, v))}%"></span></div><b>${fmt(v)}</b></div>`;
}
function toast(msg, kind = "", action = null) {
  const el = document.createElement("div");
  el.className = `toast ${kind}`;
  el.innerHTML = `<span>${esc(msg)}</span>`;
  if (action) {
    const b = document.createElement("button");
    b.className = "toast-action"; b.textContent = action.label;
    b.onclick = () => { el.remove(); action.onClick(); };
    el.appendChild(b);
  }
  $("#toast-root").appendChild(el);
  setTimeout(() => el.remove(), action ? 12000 : kind === "error" ? 7000 : 3500);
}

/** When the assistant cannot help, explain why and offer to switch to the user's own key. */
function offerOwnKey(text, onDone) {
  toast(text, "error", { label: serviceMode() === "personal" ? "Change API key" : "Use your own API key", onClick: () => assistantDialog(onDone, "personal") });
}
const ownKeyButton = () => `<button type="button" class="link-btn" data-own-key>${serviceMode() === "personal" ? "Change your API key" : "Use your own API key"}</button>`;
function bindOwnKey(root, onDone) {
  $$("[data-own-key]", root).forEach((b) => (b.onclick = () => assistantDialog(onDone, "personal")));
}
let modalSeq = 0;
function modal({ title, body, foot = "", wide = false, narrow = false, onClose }) {
  const root = document.createElement("div");
  const titleId = `modal-title-${++modalSeq}`, opener = document.activeElement;
  root.className = "modal-backdrop";
  root.innerHTML = `<div class="modal ${wide ? "wide" : narrow ? "narrow" : ""}" role="dialog" aria-modal="true" aria-labelledby="${titleId}"><div class="modal-head"><h3 id="${titleId}">${title}</h3><button class="x-btn" aria-label="Close">×</button></div>
    <div class="modal-body">${body}</div>${foot ? `<div class="modal-foot">${foot}</div>` : ""}</div>`;
  const focusables = () => $$('button:not([disabled]), [href], input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])', root)
    .filter((x) => x.offsetParent !== null);
  const onKey = (e) => {
    if (e.key === "Escape") { e.stopPropagation(); close(); }
    if (e.key === "Tab") {
      const f = focusables(); if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    }
  };
  let closed = false;
  const close = () => {
    if (closed) return; closed = true;
    root.remove(); document.removeEventListener("keydown", onKey, true);
    if (opener && opener.focus && document.contains(opener)) opener.focus();
    if (onClose) onClose();
  };
  document.addEventListener("keydown", onKey, true);
  root.addEventListener("mousedown", (e) => { if (e.target === root) close(); });
  $(".x-btn", root).onclick = close;
  $("#modal-root").appendChild(root);
  const first = $(".modal-body input:not([type=radio]):not([type=hidden]), .modal-body select, .modal-body textarea", root) || $(".modal-foot .btn-primary, .modal-foot .btn-danger", root);
  (first || $(".x-btn", root)).focus();
  return { el: root, close };
}
/** Styled replacement for window.confirm. Resolves true when the user confirms. */
function confirmDialog({ title, body, ok = "Confirm", danger = false }) {
  return new Promise((resolve) => {
    let result = false;
    const m = modal({ title: esc(title), narrow: true, body: `<p>${body}</p>`, onClose: () => resolve(result),
      foot: `<button class="btn btn-secondary" data-r="0">Cancel</button><button class="btn ${danger ? "btn-danger solid" : "btn-primary"}" data-r="1">${esc(ok)}</button>` });
    $$("[data-r]", m.el).forEach((b) => (b.onclick = () => { result = b.dataset.r === "1"; m.close(); }));
    if (danger) $('[data-r="0"]', m.el).focus();
  });
}
async function busy(fn, okMsg) {
  try { const r = await fn(); if (okMsg) toast(okMsg, "ok"); return r; } catch (e) { toast(e.message || String(e), "error"); throw e; }
}
/** Like busy(), but reports failure as false instead of throwing. */
const attempt = (fn, okMsg) => busy(fn, okMsg).then(() => true, () => false);
function md(src) {
  const lines = esc(src).split("\n");
  const inline = (s) => s.replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/(^|[\s(])_(.+?)_(?=[\s).,:;]|$)/g, "$1<i>$2</i>")
    .replace(/(^|[\s(])\*(?!\s)(.+?)\*(?=[\s).,:;]|$)/g, "$1<i>$2</i>").replace(/`(.+?)`/g, "<code>$1</code>");
  const isRow = (l) => /^\s*\|.*\|\s*$/.test(l), isBullet = (l) => /^\s*[-*•]\s+/.test(l), isNum = (l) => /^\s*\d+[.)]\s+/.test(l);
  const isHr = (l) => /^\s*([-*_])(\s*\1){2,}\s*$/.test(l), isHead = (l) => /^#{1,4}\s/.test(l);
  let html = "", i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (isRow(line)) {
      const rows = [];
      while (i < lines.length && isRow(lines[i])) rows.push(lines[i++]);
      const cells = (r) => r.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
      const body = rows.filter((r) => !/^\s*\|[\s\-:|]+\|\s*$/.test(r));
      html += `<div class="table-wrap"><table><thead><tr>${cells(body[0]).map((c) => `<th>${inline(c)}</th>`).join("")}</tr></thead><tbody>${body.slice(1)
        .map((r) => `<tr>${cells(r).map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
      continue;
    }
    if (isHr(line)) { html += "<hr>"; i++; continue; }
    if (isBullet(line) || isNum(line)) {
      const ordered = isNum(line);
      let items = "";
      while (i < lines.length && (isBullet(lines[i]) || isNum(lines[i]) || (!lines[i].trim() && i + 1 < lines.length && (isBullet(lines[i + 1]) || isNum(lines[i + 1]))))) {
        const l = lines[i++];
        if (l.trim()) items += `<li${l.match(/^\s*/)[0].length >= 2 ? ' style="margin-left:18px"' : ""}>${inline(l.replace(/^\s*([-*•]|\d+[.)])\s+/, ""))}</li>`;
      }
      html += ordered ? `<ol>${items}</ol>` : `<ul>${items}</ul>`;
      continue;
    }
    if (isHead(line)) { html += `<h4>${inline(line.replace(/^#+\s/, ""))}</h4>`; i++; continue; }
    if (!line.trim()) { i++; continue; }
    const para = [];
    while (i < lines.length && lines[i].trim() && !isRow(lines[i]) && !isBullet(lines[i]) && !isNum(lines[i]) && !isHead(lines[i]) && !isHr(lines[i])) para.push(lines[i++]);
    html += `<p>${inline(para.join("<br>"))}</p>`;
  }
  return html;
}
function stackedBars(rows, segs, { valueFmt = (v) => money(v), totalLabel } = {}) {
  const sums = rows.map((r) => segs.reduce((s, g) => s + Math.max(0, r.values[g.key] || 0), 0));
  const max = Math.max(1, ...sums);
  const body = rows.map((r, i) => `<div class="hbar"><div class="hbar-label" title="${esc(r.label)}">${esc(r.label)}</div>
    <div class="hbar-track">${segs.map((g) => { const v = Math.max(0, r.values[g.key] || 0); return v > 0 ? `<span style="width:${(v / max) * 100}%;background:${g.color}" title="${esc(g.label)}: ${esc(valueFmt(v))}"></span>` : ""; }).join("")}</div>
    <div class="hbar-total">${esc(totalLabel ? totalLabel(r) : valueFmt(r.total ?? sums[i]))}</div></div>`).join("");
  return `<div class="hbars">${body}</div><div class="chart-legend">${segs.map((g) => `<span><i style="background:${g.color}"></i>${esc(g.label)}</span>`).join("")}</div>`;
}
const slug = (t) => String(t).toLowerCase().replace(/<[^>]+>/g, "").replace(/&[a-z]+;/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const panel = (title, body, { sub = "", actions = "", flush = false, cls = "", id = "" } = {}) =>
  `<section class="panel ${cls}" id="${id || `p-${slug(title)}`}"><div class="panel-head"><h2>${title}${sub ? `<span class="sub">${sub}</span>` : ""}</h2>${actions ? `<div class="row">${actions}</div>` : ""}</div><div class="panel-body ${flush ? "flush" : ""}">${body}</div></section>`;
const note = (text) => `<div class="table-note">${text}</div>`;
const oneLine = (v) => String(v).replace(/\s*[\r\n]+\s*/g, " ");
/** Grow `textarea.fit` boxes to show all of their text. They stay single-line: Enter is ignored and pasted line breaks are joined on save. */
function fitText(root) {
  $$("textarea.fit", root).forEach((t) => {
    t.addEventListener("input", () => fitBox(t));
    t.addEventListener("keydown", (e) => { if (e.key === "Enter") e.preventDefault(); });
  });
  requestAnimationFrame(() => $$("textarea.fit", root).forEach(fitBox));
}
function fitBox(t) {
  if (!t.offsetParent) return; // not laid out yet; keeps its one-row height
  t.style.height = "auto";
  t.style.height = `${t.scrollHeight + t.offsetHeight - t.clientHeight}px`;
}
window.addEventListener("resize", () => $$("textarea.fit").forEach(fitBox));

// ------------------------------------------------------------------------------------------------
// Assistant access: company account (server key), personal key (this browser) or off
// ------------------------------------------------------------------------------------------------
const PERSONAL_KEY = "recova.personalKey";
const loadPersonal = () => { try { return JSON.parse(localStorage.getItem(PERSONAL_KEY) || "null"); } catch (_) { return null; } };
const savePersonal = (p) => { return p ? localStorage.setItem(PERSONAL_KEY, JSON.stringify(p)) : localStorage.removeItem(PERSONAL_KEY); };
const personalConfig = (p) => ({ ...ASSISTANT_DEFAULTS, doc_reading: state.service.doc_reading || "fallback", provider: p.provider, api_key: p.api_key,
  model: p.model || (p.provider === "gemini" ? DEFAULT_GEMINI_MODEL : "gpt-4o-mini"), base_url: p.provider === "openai" ? "https://api.openai.com/v1" : "" });
function serviceConfig() {
  const s = state.service;
  if (s.provider === "company") return state.company.configured && !needsCode() ? { ...s, model: s.model || state.company.model || "" } : { ...s, provider: "off" };
  return s;
}
function serviceMode() {
  const p = state.service.provider;
  if (p === "company") return "company";
  if (p === "gemini" || (p === "openai" && state.service.api_key)) return "personal";
  if (p === "off") return "off";
  return "custom";
}
/** The server asks for an access code and this browser has not saved one. */
const needsCode = () => state.service.provider === "company" && !!state.company.access_code_required && !state.service.access_code;
function applySettings(cfg) { state.service = cfg; saveSettings(cfg); state.report = null; }

function assistantDialog(onDone, preselect) {
  const saved = loadPersonal(), px = state.company;
  let sel = preselect || (serviceMode() === "custom" ? "off" : serviceMode());
  const m = modal({ title: "Assistant",
    body: `<p class="muted small" style="margin:0">The assistant answers questions, reads unstructured documents and drafts report summaries.</p>
      <div class="svc-opts">
        ${[["company", "Company account", px.configured ? "No setup needed" : "Not available"], ["personal", "Personal API key", "Google Gemini or OpenAI"], ["off", "Off", "Standard analysis only"]]
          .map(([v, t, s]) => `<label class="svc-opt ${v === "company" && !px.configured ? "disabled" : ""}"><input type="radio" name="svcmode" value="${v}" ${v === "company" && !px.configured ? "disabled" : ""}/><span><b>${t}</b><small>${s}</small></span></label>`).join("")}
      </div>
      <div id="ac-form" class="pk-form hidden">
        <label class="field">Access code<input type="password" id="ac-code" autocomplete="off" spellcheck="false" placeholder="${state.service.access_code ? "Saved in this browser" : "Provided by your administrator"}" /></label>
        <p class="small muted" style="margin:10px 0 0">The company account is protected. The code is stored only in this browser.</p>
      </div>
      <div id="pk-form" class="pk-form hidden">
        <div class="form-grid" style="grid-template-columns:160px minmax(0,1fr)">
          <label class="field">Provider<select id="pk-provider"><option value="gemini">Google Gemini</option><option value="openai">OpenAI</option></select></label>
          <label class="field">API key<input type="password" id="pk-key" autocomplete="off" spellcheck="false" placeholder="${saved ? `Saved key ending ${esc(saved.api_key.slice(-4))}` : "Paste your API key"}" /></label>
        </div>
        <p class="small muted" style="margin:10px 0 0">Stored only in this browser. Requests go directly to the provider. No key yet? <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">Get a free Gemini key</a>.${saved ? ' <a href="#" id="pk-remove">Remove saved key</a>' : ""}</p>
      </div><div id="pk-msg"></div>`,
    foot: '<button class="btn btn-secondary" id="as-cancel">Cancel</button><button class="btn btn-primary" id="as-save">Save</button>' });
  const sync = () => {
    $$('input[name="svcmode"]', m.el).forEach((r) => { r.checked = r.value === sel; r.closest(".svc-opt").classList.toggle("active", r.value === sel); });
    $("#pk-form", m.el).classList.toggle("hidden", sel !== "personal");
    $("#ac-form", m.el).classList.toggle("hidden", sel !== "company" || !px.access_code_required);
    $("#pk-msg", m.el).innerHTML = "";
  };
  if (saved) $("#pk-provider", m.el).value = saved.provider;
  $$('input[name="svcmode"]', m.el).forEach((r) => (r.onchange = () => { sel = r.value; sync(); }));
  sync();
  $("#as-cancel", m.el).onclick = m.close;
  if ($("#pk-remove", m.el)) $("#pk-remove", m.el).onclick = (e) => {
    e.preventDefault(); savePersonal(null);
    if (serviceMode() === "personal") applySettings({ ...ASSISTANT_DEFAULTS, provider: px.configured ? "company" : "off" });
    toast("Personal key removed", "ok"); m.close(); onDone && onDone();
  };
  $("#as-save", m.el).onclick = async (e) => {
    const btn = e.currentTarget;
    if (sel === "company") {
      const cfg = { ...ASSISTANT_DEFAULTS, doc_reading: state.service.doc_reading, provider: "company", access_code: $("#ac-code", m.el).value.trim() || state.service.access_code || "" };
      if (px.access_code_required) {
        if (!cfg.access_code) { $("#pk-msg", m.el).innerHTML = '<div class="callout">Enter the access code.</div>'; return; }
        btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Checking';
        const r = await testConnection({ ...cfg, model: px.model || "" });
        btn.disabled = false; btn.textContent = "Save";
        if (!r.ok) { $("#pk-msg", m.el).innerHTML = `<div class="callout err">${/access code/i.test(r.message) ? "The access code is not correct." : `The company account could not be reached. ${esc(r.message)}`}</div>`; return; }
      }
      applySettings(cfg);
    }
    else if (sel === "off") applySettings({ ...ASSISTANT_DEFAULTS, doc_reading: state.service.doc_reading, provider: "off" });
    else {
      const prov = $("#pk-provider", m.el).value;
      const key = $("#pk-key", m.el).value.trim() || (saved && saved.provider === prov ? saved.api_key : "");
      if (!key) { $("#pk-msg", m.el).innerHTML = '<div class="callout">Enter an API key.</div>'; return; }
      const p = { provider: prov, api_key: key, model: saved && saved.provider === prov && saved.api_key === key ? saved.model || "" : "" };
      btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Verifying';
      const r = await testConnection(personalConfig(p));
      btn.disabled = false; btn.textContent = "Save";
      if (!r.ok) { $("#pk-msg", m.el).innerHTML = `<div class="callout">Key could not be verified. ${esc(r.message)}</div>`; return; }
      savePersonal(p); applySettings(personalConfig(p));
    }
    toast("Assistant settings saved", "ok"); m.close(); onDone && onDone();
  };
}

// ------------------------------------------------------------------------------------------------
// Routing and shell
// ------------------------------------------------------------------------------------------------
function parseRoute() {
  const parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
  if (parts[0] === "event" && parts[1]) return { view: "event", id: parts[1], tab: TABS.some(([k]) => k === parts[2]) ? parts[2] : "summary" };
  if (parts[0] === "admin" && ["integrations", "data"].includes(parts[1] || "integrations")) return { view: parts[1] === "data" ? "data" : "integrations" };
  if (!parts.length || parts[0] === "events") return { view: "events" };
  if (parts[0] === "tour") return { view: "tour" };
  return { view: "notfound" };
}
const go = (hash) => { if (location.hash === hash) route(); else location.hash = hash; };

async function route() {
  const seq = ++state.renderSeq;
  state.route = parseRoute();
  if (state.route.view === "tour") { history.replaceState(null, "", "#/events"); state.route = { view: "events" }; setTimeout(() => startTour(), 0); }
  const r = state.route;
  if (r.view === "event" && (!state.project || state.project.id !== r.id)) {
    const ok = await loadEvent(r.id);
    if (seq !== state.renderSeq) return;
    if (!ok) { toast("Sourcing event not found", "error"); return go("#/events"); }
  }
  renderShell();
  const view = $("#view");
  if (r.view === "events") renderEvents(view);
  else if (r.view === "integrations") renderIntegrations(view);
  else if (r.view === "data") renderDataSettings(view);
  else if (r.view === "notfound") renderNotFound(view);
  else renderEvent(view);
  view.dataset.route = location.hash || "#/events";
  window.scrollTo(0, 0);
}

function renderShell() {
  const r = state.route;
  const item = (href, label, active, extra = "") => `<a class="nav-item ${active ? "active" : ""}" href="${href}" ${active ? 'aria-current="page"' : ""}>${label}${extra}</a>`;
  $("#nav").innerHTML = item("#/events", "Sourcing events", r.view === "events" || r.view === "event", `<span class="count">${state.projects.length || ""}</span>`)
    + item("#/admin/integrations", "Integrations", r.view === "integrations") + item("#/admin/data", "Data &amp; backup", r.view === "data")
    + `<button type="button" class="nav-item nav-tour" id="tour-start">${icon("play", "sm")}Product tour</button>`;
  $("#tour-start").onclick = () => startTour();
  document.title = `${r.view === "event" && state.project ? `${state.project.code || state.project.name} · ` : ""}${BRAND.product} · ${BRAND.company}`;
}

const crumbs = (...parts) => `<nav class="crumbs" aria-label="Breadcrumb">${parts.map((x, i) => (i === parts.length - 1 ? `<span class="cur" aria-current="page">${x}</span>`
  : `${Array.isArray(x) ? `<a href="${x[0]}">${x[1]}</a>` : `<span>${x}</span>`}${icon("chevron")}`)).join("")}</nav>`;

function renderNotFound(el) {
  el.innerHTML = `<div class="page"><div class="notfound empty">${icon("search", "big")}<h1>Page not found</h1><p class="muted">The address may be mistyped, or the item may have been removed.</p>
    <div class="actions"><a class="btn btn-primary" href="#/events">Go to sourcing events</a></div></div></div>`;
}

function renderStatic() {
  $("#brand-name").textContent = BRAND.wordmark;
  $("#brand-sub").textContent = BRAND.product;
  $("#org").innerHTML = `<div class="who">${esc(BRAND.department)}<small>${esc(BRAND.legalName)}</small></div><div class="av">${esc(initials(BRAND.department))}</div>`;
  $("#app-footer").innerHTML = `<span>© ${BRAND.year} ${esc(BRAND.legalName)} · Internal use only</span><span>${esc(BRAND.product)} ${esc(BRAND.version)}</span>`;
}

// ------------------------------------------------------------------------------------------------
// Data
// ------------------------------------------------------------------------------------------------
async function loadProjects() { state.projects = await store.listProjects(); }

/** Closed events are evaluated as at their award date, so offer validity is not re-flagged afterwards. */
const evalDate = (p) => (["Awarded", "Closed"].includes(p.status) && (p.awarded_on || p.updated_at) ? new Date(p.awarded_on || p.updated_at) : new Date());

/** Summary kept on the event record for the register and the attention list. */
function buildCache(project, a) {
  const s = a.summary;
  const validity = [];
  for (const v of a.vendors) {
    const t = v.terms;
    let until = t.valid_until || null;
    if (!until && t.quote_date && t.validity_days) { const d = new Date(`${t.quote_date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + t.validity_days); until = d.toISOString().slice(0, 10); }
    if (until && daysBetween(until) <= 14) validity.push({ vendor: v.name, until, days: daysBetween(until) });
  }
  return { quotations: s.quotations, documents: s.documents, recommended_vendor: s.recommended_vendor, recommended_cost: s.recommended_cost, budget: s.estimate_total,
    high: s.discrepancies.high, savings: s.addressable_savings, currency: a.base_currency, validity, has_boq: s.boq_documents > 0, has_spec: s.specifications > 0 };
}

async function loadEvent(id) {
  const [p, docs, msgs] = await Promise.all([store.getProject(id), store.listDocuments(id), store.listMessages(id)]);
  if (!p) return false;
  if (!state.project || state.project.id !== p.id) resetEventFilters();
  state.project = p; state.documents = docs; state.messages = msgs;
  recompute();
  return true;
}

/** Filters inside an event belong to that event; the register's filters survive navigation until data is replaced. */
function resetEventFilters() {
  state.priceMode = "rate"; state.techFilter = "all"; state.radarHidden = new Set(); state.costVendor = null;
  state.disc = { severity: new Set(["high", "medium", "low"]), vendor: "", category: "", q: "" };
}
function resetFilters() {
  resetEventFilters();
  state.evQuery = ""; state.statusFilter = ""; state.evSort = { key: "", dir: 1 };
}

function recompute() {
  state.analysis = analyse(state.project, state.documents, evalDate(state.project));
  state.report = null;
  const cache = buildCache(state.project, state.analysis);
  if (JSON.stringify(cache) !== JSON.stringify(state.project.summary_cache || {})) {
    state.project.summary_cache = cache;
    store.putProjectRaw(state.project).then(loadProjects);
  }
}

async function refreshEvent() {
  await loadEvent(state.project.id);
  await loadProjects();
  renderShell();
  renderEvent($("#view"));
}

async function loadWorkspace() {
  const r = await fetchRetry(WORKSPACE_URL);
  if (!r.ok) throw new Error(`Workspace could not be loaded (HTTP ${r.status})`);
  const ids = await store.importWorkspace(await r.json());
  for (const id of ids) {
    const p = await store.getProject(id);
    const docs = await store.listDocuments(id);
    p.summary_cache = buildCache(p, analyse(p, docs, evalDate(p)));
    await store.putProjectRaw(p);
  }
  localStorage.setItem("recova.workspace", "1");
}

// ------------------------------------------------------------------------------------------------
// Sourcing events
// ------------------------------------------------------------------------------------------------
function attentionItems() {
  const items = [];
  for (const p of state.projects) {
    if (["Awarded", "Closed"].includes(p.status)) continue;
    const c = p.summary_cache || {};
    for (const v of c.validity || []) {
      items.push({ p, sev: v.days < 0 ? "high" : "medium", icon: "clock", order: v.days,
        text: v.days < 0 ? `Offer from ${v.vendor} expired on ${dateFmt(v.until)}` : `Offer from ${v.vendor} expires ${v.days === 0 ? "today" : `in ${plural(v.days, "day")}`}` });
    }
    if (c.high) items.push({ p, sev: "high", icon: "alert", order: 50 - c.high, text: `${plural(c.high, "high-severity issue")} open` });
    if (p.status === "Recommended") items.push({ p, sev: "info", icon: "check", order: 80, text: `Recommendation ready for approval: ${c.recommended_vendor || "—"}` });
    if (!c.quotations && p.bid_due) items.push({ p, sev: "info", icon: "clock", order: 90, text: `Awaiting bids, due ${dateFmt(p.bid_due)}` });
  }
  return items.sort((a, b) => a.order - b.order).slice(0, 7);
}

function renderEvents(el) {
  const P = state.projects;
  const active = P.filter((p) => !["Awarded", "Closed"].includes(p.status || "Draft"));
  const sum = (list, k) => list.reduce((s, p) => s + ((p.summary_cache || {})[k] || 0), 0);
  const counts = Object.fromEntries(EVENT_STATUSES.map((s) => [s, P.filter((p) => (p.status || "Draft") === s).length]));
  const att = attentionItems();
  el.innerHTML = `<div class="page">
    <div class="page-head"><div><h1>Sourcing events</h1><div class="desc">Bid evaluations across ${esc(BRAND.company)} sites</div></div>
      <div class="actions"><button class="btn btn-primary" id="ev-new">${icon("plus", "sm")}New sourcing event</button></div></div>
    <div class="grid g4" id="ev-kpis" style="margin-bottom:16px">
      <div class="kpi"><span class="k-label">Active events</span><span class="k-value" data-count="${active.length}">${active.length}</span><span class="k-sub">${P.length} this year</span></div>
      <div class="kpi"><span class="k-label">Value under evaluation</span><span class="k-value" data-count="${sum(active, "recommended_cost")}" data-format="money">${shortMoney(sum(active, "recommended_cost"))}</span><span class="k-sub">recommended bids, ex-GST</span></div>
      <div class="kpi"><span class="k-label">Savings identified</span><span class="k-value pos" data-count="${sum(active, "savings")}" data-format="money">${shortMoney(sum(active, "savings"))}</span><span class="k-sub">negotiation and terms</span></div>
      <div class="kpi"><span class="k-label">Open high-severity issues</span><span class="k-value ${sum(active, "high") ? "neg" : ""}" data-count="${sum(active, "high")}">${sum(active, "high")}</span><span class="k-sub">across active events</span></div>
    </div>
    ${P.length ? `<div class="grid g-1-2" style="margin-bottom:16px">
      ${panel("Value by status", statusDonut(P, state.statusFilter), { sub: "select a status to filter", id: "status-chart" })}
      ${panel("Bid calendar", bidCalendar(P, TODAY), { sub: "opened to bids due · select an event to open it", id: "calendar" })}</div>` : ""}
    <section class="panel" id="ev-panel"><div class="panel-head"><h2>Events<span class="sub" id="ev-count"></span></h2></div>
      ${P.length ? `<div class="toolbar"><div class="pipeline" role="group" aria-label="Filter by status">${[["", "All", P.length], ...EVENT_STATUSES.filter((s) => counts[s] || s !== "Closed").map((s) => [s, s, counts[s]])]
        .map(([v, l, n]) => `<button class="pipe ${state.statusFilter === v ? "active" : ""}" data-status="${esc(v)}" aria-pressed="${state.statusFilter === v}"><span>${esc(l)}</span><b>${n}</b></button>`).join("")}</div>
        <span class="spacer"></span><div class="search">${icon("search")}<input type="search" id="ev-q" placeholder="Search events, sites, owners, bidders" aria-label="Search events" value="${esc(state.evQuery)}" /></div></div>` : ""}
      <div id="ev-table"></div></section>
    <div class="grid g-2-1" style="margin-top:16px">
      ${panel("Needs attention", att.length ? `<ul class="attention">${att.map((x) => `<li><a href="#/event/${encodeURIComponent(x.p.id)}"><span class="att-ic att-${x.sev}">${icon(x.icon, "sm")}</span>
        <span class="att-text">${esc(x.text)}<small>${esc(x.p.code)} · ${esc(x.p.name)}</small></span>${icon("chevron", "sm")}</a></li>`).join("")}</ul>`
        : '<div class="empty" style="padding:24px">Nothing needs attention.</div>', { flush: true })}
      ${assistantCard()}
    </div></div>`;
  $("#ev-new").onclick = newEventModal;
  $$(".pipe", el).forEach((b) => (b.onclick = () => { state.statusFilter = b.dataset.status; renderEvents(el); }));
  if ($("#status-chart")) onActivate($("#status-chart"), "[data-key]", (k) => { state.statusFilter = state.statusFilter === k ? "" : k; renderEvents(el); $("#ev-table")?.scrollIntoView({ block: "nearest" }); });
  if ($("#calendar")) onActivate($("#calendar"), "[data-key]", (id) => go(`#/event/${encodeURIComponent(id)}`));
  if (!state.countedEvents) { state.countedEvents = true; countUp(el, (v, kind) => (kind === "money" ? shortMoney(v) : String(Math.round(v)))); }
  if ($("#ev-q")) $("#ev-q").oninput = (e) => { state.evQuery = e.target.value; renderEventTable(); };
  renderEventTable();
  $("#as-change").onclick = () => assistantDialog(() => renderEvents(el));
  bindOwnKey(el, () => renderEvents(el));
}

const EVENT_SORT = {
  name: (p) => p.name.toLowerCase(), bid_due: (p) => p.bid_due || "", value: (p) => (p.summary_cache || {}).recommended_cost || (p.summary_cache || {}).budget || 0,
  issues: (p) => (["Awarded", "Closed"].includes(p.status) ? -1 : (p.summary_cache || {}).high || 0), status: (p) => EVENT_STATUSES.indexOf(p.status || "Draft"),
};
function renderEventTable() {
  const box = $("#ev-table");
  if (!box) return;
  const P = state.projects, q = state.evQuery.trim().toLowerCase(), { key, dir } = state.evSort;
  let rows = state.statusFilter ? P.filter((p) => (p.status || "Draft") === state.statusFilter) : [...P];
  if (q) rows = rows.filter((p) => [p.name, p.code, p.site, p.owner, p.category, (p.summary_cache || {}).recommended_vendor].join(" ").toLowerCase().includes(q));
  if (key) rows.sort((a, b) => { const x = EVENT_SORT[key](a), y = EVENT_SORT[key](b); return (x < y ? -1 : x > y ? 1 : 0) * dir; });
  $("#ev-count").textContent = P.length ? `${rows.length} of ${P.length}` : "";
  const th = (k, label, cls = "") => `<th class="sortable ${cls}" data-sort="${k}" aria-sort="${key === k ? (dir > 0 ? "ascending" : "descending") : "none"}">${label}<span class="sort">${key === k ? (dir > 0 ? "↑" : "↓") : ""}</span></th>`;
  if (!P.length) {
    box.innerHTML = `<div class="empty">${icon("folder", "big")}<b>No sourcing events</b>Create an event for an RFQ, then upload the BOQ, specification and quotations.
      <div class="actions"><button class="btn btn-primary" id="ev-new2">New sourcing event</button></div></div>`;
    $("#ev-new2").onclick = newEventModal;
    return;
  }
  if (!rows.length) { box.innerHTML = `<div class="empty"><b>No matching events</b>Try another status or search term.</div>`; return; }
  box.innerHTML = `<div class="table-wrap"><table class="data"><thead><tr>${th("name", "Event")}<th>Site</th><th>Owner</th>${th("bid_due", "Bid due")}<th class="num">Bids</th>
    <th>Recommended bidder</th>${th("value", "Value", "num")}${th("issues", "Issues", "num")}${th("status", "Status")}</tr></thead><tbody>
    ${rows.map((p) => { const c = p.summary_cache || {}, closed = ["Awarded", "Closed"].includes(p.status); return `<tr class="click" tabindex="0" data-id="${esc(p.id)}" aria-label="Open ${esc(p.code || p.name)}"><td><b>${esc(p.name)}</b>
      <div class="cell-sub nowrap"><span class="ev-code">${esc(p.code || "—")}</span>${p.category ? ` · ${esc(p.category)}` : ""}</div></td>
      <td>${esc((p.site || "—").replace(/,.*$/, ""))}<div class="cell-sub">${esc((p.site || "").split(",").slice(1).join(",").trim())}</div></td>
      <td class="nowrap"><span class="person"><span class="av-sm">${esc(initials(p.owner))}</span>${esc(p.owner || "—")}</span></td>
      <td class="nowrap">${dateFmt(p.bid_due)}</td><td class="num">${c.quotations ?? 0}</td><td>${esc(c.recommended_vendor || "—")}</td>
      <td class="num">${c.recommended_cost ? shortMoney(c.recommended_cost, c.currency) : c.budget ? `<span class="muted">${shortMoney(c.budget)} budget</span>` : "—"}</td>
      <td class="num">${closed ? '<span class="muted">—</span>' : c.high ? `<span class="issue-count">${c.high}</span>` : '<span class="muted">0</span>'}</td><td>${statusBadge(p.status)}</td></tr>`; }).join("")}</tbody></table></div>`;
  $$("tr.click", box).forEach((tr) => {
    const open = () => go(`#/event/${encodeURIComponent(tr.dataset.id)}`);
    tr.onclick = open;
    tr.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } };
  });
  $$("th.sortable", box).forEach((h) => (h.onclick = () => {
    const k = h.dataset.sort;
    state.evSort = state.evSort.key === k ? { key: k, dir: -state.evSort.dir } : { key: k, dir: k === "value" || k === "issues" ? -1 : 1 };
    renderEventTable();
  }));
}

function assistantCard() {
  const cfg = serviceConfig(), on = assistantOn(cfg), mode = serviceMode();
  if (needsCode()) {
    return panel("Assistant", `<div class="assist"><span class="assist-dot"></span><div><b>Company account</b><small>Enter the access code to switch it on</small></div>
      <button class="btn btn-primary btn-sm" id="as-change">Enter code</button></div>
    <p class="small muted" style="margin:12px 0 0">Until then, every feature works with standard analysis.</p>`);
  }
  const label = !on ? "Off" : mode === "company" ? "Company account" : mode === "personal" ? `Personal key · ${cfg.provider === "gemini" ? "Gemini" : "OpenAI"}` : assistantLabel(cfg);
  return panel("Assistant", `<div class="assist"><span class="assist-dot ${on ? "on" : ""}"></span><div><b>${esc(label)}</b>
      <small>${on ? "Q&amp;A, document reading and report summaries" : "Standard analysis only"}</small></div>
      <button class="btn btn-secondary btn-sm" id="as-change">Change</button></div>
    <p class="small muted" style="margin:12px 0 0">${mode === "personal" ? "Using your own API key from this browser." : "If the company account is busy or out of quota, you can use your own key."} ${ownKeyButton()}</p>`);
}

// ------------------------------------------------------------------------------------------------
// Event workspace
// ------------------------------------------------------------------------------------------------
function renderEvent(el) {
  const p = state.project, a = state.analysis, s = a.summary, tab = state.route.tab;
  el.innerHTML = `<div class="page">
    ${crumbs(["#/events", "Sourcing events"], esc(p.code || p.name))}
    <div class="page-head"><div><h1>${esc(p.name)} ${statusBadge(p.status)}</h1>
      <div class="meta"><span class="code">${esc(p.code || "No RFQ number")}</span>${p.site ? `<span>${esc(p.site)}</span>` : ""}${p.owner ? `<span>Owner <b>${esc(p.owner)}</b></span>` : ""}
        ${p.bid_due ? `<span>Bids due <b>${dateFmt(p.bid_due)}</b></span>` : ""}<span>Updated ${dateFmt(p.updated_at)}</span></div></div>
      <div class="actions"><button class="btn btn-secondary" id="upload-top">${icon("upload", "sm")}Upload documents</button>
        <input type="file" id="file-input-top" multiple hidden accept="${ACCEPT}" />
        <a class="btn btn-primary" href="#/event/${encodeURIComponent(p.id)}/report">${icon("file", "sm")}Report</a></div></div>
    <nav class="tabs" role="tablist" aria-label="Event sections">${TABS.map(([k, l]) => `<button role="tab" data-tab="${k}" class="${k === tab ? "active" : ""}" aria-selected="${k === tab}">${l}${k === "discrepancies" && s.discrepancies.high ? `<span class="tab-count" aria-label="${s.discrepancies.high} high">${s.discrepancies.high}</span>` : ""}</button>`).join("")}</nav>
    <div id="tab-content" role="tabpanel"></div></div>`;
  $$(".tabs button", el).forEach((b) => (b.onclick = () => go(`#/event/${encodeURIComponent(p.id)}/${b.dataset.tab}`)));
  $("#upload-top").onclick = () => $("#file-input-top").click();
  $("#file-input-top").onchange = (e) => { uploadFiles(e.target.files); e.target.value = ""; };
  ({ summary: renderSummary, documents: renderDocuments, commercial: renderCommercial, technical: renderTechnical, discrepancies: renderDiscrepancies,
    savings: renderSavings, ask: renderAsk, report: renderReport, criteria: renderCriteria })[tab]($("#tab-content"));
}

const tabLink = (tab, label) => `<a href="#/event/${encodeURIComponent(state.project.id)}/${tab}">${label}</a>`;
const needBids = (el, title) => { el.innerHTML = panel(title, `<div class="empty">${icon("file", "big")}<b>No bids yet</b>Quotations appear here once uploaded under ${tabLink("documents", "Documents")}.</div>`); };

// ---- Summary ------------------------------------------------------------------------------------
function renderSummary(el) {
  const a = state.analysis, s = a.summary, p = state.project;
  if (!s.quotations) return renderDocuments(el);
  const ccy = a.base_currency, d = s.discrepancies;
  const vendors = [...a.vendors].sort((x, y) => (x.scores.position || 99) - (y.scores.position || 99));
  const rec = a.vendors.find((v) => v.id === s.recommended_id);
  const conditions = rec ? a.discrepancies.filter((x) => String(x.vendor_id) === String(rec.id) && x.severity !== "low").slice(0, 5) : [];
  const variance = s.estimate_total && s.recommended_cost ? (s.recommended_cost / s.estimate_total - 1) * 100 : null;
  el.innerHTML = `<div class="stack">
    <div class="grid g5" id="sum-kpis">
      <div class="kpi lead"><span class="k-label">Recommended</span><span class="k-value name" title="${esc(s.recommended_vendor || "")}">${esc(s.recommended_vendor || "—")}</span>
        <span class="k-sub">${rec ? `Score ${fmt(rec.scores.overall)} / 100` : "—"}</span></div>
      <div class="kpi"><span class="k-label">Evaluated cost</span><span class="k-value">${shortMoney(s.recommended_cost, ccy)}</span><span class="k-sub">${money(s.recommended_cost, ccy)}</span></div>
      <div class="kpi"><span class="k-label">Lowest bid</span><span class="k-value name" title="${esc(s.l1_vendor || "")}">${esc(s.l1_vendor || "—")}</span><span class="k-sub">${shortMoney(s.l1_cost, ccy)}</span></div>
      <div class="kpi"><span class="k-label">Savings identified</span><span class="k-value pos">${shortMoney(s.addressable_savings, ccy)}</span><span class="k-sub">${s.addressable_savings_pct ? `${pct(s.addressable_savings_pct)} of bid` : "—"}</span></div>
      <div class="kpi"><span class="k-label">Vs budget</span><span class="k-value ${variance === null ? "" : variance > 0 ? "neg" : "pos"}">${variance === null ? "—" : `${variance > 0 ? "+" : ""}${variance.toFixed(1)}%`}</span>
        <span class="k-sub">${s.estimate_total ? `Budget ${shortMoney(s.estimate_total, ccy)}` : "No budget"}</span></div>
    </div>
    <div class="grid g-2-1" id="sum-rec">
      ${panel("Recommendation", rec ? `<p style="margin:0">${esc(s.recommendation_basis)}</p>
        ${conditions.length ? `<div class="label-sm">To close before award</div><ul class="conditions">${conditions.map((x) => `<li>${badge(x.severity, x.severity === "high" ? "High" : "Medium")}<span>${esc(x.message)}</span></li>`).join("")}</ul>
          <p class="small" style="margin:10px 0 0">${tabLink("discrepancies", `All ${d.high + d.medium + d.low} discrepancies`)}</p>` : '<div class="callout ok" style="margin-top:12px">No open points with the recommended bidder.</div>'}`
        : '<p class="muted" style="margin:0">No qualified bid yet.</p>')}
      ${panel("Event", `<dl class="kv"><dt>RFQ</dt><dd class="mono">${esc(p.code || "—")}</dd><dt>Site</dt><dd>${esc(p.site || "—")}</dd><dt>Category</dt><dd>${esc(p.category || "—")}</dd>
        <dt>Owner</dt><dd>${esc(p.owner || "—")}</dd><dt>Bids due</dt><dd>${dateFmt(p.bid_due)}</dd>
        <dt>Documents</dt><dd>${plural(s.quotations, "bid")}, ${s.reference_items} BOQ lines, ${s.spec_parameters} parameters</dd></dl>`)}
    </div>
    ${panel("Bid ranking", `<div class="table-wrap"><table class="data"><thead><tr><th>#</th><th>Bidder</th><th>Price rank</th><th class="num">Quoted</th>
      <th class="num">Evaluated</th><th class="num">Scope</th><th style="min-width:140px">Technical</th><th style="min-width:140px">Overall</th><th>Status</th></tr></thead><tbody>
      ${vendors.map((v) => `<tr class="${v.id === s.recommended_id ? "highlight" : ""}"><td>${v.scores.position || "—"}</td><td><b>${esc(v.name)}</b></td>
        <td>${v.commercial.rank ? badge("rank", v.commercial.rank) : "—"}</td><td class="num">${money(v.commercial.quoted_line_total, ccy)}</td><td class="num"><b>${money(v.commercial.evaluated_cost, ccy)}</b></td>
        <td class="num">${pct(v.commercial.coverage_pct, 0)}</td><td>${scoreBar(v.technical.score)}</td><td>${scoreBar(v.scores.overall)}</td>
        <td>${v.scores.qualified ? badge("yes", v.id === s.recommended_id ? "Recommended" : "Qualified") : `<span title="${esc((v.scores.disqualification_reasons || []).join("; "))}">${badge("no", "Not qualified")}</span>`}</td></tr>`).join("")}
      </tbody></table></div>`, { flush: true })}
    <div class="grid g2">
      ${panel("Price against technical", priceTechScatter(a), { sub: "bubble size shows scope covered · select a bidder", id: "scatter" })}
      ${panel("Score profile", `<div id="radar">${scoreRadar(a, state.radarHidden)}</div>`, { sub: "0 to 100 by criterion" })}</div>
    ${panel("What if the weights change?", whatIfPanel(a), { sub: "move the sliders to re-rank the bidders", id: "whatif" })}
    <div class="grid g2">
      ${panel("Evaluated cost", stackedBars(a.vendors.map((v) => ({ label: v.name, total: v.commercial.evaluated_cost, values: {
        base: v.commercial.normalised_base - v.commercial.discount, freight: v.commercial.freight + v.commercial.packing, missing: v.commercial.missing_item_loading,
        fin: Math.max(0, v.commercial.payment_financing), del: v.commercial.delivery_loading } })),
      [{ key: "base", label: "Price at BOQ qty", color: "#0f6e84" }, { key: "freight", label: "Freight", color: "#8cc8d5" }, { key: "missing", label: "Missing scope", color: "#c2453a" },
        { key: "fin", label: "Payment terms", color: "#f0b429" }, { key: "del", label: "Delivery", color: "#6b7f8e" }], { valueFmt: (v) => shortMoney(v, ccy) }), { sub: "ex-GST" })}
      ${panel("Key findings", `<ul class="findings">${a.insights.map((t) => `<li>${md(t).replace(/^<p>|<\/p>$/g, "")}</li>`).join("")}</ul>`)}</div>
  </div>`;
  onActivate($("#scatter"), "[data-key]", (id) => { state.costVendor = id; go(`#/event/${encodeURIComponent(p.id)}/commercial`); });
  const bindRadar = () => $$("#radar [data-series]").forEach((b) => b.tagName === "BUTTON" && (b.onclick = () => {
    const n = b.dataset.series;
    if (state.radarHidden.has(n)) state.radarHidden.delete(n); else state.radarHidden.add(n);
    $("#radar").innerHTML = scoreRadar(a, state.radarHidden); bindRadar();
  }));
  bindRadar();
  bindWhatIf(a);
}

/** Sliders start at the event's saved weights; bars keep one row per bidder so changes animate. */
function whatIfPanel(a) {
  const saved = mergedSettings(state.project.settings).weights;
  const keys = Object.keys(a.scoring.weights || {}).filter((k) => CRITERIA[k]);
  if (!keys.length) return '<p class="muted" style="margin:0">Scores appear once quotations are priced.</p>';
  const rows = a.vendors.filter((v) => v.scores.overall !== undefined);
  return `<div class="whatif"><div class="sliders">${keys.map((k) => `<div class="slider"><label for="w-${k}"><span>${CRITERIA[k]}</span><b id="wv-${k}"></b></label>
      <input type="range" id="w-${k}" data-w="${k}" min="0" max="100" step="5" value="${Number(saved[k]) || 0}" /></div>`).join("")}
      <div class="row" style="margin-top:4px"><button class="btn btn-secondary btn-sm" id="wi-reset">Reset</button><button class="btn btn-primary btn-sm" id="wi-save">Save as event weights</button></div></div>
    <div><div class="rank-list" id="wi-ranks">${rows.map((v) => `<div class="rank" data-id="${esc(v.id)}"><span class="pos"></span><span class="nm" title="${esc(v.name)}">${esc(v.name)}${v.scores.qualified ? "" : '<small>Not qualified</small>'}</span>
      <div class="bar"><span></span></div><b class="sc"></b></div>`).join("")}</div>
      <div class="whatif-result" id="wi-result" aria-live="polite"></div></div></div>`;
}

function bindWhatIf(a) {
  const box = $("#whatif");
  if (!box || !$("#wi-ranks", box)) return;
  const sliders = $$("[data-w]", box), current = a.summary.recommended_id;
  const update = () => {
    const raw = Object.fromEntries(sliders.map((x) => [x.dataset.w, Number(x.value)]));
    const { rows, winner, norm } = whatIf(a, raw);
    for (const k of Object.keys(norm)) $(`#wv-${k}`, box).textContent = `${Math.round(norm[k])}%`;
    rows.forEach((r, i) => {
      const el = $(`.rank[data-id="${CSS.escape(String(r.id))}"]`, box);
      if (!el) return;
      el.style.order = i;
      el.classList.toggle("win", winner && r.id === winner.id);
      el.classList.toggle("nq", !r.qualified);
      $(".pos", el).textContent = i + 1;
      $(".bar span", el).style.width = `${Math.max(2, r.overall)}%`;
      $(".sc", el).textContent = r.overall.toFixed(1);
      el.title = r.qualified ? "" : "Not qualified: cannot be recommended";
    });
    const name = (id) => (a.vendors.find((v) => v.id === id) || {}).name || "—";
    $("#wi-result", box).innerHTML = !winner ? "" : winner.id === current
      ? `<div class="callout ok">${esc(winner.name)} stays recommended with these weights.</div>`
      : `<div class="callout">With these weights the recommendation changes from <b>${esc(name(current))}</b> to <b>${esc(winner.name)}</b>.</div>`;
  };
  sliders.forEach((x) => (x.oninput = update));
  update();
  $("#wi-reset", box).onclick = () => { const saved = mergedSettings(state.project.settings).weights; sliders.forEach((x) => (x.value = Number(saved[x.dataset.w]) || 0)); update(); };
  $("#wi-save", box).onclick = async () => {
    const weights = { ...mergedSettings(state.project.settings).weights, ...Object.fromEntries(sliders.map((x) => [x.dataset.w, Number(x.value)])) };
    if (!Object.values(weights).some((v) => v > 0)) return toast("Set at least one weight above zero", "error");
    const total = Object.values(weights).reduce((t, v) => t + v, 0);
    for (const k of Object.keys(weights)) weights[k] = Math.round((weights[k] / total) * 100);
    const drift = 100 - Object.values(weights).reduce((t, v) => t + v, 0);
    if (drift) { const top = Object.keys(weights).sort((x, y) => weights[y] - weights[x])[0]; weights[top] += drift; }
    if (!(await attempt(() => store.saveProject({ ...state.project, settings: { ...(state.project.settings || {}), weights } }), "Weights saved and bids re-evaluated"))) return;
    await loadEvent(state.project.id); await loadProjects(); route();
  };
}

// ---- Documents ----------------------------------------------------------------------------------
function renderDocuments(el) {
  const docs = state.documents, assistantActive = assistantOn(serviceConfig()), s = state.analysis.summary;
  const check = (on, title, text) => `<div><span class="tick ${on ? "on" : "off"}">${icon(on ? "check" : "minus", "sm")}</span><div><b>${title}</b><span>${text}</span></div></div>`;
  el.innerHTML = `<div class="stack">
    <section class="panel" id="doc-checklist"><div class="checklist">
      ${check(s.boq_documents > 0, "Bill of quantities", s.boq_documents ? `${s.reference_items} lines` : "Not uploaded")}
      ${check(s.specifications > 0, "Technical specification", s.specifications ? `${s.spec_parameters} parameters` : "Not uploaded")}
      ${check(s.quotations >= 2, "Quotations", s.quotations ? `${s.quotations} received` : "None received")}
    </div></section>
    <button type="button" class="dropzone" id="dropzone">${icon("upload")}<span><span class="dz-title" style="display:block">Upload documents</span>
      <span class="dz-sub" style="display:block">Drop files here or click to browse · PDF, Excel, Word, CSV · up to 30 MB each</span></span></button>
    <input type="file" id="file-input" multiple hidden accept="${ACCEPT}" />
    ${panel("Documents", docs.length ? `<div class="table-wrap"><table class="data"><thead><tr><th>Document</th><th>Type</th><th>Bidder</th><th class="num">Lines</th><th class="num">Parameters</th>
      <th>Status</th><th class="right"></th></tr></thead><tbody>
      ${docs.map((d) => { const ex = d.extracted || {}, warns = ex.warnings || [], ext = (d.filename.split(".").pop() || "").slice(0, 4); return `<tr data-id="${esc(d.id)}">
        <td><div class="doc-name"><span class="ext ext-${esc(ext)}">${esc(ext)}</span><span>${esc(d.filename)}<div class="cell-sub">${(d.size / 1024).toFixed(0)} KB · ${dateFmt(d.uploaded_at)}${/assistant/.test(ex.extraction_method || "") ? " · read with assistant" : ""}${/edited/.test(ex.extraction_method || "") ? " · edited" : ""}</div></span></div>
          ${warns.length || d.error ? `<ul class="warn-list">${[...warns, ...(d.error ? [d.error] : [])].map((w) => `<li>${esc(w)}</li>`).join("")}</ul>` : ""}</td>
        <td><select class="inline-select" data-act="type" aria-label="Document type">${Object.entries(TYPE_LABEL).map(([k, l]) => `<option value="${k}" ${d.doc_type === k ? "selected" : ""}>${l}</option>`).join("")}</select></td>
        <td>${d.doc_type === "quotation" ? `<input class="inline-input" data-act="vendor" value="${esc(d.vendor)}" size="${Math.max(22, String(d.vendor || "").length + 3)}" aria-label="Bidder" />` : '<span class="muted">—</span>'}</td>
        <td class="num">${ex.line_items ? ex.line_items.length : "—"}</td><td class="num">${ex.spec_params ? ex.spec_params.length : "—"}</td>
        <td>${badge(d.status, d.status === "processed" ? "Read" : d.status === "error" ? "Failed" : "Reading")}</td>
        <td><div class="row-actions"><button class="btn-icon" data-act="view" title="Open and edit" aria-label="Open ${esc(d.filename)}">${icon("eye")}</button>
          <button class="btn-icon" data-act="rerun" title="Read again" aria-label="Read ${esc(d.filename)} again">${icon("refresh")}</button>
          ${assistantActive ? `<button class="btn-icon" data-act="assist" title="Read with assistant" aria-label="Read ${esc(d.filename)} with the assistant">${icon("spark")}</button>` : ""}
          <button class="btn-icon" data-act="dl" title="Download original" aria-label="Download ${esc(d.filename)}">${icon("download")}</button>
          <button class="btn-icon danger" data-act="del" title="Remove" aria-label="Remove ${esc(d.filename)}">${icon("trash")}</button></div></td></tr>`; }).join("")}
      </tbody></table></div>` : '<div class="empty"><b>No documents</b>Upload the BOQ and specification, then each bidder\'s quotation.</div>',
    { flush: true, sub: `${docs.length}` })}</div>`;
  const dz = $("#dropzone"), input = $("#file-input");
  dz.onclick = () => input.click();
  input.onchange = () => { uploadFiles(input.files); input.value = ""; };
  ["dragenter", "dragover"].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add("drag"); }));
  ["dragleave", "drop"].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove("drag"); }));
  dz.addEventListener("drop", (e) => uploadFiles(e.dataTransfer.files));
  $$("tr[data-id]", el).forEach((tr) => {
    const id = tr.dataset.id, doc = docs.find((x) => x.id === id), act = (n) => tr.querySelector(`[data-act="${n}"]`);
    const working = (btn) => { btn.disabled = true; btn.innerHTML = '<span class="spinner dark"></span>'; };
    act("type").onchange = async (e) => { await attempt(() => store.updateDocumentMeta(id, state.project, { docType: e.target.value }), "Document type updated"); refreshEvent(); };
    if (act("vendor")) act("vendor").onchange = async (e) => { await attempt(() => store.updateDocumentMeta(id, state.project, { vendor: e.target.value }), "Bidder updated"); refreshEvent(); };
    act("view").onclick = () => documentModal(id);
    act("rerun").onclick = async (e) => { working(e.currentTarget); await attempt(() => store.processDocument(id, state.project, "off"), "Document read again"); refreshEvent(); };
    if (act("assist")) act("assist").onclick = async (e) => {
      working(e.currentTarget);
      let updated = null;
      await attempt(async () => { updated = await store.processDocument(id, state.project, "always", serviceConfig()); });
      const issue = updated && updated.extracted && updated.extracted.assistant_issue;
      if (issue) offerOwnKey(`${issue.text} The document was read with standard extraction.`, () => refreshEvent());
      else if (updated && updated.status !== "error") toast("Document updated", "ok");
      refreshEvent();
    };
    act("dl").onclick = async () => { const f = await store.getFile(id); if (f) downloadBlob(f.blob, doc.filename); else toast("The original file is not available", "error"); };
    act("del").onclick = async () => {
      if (!(await confirmDialog({ title: "Remove document", body: `Remove <b>${esc(doc.filename)}</b> from this event? The evaluation is recalculated without it.`, ok: "Remove", danger: true }))) return;
      await attempt(() => store.deleteDocument(id), "Document removed"); refreshEvent();
    };
  });
}

async function uploadFiles(files) {
  if (!files || !files.length || !state.project) return;
  const list = [...files], project = state.project;
  $(".upload-tray")?.remove();
  const tray = document.createElement("section");
  tray.className = "upload-tray panel";
  tray.setAttribute("aria-live", "polite");
  tray.innerHTML = `<div class="panel-head"><h2 id="tray-title">Reading ${plural(list.length, "document")}</h2><button class="x-btn" aria-label="Close">×</button></div>
    <ul class="uploads">${list.map((f, i) => `<li data-i="${i}"><span class="ext ext-${esc((f.name.split(".").pop() || "").toLowerCase().slice(0, 4))}">${esc((f.name.split(".").pop() || "").slice(0, 4))}</span>
      <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(f.name)}</span><span class="st">Waiting</span></li>`).join("")}</ul>`;
  document.body.appendChild(tray);
  $(".x-btn", tray).onclick = () => tray.remove();
  const status = (i, cls, html) => { const s = $(`li[data-i="${i}"] .st`, tray); if (s) { s.className = `st ${cls}`; s.innerHTML = html; } };
  let ok = 0;
  for (const [i, f] of list.entries()) {
    status(i, "", '<span class="spinner dark"></span>Reading');
    try {
      const d = await store.addFile(project, f, serviceConfig());
      if (d.status === "error") status(i, "err", esc(d.error));
      else { ok++; status(i, "ok", `${icon("check", "sm")}${esc(TYPE_LABEL[d.doc_type] || "Read")}${d.vendor ? ` · ${esc(d.vendor)}` : ""}`); }
    } catch (e) { status(i, "err", esc(e.message.replace(`${f.name}: `, ""))); }
  }
  $("#tray-title", tray).textContent = ok === list.length ? `${plural(ok, "document")} added` : `${ok} of ${plural(list.length, "document")} added`;
  if (ok === list.length) setTimeout(() => tray.remove(), 6000);
  if (state.project && state.project.id === project.id) await refreshEvent();
}

async function documentModal(id) {
  const d = await store.getDocument(id);
  const ex = JSON.parse(JSON.stringify(d.extracted || {}));
  ex.line_items = ex.line_items || []; ex.spec_params = ex.spec_params || []; ex.terms = ex.terms || {}; ex.totals = ex.totals || {};
  const num = (v) => (v === null || v === undefined || v === "" ? "" : v);
  const itemsPane = () => `<div class="table-wrap"><table class="data edit"><thead><tr><th style="width:44px">#</th><th>Description</th><th class="num" style="width:90px">Qty</th><th style="width:70px">Unit</th>
      <th class="num" style="width:130px">Unit price</th><th class="num" style="width:140px">Amount</th><th style="width:36px"></th></tr></thead><tbody>
      ${ex.line_items.map((i, n) => `<tr data-n="${n}"><td><input data-f="item_no" value="${esc(i.item_no)}" aria-label="Item number"/></td><td><textarea class="fit" rows="1" data-f="description" aria-label="Description">${esc(i.description)}</textarea></td>
        <td><input data-f="qty" type="number" step="any" value="${num(i.qty)}"/></td><td><input data-f="unit" value="${esc(i.unit)}"/></td>
        <td><input data-f="unit_price" type="number" step="any" value="${num(i.unit_price)}"/></td><td><input data-f="amount" type="number" step="any" value="${num(i.amount)}"/></td>
        <td><button class="btn-icon" data-del="${n}" title="Remove line">${icon("x", "sm")}</button></td></tr>`).join("")}</tbody></table></div>
    <button class="btn btn-ghost btn-sm" id="add-line" style="margin-top:8px">${icon("plus", "sm")}Add line</button>`;
  const T = [["payment", "Payment terms", "text"], ["advance_pct", "Advance (%)", "number"], ["credit_days", "Credit (days)", "number"], ["delivery", "Delivery", "text"],
    ["delivery_days", "Delivery (days)", "number"], ["warranty", "Warranty", "text"], ["warranty_months", "Warranty (months)", "number"], ["validity", "Validity", "text"],
    ["quote_date", "Quotation date", "date"], ["freight", "Freight", "text"], ["price_basis", "Price basis", "text"], ["tax_rate", "Tax rate (%)", "number"]];
  const TT = [["subtotal", "Sub-total"], ["discount", "Discount"], ["tax", "Tax"], ["freight", "Freight"], ["grand_total", "Grand total"]];
  const termsPane = () => `<div class="form-grid" style="grid-template-columns:repeat(4,minmax(0,1fr))">${T.map(([k, l, t]) => `<label class="field ${t === "text" ? "span-2" : ""}">${l}<input data-term="${k}" type="${t}" ${t === "number" ? 'step="any"' : ""} value="${esc(num(ex.terms[k]))}"/></label>`).join("")}</div>
    <div class="label-sm" style="margin-top:16px">Totals as stated</div><div class="form-grid" style="grid-template-columns:repeat(5,minmax(0,1fr))">${TT.map(([k, l]) => `<label class="field">${l}<input data-total="${k}" type="number" step="any" value="${num(ex.totals[k])}"/></label>`).join("")}</div>`;
  const specCol = d.doc_type === "quotation" ? "offered" : "required";
  const specsPane = () => ex.spec_params.length ? `<div class="table-wrap"><table class="data edit"><thead><tr><th>Group</th><th>Parameter</th><th>${specCol === "offered" ? "Offered" : "Requirement"}</th><th style="width:80px">Critical</th></tr></thead><tbody>
      ${ex.spec_params.map((x, n) => `<tr data-p="${n}"><td class="small muted">${esc(x.group)}</td><td><textarea class="fit" rows="1" data-pf="parameter" aria-label="Parameter">${esc(x.parameter)}</textarea></td><td><textarea class="fit" rows="1" data-pf="${specCol}" aria-label="${specCol === "offered" ? "Offered" : "Requirement"}">${esc(x[specCol] || x.required || "")}</textarea></td>
        <td><input type="checkbox" data-pf="critical" ${x.critical ? "checked" : ""}/></td></tr>`).join("")}</tbody></table></div>` : '<div class="empty">No technical parameters in this document.</div>';
  const panes = {
    items: itemsPane, terms: termsPane, specs: specsPane,
    text: () => `<pre class="raw">${esc((d.text || "").slice(0, 30000))}</pre>`,
  };
  const tabs = [["items", `Line items (${ex.line_items.length})`], ["terms", "Terms & totals"], ["specs", `Parameters (${ex.spec_params.length})`], ["text", "Source text"]];
  const m = modal({ title: `${esc(d.filename)} <span class="muted small" style="font-weight:400;margin-left:8px">${esc(TYPE_LABEL[d.doc_type])}${d.vendor ? ` · ${esc(d.vendor)}` : ""}</span>`, wide: true,
    body: `${(ex.warnings || []).length ? `<div class="callout">${ex.warnings.map(esc).join("<br>")}</div>` : ""}<div class="subtabs seg">${tabs.map(([k, l], i) => `<button class="${i === 0 ? "active" : ""}" data-pane="${k}">${l}</button>`).join("")}</div><div id="pane"></div>`,
    foot: '<button class="btn btn-secondary" id="m-close">Close</button><button class="btn btn-primary" id="m-save">Save changes</button>' });
  let cur = "items";
  const collect = () => {
    const pane = $("#pane", m.el);
    $$("tr[data-n]", pane).forEach((tr) => {
      const it = ex.line_items[Number(tr.dataset.n)];
      $$("[data-f]", tr).forEach((inp) => { const f = inp.dataset.f; it[f] = inp.type === "number" ? (inp.value === "" ? null : Number(inp.value)) : oneLine(inp.value); });
    });
    $$("input[data-term]", pane).forEach((inp) => { const k = inp.dataset.term; const v = inp.type === "number" ? (inp.value === "" ? undefined : Number(inp.value)) : inp.value || undefined; if (v === undefined) delete ex.terms[k]; else ex.terms[k] = v; });
    $$("input[data-total]", pane).forEach((inp) => { const k = inp.dataset.total; if (inp.value === "") delete ex.totals[k]; else ex.totals[k] = Number(inp.value); });
    $$("tr[data-p]", pane).forEach((tr) => { const x = ex.spec_params[Number(tr.dataset.p)]; $$("[data-pf]", tr).forEach((inp) => { x[inp.dataset.pf] = inp.type === "checkbox" ? inp.checked : oneLine(inp.value); }); });
  };
  // Draw a pane from `ex`. Callers collect() the visible inputs first; render() never reads the DOM.
  const render = (k) => {
    cur = k;
    $("#pane", m.el).innerHTML = panes[k]();
    fitText($("#pane", m.el));
    $$(".subtabs button", m.el).forEach((c) => { c.classList.toggle("active", c.dataset.pane === k); c.setAttribute("aria-selected", c.dataset.pane === k); });
    $("#m-save", m.el).classList.toggle("hidden", k === "text");
    if (k === "items") {
      $("#add-line", m.el).onclick = () => {
        collect();
        ex.line_items.push({ item_no: String(ex.line_items.length + 1), description: "", qty: null, unit: "", unit_price: null, amount: null, make: "", part_no: "", remarks: "", section: "" });
        render("items");
        $(`tr[data-n="${ex.line_items.length - 1}"] [data-f="description"]`, m.el)?.focus();
      };
      $$("[data-del]", m.el).forEach((b) => (b.onclick = () => { collect(); ex.line_items.splice(Number(b.dataset.del), 1); render("items"); }));
    }
  };
  const show = (k) => { collect(); render(k); };
  $$(".subtabs button", m.el).forEach((c) => (c.onclick = () => show(c.dataset.pane)));
  render(cur);
  $("#m-close", m.el).onclick = m.close;
  $("#m-save", m.el).onclick = async () => {
    collect();
    ex.line_items = ex.line_items.filter((i) => i.description && i.description.trim());
    ex.stats = { ...(ex.stats || {}), line_items: ex.line_items.length, spec_params: ex.spec_params.length };
    if (!(await attempt(() => store.saveCorrections(id, ex), "Changes saved"))) return;
    m.close(); refreshEvent();
  };
}

// ---- Commercial ---------------------------------------------------------------------------------
function renderCommercial(el) {
  const a = state.analysis;
  if (!a.vendors.length) return needBids(el, "Commercial");
  const ccy = a.base_currency, V = a.vendors, mode = state.priceMode;
  const totals = Object.fromEntries(V.map((v) => [v.id, 0]));
  let estTotal = 0;
  const rows = a.items.map((it) => {
    const cells = V.map((v) => {
      const o = it.offers[vkey(v.id)];
      if (!o) return '<td class="num missing">Not quoted</td>';
      totals[v.id] += o.norm_amount || 0;
      const subs = [];
      if (o.qty !== null && it.qty !== null && Math.abs(o.qty - it.qty) > 1e-6) subs.push(`qty ${fmt(o.qty, 2)}`);
      if (o.score < 75) subs.push(`match ${fmt(o.score, 0)}%`);
      return `<td class="num ${String(it.lowest_vendor) === vkey(v.id) ? "best" : ""}" title="${esc(o.description)}">${money(mode === "rate" ? o.rate : o.norm_amount, ccy)}${subs.length ? `<div class="cell-sub">${subs.join(" · ")}</div>` : ""}</td>`;
    }).join("");
    if (it.est_rate) estTotal += it.est_rate * (it.qty || 0);
    return `<tr><td class="mono">${esc(it.item_no || it.ref_id)}</td><td>${esc(it.description)}</td>
      <td class="num">${fmt(it.qty, 2)} ${esc(it.unit || "")}</td><td class="num">${it.est_rate ? money(mode === "rate" ? it.est_rate : it.est_rate * (it.qty || 0), ccy) : "—"}</td>
      ${cells}<td class="num">${it.spread_pct !== null ? pct(it.spread_pct, 0) : "—"}</td></tr>`;
  }).join("");
  const termRows = [["Price basis", (t) => t.price_basis], ["Payment", (t) => t.payment], ["Advance", (t) => (t.advance_pct !== undefined ? `${fmt(t.advance_pct, 0)}%` : null)],
    ["Delivery", (t) => t.delivery], ["Warranty", (t) => t.warranty], ["Validity", (t) => t.validity && `${t.validity}${t.valid_until ? ` (until ${dateFmt(t.valid_until)})` : ""}`],
    ["Freight", (t) => t.freight], ["Taxes", (t) => t.taxes], ["Exclusions", (t) => (t.exclusions || []).join("; ")], ["Deviations", (t) => (t.declared_deviations || []).join("; ")],
    ["Reference", (t) => t.reference && `${t.reference}${t.quote_date ? `, ${dateFmt(t.quote_date)}` : ""}`]];
  const costV = V.find((v) => v.id === state.costVendor) || V.find((v) => v.id === a.summary.recommended_id) || V[0];
  el.innerHTML = `<div class="stack">
    ${panel("Cost build-up", `<div id="wf">${costWaterfall(costV, ccy)}</div>`, { sub: "from price at BOQ quantities to evaluated cost", id: "costwf",
      actions: `<div class="seg" role="group" aria-label="Bidder">${V.map((v) => `<button class="${v.id === costV.id ? "active" : ""}" data-cv="${esc(v.id)}" aria-pressed="${v.id === costV.id}">${esc(v.name.split(/\s+/)[0])}</button>`).join("")}</div>` })}
    ${panel("Evaluated cost", `<div class="table-wrap"><table class="data"><thead><tr><th>Bidder</th><th>Rank</th><th class="num">Quoted</th><th class="num">At BOQ qty</th><th class="num">Freight</th>
      <th class="num">Missing scope</th><th class="num">Payment terms</th><th class="num">Delivery</th><th class="num">Evaluated</th><th class="num">Incl. GST</th></tr></thead><tbody>
      ${[...V].sort((x, y) => x.commercial.evaluated_cost - y.commercial.evaluated_cost).map((v) => { const c = v.commercial; return `<tr class="${v.id === a.summary.recommended_id ? "highlight" : ""}">
        <td><b>${esc(v.name)}</b>${v.currency !== ccy ? ` <span class="badge b-info plain">${esc(v.currency)}</span>` : ""}</td><td>${c.rank ? badge("rank", c.rank) : "—"}</td>
        <td class="num">${money(c.quoted_line_total, ccy)}</td><td class="num">${money(c.normalised_base, ccy)}</td>
        <td class="num" title="${esc(c.freight_note)}">${c.freight ? money(c.freight, ccy) : "Incl."}</td><td class="num">${c.missing_item_loading ? money(c.missing_item_loading, ccy) : "—"}</td>
        <td class="num">${money(c.payment_financing, ccy)}</td><td class="num">${c.delivery_loading ? money(c.delivery_loading, ccy) : "—"}</td><td class="num"><b>${money(c.evaluated_cost, ccy)}</b></td>
        <td class="num">${money(c.evaluated_with_tax, ccy)}</td></tr>`; }).join("")}</tbody></table></div>
      ${note(`Compared at BOQ quantities, ex-GST. Missing scope is loaded at the highest competing rate; payment terms at ${fmt(a.settings.cost_of_capital_pct)}% cost of capital.`)}`, { flush: true })}
    ${panel("Line items", `<div class="table-wrap"><table class="data"><thead><tr><th>Item</th><th>Description</th><th class="num">BOQ qty</th><th class="num">Budget</th>${V.map((v) => `<th class="num">${esc(v.name)}</th>`).join("")}<th class="num">Spread</th></tr></thead>
      <tbody>${rows}</tbody><tfoot><tr><td></td><td>Total</td><td></td><td class="num">${estTotal ? money(estTotal, ccy) : "—"}</td>${V.map((v) => `<td class="num">${money(totals[v.id], ccy)}</td>`).join("")}<td></td></tr></tfoot></table></div>`,
    { flush: true, actions: `<div class="seg"><button class="${mode === "rate" ? "active" : ""}" data-mode="rate">Rates</button><button class="${mode === "amount" ? "active" : ""}" data-mode="amount">Amounts</button></div>` })}
    ${panel("Terms", `<div class="table-wrap"><table class="data"><thead><tr><th>Term</th>${V.map((v) => `<th>${esc(v.name)}</th>`).join("")}</tr></thead><tbody>
      ${termRows.map(([label, f]) => `<tr><td class="nowrap"><b>${label}</b></td>${V.map((v) => { const x = f(v.terms); return `<td>${x ? esc(x) : '<span class="muted">—</span>'}</td>`; }).join("")}</tr>`).join("")}</tbody></table></div>`, { flush: true })}</div>`;
  $$("[data-mode]", el).forEach((b) => (b.onclick = () => { state.priceMode = b.dataset.mode; renderCommercial(el); }));
  $$("[data-cv]", el).forEach((b) => (b.onclick = () => {
    state.costVendor = b.dataset.cv;
    const v = V.find((x) => String(x.id) === b.dataset.cv);
    $("#wf").innerHTML = costWaterfall(v, ccy);
    $$("[data-cv]", el).forEach((x) => { x.classList.toggle("active", x === b); x.setAttribute("aria-pressed", x === b); });
  }));
}

// ---- Technical ----------------------------------------------------------------------------------
function renderTechnical(el) {
  const a = state.analysis, params = a.technical.parameters;
  if (!params.length) { el.innerHTML = panel("Technical", `<div class="empty">${icon("file", "big")}<b>No specification</b>Upload the technical specification under ${tabLink("documents", "Documents")}.</div>`); return; }
  if (!a.vendors.length) return needBids(el, "Technical");
  const V = a.vendors, f = state.techFilter;
  const rows = a.technical.matrix.filter((r) => {
    const p = params.find((x) => x.id === r.param_id);
    if (f === "issues") return V.some((v) => (r.cells[vkey(v.id)] || {}).status !== "compliant");
    if (f === "critical") return p.critical;
    return true;
  });
  el.innerHTML = `<div class="stack"><div class="grid g${Math.max(1, Math.min(3, V.length))}" id="tech-cards">${V.map((v) => { const t = v.technical; return `
      <section class="panel tech-card"><div class="panel-head"><h2 title="${esc(v.name)}">${esc(v.name)}</h2>${t.critical_deviations ? badge("high", plural(t.critical_deviations, "critical deviation")) : badge("yes", "No critical deviations")}</div>
        <div class="panel-body">${complianceDonut(v)}</div></section>`; }).join("")}</div>
    ${panel("Compliance", `<div class="table-wrap"><table class="data"><thead><tr><th>Parameter</th><th>Requirement</th>${V.map((v) => `<th>${esc(v.name)}</th>`).join("")}</tr></thead><tbody>
      ${rows.map((r) => { const p = params.find((x) => x.id === r.param_id); return `<tr><td><b>${esc(p.parameter)}</b>${p.critical ? ` ${badge("high", "Critical", true)}` : ""}<div class="cell-sub">${esc(p.group.replace(/^[A-Z]\.\s*/, ""))}</div></td>
        <td class="nowrap">${esc(p.required)}</td>${V.map((v) => { const c = r.cells[vkey(v.id)] || {}; return `<td title="${esc(c.note || "")}"><div class="cmp"><span class="cmp-dot cmp-${esc(c.status || "not_stated")}"></span>${esc(c.offered || "Not stated")}</div>
          ${c.status && c.status !== "compliant" ? `<div class="cell-sub">${esc(c.note || "")}</div>` : c.over_spec_pct ? `<div class="cell-sub">${esc(c.note)}</div>` : ""}</td>`; }).join("")}</tr>`; }).join("")}</tbody></table></div>
      ${note('<span class="cmp-dot cmp-compliant"></span>Compliant <span class="cmp-dot cmp-clarify"></span>To clarify <span class="cmp-dot cmp-deviation"></span>Deviation <span class="cmp-dot cmp-not_stated"></span>Not stated')}`,
    { flush: true, sub: `${params.length} parameters`, actions: `<div class="seg">${[["all", "All"], ["issues", "Issues"], ["critical", "Critical"]].map(([k, l]) => `<button class="${f === k ? "active" : ""}" data-f="${k}">${l}</button>`).join("")}</div>` })}</div>`;
  $$("[data-f]", el).forEach((b) => (b.onclick = () => { state.techFilter = b.dataset.f; renderTechnical(el); }));
}

// ---- Discrepancies ------------------------------------------------------------------------------
function renderDiscrepancies(el) {
  const a = state.analysis, all = a.discrepancies;
  if (!a.vendors.length) return needBids(el, "Discrepancies");
  const F = state.disc, ccy = a.base_currency;
  const cats = [...new Set(all.map((d) => d.category))].sort(), vendors = [...new Set(all.map((d) => d.vendor))];
  const list = all.filter((d) => F.severity.has(d.severity) && (!F.vendor || d.vendor === F.vendor) && (!F.category || d.category === F.category)
    && (!F.q || `${d.message} ${d.item || ""} ${d.category}`.toLowerCase().includes(F.q.toLowerCase())));
  const cnt = (s) => all.filter((d) => d.severity === s).length;
  el.innerHTML = `${all.length ? `<div class="grid g2" style="margin-bottom:16px">
      ${panel("By category", discrepancyBars(all, "category", F.category), { sub: "select to filter", id: "by-cat" })}
      ${panel("By bidder", discrepancyBars(all, "vendor", F.vendor), { sub: "select to filter", id: "by-vendor" })}</div>` : ""}
    <section class="panel" id="disc-list"><div class="panel-head"><h2>Discrepancies<span class="sub">${list.length} of ${all.length}</span></h2><button class="btn btn-secondary btn-sm" id="csv">${icon("download", "sm")}CSV</button></div>
    <div class="filters">${["high", "medium", "low"].map((s) => `<label class="chk"><input type="checkbox" data-sev="${s}" ${F.severity.has(s) ? "checked" : ""}/>${s[0].toUpperCase() + s.slice(1)} ${cnt(s)}</label>`).join("")}
      <select id="f-vendor" aria-label="Bidder"><option value="">All bidders</option>${vendors.map((v) => `<option ${F.vendor === v ? "selected" : ""}>${esc(v)}</option>`).join("")}</select>
      <select id="f-cat" aria-label="Category"><option value="">All categories</option>${cats.map((c) => `<option ${F.category === c ? "selected" : ""}>${esc(c)}</option>`).join("")}</select>
      <div class="search">${icon("search")}<input type="search" id="f-q" aria-label="Search discrepancies" placeholder="Search" value="${esc(F.q)}" /></div></div>
    ${list.length ? `<div class="table-wrap"><table class="data"><thead><tr><th>Ref.</th><th>Severity</th><th>Category</th><th>Bidder</th><th>Item</th><th>Finding</th><th class="num">Impact</th></tr></thead><tbody>
      ${list.map((d) => `<tr><td class="mono">${d.id}</td><td>${badge(d.severity, d.severity[0].toUpperCase() + d.severity.slice(1))}</td><td class="nowrap">${esc(d.category)}</td><td>${esc(d.vendor)}</td><td>${esc(d.item || "—")}</td>
        <td>${esc(d.message)}</td><td class="num">${d.impact ? `<span style="color:${d.impact > 0 ? "var(--bad)" : "var(--ok)"}">${money(d.impact, ccy)}</span>` : "—"}</td></tr>`).join("")}</tbody></table></div>`
      : '<div class="empty"><b>No discrepancies match</b></div>'}</section>`;
  $$("[data-sev]", el).forEach((c) => (c.onchange = () => { c.checked ? F.severity.add(c.dataset.sev) : F.severity.delete(c.dataset.sev); renderDiscrepancies(el); }));
  $("#f-vendor").onchange = (e) => { F.vendor = e.target.value; renderDiscrepancies(el); };
  if ($("#by-cat")) onActivate($("#by-cat"), "[data-key]", (k) => { F.category = F.category === k ? "" : k; renderDiscrepancies(el); });
  if ($("#by-vendor")) onActivate($("#by-vendor"), "[data-key]", (k) => { F.vendor = F.vendor === k ? "" : k; renderDiscrepancies(el); });
  $("#f-cat").onchange = (e) => { F.category = e.target.value; renderDiscrepancies(el); };
  $("#f-q").oninput = (e) => { F.q = e.target.value; clearTimeout(F._t); F._t = setTimeout(() => { renderDiscrepancies(el); const q = $("#f-q"); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }, 250); };
  $("#csv").onclick = () => {
    const lines = [["Ref", "Severity", "Category", "Bidder", "Item", "Finding", "Detail", "Impact"], ...list.map((d) => [d.id, d.severity, d.category, d.vendor, d.item || "", d.message, d.detail || "", d.impact ?? ""])]
      .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","));
    downloadBlob(new Blob([`\ufeff${lines.join("\n")}`], { type: "text/csv" }), `${state.project.code || state.project.name}-discrepancies.csv`);
  };
}

// ---- Savings ------------------------------------------------------------------------------------
function renderSavings(el) {
  const a = state.analysis;
  if (!a.vendors.length) return needBids(el, "Savings");
  const s = a.summary, ccy = a.base_currency, opps = a.optimisation;
  const itemTable = (items) => {
    if (!items || !items.length) return "";
    const keys = Object.keys(items[0]), isMoney = (k) => /rate|savings|value|overstated/.test(k);
    return `<details><summary>${plural(items.length, "line")}</summary><div class="table-wrap" style="margin-top:8px"><table class="data"><thead><tr>${keys.map((k) => `<th class="${isMoney(k) ? "num" : ""}">${esc(k.replace(/_/g, " "))}</th>`).join("")}</tr></thead><tbody>
      ${items.map((it) => `<tr>${keys.map((k) => `<td class="${isMoney(k) ? "num" : ""}">${isMoney(k) && typeof it[k] === "number" ? money(it[k], ccy) : esc(typeof it[k] === "number" ? fmt(it[k], 2) : it[k])}</td>`).join("")}</tr>`).join("")}</tbody></table></div></details>`;
  };
  el.innerHTML = `<div class="stack"><div class="grid g3">
      <div class="kpi lead"><span class="k-label">Savings identified</span><span class="k-value pos">${money(s.addressable_savings, ccy)}</span><span class="k-sub">${pct(s.addressable_savings_pct)} of recommended bid</span></div>
      <div class="kpi"><span class="k-label">Recommended bid</span><span class="k-value">${money(s.recommended_cost, ccy)}</span><span class="k-sub">${esc(s.recommended_vendor || "—")}</span></div>
      <div class="kpi"><span class="k-label">Negotiation target</span><span class="k-value">${s.recommended_cost ? money(s.recommended_cost - (s.addressable_savings || 0), ccy) : "—"}</span><span class="k-sub">evaluated, ex-GST</span></div></div>
    ${savingsWaterfall(a) ? panel("From bid to negotiation target", savingsWaterfall(a), { sub: "each opportunity that can be negotiated" }) : ""}
    ${panel("Opportunities", opps.length ? opps.map((o) => `<div class="opp"><div><div class="opp-cat">${esc(o.category)}${o.addressable ? "" : " · option"}</div>
        <div class="opp-title">${esc(o.title)}</div></div><div class="opp-saving">${o.savings ? money(o.savings, ccy) : "<small>Not quantified</small>"}</div>
      <div class="opp-desc">${esc(o.description)}</div>${itemTable(o.items)}</div>`).join("")
      : '<div class="empty"><b>No opportunities identified</b></div>', { flush: true, sub: `${opps.length}` })}</div>`;
}

// ---- Ask ----------------------------------------------------------------------------------------
function renderAsk(el) {
  const p = state.project;
  const sugg = ["Which bidder do you recommend and why?", "What must be closed before award?", "Compare payment and delivery terms", "Where can we reduce cost?",
    "Which bidders have critical deviations?", "Compare warranty offered by each bidder"];
  const svc = serviceConfig(), svcOn = assistantOn(svc);
  const svcLabel = !svcOn ? "Standard analysis" : serviceMode() === "company" ? "Company account" : serviceMode() === "personal" ? "Your own key" : assistantLabel(svc);
  el.innerHTML = `<div class="qa"><section class="panel chat"><div class="panel-head"><h2>Ask about ${esc(p.code || "this event")}</h2>
      <div class="row"><span class="small muted">Assistant: <b id="ask-svc">${esc(svcLabel)}</b></span><button class="btn btn-ghost btn-sm" id="ask-change">Change</button><button class="btn btn-ghost btn-sm" id="clear-chat">Clear</button></div></div>
      <div class="chat-log" id="chat-log"></div>
      <div class="chat-input"><textarea id="q" aria-label="Question" placeholder="Ask about bids, terms or deviations" rows="1"></textarea><button class="btn btn-primary" id="send">Ask</button></div></section>
    ${panel("Try asking", `<div class="suggest">${sugg.map((q) => `<button>${icon("arrow", "sm")}${esc(q)}</button>`).join("")}</div>`, { flush: true })}</div>`;
  const log = $("#chat-log");
  const render = () => {
    log.innerHTML = state.messages.length ? state.messages.map((m) => (m.role === "user" ? `<div class="msg user"><div class="bubble">${esc(m.content)}</div></div>`
      : `<div class="msg assistant"><div class="bubble">${md(m.content)}
        ${m.meta && m.meta.notice ? `<div class="msg-note">${esc(m.meta.notice)} This answer uses standard analysis. ${ownKeyButton()}</div>` : ""}
        ${m.meta && m.meta.sources && m.meta.sources.length ? `<details class="meta"><summary>Sources</summary>${m.meta.sources.map((x) => `<div class="small" style="margin-top:6px"><b>${esc(x.source)}</b> <span class="muted">${esc(x.excerpt.slice(0, 200))}…</span></div>`).join("")}</details>` : ""}</div></div>`)).join("")
      : `<div class="empty">${icon("msg", "big")}<b>Ask a question</b>Answers draw on this event's evaluation and documents.</div>`;
    bindOwnKey(log, () => renderAsk(el));
    log.scrollTop = log.scrollHeight;
  };
  render();
  const send = async (text) => {
    const q = (text || $("#q").value).trim();
    if (!q) return;
    $("#q").value = "";
    const history = state.messages.slice(-8);
    state.messages.push({ role: "user", content: q });
    render();
    log.insertAdjacentHTML("beforeend", '<div class="thinking"><span class="spinner dark"></span>Working…</div>');
    log.scrollTop = log.scrollHeight;
    $("#send").disabled = true;
    try {
      const r = await answer(q, state.analysis, state.documents, serviceConfig(), history);
      const msg = { role: "assistant", content: r.answer, meta: { sources: r.sources, ...(r.notice ? { notice: r.notice, reason: r.reason } : {}) } };
      state.messages.push(msg);
      await store.addMessage(state.project.id, "user", q);
      await store.addMessage(state.project.id, "assistant", r.answer, msg.meta);
    } catch (e) { state.messages.push({ role: "assistant", content: `Unable to answer: ${e.message}`, meta: {} }); }
    $("#send").disabled = false;
    render();
  };
  $("#send").onclick = () => send();
  $("#q").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } });
  $("#q").addEventListener("input", (e) => { e.target.style.height = "auto"; e.target.style.height = `${Math.min(e.target.scrollHeight + 2, 160)}px`; });
  $$(".suggest button", el).forEach((b) => (b.onclick = () => send(b.textContent)));
  $("#clear-chat").onclick = async () => { await store.clearMessages(state.project.id); state.messages = []; render(); };
  $("#ask-change").onclick = () => assistantDialog(() => renderAsk(el));
}

// ---- Report -------------------------------------------------------------------------------------
async function renderReport(el) {
  el.innerHTML = `<div class="stack"><section class="panel no-print" id="report-actions"><div class="panel-head"><h2>Evaluation report</h2><div class="row">
      <button class="btn btn-primary btn-sm" id="r-pdf">${icon("download", "sm")}PDF</button><button class="btn btn-secondary btn-sm" id="r-xlsx">${icon("download", "sm")}Excel</button>
      <button class="btn btn-secondary btn-sm" id="r-json">${icon("download", "sm")}JSON</button><button class="btn btn-secondary btn-sm" id="r-print">${icon("print", "sm")}Print</button></div></div></section>
    <section class="panel report-doc" id="report-doc"><div class="empty"><div class="spinner dark" style="margin:0 auto 10px"></div>Preparing report</div></section></div>`;
  const withBtn = (id, fn) => { $(id).onclick = async (e) => { const b = e.currentTarget, h = b.innerHTML; b.disabled = true; b.textContent = "Preparing…"; await busy(fn).catch(() => {}); b.disabled = false; b.innerHTML = h; }; };
  withBtn("#r-pdf", () => exportPdfFile(state.report));
  withBtn("#r-xlsx", () => exportXlsx(state.report));
  withBtn("#r-json", async () => exportJson(state.report));
  $("#r-print").onclick = () => window.print();
  const cfg = serviceConfig(), seq = state.renderSeq, analysis = state.analysis;
  if (!state.report) {
    let built;
    try { built = await buildReport(analysis, state.documents, cfg, assistantOn(cfg)); } catch (e) { if (seq === state.renderSeq && $("#report-doc")) $("#report-doc").innerHTML = `<div class="callout">${esc(e.message)}</div>`; return; }
    if (analysis !== state.analysis) return; // the event changed while the report was being prepared
    state.report = built;
  }
  const r = state.report, ccy = r.currency, k = r.kpis, doc = $("#report-doc");
  if (!doc || seq !== state.renderSeq) return;
  if (!r.vendor_summary.length) { doc.innerHTML = '<div class="empty"><b>No bids to report</b>The report is available once quotations are uploaded.</div>'; return; }
  const tbl = (head, rows, num = []) => `<div class="table-wrap"><table class="data"><thead><tr>${head.map((h, i) => `<th class="${num.includes(i) ? "num" : ""}">${esc(h)}</th>`).join("")}</tr></thead>
    <tbody>${rows.map((row) => `<tr>${row.map((c, i) => `<td class="${num.includes(i) ? "num" : ""}">${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  const nv = r.price_comparison.vendors.length, dc = r.doc_control;
  doc.innerHTML = `${r.summary_notice ? `<div class="callout no-print" style="margin-bottom:18px">${esc(r.summary_notice)} The executive summary below uses standard analysis. ${ownKeyButton()}</div>` : ""}<div class="rep-head"><div><div class="co"><img src="/assets/logo.svg" alt="" width="30" height="30" />${esc(BRAND.wordmark)}</div>
      <h1>${esc(r.title)}</h1><div class="muted">${esc(r.project.name)}</div></div>
      <table class="doc-control"><tbody>${dc.map(([key, v]) => `<tr><td>${esc(key)}</td><td>${esc(v)}</td></tr>`).join("")}</tbody></table></div>
    <div class="grid g4">
      <div class="kpi lead"><span class="k-label">Recommended</span><span class="k-value name">${esc(k.recommended_vendor || "—")}</span><span class="k-sub">${money(k.recommended_cost, ccy)}</span></div>
      <div class="kpi"><span class="k-label">Lowest bid</span><span class="k-value name">${esc(k.l1_vendor || "—")}</span><span class="k-sub">${money(k.l1_cost, ccy)}</span></div>
      <div class="kpi"><span class="k-label">Discrepancies</span><span class="k-value name">${k.discrepancies.high} high · ${k.discrepancies.medium} medium</span><span class="k-sub">${k.discrepancies.low} low</span></div>
      <div class="kpi"><span class="k-label">Savings identified</span><span class="k-value name pos">${money(k.addressable_savings, ccy)}</span></div></div>
    <h2>1. Executive summary</h2>${r.executive_summary.map((x) => `<p>${esc(x)}</p>`).join("")}
    <h2>2. Ranking</h2>${tbl(["Pos.", "Bidder", "Price rank", "Quoted", "Evaluated", "Scope", "Technical", "Overall", "Qualified"],
      r.vendor_summary.map((v) => [v.position ?? "—", `<b>${esc(v.vendor)}</b>`, esc(v.rank), money(v.quoted_total, ccy), `<b>${money(v.evaluated_cost, ccy)}</b>`, pct(v.coverage_pct, 0),
        v.technical_score !== null ? pct(v.technical_score) : "—", fmt(v.overall_score), v.qualified ? "Yes" : `No - <span class="small muted">${esc(v.reasons.join("; "))}</span>`]), [3, 4])}
    <h2>3. Weighted scoring</h2>${tbl(["Bidder", ...Object.entries(r.scoring.weights).map(([key, w]) => `${key[0].toUpperCase() + key.slice(1)} (${fmt(w, 0)}%)`), "Overall"],
      r.scoring.rows.map((x) => [esc(x.vendor), ...Object.keys(r.scoring.weights).map((key) => fmt(x[key])), `<b>${fmt(x.overall)}</b>`]))}
    <h2>4. Evaluated cost</h2>${tbl(["Bidder", "At BOQ qty", "Freight", "Missing scope", "Payment terms", "Delivery", "Evaluated", "GST", "Incl. GST"],
      r.cost_build_up.map((b) => [esc(b.vendor), money(b.normalised_base, ccy), money(b.freight, ccy), money(b.missing_item_loading, ccy), money(b.payment_financing, ccy),
        money(b.delivery_loading, ccy), `<b>${money(b.evaluated_cost, ccy)}</b>`, money(b.tax_amount, ccy), money(b.evaluated_with_tax, ccy)]), [1, 2, 3, 4, 5, 6, 7, 8])}
    <h2>5. Commercial terms</h2>${tbl(["Bidder", "Price basis", "Payment", "Delivery", "Warranty", "Validity", "Freight"],
      r.commercial_terms.map((t) => [`<b>${esc(t.vendor)}</b>`, esc(t.price_basis), esc(t.payment), esc(t.delivery), esc(t.warranty), esc(t.validity), esc(t.freight)]))}
    <h2>6. Line items</h2>${tbl(["Item", "Description", "Qty", "Budget", ...r.price_comparison.vendors, "Spread"],
      r.price_comparison.rows.map((x) => [esc(x.item_no), esc(x.description), `${fmt(x.qty, 2)} ${esc(x.unit || "")}`, money(x.est_rate, ccy),
        ...x.rates.map((c) => (c.rate === null ? '<span style="color:var(--bad)">Not quoted</span>' : c.lowest ? `<b style="color:var(--ok)">${money(c.rate, ccy)}</b>` : money(c.rate, ccy))),
        x.spread_pct !== null ? pct(x.spread_pct, 0) : "—"]), [2, 3, ...[...Array(nv).keys()].map((i) => 4 + i), 4 + nv])}
    ${r.technical_compliance.rows.length ? `<h2>7. Technical compliance</h2>${tbl(["Parameter", "Requirement", ...r.technical_compliance.vendors],
      r.technical_compliance.rows.map((x) => [`${esc(x.parameter)}${x.critical ? ` ${badge("high", "Critical", true)}` : ""}`, esc(x.required), ...x.cells.map((c) => `<div class="cmp"><span class="cmp-dot cmp-${esc(c.status || "not_stated")}"></span>${esc(c.offered || "Not stated")}</div>`)]))}` : ""}
    <h2>8. Discrepancies (${r.discrepancies.length})</h2>${tbl(["Ref.", "Severity", "Category", "Bidder", "Item", "Finding", "Impact"],
      r.discrepancies.map((d) => [d.id, badge(d.severity, d.severity[0].toUpperCase() + d.severity.slice(1)), esc(d.category), esc(d.vendor), esc(d.item || ""), esc(d.message), d.impact ? money(d.impact, ccy) : ""]), [6])}
    <h2>9. Savings</h2>${tbl(["Ref.", "Category", "Opportunity", "Value"], r.optimisation.map((o) => [o.id, esc(o.category), `<b>${esc(o.title)}</b><div class="cell-sub">${esc(o.description)}</div>`, o.savings ? money(o.savings, ccy) : "—"]), [3])}
    <h2>10. Next steps</h2><ol>${r.next_steps.map((x) => `<li>${esc(x)}</li>`).join("")}</ol>
    <h2>11. Basis of evaluation</h2><ul class="small">${r.methodology.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
    <h2>12. Documents</h2>${tbl(["Document", "Type", "Bidder"], r.documents.map((d) => [esc(d.filename), esc(TYPE_LABEL[d.type] || d.type), esc(d.vendor)]))}`;
  bindOwnKey(doc, () => { state.report = null; renderReport(el); });
}

// ---- Settings (event details and criteria) -------------------------------------------------------
function renderCriteria(el) {
  const p = state.project, s = mergedSettings(p.settings), w = s.weights;
  const num = (key, label, step = "any") => `<label class="field">${label}<input type="number" step="${step}" data-key="${key}" value="${s[key] ?? ""}" /></label>`;
  el.innerHTML = `<div class="stack">
    ${panel("Event details", `<div class="form-grid">
      <label class="field span-2">Name<input type="text" id="p-name" value="${esc(p.name)}" /></label>
      <label class="field">RFQ number<input type="text" id="p-code" value="${esc(p.code || "")}" /></label>
      <label class="field">Site<input type="text" id="p-site" value="${esc(p.site || "")}" /></label>
      <label class="field">Category<select id="p-cat"><option value=""></option>${CATEGORIES.map((c) => `<option ${p.category === c ? "selected" : ""}>${esc(c)}</option>`).join("")}</select></label>
      <label class="field">Status<select id="p-status">${EVENT_STATUSES.map((x) => `<option ${(p.status || "Draft") === x ? "selected" : ""}>${x}</option>`).join("")}</select></label>
      <label class="field">Owner<input type="text" id="p-owner" value="${esc(p.owner || "")}" /></label>
      <label class="field">Bids due<input type="date" id="p-due" value="${esc(p.bid_due || "")}" /></label>
      <label class="field">Buying entity<input type="text" id="p-client" value="${esc(p.client || "")}" /></label>
      <label class="field span-3">Scope<textarea id="p-desc" rows="2">${esc(p.description || "")}</textarea></label></div>
      <div class="form-actions"><button class="btn btn-primary" id="save-proj">Save details</button></div>`)}
    ${panel("Scoring weights", `<div class="grid g5">${Object.keys(w).map((k) => `<label class="field">${k[0].toUpperCase() + k.slice(1)} (%)<input type="number" min="0" max="100" step="1" data-weight="${k}" value="${w[k]}" /></label>`).join("")}</div>`,
      { sub: '<span id="w-total"></span>' })}
    ${panel("Evaluation rules", `<div class="grid g4 fields">
      ${num("technical_threshold", "Technical pass mark (%)")}${num("min_coverage_pct", "Minimum scope coverage (%)")}${num("cost_of_capital_pct", "Cost of capital (% p.a.)")}${num("freight_loading_pct", "Freight loading (%)")}
      ${num("required_delivery_days", "Required delivery (days)", "1")}${num("delivery_loading_pct_per_week", "Late delivery loading (%/week)")}${num("outlier_pct", "High rate flag (% over median)")}${num("low_outlier_pct", "Low rate flag (% under median)")}
      <label class="field">Base currency<input type="text" data-key="base_currency" value="${esc(s.base_currency || "")}" placeholder="${esc(state.analysis.base_currency)}" /></label>
      <label class="field">Missing scope<select data-key="load_missing_items"><option value="true" ${s.load_missing_items ? "selected" : ""}>Load at highest rate</option><option value="false" ${!s.load_missing_items ? "selected" : ""}>Do not load</option></select></label>
      <label class="field span-2">Exchange rates (1 unit in INR)<textarea class="fit" rows="1" id="fx">${esc(Object.entries(s.fx_rates).filter(([k]) => k !== "INR").map(([k, v]) => `${k} ${v}`).join(", "))}</textarea>
        <span class="hint">For example: EUR 90, USD 83</span></label></div>
      <div class="form-actions"><button class="btn btn-primary" id="save-eval">Save and re-evaluate</button><button class="btn btn-secondary" id="reset-eval">Restore defaults</button></div>`)}
    ${panel("Delete event", `<div class="row"><span class="muted">Removes the event, its documents and its questions from this browser.</span><span class="spacer"></span><button class="btn btn-danger" id="del-proj">${icon("trash", "sm")}Delete event</button></div>`)}</div>`;
  fitText(el);
  const save = async (patch, msg) => { if (!(await attempt(() => store.saveProject({ ...state.project, ...patch }), msg))) return; await loadEvent(p.id); await loadProjects(); route(); };
  const wTotal = () => {
    const t = $$("[data-weight]", el).reduce((n, i) => n + (Number(i.value) || 0), 0);
    $("#w-total").innerHTML = t === 100 ? "Total 100%" : `<span style="color:var(--bad)">Total ${t}%, should be 100%</span>`;
    return t;
  };
  $$("[data-weight]", el).forEach((i) => (i.oninput = wTotal));
  wTotal();
  $("#save-proj").onclick = () => save({ name: $("#p-name").value.trim() || p.name, code: $("#p-code").value.trim(), site: $("#p-site").value.trim(), category: $("#p-cat").value,
    status: $("#p-status").value, owner: $("#p-owner").value.trim(), bid_due: $("#p-due").value, client: $("#p-client").value.trim(), description: $("#p-desc").value.trim() }, "Event saved");
  $("#save-eval").onclick = () => {
    if (wTotal() !== 100) return toast("Scoring weights must add up to 100%", "error");
    const settings = { weights: {} };
    $$("[data-weight]", el).forEach((i) => (settings.weights[i.dataset.weight] = Number(i.value) || 0));
    $$("[data-key]", el).forEach((i) => {
      const k = i.dataset.key;
      if (k === "base_currency") settings[k] = i.value.trim().toUpperCase();
      else if (k === "load_missing_items") settings[k] = i.value === "true";
      else if (k === "required_delivery_days") settings[k] = i.value === "" ? null : Number(i.value);
      else if (i.value !== "") settings[k] = Number(i.value);
    });
    const fx = parseRates($("#fx").value);
    if (!fx) return toast("Enter exchange rates as currency and rate pairs, for example: EUR 90, USD 83", "error");
    settings.fx_rates = { INR: 1, ...fx };
    save({ settings }, "Criteria saved");
  };
  $("#reset-eval").onclick = () => save({ settings: {} }, "Defaults restored");
  $("#del-proj").onclick = async () => {
    if (!(await confirmDialog({ title: "Delete event", body: `Delete <b>${esc(p.code || p.name)}</b> and all of its documents? This cannot be undone.`, ok: "Delete event", danger: true }))) return;
    if (!(await attempt(() => store.deleteProject(p.id), "Event deleted"))) return;
    state.project = null; await loadProjects(); go("#/events");
  };
}

/** "EUR 90, USD=83.5; GBP 105" -> { EUR: 90, USD: 83.5, GBP: 105 }. Null if empty or any pair is malformed. */
function parseRates(text) {
  const parts = String(text || "").split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean);
  const out = {};
  for (const part of parts) {
    const m = /^([A-Za-z]{3})\s*[=:\s]\s*([0-9]+(?:\.[0-9]+)?)$/.exec(part);
    if (!m || !(Number(m[2]) > 0)) return null;
    out[m[1].toUpperCase()] = Number(m[2]);
  }
  return Object.keys(out).length ? out : null;
}

// ------------------------------------------------------------------------------------------------
// Administration
// ------------------------------------------------------------------------------------------------
async function renderIntegrations(el) {
  const cur = { ...ASSISTANT_DEFAULTS, ...state.service };
  el.innerHTML = `<div class="page">${crumbs("Administration", "Integrations")}
    <div class="page-head"><div><h1>Integrations</h1><div class="desc">The assistant answers questions, reads unstructured documents and drafts report summaries</div></div></div>
    <div class="grid g-2-1" style="align-items:start">
    <section class="panel" id="svc-panel"><div class="panel-head"><h2>Assistant service</h2><span id="conn-state"></span></div><div class="panel-body stack" style="gap:14px">
      <label class="field">Provider<select id="svc-provider"><option value="off">Off (standard analysis only)</option><option value="company">Company account</option>
        <option value="gemini">Google Gemini, personal key</option><option value="openai">OpenAI or compatible endpoint</option><option value="ollama">Local server (Ollama)</option></select><span class="hint" id="svc-provider-hint"></span></label>
      <div id="svc-fields" class="stack" style="gap:14px">
        <label class="field" id="svc-url-wrap">Endpoint<input type="url" id="svc-url" /></label>
        <div class="field" id="svc-model-wrap"><label for="svc-model">Model</label><div class="row" style="flex-wrap:nowrap"><input type="text" id="svc-model" list="svc-models" /><datalist id="svc-models"></datalist><button class="btn btn-secondary" id="svc-fetch">Show available</button></div></div>
        <label class="field" id="svc-key-wrap">API key<input type="password" id="svc-key" autocomplete="off" spellcheck="false" /><span class="hint">Stored only in this browser.</span></label>
        <label class="field" id="svc-code-wrap">Access code<input type="password" id="svc-code" autocomplete="off" /><span class="hint">Provided by your administrator.</span></label>
        <label class="field">Read documents with the assistant<select id="svc-extract"><option value="fallback">Only when standard reading finds no data</option><option value="always">Always</option><option value="off">Never</option></select></label></div>
      <div id="svc-test-result" aria-live="polite"></div>
      <div class="form-actions" style="margin-top:2px"><button class="btn btn-primary" id="svc-save">Save</button><button class="btn btn-secondary" id="svc-test">Test connection</button></div></div></section>
    ${panel("How data is handled", `<ul class="small" style="margin:0;padding-left:18px;color:var(--text-2);line-height:1.6">
      <li>Documents are read in this browser and are not uploaded.</li>
      <li>With the company account, questions and the relevant excerpts go to the provider through this site's server, which holds the key.</li>
      <li>With a personal key, requests go directly from this browser to the provider.</li>
      <li>When the assistant is off, every feature still works with standard analysis.</li></ul>`)}
    </div></div>`;
  const seq = state.renderSeq;
  const P = $("#svc-provider");
  P.value = cur.provider; $("#svc-url").value = cur.base_url; $("#svc-model").value = cur.model; $("#svc-key").value = cur.api_key;
  $("#svc-code").value = cur.access_code || ""; $("#svc-extract").value = cur.doc_reading;
  $("#conn-state").innerHTML = assistantOn(serviceConfig()) ? badge("yes", "Active") : badge("neutral", "Off");
  const sync = () => {
    const pv = P.value;
    $("#svc-fields").classList.toggle("hidden", pv === "off");
    $("#svc-test").classList.toggle("hidden", pv === "off");
    $("#svc-key-wrap").classList.toggle("hidden", pv !== "openai" && pv !== "gemini");
    $("#svc-code-wrap").classList.toggle("hidden", pv !== "company" || !state.company.access_code_required);
    $("#svc-url-wrap").classList.toggle("hidden", pv === "company" || pv === "gemini");
    $("#svc-model-wrap").classList.toggle("hidden", pv === "company");
    $("#svc-url").placeholder = pv === "ollama" ? "http://localhost:11434" : "https://api.openai.com/v1";
    $("#svc-model").placeholder = pv === "gemini" ? DEFAULT_GEMINI_MODEL : pv === "openai" ? "gpt-4o-mini" : "";
    $("#svc-provider-hint").textContent = pv === "company" && !state.company.configured ? "The company account is not set up on this deployment." : "";
    $("#svc-test-result").innerHTML = "";
  };
  P.onchange = sync; sync();
  companyAccountStatus().then((c) => { if (seq !== state.renderSeq || !document.contains(P)) return; state.company = c; sync(); });
  const form = () => ({ provider: P.value, base_url: $("#svc-url").value.trim(), model: $("#svc-model").value.trim(), api_key: $("#svc-key").value.trim(),
    access_code: $("#svc-code").value.trim(), doc_reading: $("#svc-extract").value, temperature: ASSISTANT_DEFAULTS.temperature });
  const pending = (btn, label) => { const h = btn.innerHTML; btn.disabled = true; btn.innerHTML = `<span class="spinner dark"></span>${label}`; return () => { btn.disabled = false; btn.innerHTML = h; }; };
  $("#svc-fetch").onclick = async (e) => {
    const done = pending(e.currentTarget, "Loading");
    try { const models = await listModels(form()); $("#svc-models").innerHTML = models.map((x) => `<option value="${esc(x)}">`).join(""); toast(`${plural(models.length, "model")} available`, "ok"); $("#svc-model").focus(); }
    catch (err) { toast(`Could not load the model list: ${err.message}`, "error"); }
    done();
  };
  $("#svc-test").onclick = async (e) => {
    const done = pending(e.currentTarget, "Testing");
    const r = await testConnection(form());
    done();
    $("#svc-test-result").innerHTML = `<div class="callout ${r.ok ? "ok" : "err"}">${esc(r.ok ? "Connection successful." : r.message)}</div>`;
  };
  $("#svc-save").onclick = () => {
    const f = form();
    if ((f.provider === "gemini" || f.provider === "openai") && !f.api_key) return toast("Enter an API key", "error");
    if ((f.provider === "openai" || f.provider === "ollama") && !f.model) return toast("Enter a model name", "error");
    if (f.provider === "gemini" || f.provider === "openai") savePersonal({ provider: f.provider, api_key: f.api_key, model: f.model });
    applySettings(f); toast("Integration saved", "ok"); renderIntegrations(el);
  };
}

function renderDataSettings(el) {
  const seq = state.renderSeq;
  el.innerHTML = `<div class="page">${crumbs("Administration", "Data &amp; backup")}
    <div class="page-head"><div><h1>Data &amp; backup</h1><div class="desc">Events and documents are stored in this browser on this device</div></div></div>
    <div class="grid g2" id="data-grid" style="max-width:1100px">
      ${panel("Back up", `<p class="small muted" style="margin:0 0 14px">Download every event with its extracted data, evaluation settings and questions. Original files are not included.</p>
        <button class="btn btn-primary" id="bk">${icon("download", "sm")}Download backup</button>`)}
      ${panel("Restore", `<p class="small muted" style="margin:0 0 14px">Import events from a backup file. Events with the same ID are replaced.</p>
        <button class="btn btn-secondary" id="rs-btn">${icon("upload", "sm")}Choose backup file</button><input type="file" id="rs" accept=".json,application/json" hidden />`)}
      ${panel("Storage", `<dl class="kv"><dt>Events</dt><dd>${state.projects.length}</dd><dt>Documents</dt><dd id="st-docs">—</dd><dt>Space used</dt><dd id="st-used">—</dd></dl>`)}
      ${panel("Reset", `<p class="small muted" style="margin:0 0 14px">Reload the standard workspace, or remove all events and documents from this browser.</p>
        <div class="row"><button class="btn btn-secondary" id="reset-ws">${icon("refresh", "sm")}Restore standard workspace</button><button class="btn btn-danger" id="clr">${icon("trash", "sm")}Clear all data</button></div>`)}</div></div>`;
  (async () => {
    const docs = (await Promise.all(state.projects.map((p) => store.listDocuments(p.id)))).reduce((n, d) => n + d.length, 0);
    let used = "—";
    try { if (navigator.storage && navigator.storage.estimate) used = `${((await navigator.storage.estimate()).usage / 1048576).toFixed(1)} MB`; } catch (_) { /* not supported */ }
    if (seq !== state.renderSeq || !$("#st-docs")) return;
    $("#st-docs").textContent = docs; $("#st-used").textContent = used;
  })();
  $("#bk").onclick = async () => {
    const ok = await attempt(async () => downloadBlob(new Blob([JSON.stringify(await store.exportBackup(), null, 1)], { type: "application/json" }),
      `${BRAND.wordmark.toLowerCase()}-sourcing-backup-${new Date().toISOString().slice(0, 10)}.json`), "Backup downloaded");
    return ok;
  };
  $("#rs-btn").onclick = () => $("#rs").click();
  $("#rs").onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = "";
    if (!f) return;
    let data;
    try { data = JSON.parse(await f.text()); } catch (_) { return toast("This file is not a valid backup", "error"); }
    try { const n = await store.importBackup(data); toast(`${plural(n, "event")} restored`, "ok"); state.project = null; resetFilters(); await loadProjects(); go("#/events"); } catch (err) { toast(`Restore failed: ${err.message}`, "error"); }
  };
  $("#reset-ws").onclick = async () => {
    if (!(await confirmDialog({ title: "Restore standard workspace", body: "All current events and documents in this browser are replaced with the standard workspace.", ok: "Restore workspace", danger: true }))) return;
    for (const p of state.projects) await store.deleteProject(p.id);
    await attempt(loadWorkspace, "Standard workspace restored"); state.project = null; resetFilters(); await loadProjects(); go("#/events");
  };
  $("#clr").onclick = async () => {
    if (!(await confirmDialog({ title: "Clear all data", body: "Remove every event, document and question from this browser? Download a backup first if you may need them.", ok: "Clear all data", danger: true }))) return;
    for (const p of state.projects) await store.deleteProject(p.id);
    state.project = null; resetFilters(); await loadProjects(); toast("All data cleared", "ok"); go("#/events");
  };
}

// ------------------------------------------------------------------------------------------------
// New event
// ------------------------------------------------------------------------------------------------
function newEventModal() {
  const m = modal({ title: "New sourcing event",
    body: `<div class="form-grid" style="grid-template-columns:1fr 1fr">
      <label class="field" style="grid-column:1/-1">Name <span class="hint">Required</span><input type="text" id="np-name" placeholder="For example: Black-mass dryer and conveying" required /></label>
      <label class="field">RFQ number<input type="text" id="np-code" placeholder="RFQ-${BRAND.year}-021" /></label>
      <label class="field">Category<select id="np-cat">${CATEGORIES.map((c) => `<option>${esc(c)}</option>`).join("")}</select></label>
      <label class="field">Site<input type="text" id="np-site" placeholder="For example: Pre-treatment Plant 1, Chakan" /></label>
      <label class="field">Bids due<input type="date" id="np-due" /></label>
      <label class="field">Owner<input type="text" id="np-owner" /></label>
      <label class="field">Buying entity<input type="text" id="np-client" value="${esc(BRAND.legalName)}" /></label></div>`,
    foot: '<button class="btn btn-secondary" id="np-cancel">Cancel</button><button class="btn btn-primary" id="np-create">Create event</button>' });
  $("#np-cancel", m.el).onclick = m.close;
  const create = async () => {
    const name = $("#np-name", m.el).value.trim();
    if (!name) { $("#np-name", m.el).focus(); return toast("Enter a name for the event", "error"); }
    let p;
    const ok = await attempt(async () => { p = await store.saveProject({ name, code: $("#np-code", m.el).value.trim(), category: $("#np-cat", m.el).value, site: $("#np-site", m.el).value.trim(),
      bid_due: $("#np-due", m.el).value, owner: $("#np-owner", m.el).value.trim(), client: $("#np-client", m.el).value.trim(), status: "Draft" }); }, "Event created");
    if (!ok) return;
    m.close(); await loadProjects(); go(`#/event/${encodeURIComponent(p.id)}/documents`);
  };
  $("#np-create", m.el).onclick = create;
  $$("input", m.el).forEach((i) => i.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); create(); } }));
}

// ------------------------------------------------------------------------------------------------
// Product tour
// ------------------------------------------------------------------------------------------------
const TOUR_SEEN = "recova.tourSeen";

/** Steps through every page. Event steps use RFQ-2026-014 when present, otherwise the first event with bids. */
function tourSteps() {
  const P = state.projects, withBids = P.filter((p) => (p.summary_cache || {}).quotations > 0);
  const ev = (P.find((p) => p.id === "evt-2026-014" && (p.summary_cache || {}).quotations) || withBids[0] || {}).id;
  const at = (tab) => `#/event/${encodeURIComponent(ev)}/${tab}`;
  const evName = ev ? (P.find((p) => p.id === ev) || {}).code || "this event" : "";
  const steps = [
    { route: "#/events", section: "Welcome", title: `Welcome to ${BRAND.product}`, text: "This tour visits every part of the application in about two minutes. Use the → and ← keys or the buttons below, and press Esc to leave at any time." },
    { route: "#/events", target: "#ev-kpis", section: "Sourcing events", title: "The portfolio at a glance", text: "Active events, the value of the recommended bids, savings found so far and open high-severity issues across every site." },
    { route: "#/events", target: "#status-chart", section: "Sourcing events", title: "Value by status", text: "Each slice is the value of the events in one status. Select a slice to filter the events table to that status." },
    { route: "#/events", target: "#calendar", section: "Sourcing events", title: "Bid calendar", text: "When each RFQ opened and when its bids are due, with a line for today. Select an event to open it." },
    { route: "#/events", target: "#ev-panel", section: "Sourcing events", title: "Events register", text: "Every RFQ with its site, owner, bid due date, recommended bidder, value and open issues. Filter by status, search, or sort any column." },
    { route: "#/events", target: "#p-needs-attention", section: "Sourcing events", title: "Needs attention", text: "Offers about to expire, high-severity issues and recommendations waiting for approval, each one link away." },
    { route: "#/events", target: "#p-assistant", section: "Sourcing events", title: "The assistant", text: "Google Gemini answers questions, reads documents that are not in a clean table and writes report summaries. If the company account is busy, switch to your own free key here." },
  ];
  if (ev) steps.push(
    { route: at("summary"), target: ".page-head", section: "Inside an event", title: `Inside ${evName}`, text: "Each sourcing event holds its BOQ, specification and quotations. The tabs below take you through the evaluation, from the summary to the report." },
    { route: at("summary"), target: "#sum-kpis", section: "Summary", title: "The answer first", text: "The recommended bidder, its evaluated cost, the lowest bid, savings identified and the variance against budget." },
    { route: at("summary"), target: "#sum-rec", section: "Summary", title: "Recommendation and conditions", text: "Why this bidder is recommended, and the points to close with them in writing before award." },
    { route: at("summary"), target: "#p-bid-ranking", section: "Summary", title: "Bid ranking", text: "Quoted and evaluated cost, scope covered, technical compliance and the overall score for every bidder, with qualification status." },
    { route: at("summary"), target: "#scatter", section: "Summary", title: "Price against technical", text: "Each bubble is a bidder: further left is cheaper, higher is more compliant and bigger covers more scope. Below the dashed line fails the pass mark. Select a bubble to see its cost build-up." },
    { route: at("summary"), target: "#radar", section: "Summary", title: "Score profile", text: "How each bidder scores on price, technical, delivery, warranty and payment. Select a name to hide or show it." },
    { route: at("summary"), target: "#whatif", section: "Summary", title: "What if the weights change?", text: "Drag a slider to re-weight the criteria and watch the ranking re-order live. Save the result as this event's weights." },
    { route: at("documents"), target: "#doc-checklist", section: "Documents", title: "What has been received", text: "The bill of quantities, the technical specification and the quotations, with how much was read from each." },
    { route: at("documents"), target: "#dropzone", section: "Documents", title: "Upload documents", text: "Drop PDF, Excel, Word or CSV files. Each is read in the browser and sorted into BOQ, specification or quotation, with the bidder identified." },
    { route: at("documents"), target: "#p-documents", section: "Documents", title: "Check and correct", text: "Open a document to review or correct its line items, terms and parameters, read it again, or read it with the assistant." },
    { route: at("commercial"), target: "#costwf", section: "Commercial", title: "Cost build-up", text: "From price at BOQ quantities to evaluated cost: freight, missing scope, payment terms and late delivery. Switch bidders with the buttons." },
    { route: at("commercial"), target: "#p-line-items", section: "Commercial", title: "Line by line", text: "Every BOQ line with each bidder's rate, the lowest highlighted and the spread between bids. Switch between rates and amounts." },
    { route: at("technical"), target: "#tech-cards", section: "Technical", title: "Compliance at a glance", text: "How much of the specification each bidder meets, and any critical deviations that rule them out." },
    { route: at("technical"), target: "#p-compliance", section: "Technical", title: "Requirement against offer", text: "Every parameter against what each bidder offered, with units converted before comparing. Filter to issues or critical items." },
    { route: at("discrepancies"), target: "#by-cat", section: "Discrepancies", title: "Where the problems are", text: "Findings grouped by category and by bidder. Select a bar to filter the list below." },
    { route: at("discrepancies"), target: "#disc-list", section: "Discrepancies", title: "Every finding", text: "Arithmetic and total errors, missing scope, unusual rates, expiring offers and deviations, each with its severity and cost impact. Export to CSV." },
    { route: at("savings"), target: "#p-from-bid-to-negotiation-target", section: "Savings", title: "From bid to negotiation target", text: "Each negotiable saving takes the recommended bid down towards a target price for negotiation." },
    { route: at("ask"), target: ".chat", section: "Ask", title: "Ask in plain language", text: "Ask about bids, terms, deviations or a single line item. Answers draw on the evaluation and the documents, with sources listed." },
    { route: at("report"), target: "#report-actions", section: "Report", title: "Evaluation report", text: "A branded report with document control for the capex committee. Download it as PDF, Excel or JSON, or print it." },
    { route: at("criteria"), target: "#p-scoring-weights", section: "Settings", title: "Evaluation rules", text: "Scoring weights, pass marks, loadings and exchange rates for this event. Saving re-runs the evaluation." },
  );
  steps.push(
    { route: "#/admin/integrations", target: "#svc-panel", section: "Administration", title: "Integrations", text: "Choose the assistant: the company account, your own Gemini or OpenAI key, a compatible endpoint or a local server." },
    { route: "#/admin/data", target: "#data-grid", section: "Administration", title: "Data and backup", text: "Everything is stored in this browser. Download a backup, restore it on another device, or reload the standard workspace." },
    { route: "#/events", section: "Done", title: "You are ready", text: "Open any event to explore, or create a new one and upload your own documents. You can take this tour again from Product tour in the menu." },
  );
  return steps;
}

let tour = null;
function startTour() {
  if (tour && tour.active) return;
  $(".upload-tray")?.remove();
  $$(".modal-backdrop").forEach((m) => m.remove());
  tour = createTour({
    steps: tourSteps(),
    navigate: (hash) => { if (location.hash !== hash) location.hash = hash; },
    isRendered: (hash) => $("#view").dataset.route === hash,
    onEnd: () => localStorage.setItem(TOUR_SEEN, "1"),
  });
  tour.start();
}

// ------------------------------------------------------------------------------------------------
// Boot
// ------------------------------------------------------------------------------------------------
(async function boot() {
  renderStatic();
  initTooltips();
  try { await loadProjects(); } catch (e) { toast(`Browser storage is unavailable: ${e.message}`, "error"); }
  const companyP = companyAccountStatus();
  if (!state.projects.length && !localStorage.getItem("recova.workspace")) {
    $("#view").innerHTML = '<div class="page"><div class="empty" style="padding:120px 20px"><div class="spinner dark" style="margin:0 auto 12px;width:22px;height:22px"></div>Loading workspace</div></div>';
    try { await loadWorkspace(); await loadProjects(); } catch (e) { toast(e.message, "error"); }
  }
  // Use the company account by default when the server offers one. Do not hold the first page for a slow network.
  let applied = false;
  const applyCompany = (c) => {
    if (applied) return;
    applied = true;
    state.company = c;
    if (!hasSavedSettings() && c.configured) state.service = { ...ASSISTANT_DEFAULTS, provider: "company" };
  };
  const early = await Promise.race([companyP, new Promise((r) => setTimeout(() => r(null), 1500))]);
  if (early) applyCompany(early);
  else companyP.then((c) => { applyCompany(c); if (state.route.view === "events" && c.configured) renderEvents($("#view")); });
  window.addEventListener("hashchange", route);
  route();
  if (!localStorage.getItem(TOUR_SEEN) && !location.hash.startsWith("#/tour")) {
    setTimeout(() => { if (!(tour && tour.active)) toast("New here? Take a two-minute tour of every page.", "", { label: "Start the tour", onClick: startTour }); }, 1200);
  }
})();
