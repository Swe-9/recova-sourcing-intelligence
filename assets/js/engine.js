// Techno-commercial evaluation engine: scope matching, commercial normalisation and loadings, technical
// compliance, weighted scoring, discrepancy detection and cost-optimisation opportunities.
import { capitalise, clean, count, median, money, normKey, normalizeUnit, partialRatio, ratio, round, shortMoney, tokenSetRatio, tokenSortRatio } from "./utils.js";
import { compareSpec } from "./specs.js";

export const DEFAULT_SETTINGS = {
  weights: { price: 50, technical: 30, delivery: 10, warranty: 5, payment: 5 },
  technical_threshold: 70, min_coverage_pct: 80, cost_of_capital_pct: 12, freight_loading_pct: 3,
  required_delivery_days: null, delivery_loading_pct_per_week: 0.5, delivery_loading_cap_pct: 5,
  match_threshold: 62, outlier_pct: 25, low_outlier_pct: 35, base_currency: "",
  fx_rates: { INR: 1, USD: 83, EUR: 90, GBP: 105, AED: 22.6, CNY: 11.5, JPY: 0.56 },
  load_missing_items: true,
};
const SEV = { high: 0, medium: 1, low: 2 };

export function mergedSettings(custom = {}) {
  const s = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  for (const [k, v] of Object.entries(custom || {})) {
    if (v && typeof v === "object" && !Array.isArray(v) && typeof s[k] === "object" && s[k] !== null) Object.assign(s[k], v);
    else if (v !== undefined && (v !== null || k === "required_delivery_days")) s[k] = v;
  }
  return s;
}

// ---------------------------------------------------------------------------------------------
// Matching
// ---------------------------------------------------------------------------------------------
const STOP = new Set(["of", "and", "the", "with", "for", "to", "in", "a", "an", "&", "complete", "supply", "nos", "no"]);
const descKey = (t) => normKey(t).split(" ").filter((w) => w && !STOP.has(w)).join(" ");
const numTokens = (t) => new Set(normKey(t).match(/\d+(?:\.\d+)?/g) || []);

export function itemSimilarity(a, b) {
  const ka = descKey(a.description || ""), kb = descKey(b.description || "");
  if (!ka || !kb) return 0;
  let s = 0.45 * tokenSetRatio(ka, kb) + 0.35 * tokenSortRatio(ka, kb) + 0.2 * partialRatio(ka, kb);
  const na = numTokens(ka), nb = numTokens(kb);
  if (na.size && nb.size && ![...na].some((x) => nb.has(x))) s -= 15;
  const ia = clean(a.item_no), ib = clean(b.item_no);
  if (ia && ib && ia === ib) s += 8;
  return Math.max(0, Math.min(100, s));
}

function matchItems(ref, items, threshold) {
  const pairs = [];
  ref.forEach((r, i) => items.forEach((v, j) => { const s = itemSimilarity(r, v); if (s >= threshold) pairs.push([s, i, j]); }));
  pairs.sort((x, y) => y[0] - x[0] || x[1] - y[1]);
  const ur = new Set(), uv = new Set(), out = new Map();
  for (const [s, i, j] of pairs) {
    if (ur.has(i) || uv.has(j)) continue;
    ur.add(i); uv.add(j); out.set(i, [j, round(s, 1)]);
  }
  return out;
}

function paramSimilarity(a, b) {
  const na = normKey(a.parameter || ""), nb = normKey(b.parameter || "");
  if (!na || !nb) return 0;
  let s = 0.6 * tokenSetRatio(na, nb) + 0.4 * ratio(na, nb);
  const ga = normKey(a.group || ""), gb = normKey(b.group || "");
  if (ga && gb) s += tokenSetRatio(ga, gb) >= 75 ? 8 : -12;
  return s;
}

function searchTextValue(param, text) {
  const key = normKey(param);
  let best = 0, val = "";
  for (const line of (text || "").split("\n")) {
    if (!/[:|]/.test(line) || line.length > 160) continue;
    const parts = line.split(/\s*[:|]\s*/);
    if (parts.length < 2) continue;
    const label = parts[0], value = parts.slice(1).join(" ").trim();
    const s = tokenSetRatio(key, normKey(label));
    if (s > best && value) { best = s; val = value; }
  }
  return best >= 90 ? clean(val) : "";
}

