// Vercel function for the company assistant account. The provider key never leaves the server.
//
// Environment variables (Vercel → Project → Settings → Environment Variables):
//   GEMINI_API_KEY        Google Gemini API key (preferred). GOOGLE_API_KEY is accepted as an alias.
//   GEMINI_MODEL          optional, default gemini-3.5-flash-lite (fast); used first
//   GEMINI_FALLBACK_MODELS optional comma list tried when the first model is busy, slow or out of quota
//                         (default gemini-3.1-flash-lite,gemini-flash-lite-latest)
//   OPENAI_API_KEY        alternative: any OpenAI-compatible provider (used when no Gemini key is set)
//   OPENAI_BASE_URL       optional, default https://api.openai.com/v1
//   OPENAI_MODEL          optional, default gpt-4o-mini
//   ACCESS_CODE           optional; when set, browsers must send the same code (x-access-code header)
//   ALLOW_MODEL_OVERRIDE  optional "true" to let the browser choose the model name
//   ALLOWED_ORIGINS       optional comma list of extra origins allowed to call this function
//   RATE_LIMIT_PER_MIN    optional, requests per minute per client address (default 30)

import { timingSafeEqual } from "node:crypto";

const ROLES = new Set(["system", "user", "assistant"]);
const TIME_BUDGET_MS = 55000; // stay inside the 60 s function limit
const MAX_CHARS = 150000;
const hits = new Map(); // per-instance, best-effort rate limiting

function codeMatches(given, expected) {
  const a = Buffer.from(String(given || "")), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function clientAddress(req) {
  return String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "unknown").split(",")[0].trim();
}

function rateLimited(req) {
  const limit = Number(process.env.RATE_LIMIT_PER_MIN) || 30;
  const now = Date.now(), key = clientAddress(req);
  const recent = (hits.get(key) || []).filter((t) => now - t < 60000);
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5000) for (const [k, v] of hits) if (now - v[v.length - 1] > 60000) hits.delete(k);
  return recent.length > limit;
}

