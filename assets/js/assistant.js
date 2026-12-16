// Assistant: provider clients, document retrieval, Q&A, executive summary and assisted document reading.
// Every feature has a standard (offline) path; a connected provider adds free-form answers.
import { capitalise, clean, count, money, normKey, parseNumber, partialRatio, shortMoney, tokenSetRatio } from "./utils.js";

// ---------------------------------------------------------------------------------------------
// Settings and provider clients
// ---------------------------------------------------------------------------------------------
const KEY = "recova.assistant";
export const ASSISTANT_DEFAULTS = { provider: "off", base_url: "", model: "", api_key: "", access_code: "", temperature: 0.1, doc_reading: "fallback" };
export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
const GEMINI_FALLBACKS = ["gemini-3.1-flash-lite", "gemini-flash-lite-latest"];
const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta";

export function loadSettings() {
  try { return { ...ASSISTANT_DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch (_) { return { ...ASSISTANT_DEFAULTS }; }
}
export const hasSavedSettings = () => !!localStorage.getItem(KEY);
export function saveSettings(s) { localStorage.setItem(KEY, JSON.stringify(s)); }
export const assistantOn = (s) => !!s && (s.provider === "company" || (s.provider === "gemini" && !!s.api_key)
  || ((s.provider === "openai" || s.provider === "ollama") && !!s.model));
export function assistantLabel(s) {
  if (!assistantOn(s)) return "Off";
  if (s.provider === "company") return "Company account";
  if (s.provider === "gemini") return "Personal key (Google Gemini)";
  if (s.provider === "openai") return "Personal key (OpenAI)";
  return `Local server (${s.model})`;
}

function baseUrl(s) {
  if (s.base_url) return s.base_url.replace(/\/+$/, "");
  return s.provider === "ollama" ? "http://localhost:11434" : "https://api.openai.com/v1";
}

/** Google Gemini generateContent, called directly from the browser with the user's own key. */
async function geminiChat(s, messages, { json, maxTokens }) {
  const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
  const contents = [];
  for (const m of messages.filter((x) => x.role !== "system")) {
    const role = m.role === "assistant" ? "model" : "user";
    const last = contents[contents.length - 1];
    if (last && last.role === role) last.parts.push({ text: m.content }); else contents.push({ role, parts: [{ text: m.content }] });
  }
  const body = { contents, generationConfig: { temperature: s.temperature ?? 0.1, maxOutputTokens: Math.max(2048, maxTokens * 3), ...(json ? { responseMimeType: "application/json" } : {}) },
    ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}) };
  // Try the chosen model, then faster/alternative models when the service is busy or slow.
  const first = s.model || DEFAULT_GEMINI_MODEL;
  const models = [first, ...GEMINI_FALLBACKS.filter((m) => m !== first), first];
  const spent = new Set(); // models out of quota or unavailable for this key
  let lastError;
  for (const [i, model] of models.entries()) {
    if (spent.has(model)) continue;
    if (i > 0) await new Promise((r) => setTimeout(r, 400 * Math.min(i, 3)));
    try {
      const r = await fetch(`${GEMINI_BASE}/models/${encodeURIComponent(model)}:generateContent`, {
        method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": s.api_key }, body: JSON.stringify(body),
        signal: AbortSignal.timeout(i === models.length - 1 ? 60000 : 30000) });
      if (!r.ok) {
        let msg = (await r.text()).slice(0, 300);
        try { msg = JSON.parse(msg).error.message; } catch (_) { /* keep raw */ }
        const reason = r.status === 429 || /quota|exhausted/i.test(msg) ? "quota" : r.status === 503 ? "busy" : r.status === 404 ? "model" : [400, 401, 403].includes(r.status) ? "auth" : "error";
        const err = Object.assign(new Error(`Gemini: ${msg}`), { reason });
        if (reason === "auth") throw Object.assign(err, { final: true });
        if (reason === "quota" || reason === "model") spent.add(model);
        throw err;
      }
      const data = await r.json();
      const cand = (data.candidates || [])[0];
      if (!cand) throw Object.assign(new Error("Gemini returned no answer."), { reason: "error" });
      return (cand.content?.parts || []).filter((p) => p.text && !p.thought).map((p) => p.text).join("");
    } catch (e) {
      lastError = e.name === "TimeoutError" ? Object.assign(new Error(`Gemini (${model}) did not answer in time`), { reason: "timeout" }) : e;
      if (e.final) throw e;
    }
  }
  throw lastError;
}