// ---------------------------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------------------------
export function analyse(project, documents, today = new Date()) {
  const settings = mergedSettings(project.settings);
  const docs = documents.filter((d) => d.status === "processed" && d.extracted);
  const boqs = docs.filter((d) => d.doc_type === "boq"), quotes = docs.filter((d) => d.doc_type === "quotation"), specs = docs.filter((d) => d.doc_type === "specification");
  const notes = [];
  const currencies = [...boqs, ...quotes].map((d) => d.extracted.currency).filter(Boolean);
  const freq = {}; currencies.forEach((c) => (freq[c] = (freq[c] || 0) + 1));
  const baseCcy = settings.base_currency || Object.keys(freq).sort((a, b) => freq[b] - freq[a])[0] || "INR";
  const fx = settings.fx_rates;
  const toBase = (v, ccy) => {
    if (v === null || v === undefined) return null;
    ccy = ccy || baseCcy;
    if (ccy === baseCcy) return v;
    return fx[ccy] && fx[baseCcy] ? (v * fx[ccy]) / fx[baseCcy] : v;
  };

  // Reference scope
  let ref = [], refSource = "boq";
  for (const d of boqs) {
    const ccy = d.extracted.currency || baseCcy;
    for (const it of d.extracted.line_items || []) {
      let est = it.unit_price;
      if ((est === null || est === undefined) && it.amount !== null && it.qty) est = it.amount / it.qty;
      ref.push({ ...it, est_rate: toBase(est ?? null, ccy), source: d.filename });
    }
  }
  if (!ref.length && quotes.length) {
    refSource = "quotation";
    const bq = quotes.reduce((a, b) => ((b.extracted.line_items || []).length > (a.extracted.line_items || []).length ? b : a));
    ref = (bq.extracted.line_items || []).map((it) => ({ ...it, est_rate: null, source: bq.filename }));
    if (ref.length) notes.push(`No BOQ uploaded - the reference scope was built from the quotation '${bq.filename}'. Upload the BOQ for a scope-normalised comparison.`);
  }
  ref.forEach((r, n) => { r.ref_id = `R${n + 1}`; });
  const estTotal = ref.some((r) => r.est_rate) ? ref.reduce((s, r) => s + (r.est_rate || 0) * (r.qty || 0), 0) : null;

  // Vendors
  const vendors = [], seen = {};
  for (const d of quotes) {
    const ex = d.extracted;
    let name = d.vendor || ex.vendor || d.filename;
    seen[name] = (seen[name] || 0) + 1;
    if (seen[name] > 1) name = `${name} (${seen[name]})`;
    vendors.push({ id: d.id, name, document: d.filename, currency: ex.currency || baseCcy, terms: ex.terms || {}, totals: ex.totals || {},
      items: ex.line_items || [], spec_params: ex.spec_params || [], text: d.text || "" });
  }
  const threshold = Number(settings.match_threshold);
  const matrix = ref.map((r) => ({ ref: r, offers: {} }));
  for (const v of vendors) {
    const mapping = ref.length ? matchItems(ref, v.items, threshold) : new Map();
    v.matchedIdx = new Set([...mapping.values()].map(([j]) => j));
    for (const [i, [j, score]] of mapping) {
      const it = v.items[j];
      const qty = it.qty ?? null;
      let rate = it.unit_price ?? null;
      const stated = it.amount ?? null;
      if (rate === null && stated !== null && qty) rate = stated / qty;
      const calc = qty !== null && rate !== null ? qty * rate : stated;
      const rateB = toBase(rate, v.currency);
      const refQty = ref[i].qty ?? null;
      const norm = refQty !== null && rateB !== null ? refQty * rateB : toBase(calc, v.currency);
      matrix[i].offers[v.id] = { description: it.description, item_no: it.item_no, qty, unit: it.unit, rate: rateB, rate_original: rate,
        stated_amount: stated, calc_amount: calc, norm_amount: norm, make: it.make, score };
    }
  }
  for (const row of matrix) {
    const rates = Object.entries(row.offers).filter(([, o]) => o.rate !== null).map(([k, o]) => [k, o.rate]);
    row.min_rate = rates.length ? Math.min(...rates.map((r) => r[1])) : null;
    row.max_rate = rates.length ? Math.max(...rates.map((r) => r[1])) : null;
    row.median_rate = rates.length ? median(rates.map((r) => r[1])) : null;
    row.lowest_vendor = rates.length ? rates.reduce((a, b) => (b[1] < a[1] ? b : a))[0] : null;
    row.spread_pct = rates.length && row.min_rate ? (row.max_rate / row.min_rate - 1) * 100 : null;
  }

  // Technical
  const required = [];
  for (const d of specs) for (const p of d.extracted.spec_params || []) if (p.required) required.push({ ...p, source: d.filename });
  const technical = technicalEval(required, vendors);

  // Commercial
  const coc = Number(settings.cost_of_capital_pct) / 100;
  for (const v of vendors) {
    const t = v.terms, tot = v.totals;
    const matched = matrix.map((row) => row.offers[v.id]).filter(Boolean);
    const base = matched.reduce((s, o) => s + (o.norm_amount || 0), 0);
    const quotedLines = v.items.reduce((s, it) => s + (it.amount !== null && it.amount !== undefined ? it.amount : (it.qty || 0) * (it.unit_price || 0)), 0);
    const missing = matrix.filter((row) => !row.offers[v.id]);
    let loadMissing = 0;
    if (settings.load_missing_items) {
      for (const row of missing) {
        if (row.max_rate !== null && row.ref.qty !== null && row.ref.qty !== undefined) loadMissing += row.max_rate * row.ref.qty;
        else if (row.ref.est_rate && row.ref.qty) loadMissing += row.ref.est_rate * row.ref.qty;
      }
    }
    const extra = v.items.filter((_, j) => !v.matchedIdx.has(j));
    const statedSub = tot.subtotal || quotedLines || null;
    let discPct = tot.discount_pct ?? null;
    if (discPct === null && tot.discount && statedSub) discPct = (tot.discount / statedSub) * 100;
    if (discPct === null) discPct = t.discount_pct ?? null;
    const discount = (base * (discPct || 0)) / 100;
    const net = base - discount;
    let freight = 0, freightNote;
    if (tot.freight !== undefined && tot.freight !== null) { freight = toBase(tot.freight, v.currency) || 0; freightNote = "As stated in price schedule"; }
    else if (t.freight_included === false) {
      if (t.freight_amount) { freight = toBase(t.freight_amount, v.currency) || 0; freightNote = "Extra - amount stated in terms"; }
      else { freight = (net * settings.freight_loading_pct) / 100; freightNote = `Extra at actuals - loaded at ${settings.freight_loading_pct}%`; }
    } else freightNote = t.freight_included ? "Included" : "Not specified (assumed included)";
    const packing = toBase(tot.packing ?? null, v.currency) || 0;
    const adv = Number(t.advance_pct || 0), credit = Number(t.credit_days || 0), lead = Number(t.delivery_days || 60);
    const financing = (net * coc * ((adv / 100) * lead - (1 - adv / 100) * credit)) / 365;
    let delLoad = 0;
    const reqDays = settings.required_delivery_days;
    if (reqDays && t.delivery_days && t.delivery_days > Number(reqDays)) {
      const weeksLate = (t.delivery_days - Number(reqDays)) / 7;
      delLoad = (net * Math.min(Number(settings.delivery_loading_cap_pct), weeksLate * Number(settings.delivery_loading_pct_per_week))) / 100;
    }
    const evaluated = net + freight + packing + loadMissing + financing + delLoad;
    const taxRate = tot.tax_rate || t.tax_rate || null;
    const taxAmt = taxRate ? ((net + freight + packing) * taxRate) / 100 : null;
    v.commercial = {
      matched_items: matched.length, missing_items: missing.length, extra_items: extra.length,
      coverage_pct: round(matrix.length ? (matched.length / matrix.length) * 100 : 0, 1),
      quoted_line_total: toBase(quotedLines, v.currency), stated_subtotal: toBase(tot.subtotal ?? null, v.currency),
      stated_grand_total: toBase(tot.grand_total ?? null, v.currency), normalised_base: round(base), discount_pct: discPct ? round(discPct) : 0,
      discount: round(discount), freight: round(freight), freight_note: freightNote, packing: round(packing), missing_item_loading: round(loadMissing),
      payment_financing: round(financing), delivery_loading: round(delLoad), evaluated_cost: round(evaluated), tax_rate: taxRate,
      tax_amount: taxAmt !== null ? round(taxAmt) : null, evaluated_with_tax: round(evaluated + (taxAmt || 0)),
      extra_item_list: extra.map((it) => ({ description: it.description, amount: it.amount ?? null })),
    };
    v.technical = technical.vendors[v.id] || { score: null, critical_deviations: 0 };
  }

  const scoring = score(vendors, settings, required.length > 0);
  vendors.filter((v) => v.commercial.matched_items > 0).sort((a, b) => a.commercial.evaluated_cost - b.commercial.evaluated_cost)
    .forEach((v, n) => { v.commercial.rank = `L${n + 1}`; });
  const recommended = scoring.recommended;
  const discrepancies = findDiscrepancies(matrix, vendors, technical, settings, baseCcy, today, toBase);
  const optimisation = findOptimisation(matrix, vendors, technical, recommended, settings, baseCcy);

  const vendorOut = vendors.map((v) => ({
    id: v.id, name: v.name, document: v.document, currency: v.currency, terms: { ...v.terms }, totals: v.totals, commercial: v.commercial,
    technical: Object.fromEntries(Object.entries(v.technical).filter(([k]) => k !== "rows")), scores: scoring.vendors[v.id] || {},
  }));
  const items = matrix.map((row) => ({
    ref_id: row.ref.ref_id, item_no: row.ref.item_no, description: row.ref.description, qty: row.ref.qty ?? null, unit: row.ref.unit, section: row.ref.section,
    est_rate: row.ref.est_rate ?? null, offers: row.offers, min_rate: row.min_rate, max_rate: row.max_rate, median_rate: row.median_rate,
    lowest_vendor: row.lowest_vendor, spread_pct: row.spread_pct !== null ? round(row.spread_pct, 1) : null,
  }));
  const sev = Object.fromEntries(["high", "medium", "low"].map((s) => [s, discrepancies.filter((d) => d.severity === s).length]));
  const rec = vendorOut.find((v) => v.id === recommended);
  const l1 = vendorOut.find((v) => v.commercial.rank === "L1");
  const addressable = optimisation.filter((o) => o.addressable).reduce((s, o) => s + (o.savings || 0), 0);
  const summary = {
    documents: docs.length, boq_documents: boqs.length, quotations: quotes.length, specifications: specs.length, reference_items: ref.length,
    reference_source: refSource, vendors: vendors.length, spec_parameters: required.length, discrepancies: sev,
    l1_vendor: l1 ? l1.name : null, l1_cost: l1 ? l1.commercial.evaluated_cost : null, recommended_vendor: rec ? rec.name : null,
    recommended_id: recommended ?? null, recommended_cost: rec ? rec.commercial.evaluated_cost : null, recommendation_basis: scoring.basis,
    estimate_total: estTotal ? round(estTotal) : null, addressable_savings: round(addressable),
    addressable_savings_pct: rec && rec.commercial.evaluated_cost ? round((addressable / rec.commercial.evaluated_cost) * 100, 1) : null,
  };
  return {
    generated_at: new Date().toISOString().slice(0, 19),
    project: Object.fromEntries(["id", "name", "code", "site", "category", "client", "owner", "status", "description"].map((k) => [k, project[k] ?? ""])),
    base_currency: baseCcy, settings, notes, summary, insights: insights(summary, vendorOut, items, baseCcy),
    vendors: vendorOut, items, technical: { parameters: technical.parameters, matrix: technical.matrix },
    scoring: { weights: scoring.weights, recommended: scoring.recommended, basis: scoring.basis }, discrepancies, optimisation,
  };
}

