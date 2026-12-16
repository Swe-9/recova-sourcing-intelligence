// Chart builders for the views: each takes evaluation data and returns markup from charts.js.
import { donut, PALETTE, radar, scatter, stackRows, timeline, waterfall } from "./charts.js";
import { money, shortMoney } from "./utils.js";
import { EVENT_STATUSES } from "./config.js";

export const STATUS_COLOR = { Draft: "#a7b3bc", "Under evaluation": "#1f5f99", Clarifications: "#d18b17", Recommended: "#0f6e84", Awarded: "#157347", Closed: "#6b7f8e" };
export const CRITERIA = { price: "Price", technical: "Technical", delivery: "Delivery", warranty: "Warranty", payment: "Payment" };
const shortName = (name) => String(name).replace(/\b(Pvt|Private|Ltd|Limited|LLP|GmbH|Inc)\b\.?/g, "").trim().split(/\s+/).slice(0, 2).join(" ");
const eventValue = (p) => (p.summary_cache || {}).recommended_cost || (p.summary_cache || {}).budget || 0;
const plural = (n, w) => `${n} ${n === 1 ? w : `${w}s`}`;

/** Portfolio value split by status; segments are keyed by status for filtering. */
export function statusDonut(projects, active) {
  const segments = EVENT_STATUSES.map((st) => {
    const list = projects.filter((p) => (p.status || "Draft") === st);
    const value = list.reduce((s, p) => s + eventValue(p), 0);
    return { key: st, label: st, value, color: STATUS_COLOR[st], display: shortMoney(value), count: list.length,
      tip: `${st}\n${plural(list.length, "event")} · ${shortMoney(value)}` };
  }).filter((x) => x.count);
  const total = segments.reduce((s, x) => s + x.value, 0);
  return donut({ segments, active, label: "Value by status", center: { value: shortMoney(total), label: plural(projects.length, "event") } });
}

/** Open-to-due bars for every event that has a bid due date. */
export function bidCalendar(projects, today = new Date()) {
  const rows = projects.filter((p) => p.bid_due && (p.status || "Draft") !== "Closed")
    .sort((a, b) => String(a.bid_due).localeCompare(String(b.bid_due)))
    .map((p) => ({ key: p.id, label: p.name, sub: `${p.code || ""} · ${p.owner || ""} · ${p.status || "Draft"}`, start: (p.created_at || p.bid_due).slice(0, 10), end: p.bid_due, color: STATUS_COLOR[p.status || "Draft"] }));
  return timeline({ rows, today, label: "Bid calendar" });
}

/** Evaluated cost against technical compliance; bubble size follows scope coverage. */
export function priceTechScatter(a) {
  const ccy = a.base_currency, s = a.summary, hasTech = a.vendors.some((v) => v.technical.score !== null && v.technical.score !== undefined);
  const points = a.vendors.filter((v) => v.commercial.evaluated_cost > 0).map((v) => {
    const y = hasTech ? v.technical.score ?? 0 : v.scores.overall ?? 0, rec = v.id === s.recommended_id;
    const status = rec ? "Recommended" : v.scores.qualified ? "Qualified" : `Not qualified: ${(v.scores.disqualification_reasons || []).join("; ")}`;
    return { key: v.id, x: v.commercial.evaluated_cost, y, r: 7 + (v.commercial.coverage_pct / 100) * 9, short: shortName(v.name), label: v.name, ring: rec,
      color: rec ? "#0f6e84" : v.scores.qualified ? "#16849d" : "#c2453a",
      tip: `${v.name}\nEvaluated ${shortMoney(v.commercial.evaluated_cost, ccy)} · ${v.commercial.rank || ""}\n${hasTech ? "Technical" : "Overall"} ${y.toFixed(1)} · scope ${v.commercial.coverage_pct.toFixed(0)}%\n${status}` };
  });
  return scatter({ points, label: "Evaluated cost against technical compliance", xFmt: (v) => shortMoney(v, ccy), yFmt: (v) => `${Number(v).toFixed(0)}${hasTech ? "%" : ""}`,
    xLabel: "Evaluated cost, ex-GST", yLabel: hasTech ? "Technical compliance %" : "Overall score",
    refY: hasTech ? Number(a.settings.technical_threshold) : null, refLabel: `Pass mark ${Number(a.settings.technical_threshold).toFixed(0)}%` });
}

