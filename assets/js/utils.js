// Shared helpers: cleaning, numbers, units, currency, fuzzy matching, formatting.

export function clean(value) {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return "";
    return Number.isInteger(value) ? String(value) : String(Math.round(value * 1e6) / 1e6);
  }
  return String(value).replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
}

const NUM_RE = /-?\(?\d[\d,]*(?:\.\d+)?\)?/;

export function parseNumber(value) {
  if (value === null || value === undefined || typeof value === "boolean") return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  let text = clean(value);
  if (!text || ["-", "--", "—", "NA", "N/A", "nil", "Nil"].includes(text)) return null;
  text = text.replace(/(rs\.?|inr|usd|eur|gbp|₹|\$|€|£|\/-)/gi, " ");
  const m = text.match(NUM_RE);
  if (!m) return null;
  const raw = m[0];
  const negative = raw.startsWith("-") || (raw.startsWith("(") && raw.endsWith(")"));
  const num = parseFloat(raw.replace(/[()\-]/g, "").replace(/,/g, ""));
  if (Number.isNaN(num)) return null;
  return negative ? -num : num;
}

export function isNumericCell(value) {
  if (typeof value === "number") return Number.isFinite(value);
  const text = clean(value);
  if (!text) return false;
  const stripped = text.replace(/(rs\.?|inr|usd|eur|₹|\$|€|\/-|,|\s)/gi, "");
  return /^-?\(?\d+(?:\.\d+)?\)?%?$/.test(stripped);
}

const UNIT_SYNONYMS = {
  nos: ["no", "nos", "no.", "nos.", "number", "numbers", "each", "ea", "pcs", "pc", "piece", "pieces", "unit", "units", "qty"],
  set: ["set", "sets", "assembly", "assy"],
  m: ["m", "mtr", "mtrs", "meter", "meters", "metre", "metres", "rmt", "rm", "r.m", "running meter", "lm"],
  lot: ["lot", "lots", "ls", "l.s", "lump sum", "lumpsum", "job"],
  kg: ["kg", "kgs", "kilogram", "kilograms"],
  mt: ["mt", "ton", "tons", "tonne", "tonnes", "t"],
  m2: ["m2", "sqm", "sq.m", "sq m", "m²"],
  m3: ["m3", "cum", "cu.m", "m³"],
  l: ["l", "ltr", "ltrs", "litre", "liter", "litres"],
  pair: ["pair", "pairs", "pr"],
};
const UNIT_LOOKUP = {};
for (const [canon, syns] of Object.entries(UNIT_SYNONYMS)) for (const s of syns) UNIT_LOOKUP[s] = canon;

export function normalizeUnit(unit) {
  const t = clean(unit).toLowerCase().replace(/^[.\s]+|[.\s]+$/g, "");
  if (!t) return "";
  return UNIT_LOOKUP[t] || t;
}

const CURRENCY_PATTERNS = [
  ["INR", /₹|\bINR\b|\bRs\b\.?|\bRupees\b/g],
  ["USD", /\bUSD\b|US\$|\$\s?\d/g],
  ["EUR", /€|\bEUR\b|\bEuros?\b/g],
  ["GBP", /£|\bGBP\b/g],
  ["AED", /\bAED\b|\bDirhams?\b/g],
  ["CNY", /\bCNY\b|\bRMB\b/g],
  ["JPY", /\bJPY\b|¥/g],
];

export function detectCurrency(text) {
  let best = null, bestCount = 0;
  for (const [code, re] of CURRENCY_PATTERNS) {
    const n = ((text || "").match(re) || []).length;
    if (n > bestCount) { best = code; bestCount = n; }
  }
  return best;
}

export function normKey(text) {
  return clean(text).toLowerCase().replace(/[^a-z0-9%./ ]+/g, " ").replace(/\s+/g, " ").trim();
}

export function indianFormat(value) {
  const neg = value < 0;
  const s = String(Math.round(Math.abs(value)));
  let out = s;
  if (s.length > 3) {
    let head = s.slice(0, -3);
    const tail = s.slice(-3);
    const groups = [];
    while (head.length > 2) { groups.unshift(head.slice(-2)); head = head.slice(0, -2); }
    if (head) groups.unshift(head);
    out = [...groups, tail].join(",");
  }
  return (neg ? "-" : "") + out;
}