// ---------------------------------------------------------------------------------------------
// Technical compliance
// ---------------------------------------------------------------------------------------------
function technicalEval(required, vendors) {
  const out = { parameters: [], matrix: [], vendors: {} };
  required.forEach((p, n) => out.parameters.push({ id: `P${n + 1}`, parameter: p.parameter, group: p.group || "", required: p.required, critical: !!p.critical, source: p.source }));
  for (const v of vendors) {
    const offered = v.spec_params.map((p) => ({ ...p, value: p.offered || p.required }));
    const used = new Set();
    const rows = required.map((p, n) => {
      let best = 0, bestJ = null;
      offered.forEach((q, j) => { if (used.has(j)) return; const s = paramSimilarity(p, q); if (s > best) { best = s; bestJ = j; } });
      let value = "", source = "";
      if (bestJ !== null && best >= 72) { used.add(bestJ); value = offered[bestJ].value; source = "technical schedule"; }
      const name = p.parameter.toLowerCase();
      if (!value && /warrant|guarantee/.test(name) && v.terms.warranty) { value = v.terms.warranty_months ? `${v.terms.warranty_months} months` : v.terms.warranty; source = "commercial terms"; }
      if (!value && /deliver|lead time/.test(name) && v.terms.delivery) { value = v.terms.delivery_days ? `${v.terms.delivery_days} days` : v.terms.delivery; source = "commercial terms"; }
      if (!value && v.text) { value = searchTextValue(p.parameter, v.text); source = value ? "document text" : ""; }
      return { param_id: `P${n + 1}`, offered: value, source, vendor_id: v.id, ...compareSpec(p.required, value) };
    });
    const weights = required.map((p) => (p.critical ? 2 : 1));
    const credit = { compliant: 1, clarify: 0.5, deviation: 0, not_stated: 0 };
    const earned = rows.reduce((s, r, i) => s + weights[i] * (credit[r.status] || 0), 0);
    const totalW = weights.reduce((a, b) => a + b, 0);
    const counts = Object.fromEntries(["compliant", "deviation", "clarify", "not_stated"].map((s) => [s, rows.filter((r) => r.status === s).length]));
    out.vendors[v.id] = { score: required.length ? round((earned / totalW) * 100, 1) : null, counts,
      critical_deviations: rows.filter((r, i) => required[i].critical && r.status === "deviation").length, rows };
  }
  out.parameters.forEach((p) => {
    out.matrix.push({ param_id: p.id, cells: Object.fromEntries(Object.entries(out.vendors).map(([vid, d]) => [vid, d.rows.find((r) => r.param_id === p.id)])) });
  });
  return out;
}

