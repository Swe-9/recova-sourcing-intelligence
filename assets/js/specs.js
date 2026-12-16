// Parse specification values (units, min/max/range/±, graded classes) and compare required vs offered.
import { fmtNum, ratio } from "./utils.js";

const UNITS = {
  mm: ["length", 0.001], cm: ["length", 0.01], m: ["length", 1], km: ["length", 1000], in: ["length", 0.0254], ft: ["length", 0.3048], mwc: ["length", 1],
  "m3/h": ["flow", 1], "l/min": ["flow", 0.06], "l/s": ["flow", 3.6], gpm: ["flow", 0.2271], "m3/min": ["flow", 60],
  kw: ["power", 1], w: ["power", 0.001], hp: ["power", 0.7457], mw: ["power", 1000],
  bar: ["pressure", 1], "kg/cm2": ["pressure", 0.980665], psi: ["pressure", 0.0689476], mpa: ["pressure", 10], kpa: ["pressure", 0.01], pa: ["pressure", 1e-5],
  rpm: ["speed", 1], v: ["voltage", 1], kv: ["voltage", 1000], a: ["current", 1], ka: ["current", 1000], hz: ["frequency", 1],
  "°c": ["temperature", 1], db: ["sound", 1], kg: ["mass", 1], g: ["mass", 0.001], t: ["mass", 1000],
  months: ["time", 1], years: ["time", 12], weeks: ["time", 0.2301], days: ["time", 1 / 30],
  "%": ["percent", 1], nm: ["torque", 1], kn: ["force", 1], n: ["force", 0.001], kva: ["apparent_power", 1], mm2: ["area", 1], sqmm: ["area", 1],
  m3: ["volume", 1], l: ["volume", 0.001], kl: ["volume", 1], m2: ["surface", 1], "m3/day": ["flow", 1 / 24], "t/h": ["mass_flow", 1], tph: ["mass_flow", 1], tpa: ["capacity", 1],
};
const ALIASES = {
  millimeter: "mm", millimetre: "mm", mtr: "m", mtrs: "m", meter: "m", metre: "m", meters: "m", inch: "in", inches: "in", '"': "in", feet: "ft",
  "m3/hr": "m3/h", "m³/h": "m3/h", "m³/hr": "m3/h", "cum/hr": "m3/h", "cum/h": "m3/h", cmh: "m3/h", m3ph: "m3/h",
  lpm: "l/min", "ltr/min": "l/min", lps: "l/s", usgpm: "gpm", kilowatt: "kw", kilowatts: "kw", watt: "w", watts: "w", bhp: "hp",
  "kg/cm²": "kg/cm2", "kgf/cm2": "kg/cm2", "kgf/cm²": "kg/cm2", "kg/sqcm": "kg/cm2", barg: "bar", "bar(g)": "bar",
  "r.p.m": "rpm", "r.p.m.": "rpm", "min-1": "rpm", "1/min": "rpm", volt: "v", volts: "v", vac: "v", amp: "a", amps: "a", ampere: "a",
  "deg c": "°c", degc: "°c", "deg.c": "°c", "ºc": "°c", c: "°c", "°": "°c", "db(a)": "db", dba: "db",
  kgs: "kg", ton: "t", tons: "t", tonne: "t", month: "months", mths: "months", mth: "months", year: "years", yrs: "years", yr: "years",
  week: "weeks", wks: "weeks", wk: "weeks", day: "days", "n.m": "nm", "n-m": "nm", "sq.mm": "sqmm", "mm²": "mm2",
  "m³": "m3", cum: "m3", "cu.m": "m3", litre: "l", liter: "l", litres: "l", ltr: "l", "m²": "m2", sqm: "m2", "sq.m": "m2",
  "nm3/h": "m3/h", "nm3/hr": "m3/h", "am3/h": "m3/h", "m3/d": "m3/day", "kld": "m3/day", "tons/h": "t/h", "tonnes/h": "t/h",
};
const INSULATION = { a: 1, e: 2, b: 3, f: 4, h: 5 };
const CAPACITY = new Set(["power", "flow", "length", "pressure", "apparent_power", "torque", "force", "current"]);
const SYNONYMS = [[/stainless\s*steel/g, "ss"], [/cast\s*iron/g, "ci"], [/carbon\s*steel/g, "cs"], [/mild\s*steel/g, "ms"], [/ductile\s*iron/g, "di"],
  [/cast\s*steel/g, "cs"], [/\baisi\b/g, ""], [/\bgrade\b/g, ""], [/\bgr\.?(?=\s|$)/g, ""], [/\bmech\.?(?=\s|$)/g, "mechanical"], [/\bmotor\b/g, ""], [/\btype\b/g, ""]];
