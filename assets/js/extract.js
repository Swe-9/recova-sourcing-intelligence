// Rule-based structured extraction: document type, vendor, line items, totals, commercial terms, spec parameters.
import { clean, detectCurrency, isNumericCell, normKey, parseNumber } from "./utils.js";

// ---------------------------------------------------------------------------------------------
// Line-item tables
// ---------------------------------------------------------------------------------------------
export function lineHeaderField(cell) {
  const c = clean(cell).toLowerCase();
  if (!c || c.length > 60) return null;
  if (/\bqty\b|quantit|qnty/.test(c)) return "qty";
  if (/amount|total|extended|line value|^value\b|net value/.test(c)) return "amount";
  if (/\brate\b|price|unit cost|cost\/unit|cost per/.test(c)) return "unit_price";
  if (/^(unit|uom|u\.?o\.?m\.?|units)\b/.test(c)) return "unit";
  if (/^(s\.?\s?no\.?|sr\.?\s?no\.?|sl\.?\s?no\.?|item\s?no\.?|item\s?#|#|no\.?|pos\.?|line|sr\.?|sl\.?|s\.n\.?|item code)$/.test(c)) return "item_no";
  if (/desc|particular|scope|details|equipment|material|name of|^item/.test(c)) return "description";
  if (/make|brand|manufacturer|\boem\b/.test(c)) return "make";
  if (/part\s?no|code|catalog|model/.test(c)) return "part_no";
  if (/remark|note|comment|deviation/.test(c)) return "remarks";
  return null;
}

export function lineHeaderMap(row) {
  const idx = {};
  row.forEach((cell, c) => { const f = lineHeaderField(cell); if (f && !(f in idx)) idx[f] = c; });
  const keys = Object.keys(idx);
  if ("description" in idx && keys.length >= 3 && ["qty", "unit_price", "amount"].some((k) => k in idx)) return idx;
  return null;
}

function findLineHeader(table) {
  for (let r = 0; r < Math.min(25, table.length); r++) {
    const idx = lineHeaderMap(table[r]);
    if (idx) return [r, idx];
  }
  return null;
}

const TOTAL_RULES = [
  ["grand_total", /grand\s*total|total\s*(amount\s*)?(payable|incl|including|with\s+(gst|tax))|net\s*(payable|amount|total)|total\s*order\s*value|total\s*contract|total\s*price\s*incl/],
  ["subtotal", /sub\s*-?\s*total|total[\w\s.]*\(?\s*(excl|excluding|before|w\/o|without|basic|ex[\s.-])|basic\s*(total|value|amount)/],
  ["discount", /discount|rebate/],
  ["tax", /\b(c?gst|sgst|igst|utgst|vat|tax|taxes)\b/],
  ["freight", /freight|transport|shipping|carriage|delivery charges/],
  ["packing", /packing|forwarding|p\s*&\s*f/],
  ["insurance", /insurance/],
  ["total", /^\s*total\b/],
];
const totalKind = (label) => { const l = label.toLowerCase(); for (const [k, re] of TOTAL_RULES) if (re.test(l)) return k; return null; };
const rowLabel = (row) => row.find((c) => c && !isNumericCell(c)) || "";
function lastNumber(row) {
  for (let i = row.length - 1; i >= 0; i--) if (isNumericCell(row[i]) && !String(row[i]).includes("%")) return parseNumber(row[i]);
  return null;
}
function percent(text) {
  const m = /(\d{1,2}(?:\.\d+)?)\s*%/.exec(text);
  return m ? parseFloat(m[1]) : null;
}

export function extractLineItems(raw) {
  const items = [], totals = {};
  let lastIdx = null, lastWidth = 0;
  for (const table of raw.tables) {
    let start, idx;
    const found = findLineHeader(table);
    if (found) {
      [start, idx] = found; start += 1;
      lastIdx = idx; lastWidth = table[0].length;
    } else if (lastIdx && table[0].length === lastWidth && table.some((r) => r.some((c) => isNumericCell(c)))) {
      start = 0; idx = lastIdx;
    } else continue;
    let section = "";
    const order = [];
    for (const row of table.slice(start)) {
      const get = (f) => (idx[f] !== undefined && idx[f] < row.length ? row[idx[f]] : "");
      const desc = clean(get("description"));
      const qty = isNumericCell(get("qty")) ? parseNumber(get("qty")) : null;
      const rate = isNumericCell(get("unit_price")) ? parseNumber(get("unit_price")) : null;
      const amount = isNumericCell(get("amount")) ? parseNumber(get("amount")) : null;
      const label = rowLabel(row);
      if (qty === null && rate === null) {
        const kind = label ? totalKind(label) : null;
        const value = amount !== null ? amount : lastNumber(row);
        if (kind && value !== null) {
          if (kind === "tax") {
            totals.tax = Math.round(((totals.tax || 0) + Math.abs(value)) * 100) / 100;
            const p = percent(row.join(" "));
            if (p) totals.tax_rate = Math.round(((totals.tax_rate || 0) + p) * 100) / 100;
          } else if (kind === "discount") {
            totals.discount = Math.abs(value);
            const p = percent(row.join(" "));
            if (p) totals.discount_pct = p;
          } else totals[kind] = value;
          order.push(kind);
          continue;
        }
        if (desc && amount === null && desc.length < 90) section = desc;
        continue;
      }
      if (!desc) continue;
      items.push({ item_no: clean(get("item_no")), description: desc, qty, unit: clean(get("unit")), unit_price: rate, amount,
        make: clean(get("make")), part_no: clean(get("part_no")), remarks: clean(get("remarks")), section });
    }
    if ("total" in totals) {
      const value = totals.total; delete totals.total;
      const after = order.slice(order.indexOf("total") + 1);
      if (after.some((k) => ["tax", "freight", "packing", "discount", "grand_total"].includes(k))) { if (!("subtotal" in totals)) totals.subtotal = value; }
      else if (!("grand_total" in totals)) totals.grand_total = value;
    }
  }
  return { items: items.length ? items : textLineItems(raw.text), totals };
}

const TEXT_ITEM = /^\s*(\d{1,3}(?:\.\d{1,2})?)[.)]?\s+([A-Za-z].{3,}?)\s+(\d[\d,]*(?:\.\d+)?)\s*(nos?\.?|sets?|m|mtrs?|rmt|lot|kgs?|pcs|ea|each|ls|pairs?|units?)?\.?\s+(\d[\d,]*(?:\.\d+)?)(?:\s+(\d[\d,]*(?:\.\d+)?))?\s*$/i;

function textLineItems(text) {
  const items = [];
  for (const line0 of (text || "").split("\n")) {
    const m = TEXT_ITEM.exec(line0.replace(/\s*\|\s*/g, "  "));
    if (!m) continue;
    items.push({ item_no: m[1], description: clean(m[2]), qty: parseNumber(m[3]), unit: clean(m[4]), unit_price: parseNumber(m[5]),
      amount: parseNumber(m[6]), make: "", part_no: "", remarks: "", section: "" });
  }
  return items;
}

// ---------------------------------------------------------------------------------------------
// Specification tables
// ---------------------------------------------------------------------------------------------
export function specHeaderField(cell) {
  const c = clean(cell).toLowerCase();
  if (!c || c.length > 60) return null;
  if (/offered|vendor|bidder|proposed|guaranteed|confirmed|supplier|quoted|our offer|actual/.test(c)) return "offered";
  if (/critical|mandatory|essential|priority|category|importance/.test(c)) return "critical";
  if (/remark|deviation|comment|note|compliance/.test(c)) return "remarks";
  if (/^(unit|uom|units)\b/.test(c)) return "unit";
  if (/equipment|group|section|component|tag|system|sub-?assembly/.test(c)) return "group";
  if (/requirement|required|specified|spec\.? value|desired|purchaser|criteria|^value|^specification$|acceptance/.test(c)) return "required";
  if (/parameter|characteristic|description|feature|attribute|particular|^item$|property|specification/.test(c)) return "parameter";
  if (/^(s\.?\s?no\.?|sr\.?\s?no\.?|sl\.?\s?no\.?|#|no\.?|clause)$/.test(c)) return "ref";
  return null;
}

export function specHeaderMap(row) {
  const idx = {};
  for (let c = 0; c < row.length; c++) {
    const lf = lineHeaderField(row[c]);
    if (lf === "qty" || lf === "unit_price" || (lf === "amount" && !String(row[c]).toLowerCase().includes("value"))) return null;
    const f = specHeaderField(row[c]);
    if (f && !(f in idx)) idx[f] = c;
  }
  return "parameter" in idx && ("required" in idx || "offered" in idx) ? idx : null;
}

const CRITICAL_VALUES = new Set(["yes", "y", "critical", "mandatory", "m", "high", "essential", "must", "c"]);

export function extractSpecParams(raw) {
  const params = [];
  for (const table of raw.tables) {
    let start = -1, idx = null;
    for (let r = 0; r < Math.min(10, table.length); r++) { idx = specHeaderMap(table[r]); if (idx) { start = r; break; } }
    if (!idx) continue;
    let group = "";
    for (const row of table.slice(start + 1)) {
      const get = (f) => (idx[f] !== undefined && idx[f] < row.length ? row[idx[f]] : "");
      const name = clean(get("parameter")), required = clean(get("required")), offered = clean(get("offered"));
      const nonEmpty = row.filter(Boolean);
      if (name && !required && !offered && nonEmpty.length === 1) { group = name.replace(/:$/, ""); continue; }
      if (!name || !(required || offered)) continue;
      const unit = clean(get("unit"));
      const crit = clean(get("critical")).toLowerCase();
      const withUnit = (v, needDigit) => (v && unit && !v.toLowerCase().includes(unit.toLowerCase()) && (!needDigit || /\d/.test(v)) ? `${v} ${unit}` : v);
      params.push({
        parameter: name.replace(/\*$/, "").trim(), group: clean(get("group")) || group,
        required: withUnit(required, false), offered: withUnit(offered, true), unit,
        critical: CRITICAL_VALUES.has(crit) || /critical/i.test(name) || name.endsWith("*"), remarks: clean(get("remarks")),
      });
    }
  }
  return params.length ? params : textSpecParams(raw.text);
}

const SPEC_LINE = /^\s*(?:\d+(?:\.\d+)*[.)]?\s+)?([A-Za-z][A-Za-z0-9 /()&,.\-]{2,60}?)\s*[:=]\s*(.{1,90})$/;
const SPEC_SKIP = /^(date|ref|to|from|subject|sub|attn|dear|phone|tel|email|e-mail|fax|gstin|address|website|page|quotation|quote|offer|project|client|kind attention|enquiry)\b/i;

function textSpecParams(text) {
  const out = [];
  for (const line of (text || "").split("\n")) {
    const m = SPEC_LINE.exec(line);
    if (!m || SPEC_SKIP.test(m[1])) continue;
    const value = clean(m[2]);
    if (!(/\d/.test(value) || /\b(ss|ms|ci|cast|stainless|carbon|ip|ie|class|type|mechanical|gland|yes|no)\b/i.test(value))) continue;
    out.push({ parameter: clean(m[1]), group: "", required: value, offered: "", unit: "", critical: false, remarks: "" });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Commercial terms
// ---------------------------------------------------------------------------------------------
const linesOf = (text) => (text || "").split("\n").map(clean).filter(Boolean);
const PREFIX_OK = /^\s*[•\-–*]?\s*(?:(?:\d{1,2}(?:\.\d{1,2})?|[a-zA-Z]|[ivxIVX]{1,4})[.)])?\s*$/;

function termValue(lines, label, reject) {
  const rx = new RegExp(label, "i");
  const rej = reject ? new RegExp(reject, "i") : null;
  for (const strict of [true, false]) {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const m = rx.exec(line);
      if (!m || (rej && rej.test(line))) continue;
      if (strict && !PREFIX_OK.test(line.slice(0, m.index))) continue;
      let rest = line.slice(m.index + m[0].length);
      const sep = /^[A-Za-z\s()/&.']{0,30}?(?:[:|]|\s[-–]\s)\s*/.exec(rest);
      if (sep) rest = rest.slice(sep[0].length);
      rest = rest.replace(/^[\s:|\-–]+|[\s:|\-–]+$/g, "");
      if (rest.length < 3 && i + 1 < lines.length) rest = lines[i + 1];
      return rest || line;
    }
  }
  return "";
}

function daysFrom(text) {
  const low = text.toLowerCase();
  if (/ex[- ]?stock|immediate/.test(low)) return 7;
  let m = /(\d{1,3})\s*(?:-|–|to)\s*(\d{1,3})\s*(weeks?|wks?|days?|months?)/.exec(low);
  let n, unit;
  if (m) { n = parseFloat(m[2]); unit = m[3]; } else {
    m = /(\d{1,3})\s*(weeks?|wks?|days?|months?)/.exec(low);
    if (!m) return null;
    n = parseFloat(m[1]); unit = m[2];
  }
  if (unit.startsWith("w")) return Math.round(n * 7);
  if (unit.startsWith("m")) return Math.round(n * 30);
  return Math.round(n);
}

function monthsFrom(text) {
  const low = text.toLowerCase();
  const vals = [...low.matchAll(/(\d{1,2})\s*(?:months?|mths?)/g)].map((m) => parseInt(m[1], 10))
    .concat([...low.matchAll(/(\d)\s*(?:years?|yrs?)/g)].map((m) => parseInt(m[1], 10) * 12));
  return vals.length ? Math.min(...vals) : null;
}

const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };
const iso = (y, m, d) => {
  if (y < 100) y += 2000;
  const dt = new Date(Date.UTC(y, m, d));
  return dt.getUTCMonth() === m && d >= 1 ? dt.toISOString().slice(0, 10) : null;
};

export function parseDate(text) {
  const t = clean(text);
  let m = /(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (m) return iso(+m[1], +m[2] - 1, +m[3]);
  m = /(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/.exec(t);
  if (m) return iso(+m[3], +m[2] - 1, +m[1]);
  m = /(\d{1,2})[- ]([A-Za-z]{3,9})[- ,]+(\d{4})/.exec(t);
  if (m && MONTHS[m[2].slice(0, 3).toLowerCase()] !== undefined) return iso(+m[3], MONTHS[m[2].slice(0, 3).toLowerCase()], +m[1]);
  m = /([A-Za-z]{3,9}) (\d{1,2}),? ?(\d{4})/.exec(t);
  if (m && MONTHS[m[1].slice(0, 3).toLowerCase()] !== undefined) return iso(+m[3], MONTHS[m[1].slice(0, 3).toLowerCase()], +m[2]);
  return null;
}

export function extractTerms(text) {
  const lines = linesOf(text);
  const low = (text || "").toLowerCase();
  const t = {};
  const ref = /(?:quotation|quote|offer|proposal|ref(?:erence)?)\s*(?:no|number|#|ref)\.?\s*[:\-]?\s*([A-Z0-9][A-Z0-9/\-_.]{2,30})/i.exec(text);
  if (ref) t.reference = ref[1].replace(/\.$/, "");
  const dateLine = termValue(lines, "\\bdate\\b(?!\\s*of)");
  if (dateLine) t.quote_date = parseDate(dateLine);

  const payment = termValue(lines, "payment(\\s*terms?)?");
  if (payment) {
    t.payment = payment;
    const p = payment.toLowerCase();
    const adv = /(\d{1,3})\s*%\s*(?:advance|along with (?:the )?(?:po|order)|with (?:po|order)|against (?:po|order|proforma|pi)|on (?:po|order))/.exec(p);
    t.advance_pct = adv ? parseFloat(adv[1]) : (p.includes("100% advance") ? 100 : 0);
    const cr = /(\d{1,3})\s*days?\s*(?:credit|from (?:the )?(?:date of )?(?:invoice|delivery|receipt|supply|dispatch|commissioning)|after (?:delivery|receipt|invoice|supply))/.exec(p)
      || /credit (?:period )?(?:of )?(\d{1,3})\s*days/.exec(p);
    t.credit_days = cr ? parseInt(cr[1], 10) : 0;
  }
  const delivery = termValue(lines, "delivery(\\s*(period|schedule|time))?|lead\\s*time|dispatch\\s*(schedule|period)|completion\\s*period");
  if (delivery) { t.delivery = delivery; t.delivery_days = daysFrom(delivery); }
  const validity = termValue(lines, "validity|valid\\s*(for|till|until|up\\s*to)|offer\\s*valid");
  if (validity) {
    t.validity = validity; t.validity_days = daysFrom(validity);
    const until = parseDate(validity);
    if (until) t.valid_until = until;
  }
  const warranty = termValue(lines, "warrant(y|ee)|guarantee");
  if (warranty) { t.warranty = warranty; t.warranty_months = monthsFrom(warranty); }
  const amountLike = "\\d{1,3}(?:,\\d{2,3})+(?:\\.\\d+)?|\\d{5,}";
  const tax = termValue(lines, "\\b(gst|igst|vat|taxes|tax(es)?|duties)\\b", amountLike);
  if (tax) {
    t.taxes = tax;
    const tl = tax.toLowerCase();
    t.tax_rate = percent(tl);
    if (/inclusive|included|incl\.?\b|including/.test(tl)) t.tax_included = true;
    else if (/extra|exclusive|excluded|excl\.?\b|additional|as applicable|charged/.test(tl)) t.tax_included = false;
  }
  const freight = termValue(lines, "freight|transportation|transport|shipping", "^\\s*\\d+\\s*[|]");
  if (freight) {
    t.freight = freight;
    const f = freight.toLowerCase();
    if (/extra|to pay|actuals?|buyer|purchaser|customer'?s?\s*(scope|account)|excluded|additional|not included|your scope|client'?s scope/.test(f)) t.freight_included = false;
    else if (/includ|free|inclusive|borne by us|door delivery|f\.?o\.?r\.?\s*(site|destination)|our scope|ddp/.test(f)) t.freight_included = true;
    const amt = /(?:rs\.?|inr|₹|usd|\$|€)\s*([\d,]+(?:\.\d+)?)/.exec(f) || /([\d,]{4,}(?:\.\d+)?)/.exec(f);
    if (amt && !f.includes("%")) t.freight_amount = parseNumber(amt[1]);
  }
  const basisLine = termValue(lines, "price\\s*basis|delivery\\s*basis|incoterms?|basis of price|prices? are");
  const basis = /\b(EX[- ]?WORKS|Ex[- ]?[Ww]orks|EXW|F\.O\.R\.?|FOR\s+(?:[Ss]ite|[Dd]estination)|FOB|CIF|CFR|DDP|DAP|FCA)\b/.exec(text || "");
  if (basisLine) t.price_basis = basisLine; else if (basis) t.price_basis = clean(basis[0]);
  const disc = termValue(lines, "discount");
  if (disc) {
    const d = disc.toLowerCase();
    const p = percent(d);
    if (p && !/inclusive|included|already|built in|net of/.test(d)) t.discount_pct = p;
    t.discount = disc;
  }
  if (/liquidated damages|\bl\.?d\.?\b clause|penalty/.test(low)) t.ld = termValue(lines, "liquidated damages|\\bl\\.?d\\.?\\b|penalty") || "Mentioned";
  let exclusions = lines.filter((l) => /not in (our|vendor'?s?|supplier'?s?) scope|\bexcluded\b|exclusions?\b|(?:in|under) (your|purchaser'?s?|client'?s?|buyer'?s?|customer'?s?) scope|by (purchaser|client|buyer|customer)\b/i.test(l));
  exclusions = exclusions.filter((l) => !/^(freight|payment|tax|taxes|gst|price|transport)/i.test(l));
  if (exclusions.length) t.exclusions = exclusions.slice(0, 10);
  const devs = lines.filter((l) => /\bdeviation/i.test(l) && !/^remarks?\/?deviations?$/i.test(l) && !/^(parameter|remarks)\b/i.test(l));
  if (devs.length) t.declared_deviations = devs.slice(0, 10);
  for (const k of Object.keys(t)) if (t[k] === null || t[k] === undefined || t[k] === "") delete t[k];
  return t;
}

// ---------------------------------------------------------------------------------------------
// Vendor identification
// ---------------------------------------------------------------------------------------------
const COMPANY = "(?:pvt\\.?\\s*ltd\\.?|private\\s+limited|limited|ltd\\.?|llp|llc|inc\\.?|gmbh|corporation|corp\\.?|industries|engineers|engineering|enterprises|solutions|systems|technologies|works|co\\.)";

export function extractVendor(text, filename, exclude = []) {
  const ex = exclude.filter(Boolean).map(normKey);
  const lines = linesOf(text);
  const ok = (name) => { const k = normKey(name); return !!k && name.length >= 3 && name.length <= 80 && !ex.some((e) => e && (e.includes(k) || k.includes(e))); };
  for (const line of lines.slice(0, 60)) {
    const m = /^(?:vendor|supplier|bidder|tenderer|offered by|company|from)\s*(?:name)?\s*[:|\-]\s*(?:m\/s\.?\s*)?(.+)$/i.exec(line);
    if (m && ok(m[1])) return clean(m[1]).replace(/^\|+|\|+$/g, "").trim();
  }
  const sig = new RegExp(`^\\s*for\\s+(?:m/s\\.?\\s*)?(.+?${COMPANY})\\s*[,.]?\\s*$`, "i");
  for (const line of lines.slice(-40).reverse()) {
    const m = sig.exec(line);
    if (m && ok(m[1])) return clean(m[1]);
  }
  const comp = new RegExp(`\\b${COMPANY}(?=\\W|$)`, "i");
  let blocked = false;
  for (const line of lines.slice(0, 15)) {
    if (/^(to|m\/s|kind attn|attn|buyer|customer|client|bill to|ship to)\b/i.test(line)) { blocked = true; continue; }
    if (comp.test(line) && !blocked && ok(line)) return clean(line.split(/\s[|•·]\s|\s{2,}/)[0]);
  }
  const stem = filename.replace(/\.(pdf|xlsx|xlsm|xls|docx|csv|tsv|txt|md)$/i, "").replace(/[_\-]+|quotation|quote|offer|proposal/gi, " ");
  return clean(stem).replace(/\b\w/g, (c) => c.toUpperCase()) || "Unknown Vendor";
}

// ---------------------------------------------------------------------------------------------
// Classification + orchestration
// ---------------------------------------------------------------------------------------------
const count = (re, s) => (s.match(re) || []).length;

export function classify(filename, raw, items, specParams) {
  const fname = filename.toLowerCase();
  const text = (raw.text || "").toLowerCase().slice(0, 30000);
  const s = { boq: 0, quotation: 0, specification: 0 };
  if (/boq|bill.?of.?quant|schedule.?of.?(quant|rates)|\bsoq\b/.test(fname)) s.boq += 6;
  if (/quot|offer|proposal|\bbid\b|proforma|commercial|price/.test(fname)) s.quotation += 6;
  if (/spec|datasheet|data.?sheet|tds|requirement|technical/.test(fname)) s.specification += 6;
  s.boq += 3 * Math.min(2, count(/bill of quantit|schedule of quantit|\bboq\b/g, text));
  s.quotation += 1.2 * Math.min(8, count(/quotation|our offer|we are pleased|thank you for your (enquiry|inquiry|rfq)|validity|payment terms|freight|warranty|price basis|\bgstin\b|yours (faithfully|truly|sincerely)/g, text));
  s.specification += 0.6 * Math.min(12, count(/\bshall\b|technical specification|requirement|datasheet|data sheet|\b(is|iec|astm|api|iso|din|ansi|asme)\s?[:\-]?\s?\d/g, text));
  const priced = items.filter((i) => i.unit_price !== null || i.amount !== null);
  if (items.length && !priced.length) s.boq += 5;
  if (priced.length) s.quotation += 3;
  if (specParams.length >= 4) s.specification += items.length ? 1 : 3;
  if (specParams.some((p) => p.offered)) s.quotation += 2;
  const best = Object.keys(s).reduce((a, b) => (s[b] > s[a] ? b : a));
  const total = s.boq + s.quotation + s.specification;
  if (s[best] < 2) return ["other", 0.3];
  return [best, Math.round(Math.min(0.99, s[best] / total) * 100) / 100];
}

export function extractStructured(filename, raw, { forcedType, forcedVendor, excludeNames = [] } = {}) {
  const { items, totals } = extractLineItems(raw);
  const specParams = extractSpecParams(raw);
  let [docType, confidence] = classify(filename, raw, items, specParams);
  if (forcedType) { docType = forcedType; confidence = 1; }
  const terms = docType === "quotation" ? extractTerms(raw.text) : {};
  const vendor = docType === "quotation" ? (forcedVendor || extractVendor(raw.text, filename, excludeNames)) : "";
  const warnings = [...(raw.warnings || [])];
  if ((docType === "quotation" || docType === "boq") && !items.length) {
    warnings.push("No line items were recognised. Check that the document has a table with Description / Qty / Rate columns, or enter the lines manually from the document view.");
  }
  if (docType === "specification" && !specParams.length) warnings.push("No specification parameters were recognised (expected a Parameter / Requirement table).");
  if (docType === "quotation" && !terms.payment) warnings.push("Payment terms not found in the quotation.");
  return {
    doc_type: docType, type_confidence: confidence, vendor, currency: detectCurrency(raw.text), line_items: items, totals, terms,
    spec_params: specParams, warnings,
    stats: { pages: raw.pages, tables: raw.tables.length, chars: (raw.text || "").length, line_items: items.length, spec_params: specParams.length },
    extraction_method: "standard",
  };
}