// ---------------------------------------------------------------------------------------------
// Scoring
// ---------------------------------------------------------------------------------------------
function score(vendors, settings, hasSpecs) {
  const active = vendors.filter((v) => v.commercial.matched_items > 0);
  const res = { vendors: {}, weights: {}, recommended: null, basis: "" };
  if (!active.length) { res.basis = "No priced quotations available for evaluation."; return res; }
  const w = { ...settings.weights };
  if (!hasSpecs) delete w.technical;
  const tw = Object.values(w).reduce((a, b) => a + Number(b), 0) || 1;
  for (const k of Object.keys(w)) w[k] = (Number(w[k]) / tw) * 100;
  res.weights = Object.fromEntries(Object.entries(w).map(([k, v]) => [k, round(v, 1)]));
  const minCost = Math.min(...active.map((v) => v.commercial.evaluated_cost).filter((c) => c > 0));
  const dels = active.map((v) => v.terms.delivery_days).filter(Boolean);
  const wars = active.map((v) => v.terms.warranty_months).filter(Boolean);
  for (const v of active) {
    const c = v.commercial, t = v.terms;
    const parts = {
      price: c.evaluated_cost > 0 ? (minCost / c.evaluated_cost) * 100 : 0,
      technical: v.technical.score ?? null,
      delivery: t.delivery_days && dels.length ? (Math.min(...dels) / t.delivery_days) * 100 : 50,
      warranty: t.warranty_months && wars.length ? (t.warranty_months / Math.max(...wars)) * 100 : 50,
      payment: Math.max(0, Math.min(100, 80 - 0.6 * Number(t.advance_pct || 0) + (Math.min(Number(t.credit_days || 0), 60) / 60) * 20)),
    };
    const overall = Object.keys(w).reduce((s, k) => s + (w[k] / 100) * (parts[k] || 0), 0);
    const tech = v.technical.score;
    const reasons = [];
    if (hasSpecs && tech !== null && tech < Number(settings.technical_threshold)) reasons.push(`technical compliance ${tech.toFixed(0)}% below ${Number(settings.technical_threshold).toFixed(0)}% threshold`);
    if (v.technical.critical_deviations) reasons.push(count(v.technical.critical_deviations, "critical deviation"));
    if (c.coverage_pct < Number(settings.min_coverage_pct)) reasons.push(`scope coverage ${c.coverage_pct.toFixed(0)}%`);
    res.vendors[v.id] = { ...Object.fromEntries(Object.entries(parts).map(([k, val]) => [k, val === null ? null : round(val, 1)])),
      overall: round(overall, 1), qualified: !reasons.length, disqualification_reasons: reasons };
  }
  const ordered = [...active].sort((a, b) => res.vendors[b.id].overall - res.vendors[a.id].overall);
  ordered.forEach((v, n) => { res.vendors[v.id].position = n + 1; });
  const qualified = ordered.filter((v) => res.vendors[v.id].qualified);
  if (qualified.length) {
    const b = qualified[0];
    res.recommended = b.id;
    res.basis = `${b.name} has the highest weighted techno-commercial score (${res.vendors[b.id].overall.toFixed(1)}/100) among technically qualified bidders.`;
  } else {
    const b = ordered[0];
    res.recommended = b.id;
    res.basis = `No bidder meets all qualification criteria. ${b.name} has the highest weighted score (${res.vendors[b.id].overall.toFixed(1)}/100) and is recommended subject to resolving: ${res.vendors[b.id].disqualification_reasons.join("; ")}.`;
  }
  return res;
}