/** Criterion scores per bidder on a radar. */
export function scoreRadar(a, hidden) {
  const keys = Object.keys(a.scoring.weights || {}).filter((k) => CRITERIA[k]);
  const series = a.vendors.filter((v) => v.scores.overall !== undefined).map((v, i) => ({ name: shortName(v.name), color: PALETTE[i % PALETTE.length], values: keys.map((k) => v.scores[k] ?? 0) }));
  return radar({ axes: keys.map((k) => CRITERIA[k]), series, hidden, label: "Score profile by criterion" });
}

/** Ranking for a set of raw weights, using each bidder's criterion scores. */
export function whatIf(a, raw) {
  const keys = Object.keys(raw).filter((k) => (a.scoring.weights || {})[k] !== undefined);
  const total = keys.reduce((s, k) => s + Math.max(0, Number(raw[k]) || 0), 0) || 1;
  const norm = Object.fromEntries(keys.map((k) => [k, (Math.max(0, Number(raw[k]) || 0) / total) * 100]));
  const rows = a.vendors.filter((v) => v.scores.overall !== undefined).map((v) => ({
    id: v.id, name: v.name, qualified: !!v.scores.qualified, overall: keys.reduce((s, k) => s + (norm[k] / 100) * (v.scores[k] || 0), 0) }))
    .sort((x, y) => y.overall - x.overall);
  const winner = rows.find((r) => r.qualified) || rows[0] || null;
  return { rows, winner, norm };
}

/** Cost build-up of one bidder, from price at BOQ quantities to evaluated cost. */
export function costWaterfall(v, ccy) {
  const c = v.commercial;
  const steps = [{ label: "Price at BOQ quantities", kind: "start", value: c.normalised_base - c.discount, note: c.discount ? `After discount of ${money(c.discount, ccy)}` : "" },
    { label: "Freight and packing", value: c.freight + c.packing, note: c.freight_note },
    { label: "Missing scope", value: c.missing_item_loading, note: c.missing_items ? `${plural(c.missing_items, "line")} loaded at the highest competing rate` : "" },
    { label: "Payment terms", value: c.payment_financing, note: v.terms.payment || "" },
    { label: "Late delivery", value: c.delivery_loading, note: v.terms.delivery || "" },
    { label: "Evaluated cost", kind: "total" }].filter((s) => s.kind || Math.abs(s.value) >= 1);
  return waterfall({ steps, fmt: (x) => shortMoney(x, ccy), label: `Cost build-up for ${v.name}` });
}

/** Recommended bid, less each savings opportunity, to the negotiation target. */
export function savingsWaterfall(a) {
  const ccy = a.base_currency, s = a.summary;
  const opps = a.optimisation.filter((o) => o.addressable && o.savings > 0);
  if (!s.recommended_cost || !opps.length) return "";
  const steps = [{ label: "Recommended bid", kind: "start", value: s.recommended_cost },
    ...opps.map((o) => ({ label: o.category, value: -o.savings, note: o.title })), { label: "Negotiation target", kind: "total", color: "#157347" }];
  return waterfall({ steps, fmt: (x) => shortMoney(x, ccy), label: "From recommended bid to negotiation target" });
}

/** Compliance split for one bidder. */
export function complianceDonut(v) {
  const c = v.technical.counts || {};
  const segments = [["compliant", "Compliant", "#157347"], ["clarify", "To clarify", "#d18b17"], ["deviation", "Deviation", "#c2453a"], ["not_stated", "Not stated", "#a7b3bc"]]
    .map(([k, label, color]) => ({ label, value: c[k] || 0, color, display: String(c[k] || 0) }));
  return donut({ segments, size: 132, thickness: 18, label: `Technical compliance for ${v.name}`,
    center: { value: v.technical.score === null || v.technical.score === undefined ? "—" : `${Number(v.technical.score).toFixed(0)}%`, label: "compliant" } });
}

/** Discrepancy counts by category and by bidder, split by severity. */
export function discrepancyBars(all, by, active) {
  const segs = [{ key: "high", label: "High", color: "#c2453a" }, { key: "medium", label: "Medium", color: "#d18b17" }, { key: "low", label: "Low", color: "#8cc8d5" }];
  const groups = {};
  for (const d of all) {
    const k = d[by];
    groups[k] = groups[k] || { key: k, label: k, values: { high: 0, medium: 0, low: 0 } };
    groups[k].values[d.severity]++;
  }
  const rows = Object.values(groups).sort((x, y) => (y.values.high * 100 + y.values.medium * 10 + y.values.low) - (x.values.high * 100 + x.values.medium * 10 + x.values.low));
  return stackRows({ rows, segs, active, fmt: (v) => String(v) });
}