export function money(value, currency = "INR", ascii = false) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return "—";
  const symbols = ascii ? { INR: "Rs.", USD: "$", EUR: "EUR ", GBP: "GBP " } : { INR: "₹", USD: "$", EUR: "€", GBP: "£" };
  const sym = symbols[currency] ?? `${currency} `;
  const sign = value < 0 ? "-" : "";
  const v = Math.abs(value);
  if (currency === "INR") return `${sign}${sym}${indianFormat(v)}`;
  return `${sign}${sym}${v.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
}

/** fetch() that tries once more after a dropped connection; HTTP error responses are returned as they are. */
export async function fetchRetry(url, options = {}) {
  try { return await fetch(url, options); } catch (_) { return fetch(url, options); }
}

export const round = (v, d = 2) => (v === null || v === undefined ? v : Math.round(v * 10 ** d) / 10 ** d);

/** Compact money for narrative text: ₹2.57 Cr, ₹2.88 L. */
export function shortMoney(v, currency = "INR") {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return "—";
  if (currency === "INR") {
    const a = Math.abs(v), sign = v < 0 ? "-" : "";
    if (a >= 1e7) return `${sign}₹${(a / 1e7).toFixed(2)} Cr`;
    if (a >= 1e5) return `${sign}₹${(a / 1e5).toFixed(2)} L`;
  }
  return money(v, currency);
}

const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
/** "three bids", "one issue", "12 items". */
export const count = (n, singular, plural = `${singular}s`) => `${n <= 10 ? WORDS[n] : n} ${n === 1 ? singular : plural}`;
export const capitalise = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

export function median(values) {
  const a = [...values].sort((x, y) => x - y);
  if (!a.length) return null;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

export function fmtNum(v, d = 4) {
  return Number(v.toPrecision(d)).toString();
}

// ----------------------------------------------------------------------------------------
// Fuzzy matching (rapidfuzz-compatible definitions, Indel-distance based)
// ----------------------------------------------------------------------------------------

function lcs(a, b) {
  if (!a.length || !b.length) return 0;
  let prev = new Uint16Array(b.length + 1), cur = new Uint16Array(b.length + 1);
  for (let i = 1; i <= a.length; i++) {
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= b.length; j++) {
      cur[j] = ca === b.charCodeAt(j - 1) ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1]);
    }
    [prev, cur] = [cur, prev];
  }
  return prev[b.length];
}

export function ratio(a, b) {
  a = a || ""; b = b || "";
  const total = a.length + b.length;
  if (!total) return 100;
  return (200 * lcs(a, b)) / total;
}

export function partialRatio(a, b) {
  a = a || ""; b = b || "";
  let [s, l] = a.length <= b.length ? [a, b] : [b, a];
  if (!s.length) return 0;
  if (s.length === l.length) return ratio(s, l);
  let best = 0;
  const m = s.length;
  for (let i = -m + 1; i < l.length; i++) {
    const start = Math.max(0, i), end = Math.min(l.length, i + m);
    const win = l.slice(start, end);
    if (win.length < Math.min(m, 3)) continue;
    const r = ratio(s, win);
    if (r > best) { best = r; if (best === 100) break; }
  }
  return best;
}

const tokens = (s) => (s || "").toLowerCase().split(/\s+/).filter(Boolean);

export function tokenSortRatio(a, b) {
  return ratio(tokens(a).sort().join(" "), tokens(b).sort().join(" "));
}

export function tokenSetRatio(a, b) {
  const ta = new Set(tokens(a)), tb = new Set(tokens(b));
  if (!ta.size || !tb.size) return 0;
  const inter = [...ta].filter((t) => tb.has(t)).sort();
  const da = [...ta].filter((t) => !tb.has(t)).sort();
  const db = [...tb].filter((t) => !ta.has(t)).sort();
  if (inter.length && (!da.length || !db.length)) return 100;
  const t0 = inter.join(" ");
  const t1 = [t0, da.join(" ")].filter(Boolean).join(" ");
  const t2 = [t0, db.join(" ")].filter(Boolean).join(" ");
  return Math.max(t0 ? ratio(t0, t1) : 0, t0 ? ratio(t0, t2) : 0, ratio(t1, t2));
}