// ---------------------------------------------------------------------------------------------
// Discrepancies
// ---------------------------------------------------------------------------------------------
function findDiscrepancies(matrix, vendors, technical, settings, ccy, today, toBase) {
  const out = [];
  const add = (severity, category, v, message, item = null, impact = null, detail = null) => out.push({
    severity, category, vendor_id: v ? v.id : null, vendor: v ? v.name : "All", item, message, detail, impact: impact !== null && impact !== undefined ? round(impact) : null });
  const todayIso = today.toISOString().slice(0, 10);
  for (const v of vendors) {
    const t = v.terms, tot = v.totals, vc = v.currency;
    const m = (x) => money(x, vc);
    let lineSum = 0;
    for (const it of v.items) {
      const q = it.qty, r = it.unit_price, a = it.amount;
      if (q !== null && q !== undefined && r !== null && r !== undefined && a !== null && a !== undefined) {
        const exp = q * r, diff = a - exp;
        if (Math.abs(diff) > Math.max(1, 0.005 * Math.abs(exp))) {
          add(Math.abs(diff) > 0.02 * Math.abs(exp) ? "high" : "medium", "Arithmetic error", v,
            `Line amount ${m(a)} ≠ qty ${q} × rate ${m(r)} = ${m(exp)} (${diff > 0 ? "overstated" : "understated"} by ${m(Math.abs(diff))})`, it.description, toBase(diff, vc));
        }
      }
      lineSum += a !== null && a !== undefined ? a : (q || 0) * (r || 0);
    }
    const sub = tot.subtotal ?? null;
    if (sub !== null && lineSum && Math.abs(sub - lineSum) > Math.max(1, 0.005 * lineSum)) {
      add("high", "Total mismatch", v, `Stated sub-total ${m(sub)} differs from the sum of line items ${m(lineSum)} by ${m(sub - lineSum)}`, null, toBase(sub - lineSum, vc));
    }
    if (tot.grand_total !== undefined && tot.grand_total !== null) {
      const gt = tot.grand_total;
      const b = sub !== null ? sub : lineSum;
      let exp = b - (tot.discount || 0) + (tot.tax || 0) + (tot.freight || 0) + (tot.packing || 0) + (tot.insurance || 0);
      if (sub === null && !tot.tax) exp = lineSum;
      if (Math.abs(gt - exp) > Math.max(1, 0.005 * exp)) {
        add("high", "Total mismatch", v, `Grand total ${m(gt)} does not reconcile with its components (${m(exp)}); difference ${m(gt - exp)}`, null, toBase(gt - exp, vc));
      }
    }
    if (tot.tax && tot.tax_rate && (sub || lineSum)) {
      const b = (sub || lineSum) - (tot.discount || 0), b2 = b + (tot.freight || 0) + (tot.packing || 0);
      const e1 = (b * tot.tax_rate) / 100, e2 = (b2 * tot.tax_rate) / 100;
      if (Math.min(Math.abs(tot.tax - e1), Math.abs(tot.tax - e2)) > Math.max(1, 0.01 * e1)) {
        add("medium", "Tax computation", v, `Tax ${m(tot.tax)} does not equal ${tot.tax_rate}% of the taxable value (${m(e1)})`, null, toBase(tot.tax - e1, vc));
      }
    }
    for (const row of matrix) {
      const r = row.ref, o = row.offers[v.id];
      if (!o) {
        add("high", "Missing item", v, `BOQ item ${r.item_no || r.ref_id} not quoted`, r.description, null,
          settings.load_missing_items ? "Loaded at the highest competing rate for evaluation" : null);
        continue;
      }
      if (r.qty !== null && r.qty !== undefined && o.qty !== null && o.qty !== undefined && Math.abs(o.qty - r.qty) > 1e-6) {
        add("medium", "Quantity mismatch", v, `Quoted qty ${o.qty} vs BOQ qty ${r.qty} ${r.unit || ""}`.trim(), r.description, (o.qty - r.qty) * (o.rate || 0), "Evaluation normalised to BOQ quantity");
      }
      const ur = normalizeUnit(r.unit), uv = normalizeUnit(o.unit);
      if (ur && uv && ur !== uv) add("low", "Unit mismatch", v, `Unit '${o.unit}' vs BOQ unit '${r.unit}'`, r.description);
      if (o.score < 75) add("low", "Description variance", v, `Matched with low confidence (${o.score.toFixed(0)}%): '${o.description}'`, r.description);
      const med = row.median_rate, nOff = Object.keys(row.offers).length;
      if (med && o.rate !== null && nOff >= 3) {
        if (o.rate > med * (1 + settings.outlier_pct / 100)) {
          add("medium", "Price outlier (high)", v, `Rate ${money(o.rate, ccy)} is ${((o.rate / med - 1) * 100).toFixed(0)}% above the median bid ${money(med, ccy)}`, r.description, (o.rate - med) * (r.qty || 1));
        } else if (o.rate < med * (1 - settings.low_outlier_pct / 100)) {
          add("medium", "Price outlier (low)", v, `Rate ${money(o.rate, ccy)} is ${((1 - o.rate / med) * 100).toFixed(0)}% below the median bid ${money(med, ccy)} - verify scope, specification and make`, r.description);
        }
      } else if (nOff === 2 && o.rate !== null && row.min_rate && o.rate > row.min_rate * (1 + (2 * settings.outlier_pct) / 100)) {
        add("medium", "Price outlier (high)", v, `Rate is ${((o.rate / row.min_rate - 1) * 100).toFixed(0)}% above the other bid`, r.description, (o.rate - row.min_rate) * (r.qty || 1));
      }
      if (r.est_rate && o.rate !== null && o.rate > r.est_rate * 1.2) {
        add("low", "Above estimate", v, `Rate ${money(o.rate, ccy)} is ${((o.rate / r.est_rate - 1) * 100).toFixed(0)}% above the engineer's estimate ${money(r.est_rate, ccy)}`, r.description, (o.rate - r.est_rate) * (r.qty || 1));
      }
    }
    for (const it of v.commercial.extra_item_list) add("low", "Item not in BOQ", v, "Quoted item has no matching BOQ line - confirm whether it is required", it.description, toBase(it.amount, vc));
    if (vc !== ccy) add("medium", "Currency", v, `Quoted in ${vc}; converted to ${ccy} at ${settings.fx_rates[vc] ?? "?"} per ${settings.fx_rates[ccy] ?? 1} - confirm exchange-rate basis and variation clause`);
    for (const [key, label, sev] of [["payment", "payment terms", "medium"], ["delivery", "delivery period", "medium"], ["warranty", "warranty", "medium"], ["validity", "offer validity", "low"]]) {
      if (!t[key]) add(sev, "Missing commercial term", v, `No ${label} stated in the quotation`);
    }
    if (t.freight_included === false && !t.freight_amount && (tot.freight === undefined || tot.freight === null)) {
      add("low", "Open-ended cost", v, `Freight extra at actuals - loaded at ${settings.freight_loading_pct}% for evaluation`);
    }
    if (t.tax_included === undefined && !tot.tax && !t.taxes) add("low", "Missing commercial term", v, "Tax treatment (GST/VAT inclusive or extra) not stated");
    let validUntil = null;
    if (t.valid_until) validUntil = t.valid_until;
    else if (t.quote_date && t.validity_days) {
      const d = new Date(`${t.quote_date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + t.validity_days); validUntil = d.toISOString().slice(0, 10);
    }
    if (validUntil) {
      const days = Math.round((Date.parse(validUntil) - Date.parse(todayIso)) / 86400000);
      if (days < 0) add("high", "Offer validity", v, `Offer validity expired on ${validUntil} - obtain validity extension`);
      else if (days <= 14) add("medium", "Offer validity", v, `Offer expires on ${validUntil} (${days} days) - expedite decision or request extension`);
    }
    for (const l of t.exclusions || []) add("low", "Scope exclusion", v, l);
    for (const l of t.declared_deviations || []) add("medium", "Declared deviation", v, l);
  }
  const params = Object.fromEntries(technical.parameters.map((p) => [p.id, p]));
  const vend = Object.fromEntries(vendors.map((v) => [v.id, v]));
  for (const [vid, data] of Object.entries(technical.vendors)) {
    for (const r of data.rows) {
      const p = params[r.param_id];
      const label = p.group ? `${p.group} - ${p.parameter}` : p.parameter;
      const v = vend[vid];
      if (r.status === "deviation") add(p.critical ? "high" : "medium", "Technical deviation", v, r.note, label, null, `Required: ${p.required}`);
      else if (r.status === "not_stated") add(p.critical ? "medium" : "low", "Technical data missing", v, `Value for '${p.parameter}' not stated (required ${p.required})`, label);
      else if (r.status === "clarify") add("low", "Technical clarification", v, r.note, label, null, `Required: ${p.required}`);
    }
  }
  out.sort((a, b) => SEV[a.severity] - SEV[b.severity] || Math.abs(b.impact || 0) - Math.abs(a.impact || 0));
  out.forEach((d, n) => { d.id = `D${String(n + 1).padStart(3, "0")}`; });
  return out;
}

// ---------------------------------------------------------------------------------------------
// Cost optimisation
// ---------------------------------------------------------------------------------------------
function findOptimisation(matrix, vendors, technical, recommended, settings, ccy) {
  const out = [];
  const vend = Object.fromEntries(vendors.map((v) => [v.id, v]));
  const rec = vend[recommended];
  if (!rec) return out;
  const recCost = rec.commercial.evaluated_cost || 1;
  const tech = technical.vendors;
  const qualified = new Set(vendors.filter((v) => !(tech[v.id] && tech[v.id].critical_deviations)).map((v) => String(v.id)));
  const add = (category, title, description, savings = null, confidence = "medium", addressable = false, items = [], actions = []) => out.push({
    category, title, description, savings: savings !== null ? round(savings) : null, savings_pct: savings ? round((savings / recCost) * 100) : null,
    confidence, addressable, vendor: rec.name, items, actions });
  const rk = String(rec.id);

  // 1. Negotiation targets
  const neg = []; let negTotal = 0;
  for (const row of matrix) {
    const o = row.offers[rk];
    if (!o || o.rate === null) continue;
    const comp = Object.entries(row.offers).filter(([vid, x]) => vid !== rk && x.rate !== null && qualified.has(vid));
    if (!comp.length) continue;
    const [vid, best] = comp.map(([k, x]) => [k, x.rate]).reduce((a, b) => (b[1] < a[1] ? b : a));
    if (best < o.rate * 0.98) {
      const qty = row.ref.qty || 1, saving = (o.rate - best) * qty;
      negTotal += saving;
      neg.push({ item: row.ref.description, current_rate: round(o.rate), target_rate: round(best), benchmark_vendor: vend[vid].name, qty, savings: round(saving) });
    }
  }
  if (neg.length) {
    neg.sort((a, b) => b.savings - a.savings);
    add("Negotiation", `Negotiate ${neg.length} line rates with ${rec.name} to competitor benchmarks`,
      `${rec.name} is above the lowest qualified rate on ${count(neg.length, "item")}. Negotiating to those rates saves up to ${money(negTotal, ccy)}.`,
      negTotal, "medium", true, neg, ["Share item-wise target rates (without disclosing competitor names) in the negotiation meeting", "Prioritise the top items, which carry most of the savings"]);
  }
  // 2. Split award
  let split = 0; const splitItems = [];
  for (const row of matrix) {
    const qty = row.ref.qty || 1;
    const cands = Object.entries(row.offers).filter(([vid, x]) => x.rate !== null && qualified.has(vid));
    const o = row.offers[rk];
    if (!cands.length || !o || o.rate === null) continue;
    const [vid, best] = cands.map(([k, x]) => [k, x.rate]).reduce((a, b) => (b[1] < a[1] ? b : a));
    split += (o.rate - best) * qty;
    if (vid !== rk) splitItems.push({ item: row.ref.description, award_to: vend[vid].name, rate: round(best), savings: round((o.rate - best) * qty) });
  }
  if (split > 0.01 * recCost && splitItems.length) {
    add("Award strategy", "Split award (package-wise) to the lowest qualified bidder per item",
      `Awarding each item to its lowest qualified bidder would reduce base cost by ${money(split, ccy)} versus a single award to ${rec.name}. Weigh this against interface, warranty-responsibility and logistics risk.`,
      split, "low", false, splitItems, ["Group items into packages (e.g. rotating equipment / valves / piping) before splitting", "Retain single-point responsibility for performance guarantees"]);
  }
  // 3. Arithmetic errors in the vendor's favour
  let arith = 0; const arithItems = [];
  for (const it of rec.items) {
    const q = it.qty, r = it.unit_price, a = it.amount;
    if (q != null && r != null && a != null && a - q * r > Math.max(1, 0.005 * q * r)) { arith += a - q * r; arithItems.push({ item: it.description, overstated_by: round(a - q * r) }); }
  }
  if (arith > 0) {
    add("Error recovery", "Correct arithmetic errors in the recommended bid",
      `Line amounts in ${rec.name}'s quotation are overstated by ${money(arith, ccy)} relative to qty × rate. Insist that unit rates govern.`, arith, "high", true, arithItems,
      ["Issue a written clarification that unit rates prevail over extended amounts"]);
  }
  // 4. Quantity alignment
  let qtySave = 0; const qtyItems = [];
  for (const row of matrix) {
    const o = row.offers[rk], rq = row.ref.qty;
    if (o && o.qty != null && rq != null && o.qty > rq && o.rate) { qtySave += (o.qty - rq) * o.rate; qtyItems.push({ item: row.ref.description, quoted_qty: o.qty, boq_qty: rq }); }
  }
  if (qtySave > 0) add("Scope alignment", "Align quoted quantities to the BOQ", `${rec.name} quoted more than the BOQ quantity on ${count(qtyItems.length, "item")}; ordering BOQ quantities avoids ${money(qtySave, ccy)}.`, qtySave, "high", true, qtyItems);
  // 5. Terms
  const others = vendors.filter((v) => v.id !== rec.id && v.commercial.matched_items);
  if (rec.commercial.freight > 0 && others.some((v) => v.terms.freight_included)) {
    add("Commercial terms", "Negotiate freight-inclusive (FOR site) pricing", `Competing bidders include freight while ${rec.name} charges ${money(rec.commercial.freight, ccy)} extra.`,
      rec.commercial.freight, "medium", true, [], ["Request FOR-site delivered prices with transit insurance"]);
  }
  const adv = Number(rec.terms.advance_pct || 0);
  const minAdv = others.length ? Math.min(...others.map((v) => Number(v.terms.advance_pct || 0))) : adv;
  if (adv > minAdv) {
    const lead = Number(rec.terms.delivery_days || 60);
    const base = rec.commercial.normalised_base - rec.commercial.discount;
    const fin = (((base * (adv - minAdv)) / 100) * (settings.cost_of_capital_pct / 100) * lead) / 365;
    add("Commercial terms", `Reduce advance payment from ${adv.toFixed(0)}% to ${minAdv.toFixed(0)}%`,
      `Other bidders accept ${minAdv.toFixed(0)}% advance. Aligning terms reduces working-capital cost by about ${money(fin, ccy)} at ${settings.cost_of_capital_pct}% cost of capital, and lowers supplier-default exposure.`,
      fin, "medium", true, [], ["Offer an advance bank guarantee as an alternative", "Link payments to inspection / dispatch milestones"]);
  }
  // 6. Over-specification
  const params = Object.fromEntries(technical.parameters.map((p) => [p.id, p]));
  const over = ((tech[rec.id] || {}).rows || []).filter((r) => r.over_spec_pct).map((r) => [params[r.param_id], r]);
  if (over.length) {
    add("Value engineering", "Right-size over-specified equipment",
      `Offered ratings exceed requirements: ${over.map(([p, r]) => `${p.parameter} ${r.offered} vs ${p.required} (+${r.over_spec_pct.toFixed(0)}%)`).join("; ")}. A closer-fit selection can lower capital and running cost.`,
      null, "low", false, over.map(([p, r]) => ({ item: p.parameter, offered: r.offered, required: p.required })),
      ["Ask the vendor to quote the next smaller frame / model that still meets the duty point"]);
  }
  // 7. Pareto focus
  const vals = matrix.filter((row) => row.offers[rk]).map((row) => [row.ref.description, row.offers[rk].norm_amount || 0]).sort((a, b) => b[1] - a[1]);
  const total = vals.reduce((s, x) => s + x[1], 0);
  if (total && vals.length >= 4) {
    let acc = 0; const top = [];
    for (const [d, val] of vals) { acc += val; top.push({ item: d, value: round(val), share_pct: round((val / total) * 100, 1) }); if (acc >= 0.8 * total) break; }
    add("Value engineering", `Focus negotiation on ${top.length} items carrying ${((acc / total) * 100).toFixed(0)}% of value`,
      `${top.length} of ${vals.length} items account for ${((acc / total) * 100).toFixed(0)}% of ${rec.name}'s price. Target design-to-cost reviews, alternate makes and volume discounts here first.`,
      null, "medium", false, top);
  }
  out.sort((a, b) => (a.addressable === b.addressable ? (b.savings || 0) - (a.savings || 0) : a.addressable ? -1 : 1));
  out.forEach((o, n) => { o.id = `O${String(n + 1).padStart(2, "0")}`; });
  return out;
}

function insights(s, vendors, items, ccy) {
  const out = [];
  const rec = vendors.find((v) => v.name === s.recommended_vendor);
  if (rec) out.push(`**${rec.name}** leads at ${shortMoney(s.recommended_cost, ccy)} evaluated, scoring ${rec.scores.overall} / 100.`);
  const l1 = vendors.find((v) => v.name === s.l1_vendor);
  if (l1 && l1 !== rec) {
    const why = (l1.scores.disqualification_reasons || []).length ? `not qualified (${l1.scores.disqualification_reasons.join("; ")})` : "lower on the weighted score";
    out.push(`Lowest bid **${l1.name}** (${shortMoney(s.l1_cost, ccy)}) is ${why}.`);
  }
  if (s.discrepancies.high) out.push(`${capitalise(count(s.discrepancies.high, "high-severity issue"))} to close before award.`);
  if (s.addressable_savings) out.push(`${shortMoney(s.addressable_savings, ccy)} (${(s.addressable_savings_pct || 0).toFixed(1)}%) available through negotiation and terms.`);
  const wide = items.filter((i) => i.spread_pct && i.spread_pct > 40);
  if (wide.length) { const top = wide.reduce((a, b) => (b.spread_pct > a.spread_pct ? b : a)); out.push(`Widest rate spread: ${top.description.split(",")[0].toLowerCase()} (${top.spread_pct.toFixed(0)}%).`); }
  if (s.estimate_total && s.recommended_cost) {
    const var_ = (s.recommended_cost / s.estimate_total - 1) * 100;
    out.push(`Recommended bid is ${Math.abs(var_).toFixed(1)}% ${var_ > 0 ? "over" : "under"} budget.`);
  }
  return out;
}