/** fetch() with one retry when the connection drops (a network error, not an HTTP error response). */
async function fetchRetry(url, options = {}, timeoutMs = 0) {
  for (let attempt = 0; ; attempt++) {
    try { return await fetch(url, timeoutMs ? { ...options, signal: AbortSignal.timeout(timeoutMs) } : options); }
    catch (e) { if (attempt >= 1 || !(e instanceof TypeError || e.name === "TimeoutError")) throw e.name === "TimeoutError" ? new TypeError("timeout") : e; }
  }
}

export async function chat(s, messages, { json = false, maxTokens = 1800 } = {}) {
  if (!assistantOn(s)) throw new Error("The assistant is switched off.");
  let r;
  try {
    if (s.provider === "gemini") return await geminiChat(s, messages, { json, maxTokens });
    if (s.provider === "company") {
      r = await fetchRetry("/api/assistant", { method: "POST", headers: { "Content-Type": "application/json", ...(s.access_code ? { "x-access-code": s.access_code } : {}) },
        body: JSON.stringify({ messages, json, max_tokens: maxTokens, temperature: s.temperature, model: s.model || undefined }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw Object.assign(new Error(j.error || `Assistant service returned HTTP ${r.status}`), { reason: j.reason || (r.status === 429 ? "quota" : "error") });
      return j.content;
    }
    if (s.provider === "ollama") {
      r = await fetch(`${baseUrl(s)}/api/chat`, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: s.model, messages, stream: false, ...(json ? { format: "json" } : {}), options: { temperature: s.temperature, num_predict: maxTokens } }) });
      if (!r.ok) throw new Error(`Ollama returned HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
      return (await r.json()).message.content;
    }
    const body = { model: s.model, messages, temperature: s.temperature, max_tokens: maxTokens, ...(json ? { response_format: { type: "json_object" } } : {}) };
    const headers = { "Content-Type": "application/json", ...(s.api_key ? { Authorization: `Bearer ${s.api_key}` } : {}) };
    r = await fetch(`${baseUrl(s)}/chat/completions`, { method: "POST", headers, body: JSON.stringify(body) });
    if (r.status === 400 && json) { delete body.response_format; r = await fetch(`${baseUrl(s)}/chat/completions`, { method: "POST", headers, body: JSON.stringify(body) }); }
    if (!r.ok) throw new Error(`${s.provider} returned HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
    return (await r.json()).choices[0].message.content;
  } catch (e) {
    if (e instanceof TypeError) throw Object.assign(new Error(`Could not reach the assistant service (${s.provider === "company" ? "company account" : s.provider === "gemini" ? "Google Gemini" : baseUrl(s)}). Check the network connection.`), { reason: "network" });
    throw e;
  }
}

export async function listModels(s) {
  if (s.provider === "company") { const j = await companyAccountStatus(); return j.model ? [j.model] : []; }
  if (s.provider === "gemini") {
    const r = await fetch(`${GEMINI_BASE}/models?pageSize=200`, { headers: { "x-goog-api-key": s.api_key } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return (await r.json()).models.filter((m) => (m.supportedGenerationMethods || []).includes("generateContent") && /gemini/.test(m.name) && !/tts|image|banana|transcribe|robotics|computer|omni/.test(m.name))
      .map((m) => m.name.replace(/^models\//, ""));
  }
  if (s.provider === "ollama") { const r = await fetch(`${baseUrl(s)}/api/tags`); return (await r.json()).models.map((m) => m.name); }
  const r = await fetch(`${baseUrl(s)}/models`, { headers: s.api_key ? { Authorization: `Bearer ${s.api_key}` } : {} });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return (await r.json()).data.map((m) => m.id).sort();
}

export async function companyAccountStatus() {
  try { const r = await fetchRetry("/api/assistant", { cache: "no-store" }, 8000); if (!r.ok) return { configured: false }; return await r.json(); } catch (_) { return { configured: false }; }
}

export async function testConnection(s) {
  if (s.provider === "off") return { ok: true, message: "Assistant switched off." };
  try {
    const reply = await chat(s, [{ role: "user", content: "Reply with the single word: ready" }], { maxTokens: 16 });
    return { ok: !!String(reply).trim(), message: String(reply).trim() ? "Key verified." : "The service returned an empty reply." };
  } catch (e) { return { ok: false, message: e.message }; }
}

/** A sentence for the user about why the assistant could not help, depending on whose key was used. */
export function explainFailure(e, provider) {
  const own = provider !== "company", r = e && e.reason;
  if (r === "quota") return own ? "Your API key has reached its usage limit." : "The company assistant has reached its usage limit for now.";
  if (r === "busy") return "Google Gemini is busy right now.";
  if (r === "timeout") return "The assistant took too long to answer.";
  if (r === "auth") return own ? "Your API key was not accepted." : "The company assistant key was not accepted.";
  if (r === "code") return "The access code is missing or not correct.";
  if (r === "rate") return "Too many requests in a short time. Wait a minute and try again.";
  if (r === "network") return "The assistant service could not be reached.";
  return (e && e.message) || "The assistant could not answer.";
}

export function parseJson(text) {
  text = String(text || "").trim().replace(/^```(?:json)?|```$/gm, "").trim();
  try { return JSON.parse(text); } catch (_) { /* fall through */ }
  const start = text.indexOf("{");
  let depth = 0;
  for (let i = start; i >= 0 && i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}" && --depth === 0) return JSON.parse(text.slice(start, i + 1));
  }
  throw new Error("The assistant returned an unreadable reply.");
}

// ---------------------------------------------------------------------------------------------
// Retrieval (BM25)
// ---------------------------------------------------------------------------------------------
const STOP = new Set(`a an the and or of to in on for with by from at is are was were be been this that these those it its as which what who whom how why when
where do does did can could should would will shall may might our your their we you they i me my vs versus than then there here about into over under per all any each other more most less least`.split(/\s+/));
const tokenize = (t) => (String(t).toLowerCase().match(/[a-z0-9]+(?:\.[0-9]+)?/g) || []).filter((w) => !STOP.has(w) && w.length > 1);

class BM25 {
  constructor(chunks, k1 = 1.4, b = 0.75) {
    this.chunks = chunks; this.k1 = k1; this.b = b;
    this.docs = chunks.map((c) => tokenize(c.text));
    this.tf = this.docs.map((d) => d.reduce((m, w) => m.set(w, (m.get(w) || 0) + 1), new Map()));
    this.avg = this.docs.reduce((s, d) => s + d.length, 0) / (this.docs.length || 1);
    const df = new Map();
    this.docs.forEach((d) => new Set(d).forEach((w) => df.set(w, (df.get(w) || 0) + 1)));
    const n = this.docs.length;
    this.idf = new Map([...df].map(([w, f]) => [w, Math.log(1 + (n - f + 0.5) / (f + 0.5))]));
  }
  search(q, k = 6) {
    const qt = tokenize(q);
    const res = [];
    this.tf.forEach((tf, i) => {
      const dl = this.docs[i].length || 1;
      let s = 0;
      for (const w of qt) { const f = tf.get(w); if (f) s += (this.idf.get(w) * f * (this.k1 + 1)) / (f + this.k1 * (1 - this.b + (this.b * dl) / (this.avg || 1))); }
      if (s > 0) res.push([s, this.chunks[i]]);
    });
    return res.sort((a, b) => b[0] - a[0]).slice(0, k);
  }
}

function chunkDocuments(docs, size = 700) {
  const out = [];
  for (const d of docs) {
    let buf = [], n = 1;
    for (const line of (d.text || "").split("\n")) {
      if (!line.trim()) continue;
      buf.push(line.trim());
      if (buf.reduce((s, x) => s + x.length, 0) >= size) { out.push({ text: buf.join("\n"), source: `${d.filename} §${n}` }); buf = buf.slice(-2); n++; }
    }
    if (buf.length) out.push({ text: buf.join("\n"), source: `${d.filename} §${n}` });
  }
  return out;
}

function analysisFacts(a) {
  if (!a) return [];
  const ccy = a.base_currency, out = [];
  for (const v of a.vendors) {
    const c = v.commercial, t = v.terms, s = v.scores || {};
    out.push({ source: `Evaluation: ${v.name}`, text: `${v.name} quotation (${v.document}): rank ${c.rank || "-"}, evaluated cost ${money(c.evaluated_cost, ccy)}, coverage ${c.coverage_pct}% (${c.missing_items} missing items), freight ${c.freight_note}, technical score ${v.technical.score}, overall score ${s.overall}, qualified ${s.qualified}. Payment: ${t.payment || "not stated"}. Delivery: ${t.delivery || "not stated"}. Warranty: ${t.warranty || "not stated"}. Validity: ${t.validity || "not stated"}.` });
  }
  for (const d of a.discrepancies) out.push({ source: `Discrepancy ${d.id}`, text: `${d.severity} ${d.category} - ${d.vendor}: ${d.item || ""} ${d.message}` });
  for (const o of a.optimisation) out.push({ source: `Opportunity ${o.id}`, text: `${o.category}: ${o.title}. ${o.description}` });
  const names = Object.fromEntries(a.vendors.map((v) => [String(v.id), v.name]));
  for (const it of a.items) out.push({ source: `Item ${it.ref_id}`, text: `Item ${it.item_no || it.ref_id} ${it.description} qty ${it.qty} ${it.unit || ""}: rates ${Object.entries(it.offers).map(([k, o]) => `${names[k]} ${money(o.rate, ccy)}`).join("; ")}` });
  return out;
}

export function compactAnalysis(a) {
  const ccy = a.base_currency, s = a.summary;
  const both = (v) => (v === null || v === undefined ? null : `${shortMoney(v, ccy)} (${money(v, ccy)})`);
  return {
    project: a.project, currency: ccy, summary: s, weights: a.scoring.weights,
    amounts_as_written: { recommended_cost: both(s.recommended_cost), l1_cost: both(s.l1_cost), budget: both(s.estimate_total), savings_identified: both(s.addressable_savings),
      evaluated_cost_by_bidder: Object.fromEntries(a.vendors.map((v) => [v.name, both(v.commercial.evaluated_cost)])) },
    vendors: a.vendors.map((v) => ({ name: v.name, rank: v.commercial.rank, evaluated_cost: v.commercial.evaluated_cost, normalised_base: v.commercial.normalised_base,
      coverage_pct: v.commercial.coverage_pct, freight: v.commercial.freight_note, missing_item_loading: v.commercial.missing_item_loading,
      technical_score: v.technical.score, critical_deviations: v.technical.critical_deviations, scores: v.scores,
      terms: Object.fromEntries(["payment", "delivery", "warranty", "validity", "price_basis", "taxes", "freight"].map((k) => [k, v.terms[k]])) })),
    top_discrepancies: a.discrepancies.slice(0, 25).map(({ id, severity, category, vendor, item, message, impact }) => ({ id, severity, category, vendor, item, message, impact })),
    optimisation: a.optimisation.map(({ id, category, title, savings, description }) => ({ id, category, title, savings, description })),
  };
}

// ---------------------------------------------------------------------------------------------
// Assistant
// ---------------------------------------------------------------------------------------------
const SYSTEM = "You are a senior techno-commercial procurement analyst for a lithium-ion battery recycling company. Answer questions about vendor quotations, BOQs and technical specifications using ONLY the supplied analysis data and document excerpts. Quote figures exactly as given, copy amounts exactly as written in amounts_as_written where available (Cr = crore, L = lakh) and never convert raw numbers to crore or lakh yourself, and refer to documents in plain words where useful (e.g. per the Shreeji quotation). Do not add bracketed source tags; sources are listed separately. If the data does not contain the answer, say so and suggest what document or clarification is needed. Be concise; use short headings, bullet points or small markdown tables. Never use LaTeX - write symbols such as ≥ and ≤ directly.";
const tidy = (t) => String(t || "").replace(/\$\\(ge|geq)\$/g, "≥").replace(/\$\\(le|leq)\$/g, "≤").replace(/\$\\pm\$/g, "±").replace(/\$\\times\$/g, "×");

export async function answer(question, analysis, documents, service, history = []) {
  const chunks = [...chunkDocuments(documents), ...analysisFacts(analysis)];
  const hits = chunks.length ? new BM25(chunks).search(question, 8) : [];
  const sources = hits.slice(0, 5).map(([, c]) => ({ source: c.source, excerpt: c.text.slice(0, 300) }));
  if (assistantOn(service)) {
    const context = hits.map(([, c]) => `[${c.source}]\n${c.text}`).join("\n\n");
    const messages = [{ role: "system", content: SYSTEM }, ...history.slice(-6).filter((h) => h.role === "user" || h.role === "assistant").map((h) => ({ role: h.role, content: h.content.slice(0, 2000) })),
      { role: "user", content: `ANALYSIS DATA (JSON):\n${JSON.stringify(compactAnalysis(analysis)).slice(0, 14000)}\n\nDOCUMENT EXCERPTS:\n${context.slice(0, 9000)}\n\nQUESTION: ${question}` }];
    try { return { answer: tidy(await chat(service, messages)), sources, mode: assistantLabel(service) }; } catch (e) {
      const r = standardAnswer(question, analysis, hits);
      return { answer: r.answer, sources, mode: "standard", notice: explainFailure(e, service.provider), reason: e.reason || "error" };
    }
  }
  return { ...standardAnswer(question, analysis, hits), sources };
}

function vendorIn(question, vendors) {
  const q = normKey(question);
  let best = null, bs = 0;
  for (const v of vendors) {
    const name = normKey(v.name), first = name.split(" ")[0];
    const s = Math.max(name.length > 4 ? partialRatio(name, q) : 0, first && new RegExp(`\\b${first.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(q) ? 100 : 0);
    if (s > bs) { bs = s; best = v; }
  }
  return bs >= 85 ? best : null;
}

export function standardAnswer(question, a, hits = []) {
  const q = question.toLowerCase();
  if (!a || !a.vendors.length) {
    let t = "No quotations have been analysed yet. Upload a BOQ, the technical specification and vendor quotations first.";
    if (hits.length) t += "\n\nRelevant excerpts:\n" + hits.slice(0, 3).map(([, c]) => `- **${c.source}**: ${c.text.slice(0, 220)}…`).join("\n");
    return { answer: t, mode: "standard" };
  }
  const ccy = a.base_currency, V = a.vendors, s = a.summary, vendor = vendorIn(question, V);
  const parts = [];
  const vendTable = (vs) => ["| Bidder | Rank | Evaluated cost | Tech score | Overall | Qualified |", "|---|---|---|---|---|---|",
    ...[...vs].sort((x, y) => x.commercial.evaluated_cost - y.commercial.evaluated_cost).map((v) => `| ${v.name} | ${v.commercial.rank || "-"} | ${money(v.commercial.evaluated_cost, ccy)} | ${v.technical.score ?? "-"} | ${v.scores.overall ?? "-"} | ${v.scores.qualified ? "Yes" : "No"} |`)].join("\n");
  const cell = (row, v) => row.cells[String(v.id)] || {};

  if (/recommend|award|best (vendor|bidder|offer|option)|who should|select|winner|preferred/.test(q)) {
    parts.push(`**Recommendation: ${s.recommended_vendor}** - evaluated cost ${money(s.recommended_cost, ccy)}.`, s.recommendation_basis || "", vendTable(V));
    const issues = a.discrepancies.filter((d) => String(d.vendor_id) === String(s.recommended_id) && d.severity !== "low");
    if (issues.length) parts.push("Points to close with the recommended bidder before award:\n" + issues.slice(0, 6).map((d) => `- ${d.category}: ${d.message}`).join("\n"));
  } else if (/lowest|cheapest|\bl1\b|least cost|minimum price|price comparison|compare price|ranking|rank/.test(q)) {
    parts.push(`**L1 bidder: ${s.l1_vendor}** at an evaluated cost of ${money(s.l1_cost, ccy)} (normalised to BOQ quantities, including loadings for missing items, freight and payment terms).`, vendTable(V));
  } else if (/discrepanc|error|mismatch|issue|problem|risk|inconsisten|red flag|anomal/.test(q)) {
    const ds = a.discrepancies.filter((d) => !vendor || String(d.vendor_id) === String(vendor.id));
    parts.push(`**${ds.length} discrepancies${vendor ? ` for ${vendor.name}` : ""}** (${ds.filter((d) => d.severity === "high").length} high, ${ds.filter((d) => d.severity === "medium").length} medium):\n` +
      ds.slice(0, 12).map((d) => `- **[${d.severity.toUpperCase()}] ${d.category}** - ${d.vendor}${d.item ? `: ${d.item}` : ""} - ${d.message}`).join("\n"));
    if (ds.length > 12) parts.push(`…and ${ds.length - 12} more on the Discrepancies tab.`);
  } else if (/saving|\bsave\b|optimi[sz]|reduce|cost reduction|negotiat|cheaper|value engineering|budget|right.?siz/.test(q)) {
    parts.push(`**Addressable savings: ${money(s.addressable_savings, ccy)}** (${s.addressable_savings_pct || 0}% of the recommended bid).\n` +
      a.optimisation.map((o) => `- *${o.category}*: ${o.title}${o.savings ? ` - **${money(o.savings, ccy)}**` : ""}. ${o.description}`).join("\n"));
  } else if (/deviat|complian|technical|spec|datasheet|parameter|\bie\d?\b|\bip\d*\b|material|rating|efficien|flow|head|speed|noise|voltage|seal|impeller|insulation|enclosure|pressure/.test(q)) {
    const params = a.technical.parameters;
    let vs = vendor ? [vendor] : V;
    if (!params.length) parts.push("No technical specification has been analysed yet - upload the specification to evaluate compliance.");
    let best = null, bs = 0;
    for (const p of params) {
      const sc = tokenSetRatio(normKey(p.parameter), normKey(question)) * 0.6 + partialRatio(normKey(`${p.group || ""} ${p.parameter}`), normKey(question)) * 0.4;
      if (sc > bs) { bs = sc; best = p; }
    }
    if (best && bs >= 70 && !/all|deviations|complian|summary|overall/.test(q)) {
      const row = a.technical.matrix.find((r) => r.param_id === best.id);
      parts.push([`**${best.parameter}** (${best.group || "general"}) - required **${best.required}**${best.critical ? " - critical parameter" : ""}`, "| Bidder | Offered | Status | Note |", "|---|---|---|---|",
        ...vs.map((v) => { const c = cell(row, v); return `| ${v.name} | ${c.offered || "-"} | ${(c.status || "-").replace("_", " ")} | ${c.note || ""} |`; })].join("\n"));
      vs = [];
    }
    for (const v of vs) {
      const t = v.technical;
      if (t.score === null || t.score === undefined) continue;
      const lines = [`**${v.name}** - compliance ${t.score}% (${t.counts.compliant} compliant, ${t.counts.deviation} deviations, ${t.counts.clarify} to clarify, ${t.counts.not_stated} not stated; ${t.critical_deviations} critical).`];
      for (const row of a.technical.matrix) {
        const c = cell(row, v);
        if (["deviation", "clarify", "not_stated"].includes(c.status)) {
          const p = params.find((x) => x.id === row.param_id);
          lines.push(`- ${p.parameter}${p.critical ? " (critical)" : ""}: required ${p.required}, offered ${c.offered || "-"} → ${c.status.replace("_", " ")}`);
        }
      }
      parts.push(lines.join("\n"));
    }
  } else if (/payment|delivery|warranty|terms|freight|validity|lead time|advance|credit|incoterm|basis/.test(q)) {
    parts.push("**Commercial terms comparison**\n" + ["| Bidder | Payment | Delivery | Warranty | Freight | Validity |", "|---|---|---|---|---|---|",
      ...(vendor ? [vendor] : V).map((v) => `| ${v.name} | ${v.terms.payment || "-"} | ${v.terms.delivery || "-"} | ${v.terms.warranty || "-"} | ${v.terms.freight || "-"} | ${v.terms.validity || "-"} |`)].join("\n"));
  } else if (vendor) {
    const c = vendor.commercial, t = vendor.technical, sc = vendor.scores;
    parts.push(`**${vendor.name}** (${vendor.document})\n- Rank ${c.rank || "-"}, evaluated cost ${money(c.evaluated_cost, ccy)}, coverage ${c.coverage_pct}%\n- Technical compliance ${t.score ?? "-"}%, critical deviations ${t.critical_deviations}\n- Overall score ${sc.overall} / 100 - ${sc.qualified ? "qualified" : `not qualified: ${(sc.disqualification_reasons || []).join(", ")}`}\n- Payment: ${vendor.terms.payment || "-"}; Delivery: ${vendor.terms.delivery || "-"}; Warranty: ${vendor.terms.warranty || "-"}`);
  } else {
    let item = null, best = 0;
    for (const it of a.items) { const sc = partialRatio(normKey(it.description), normKey(question)); if (sc > best) { best = sc; item = it; } }
    if (item && best >= 70) {
      const names = Object.fromEntries(V.map((v) => [String(v.id), v.name]));
      parts.push(`**${item.description}** - BOQ qty ${item.qty} ${item.unit || ""}`, ["| Bidder | Unit rate | Amount (BOQ qty) |", "|---|---|---|",
        ...Object.entries(item.offers).sort((x, y) => (x[1].rate || 0) - (y[1].rate || 0)).map(([k, o]) => `| ${names[k]} | ${money(o.rate, ccy)} | ${money(o.norm_amount, ccy)} |`)].join("\n"));
      if (item.spread_pct !== null) parts.push(`Spread between highest and lowest: ${item.spread_pct}%.`);
    } else if (hits.length) {
      parts.push("Relevant passages from the bid documents:\n" + hits.slice(0, 4).map(([, c]) => `- **${c.source}**: ${c.text.slice(0, 260).replace(/\n/g, " ")}…`).join("\n"));
    } else parts.push("I could not find that in the analysed documents. Try asking about the recommendation, lowest bidder, discrepancies, technical deviations, savings, commercial terms, a vendor or a BOQ item.");
  }
  return { answer: parts.filter(Boolean).join("\n\n"), mode: "standard" };
}

// ---------------------------------------------------------------------------------------------
// Executive summary
// ---------------------------------------------------------------------------------------------
export function standardSummary(a) {
  const s = a.summary, ccy = a.base_currency, V = a.vendors, out = [];
  if (!V.length) return [`No bids have been received yet for ${a.project.name || "this event"}.`];
  const scope = s.reference_source === "boq" ? `the ${s.reference_items}-line BOQ` : "the quoted scope";
  out.push(`${capitalise(count(s.quotations, "bid"))} ${s.quotations === 1 ? "was" : "were"} received for ${a.project.name || "this event"} and evaluated against ${scope}${s.spec_parameters ? ` and ${s.spec_parameters} specification parameters` : ""}. ` +
    "Prices are compared at BOQ quantities, ex-GST, with loadings for missing scope, freight and payment terms.");
  out.push(`Evaluated ranking: ${[...V].sort((x, y) => x.commercial.evaluated_cost - y.commercial.evaluated_cost).map((v) => `${v.name} (${v.commercial.rank || "-"}, ${shortMoney(v.commercial.evaluated_cost, ccy)})`).join("; ")}.`);
  const failing = V.filter((v) => (v.scores.disqualification_reasons || []).length);
  if (failing.length) out.push(failing.map((v) => `${v.name} does not qualify: ${v.scores.disqualification_reasons.join("; ")}.`).join(" "));
  const rec = V.find((v) => v.id === s.recommended_id);
  if (rec) {
    const open = a.discrepancies.filter((d) => String(d.vendor_id) === String(rec.id) && d.severity !== "low").length;
    out.push(`Recommendation: award to ${rec.name} at ${shortMoney(s.recommended_cost, ccy)} evaluated (score ${rec.scores.overall} / 100)${open ? `, subject to closing ${count(open, "open point")}` : ""}.`);
  }
  const d = s.discrepancies;
  const parts = [];
  if (d.high + d.medium + d.low) parts.push(`${capitalise(count(d.high + d.medium + d.low, "discrepancy", "discrepancies"))} were found across all bids (${d.high} high, ${d.medium} medium, ${d.low} low).`);
  if (s.addressable_savings) parts.push(`${shortMoney(s.addressable_savings, ccy)} (${s.addressable_savings_pct || 0}%) is available through negotiation and terms.`);
  if (s.estimate_total && s.recommended_cost) {
    const v = (s.recommended_cost / s.estimate_total - 1) * 100;
    parts.push(`The recommended bid is ${Math.abs(v).toFixed(1)}% ${v > 0 ? "above" : "below"} the budget of ${shortMoney(s.estimate_total, ccy)}.`);
  }
  if (parts.length) out.push(parts.join(" "));
  return out;
}

export async function executiveSummary(a, service, useAssistant) {
  if (useAssistant && assistantOn(service)) {
    try {
      const text = await chat(service, [{ role: "system", content: "You are a precise procurement analyst who writes crisp board-level summaries." },
        { role: "user", content: `Write an executive summary of this techno-commercial bid evaluation for the capex committee: 3-5 short plain-text paragraphs, no headings, no bullets, no markdown. Cover scope, ranking, qualification, the recommendation and its conditions, key risks and savings. Copy amounts exactly as given in amounts_as_written, normally using only the short form before the brackets (for example ₹2.57 Cr); never convert raw numbers yourself. Use only numbers present in the data.\n\nDATA:\n${JSON.stringify(compactAnalysis(a)).slice(0, 15000)}` }], { maxTokens: 1200 });
      return { paras: tidy(text).replace(/\*\*/g, "").split("\n").map((p) => p.trim()).filter(Boolean), source: "Assistant" };
    } catch (e) {
      return { paras: standardSummary(a), source: "Standard", notice: explainFailure(e, service.provider), reason: e.reason || "error" };
    }
  }
  return { paras: standardSummary(a), source: "Standard" };
}

// ---------------------------------------------------------------------------------------------
// Assisted document reading
// ---------------------------------------------------------------------------------------------
const EXTRACT_PROMPT = `You extract structured data from manufacturing procurement documents (vendor quotations, BOQs, technical specifications).
Return ONLY a JSON object with these keys (null when unknown, plain numbers without thousands separators):
{"doc_type":"boq"|"quotation"|"specification"|"other","vendor":string|null,"currency":"INR"|"USD"|"EUR"|...|null,
 "line_items":[{"item_no":str,"description":str,"qty":number,"unit":str,"unit_price":number,"amount":number,"make":str}],
 "totals":{"subtotal":number,"discount":number,"tax":number,"tax_rate":number,"freight":number,"grand_total":number},
 "terms":{"payment":str,"advance_pct":number,"credit_days":number,"delivery":str,"delivery_days":number,"validity":str,"validity_days":number,
   "warranty":str,"warranty_months":number,"taxes":str,"tax_included":boolean,"freight":str,"freight_included":boolean,"price_basis":str,"quote_date":"YYYY-MM-DD"},
 "spec_params":[{"parameter":str,"group":str,"required":str,"offered":str,"critical":boolean}]}
The vendor is the supplier company, NOT the buyer/addressee. Copy values exactly; keep units with technical values (e.g. "≥ 75 m3/h", "IP55").`;

export async function assistantRead(service, filename, text, rules, mode = "fallback") {
  const data = parseJson(await chat(service, [{ role: "system", content: EXTRACT_PROMPT }, { role: "user", content: `FILE: ${filename}\n\n${text.slice(0, 24000)}` }], { json: true, maxTokens: 4000 }));
  const items = (data.line_items || []).filter((it) => it && it.description).map((it) => ({ item_no: clean(it.item_no), description: clean(it.description), unit: clean(it.unit),
    make: clean(it.make), part_no: "", remarks: "", section: "", qty: parseNumber(it.qty), unit_price: parseNumber(it.unit_price), amount: parseNumber(it.amount) }));
  const params = (data.spec_params || []).filter((p) => p && p.parameter && (p.required || p.offered)).map((p) => ({ parameter: clean(p.parameter), group: clean(p.group),
    required: clean(p.required), offered: clean(p.offered), unit: "", critical: !!p.critical, remarks: "" }));
  const prefer = mode === "always";
  const m = { ...rules };
  if (items.length && (prefer || !rules.line_items.length)) m.line_items = items;
  if (params.length && (prefer || !rules.spec_params.length)) m.spec_params = params;
  for (const key of ["totals", "terms"]) {
    const got = Object.fromEntries(Object.entries(data[key] || {}).filter(([, v]) => v !== null && v !== "" && v !== undefined));
    m[key] = prefer ? { ...rules[key], ...got } : { ...got, ...rules[key] };
  }
  if (data.vendor && (prefer || !rules.vendor)) m.vendor = clean(data.vendor);
  if (data.currency && !rules.currency) m.currency = clean(data.currency);
  if (["boq", "quotation", "specification"].includes(data.doc_type) && (prefer || rules.doc_type === "other")) m.doc_type = data.doc_type;
  m.extraction_method = "standard+assistant";
  m.stats = { ...rules.stats, line_items: m.line_items.length, spec_params: m.spec_params.length };
  m.warnings = rules.warnings.filter((w) => !w.startsWith("No line items were recognised"));
  return m;
}