/** Browsers always send Origin on cross-site POSTs; only this site (and listed origins) may use the company key. */
function originAllowed(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  const extra = (process.env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
  try { return new URL(origin).host === host || extra.includes(origin); } catch { return false; }
}

function config() {
  const gemini = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "";
  if (gemini) {
    const fallbacks = (process.env.GEMINI_FALLBACK_MODELS || "gemini-3.1-flash-lite,gemini-flash-lite-latest").split(",").map((s) => s.trim()).filter(Boolean);
    return { provider: "gemini", key: gemini, model: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite", fallbacks };
  }
  const openai = process.env.OPENAI_API_KEY || "";
  if (openai) return { provider: "openai", key: openai, model: process.env.OPENAI_MODEL || "gpt-4o-mini", base: (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "") };
  return { provider: null };
}

const RETRYABLE = /high demand|overloaded|unavailable|resource_exhausted|rate limit|quota|deadline|timeout|no longer available|not found/i;

/** Why a provider call failed, so the browser can explain it and offer a personal key. */
function reasonOf(status, msg) {
  if (status === 429 || /quota|resource_exhausted|rate limit/i.test(msg)) return "quota";
  if (status === 503 || /high demand|overloaded|unavailable/i.test(msg)) return "busy";
  if (status === 400 && /api key/i.test(msg) || status === 401 || status === 403) return "auth";
  if (status === 404 || /not found|no longer available/i.test(msg)) return "model";
  return "error";
}
const FRIENDLY = {
  quota: { status: 429, text: "The company assistant has reached its usage limit for now." },
  busy: { status: 503, text: "Google Gemini is busy right now." },
  timeout: { status: 504, text: "Google Gemini took too long to answer." },
  auth: { status: 502, text: "The company assistant key was not accepted." },
  model: { status: 502, text: "The configured assistant model is not available." },
  error: { status: 502, text: "The assistant service could not answer." },
};

async function geminiOnce(cfg, model, body, timeoutMs) {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": cfg.key }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await r.text();
  if (!r.ok) {
    let msg = text.slice(0, 300);
    try { msg = JSON.parse(text).error.message; } catch { /* keep raw */ }
    throw Object.assign(new Error(`Gemini (${model}) HTTP ${r.status}: ${msg}`), { retry: [404, 429, 500, 503, 504].includes(r.status) || RETRYABLE.test(msg), reason: reasonOf(r.status, msg) });
  }
  const data = JSON.parse(text);
  const cand = (data.candidates || [])[0];
  if (!cand) throw Object.assign(new Error(`Gemini (${model}) returned no answer`), { retry: true, reason: "error" });
  return (cand.content?.parts || []).filter((p) => p.text && !p.thought).map((p) => p.text).join("");
}

async function callGemini(cfg, model, messages, { json, temperature, maxTokens }) {
  const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
  const contents = [];
  for (const m of messages.filter((x) => x.role !== "system")) {
    const role = m.role === "assistant" ? "model" : "user";
    const last = contents[contents.length - 1];
    if (last && last.role === role) last.parts.push({ text: m.content });
    else contents.push({ role, parts: [{ text: m.content }] });
  }
  const body = {
    contents,
    generationConfig: { temperature, maxOutputTokens: Math.max(2048, maxTokens * 3), ...(json ? { responseMimeType: "application/json" } : {}) },
    ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
  };
  // Each model has its own quota. Try the fallbacks, then the first model once more if it was only busy.
  const models = [model, ...cfg.fallbacks.filter((m) => m !== model), model];
  const started = Date.now(), reasons = new Map();
  let lastError;
  for (let i = 0; i < models.length; i++) {
    if (["quota", "model"].includes(reasons.get(models[i]))) continue;
    if (i > 0) await new Promise((r) => setTimeout(r, 400 * Math.min(i, 3)));
    const remaining = TIME_BUDGET_MS - (Date.now() - started);
    if (remaining < 4000) break;
    const timeout = i === models.length - 1 ? remaining : Math.min(remaining, i === 0 ? 25000 : 18000);
    try {
      const content = await geminiOnce(cfg, models[i], body, timeout);
      return { content, model: models[i] };
    } catch (e) {
      lastError = e.name === "TimeoutError" ? Object.assign(new Error(`Gemini (${models[i]}) did not answer within ${Math.round(timeout / 1000)} s`), { retry: true, reason: "timeout" }) : e;
      reasons.set(models[i], lastError.reason);
      if (!lastError.retry) break;
    }
  }
  // Report the most useful reason: out of quota everywhere beats busy beats anything else.
  const all = [...reasons.values()];
  const reason = all.length && all.every((x) => x === "quota" || x === "model") && all.includes("quota") ? "quota"
    : all.includes("busy") ? "busy" : all.includes("timeout") ? "timeout" : (lastError && lastError.reason) || "error";
  throw Object.assign(lastError || new Error("Gemini did not answer"), { reason });
}

async function callOpenAI(cfg, model, messages, { json, temperature, maxTokens }) {
  const payload = { model, messages, temperature, max_tokens: maxTokens, ...(json ? { response_format: { type: "json_object" } } : {}) };
  const send = () => fetch(`${cfg.base}/chat/completions`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.key}` }, body: JSON.stringify(payload) });
  let r = await send();
  if (r.status === 400 && payload.response_format) { delete payload.response_format; r = await send(); }
  const text = await r.text();
  if (!r.ok) throw Object.assign(new Error(`Assistant service returned HTTP ${r.status}: ${text.slice(0, 300)}`), { reason: reasonOf(r.status, text) });
  return JSON.parse(text).choices?.[0]?.message?.content ?? "";
}

export default async function handler(req, res) {
  const cfg = config();
  const accessCode = process.env.ACCESS_CODE || "";
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "GET") {
    return res.status(200).json({ configured: Boolean(cfg.provider), provider: cfg.provider, model: cfg.provider ? cfg.model : null, access_code_required: Boolean(accessCode) });
  }
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  if (!originAllowed(req)) return res.status(403).json({ error: "Requests from this origin are not allowed." });
  if (!cfg.provider) return res.status(503).json({ error: "The company assistant account is not configured. Set GEMINI_API_KEY in the hosting environment and redeploy.", reason: "unconfigured" });
  if (accessCode && !codeMatches(req.headers["x-access-code"], accessCode)) return res.status(401).json({ error: "The access code is missing or not correct.", reason: "code" });
  if (rateLimited(req)) return res.status(429).json({ error: "Too many requests. Wait a minute and try again.", reason: "rate" });

  let body = req.body;
  if (typeof body === "string") {
    try { body = JSON.parse(body || "{}"); } catch { return res.status(400).json({ error: "Invalid JSON body" }); }
  }
  body = body || {};
  const messages = Array.isArray(body.messages)
    ? body.messages.slice(-24).map((m) => ({ role: ROLES.has(m && m.role) ? m.role : "user", content: String((m && m.content) || "").slice(0, 60000) }))
    : [];
  if (!messages.length) return res.status(400).json({ error: "messages[] is required" });
  if (messages.reduce((n, m) => n + m.content.length, 0) > MAX_CHARS) return res.status(413).json({ error: "The request is too large." });
  const model = (process.env.ALLOW_MODEL_OVERRIDE === "true" && body.model) || cfg.model;
  const opts = {
    json: Boolean(body.json),
    temperature: Math.max(0, Math.min(1, Number(body.temperature ?? 0.1) || 0)),
    maxTokens: Math.max(16, Math.min(8000, Number(body.max_tokens) || 1500)),
  };
  try {
    if (cfg.provider === "gemini") {
      const out = await callGemini(cfg, model, messages, opts);
      return res.status(200).json({ content: out.content, model: out.model, provider: cfg.provider });
    }
    const content = await callOpenAI(cfg, model, messages, opts);
    return res.status(200).json({ content, model, provider: cfg.provider });
  } catch (e) {
    console.error(`assistant request failed (${e.reason || "error"}): ${e.message}`);
    const f = FRIENDLY[e.reason] || FRIENDLY.error;
    return res.status(f.status).json({ error: f.text, reason: e.reason || "error" });
  }
}