const NUM = "-?\\d+(?:\\.\\d+)?";
const UNIT_TOKEN = "[a-zA-Z°º%µ\"][a-zA-Z0-9°º%³²/().\\-]*";

export function canonicalUnit(token) {
  if (!token) return "";
  let t = token.trim().toLowerCase().replace(/[.,;)]+$/, "").replace("^3", "3").replace("^2", "2");
  if (UNITS[t]) return t;
  if (ALIASES[t]) return ALIASES[t];
  t = t.replace(/\(.*$/, "");
  return ALIASES[t] || (UNITS[t] ? t : "");
}

function textKey(text) {
  let low = text.toLowerCase();
  for (const [re, rep] of SYNONYMS) low = low.replace(re, rep);
  low = low.replace(/\b(or equivalent|or equal|equivalent|or better|minimum|min\.?|approved)\b/g, " ");
  return low.replace(/[^a-z0-9]+/g, "");
}

function finish(out, op, value, value2, unit) {
  const [dim, factor] = UNITS[unit] || ["", 1];
  return Object.assign(out, { op, value, value2, unit, dim, base: value * factor, base2: value2 !== null && value2 !== undefined ? value2 * factor : null });
}

export function parseSpecValue(text) {
  const raw = String(text ?? "").replace(/\s+/g, " ").trim().replace(/(\d),(?=\d{3}(?!\d))/g, "$1");
  const low = raw.toLowerCase();
  const out = { raw, op: "unknown" };
  if (!raw || ["-", "--", "na", "n/a", "not stated", "not specified", "nil"].includes(low)
    || /^(not (offered|quoted|applicable|in (our )?scope)|n\.a\.?)$/.test(low)) return out;
  if (/^(complied|complies|compliant|confirmed|agreed|accepted|yes|ok|noted|as per spec(ification)?s?|as specified|meets( the)? spec|will comply)\b/.test(low)) { out.op = "declared"; return out; }
  if (/as per (mfr|manufacturer|maker|our|vendor|standard|process|design|datasheet|guarantee)|\bstd\.?$|manufacturer'?s? standard|to be (confirmed|advised|informed|discussed)|\btb[acd]\b|later|will be (informed|confirmed|submitted)|subject to|on request/.test(low)) { out.op = "vague"; return out; }
  out.is_min = /≥|>=|\bmin(imum)?\b\.?|not less than|at least|or (higher|more|above|better|greater)|and above|\+\s*$|^>/.test(low);
  out.is_max = /≤|<=|\bmax(imum)?\b\.?|not (more|greater) than|not exceed|up ?to|or (less|lower|below)|\bbelow\b|\bwithin\b|^</.test(low);
  out.or_equivalent = /or equivalent|or equal|equivalent/.test(low);

  const graded = /\b(IP|IE|PN|NEMA|SIL|class|cl\.?)\s*-?\s*(\d{1,3})\b/i.exec(raw);
  if (graded) {
    let prefix = graded[1].toUpperCase().replace(/\.$/, "");
    if (prefix === "CL") prefix = "CLASS";
    const v = parseFloat(graded[2]);
    return Object.assign(out, { op: out.is_max ? "max" : "min", value: v, unit: prefix, dim: `code:${prefix}`, base: v });
  }
  const ins = /(?:insulation\s*)?class\s*([abefh])\b/.exec(low);
  if (ins) return Object.assign(out, { op: "min", value: INSULATION[ins[1]], unit: "class", dim: "code:INS", base: INSULATION[ins[1]] });

  const tol = new RegExp(`(?<![\\w.])(${NUM})\\s*(${UNIT_TOKEN})?\\s*(?:±|\\+/-|\\+-)\\s*(${NUM})\\s*(%|${UNIT_TOKEN})?`).exec(raw);
  if (tol) {
    const v = parseFloat(tol[1]), t = parseFloat(tol[3]);
    const delta = (tol[4] || "").trim() === "%" ? (v * t) / 100 : t;
    return finish(out, "range", v - delta, v + delta, canonicalUnit(tol[2]));
  }
  const rng = new RegExp(`(?<![\\w.])(${NUM})\\s*(${UNIT_TOKEN})?\\s*(?:-|–|to)\\s*(${NUM})\\s*(${UNIT_TOKEN})?`).exec(raw);
  if (rng && !/[a-zA-Z]\d/.test(raw.slice(Math.max(0, rng.index - 1), rng.index + 1))) {
    const unit = canonicalUnit(rng[4]) || canonicalUnit(rng[2]);
    const a = parseFloat(rng[1]), b = parseFloat(rng[3]);
    if (unit || !/[a-z]{3,}/.test(low)) return finish(out, "range", Math.min(a, b), Math.max(a, b), unit);
  }
  // A number glued to letters or digits on its left (SS904L, CF8M, EN8) is a grade code, not a quantity.
  const re = new RegExp(`(?<![A-Za-z0-9.])(${NUM})\\s*(${UNIT_TOKEN})?`, "g");
  let m;
  while ((m = re.exec(raw))) {
    const unit = canonicalUnit(m[2]);
    if (unit) return finish(out, out.is_min ? "min" : out.is_max ? "max" : "eq", parseFloat(m[1]), null, unit);
  }
  const stripped = low.replace(/≥|>=|≤|<=|\b(min(imum)?|max(imum)?|not less than|not more than|at least|up ?to|approx\.?|nominal)\b|[<>~]/g, "");
  const num = new RegExp(`^\\s*(${NUM})\\s*$`).exec(stripped);
  if (num) return finish(out, out.is_min ? "min" : out.is_max ? "max" : "eq", parseFloat(num[1]), null, "");
  // Number with a unit outside the conversion table (e.g. "120 samples/h", "35 kWh/t", "5 mg/Nm3"):
  // treat the unit as its own dimension so like-for-like values still compare numerically.
  const custom = new RegExp(`^\\s*(${NUM})\\s*(${UNIT_TOKEN})\\s*$`).exec(stripped);
  if (custom) {
    const unit = custom[2].toLowerCase();
    return Object.assign(out, { op: out.is_min ? "min" : out.is_max ? "max" : "eq", value: parseFloat(custom[1]), value2: null, unit, dim: `custom:${unit}`, base: parseFloat(custom[1]), base2: null });
  }
  return Object.assign(out, { op: "text", key: textKey(raw) });
}

export function compareSpec(required, offered) {
  const req = parseSpecValue(required), off = parseSpecValue(offered);
  if (off.op === "unknown") return { status: "not_stated", note: "Not stated by vendor" };
  if (off.op === "declared") return { status: "compliant", note: "Declared compliant without a value - obtain datasheet confirmation", declared: true };
  if (off.op === "vague") return { status: "clarify", note: "Vague response - seek technical clarification" };
  if (["unknown", "declared", "vague"].includes(req.op)) return { status: "clarify", note: "Requirement not quantified" };

  if (req.op === "text" || off.op === "text") {
    const rk = req.key || req.raw.toLowerCase().replace(/[^a-z0-9]+/g, "");
    const ok = off.key || off.raw.toLowerCase().replace(/[^a-z0-9]+/g, "");
    if (rk && ok && (rk.includes(ok) || ok.includes(rk) || ratio(rk, ok) >= 88)) return { status: "compliant", note: "Matches requirement" };
    if (req.or_equivalent) return { status: "clarify", note: `Offered '${off.raw}' vs '${req.raw}' - verify equivalence` };
    return { status: "deviation", note: `Offered '${off.raw}' instead of '${req.raw}'` };
  }
  if (req.dim && off.dim && req.dim !== off.dim) return { status: "clarify", note: `Unit mismatch (${req.unit} vs ${off.unit}) - check parameter mapping` };
  if (req.dim && !off.dim) {
    const f = UNITS[req.unit] ? UNITS[req.unit][1] : 1;
    off.base = off.value * f;
    if (off.value2 !== null && off.value2 !== undefined) off.base2 = off.value2 * f;
  } else if (off.dim && !req.dim) {
    const f = UNITS[off.unit] ? UNITS[off.unit][1] : 1;
    req.base = req.value * f;
    if (req.value2 !== null && req.value2 !== undefined) req.base2 = req.value2 * f;
  }
  const lo = off.base, hi = off.base2 !== null && off.base2 !== undefined ? off.base2 : off.base, r = req.base;
  if (req.op === "min") {
    if (lo >= r * (1 - 1e-9)) {
      const res = { status: "compliant", note: `${off.raw} meets minimum ${req.raw}` };
      if (CAPACITY.has(req.dim) && r > 0 && lo > r * 1.3) {
        const over = (lo / r - 1) * 100;
        Object.assign(res, { note: `${off.raw} exceeds requirement by ${over.toFixed(0)}% - possible over-specification`, over_spec_pct: Math.round(over * 10) / 10 });
      }
      return res;
    }
    if (String(req.dim || "").startsWith("code:")) return { status: "deviation", note: `Offered ${off.raw} does not meet ${req.raw}` };
    const short = r ? (1 - lo / r) * 100 : 0;
    return { status: "deviation", note: `${off.raw} is ${short.toFixed(1)}% below minimum ${req.raw}`, gap_pct: Math.round(-short * 10) / 10 };
  }
  if (req.op === "max") {
    if (hi <= r * (1 + 1e-9)) return { status: "compliant", note: `${off.raw} within maximum ${req.raw}` };
    if (String(req.dim || "").startsWith("code:")) return { status: "deviation", note: `Offered ${off.raw} exceeds ${req.raw}` };
    const ex = r ? (hi / r - 1) * 100 : 0;
    return { status: "deviation", note: `${off.raw} exceeds maximum ${req.raw} by ${ex.toFixed(1)}%`, gap_pct: Math.round(ex * 10) / 10 };
  }
  if (req.op === "range") {
    if (lo >= r * (1 - 1e-9) && hi <= req.base2 * (1 + 1e-9)) return { status: "compliant", note: `${off.raw} within required range ${req.raw} (${fmtNum(req.value)} to ${fmtNum(req.value2)})` };
    return { status: "deviation", note: `${off.raw} outside required range ${req.raw}` };
  }
  const same = r === 0 ? Math.abs(lo) < 1e-9 : Math.abs(lo - r) / Math.abs(r) <= 0.02 && Math.abs(hi - r) / Math.abs(r) <= 0.02;
  if (same) return { status: "compliant", note: `${off.raw} matches ${req.raw}` };
  const diff = r ? (lo / r - 1) * 100 : 0;
  return { status: "deviation", note: `${off.raw} differs from ${req.raw} (${diff >= 0 ? "+" : ""}${diff.toFixed(1)}%)`, gap_pct: Math.round(diff * 10) / 10 };
}
