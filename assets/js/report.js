// Structured report: build from the analysis, export to PDF (jsPDF + AutoTable), Excel (SheetJS) and JSON.
import { executiveSummary } from "./assistant.js";
import { getXLSX } from "./readers.js";
import { money } from "./utils.js";
import { BRAND } from "./config.js";

const JSPDF = "https://cdn.jsdelivr.net/npm/jspdf@2.5.2/dist/jspdf.umd.min.js";
const AUTOTABLE = "https://cdn.jsdelivr.net/npm/jspdf-autotable@3.8.4/dist/jspdf.plugin.autotable.min.js";
const STATUS = { compliant: "Compliant", deviation: "Deviation", clarify: "Clarify", not_stated: "Not stated" };

export async function buildReport(a, documents, service, useAssistant = false) {
  const ccy = a.base_currency, V = a.vendors, s = a.summary;
  const { paras, source, notice } = await executiveSummary(a, service, useAssistant);
  const vk = (v) => String(v.id);
  const highBy = {};
  a.discrepancies.filter((d) => d.severity === "high").forEach((d) => (highBy[d.vendor] = (highBy[d.vendor] || 0) + 1));
  const next = [];
  if (Object.keys(highBy).length) next.push(`Issue technical / commercial clarification letters: ${Object.entries(highBy).map(([k, n]) => `${k} (${n} high-severity points)`).join(", ")}.`);
  if (s.recommended_vendor) {
    const ri = a.discrepancies.filter((d) => d.vendor === s.recommended_vendor && d.severity !== "low");
    if (ri.length) next.push(`Close ${ri.length} high/medium points with ${s.recommended_vendor} in writing (deviations, arithmetic corrections, missing data).`);
    if (a.optimisation.some((o) => o.addressable)) next.push(`Conduct negotiation with ${s.recommended_vendor} using item-wise targets (addressable savings ${money(s.addressable_savings, ccy)}).`);
  }
  if (a.discrepancies.some((d) => d.category === "Offer validity")) next.push("Request offer-validity extensions from bidders whose offers expire within two weeks or have expired.");
  next.push("Obtain revised final price bids after clarifications and update this evaluation before issuing the PO.");
  const st = a.settings;
  const p = a.project;
  const today = new Date();
  const docNo = `${BRAND.reportPrefix}-${(p.code || String(p.id || "").slice(-6)).toUpperCase()}`;
  return {
    title: "Techno-Commercial Evaluation Report",
    doc_no: docNo,
    doc_control: [["Document no.", docNo], ["Revision", "R0"], ["Date", today.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })],
      ["Event", p.code || "-"], ["Prepared by", p.owner || BRAND.department], ["Classification", "Confidential"]],
    generated_at: today.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }), project: p, currency: ccy,
    summary_source: source, summary_notice: notice || null, executive_summary: paras, kpis: s, insights: a.insights, vendors: V.map((v) => v.name),
    vendor_summary: [...V].sort((x, y) => (x.scores.position || 99) - (y.scores.position || 99)).map((v) => ({
      vendor: v.name, document: v.document, rank: v.commercial.rank || "-", quoted_total: v.commercial.quoted_line_total, normalised_base: v.commercial.normalised_base,
      evaluated_cost: v.commercial.evaluated_cost, evaluated_with_tax: v.commercial.evaluated_with_tax, coverage_pct: v.commercial.coverage_pct,
      technical_score: v.technical.score ?? null, critical_deviations: v.technical.critical_deviations || 0, overall_score: v.scores.overall ?? null,
      position: v.scores.position ?? null, qualified: !!v.scores.qualified, reasons: v.scores.disqualification_reasons || [] })),
    scoring: { weights: a.scoring.weights || {}, basis: a.scoring.basis,
      rows: V.map((v) => ({ vendor: v.name, ...Object.fromEntries(["price", "technical", "delivery", "warranty", "payment", "overall"].map((k) => [k, v.scores[k] ?? null])) })) },
    commercial_terms: V.map((v) => ({ vendor: v.name, ...Object.fromEntries(["reference", "quote_date", "price_basis", "payment", "delivery", "warranty", "validity", "freight", "taxes"].map((k) => [k, v.terms[k] || ""])) })),
    cost_build_up: V.map((v) => ({ vendor: v.name, ...Object.fromEntries(["normalised_base", "discount", "freight", "packing", "missing_item_loading", "payment_financing", "delivery_loading", "evaluated_cost", "tax_amount", "evaluated_with_tax"].map((k) => [k, v.commercial[k]])) })),
    price_comparison: { vendors: V.map((v) => v.name), rows: a.items.map((it) => ({ item_no: it.item_no || it.ref_id, description: it.description, qty: it.qty, unit: it.unit, est_rate: it.est_rate,
      spread_pct: it.spread_pct, rates: V.map((v) => { const o = it.offers[vk(v)]; return { rate: o ? o.rate : null, amount: o ? o.norm_amount : null, lowest: !!o && String(it.lowest_vendor) === vk(v) }; }) })) },
    technical_compliance: { vendors: V.map((v) => v.name), rows: a.technical.matrix.map((row) => { const p = a.technical.parameters.find((x) => x.id === row.param_id);
      return { parameter: p.parameter, group: p.group, required: p.required, critical: p.critical, cells: V.map((v) => { const c = row.cells[vk(v)] || {}; return { offered: c.offered || "", status: c.status || "", note: c.note || "" }; }) }; }) },
    discrepancies: a.discrepancies, optimisation: a.optimisation, next_steps: next,
    methodology: [
      "Quotations are normalised to BOQ quantities using each bidder's unit rates; quantity differences are reported separately.",
      "Items not quoted are loaded at the highest competing rate (or the BOQ estimate) for evaluation.",
      `Freight quoted 'extra at actuals' without a value is loaded at ${st.freight_loading_pct}% of the net price.`,
      `Payment terms are converted to a financing cost at ${st.cost_of_capital_pct}% p.a. (advance paid over the delivery period, less the benefit of credit days).`,
      "Evaluation is on an ex-GST basis (input tax credit assumed); GST is shown for information.",
      `Technical compliance weights critical parameters double; 'clarify' earns half credit. Bidders below the technical threshold (${st.technical_threshold}%), with critical deviations or scope coverage below ${st.min_coverage_pct}% are not qualified for award.`,
      `Weighted score: ${Object.entries(a.scoring.weights || {}).map(([k, w]) => `${k} ${w}%`).join(", ")}.`,
      ...a.notes,
    ],
    documents: documents.map((d) => ({ filename: d.filename, type: d.doc_type, vendor: d.vendor || "", line_items: (d.extracted?.line_items || []).length,
      spec_params: (d.extracted?.spec_params || []).length, method: d.extracted?.extraction_method || "" })),
  };
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
export const safeName = (s) => String(s || "report").replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 80);

export function exportJson(report) {
  downloadBlob(new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }), `${safeName(report.doc_no)}-evaluation.json`);
}

// ---------------------------------------------------------------------------------------------
// PDF
// ---------------------------------------------------------------------------------------------
function loadScript(src) {
  return new Promise((resolve, reject) => {
    if ([...document.scripts].some((s) => s.src === src && s.dataset.loaded)) return resolve();
    const el = document.createElement("script");
    el.src = src;
    el.onload = () => { el.dataset.loaded = "1"; resolve(); };
    el.onerror = () => reject(new Error(`Could not load ${src}`));
    document.head.appendChild(el);
  });
}
async function getJsPDF() {
  if (!window.jspdf) await loadScript(JSPDF);
  if (!window.jspdf.jsPDF.API.autoTable) await loadScript(AUTOTABLE);
  return window.jspdf.jsPDF;
}
const pdfText = (t) => String(t ?? "").replace(/₹/g, "Rs.").replace(/≥/g, ">=").replace(/≤/g, "<=").replace(/±/g, "+/-").replace(/×/g, "x")
  .replace(/≠/g, "!=").replace(/[—–]/g, "-").replace(/→/g, "->").replace(/[•◆]/g, "-").replace(/²/g, "2").replace(/³/g, "3").replace(/[^\x00-\xFF]/g, "?");

export async function exportPdf(report) {
  const JsPDF = await getJsPDF();
  const doc = new JsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const W = 297, M = 12, ccy = report.currency, k = report.kpis;
  const m = (v) => (v === null || v === undefined ? "-" : money(v, ccy, true));
  const INK = [21, 33, 43];
  const HEAD = [10, 69, 84];
  const BRANDC = [15, 110, 132];
  const TOP = 20;
  let y = TOP;
  const heading = (t) => {
    if (y > 180) { doc.addPage(); y = TOP; }
    doc.setFont("helvetica", "bold"); doc.setFontSize(12); doc.setTextColor(...INK); doc.text(pdfText(t), M, y); y += 5;
    doc.setTextColor(0);
  };
  const para = (t, size = 9) => {
    doc.setFont("helvetica", "normal"); doc.setFontSize(size);
    const lines = doc.splitTextToSize(pdfText(t), W - 2 * M);
    if (y + lines.length * 4.2 > 196) { doc.addPage(); y = TOP; }
    doc.text(lines, M, y); y += lines.length * 4.2 + 1.5;
  };
  const table = (head, body, opts = {}) => {
    doc.autoTable({ startY: y, head: [head.map(pdfText)], body: body.map((r) => r.map((c) => (typeof c === "object" && c !== null ? { ...c, content: pdfText(c.content) } : pdfText(c)))),
      margin: { left: M, right: M, top: TOP, bottom: 14 }, styles: { fontSize: 7.4, cellPadding: 1.4, overflow: "linebreak", valign: "top", lineColor: [214, 222, 228], lineWidth: 0.2, textColor: [21, 33, 43] },
      headStyles: { fillColor: HEAD, textColor: 255, fontStyle: "bold" }, alternateRowStyles: { fillColor: [246, 248, 250] }, theme: "grid", rowPageBreak: "avoid", ...opts });
    y = doc.lastAutoTable.finalY + 6;
  };
  // Title block
  doc.setFont("helvetica", "bold"); doc.setFontSize(17); doc.setTextColor(...INK);
  doc.text(pdfText(report.title), M, y + 2); y += 8;
  doc.setFont("helvetica", "normal"); doc.setFontSize(10.5); doc.setTextColor(59, 74, 86);
  doc.text(pdfText(`${report.project.name}${report.project.site ? ` - ${report.project.site}` : ""}`), M, y); y += 4;
  table(report.doc_control.map(([key]) => key), [report.doc_control.map(([, v]) => v)],
    { styles: { fontSize: 8.5, cellPadding: 1.8 }, headStyles: { fillColor: [239, 248, 250], textColor: [95, 112, 124], fontStyle: "normal", fontSize: 7.5 } });
  table(["Recommended bidder", "Evaluated cost (recommended)", "Lowest evaluated (L1)", "Discrepancies (H/M/L)", "Savings identified"],
    [[k.recommended_vendor || "-", m(k.recommended_cost), k.l1_vendor || "-", `${k.discrepancies.high} / ${k.discrepancies.medium} / ${k.discrepancies.low}`, m(k.addressable_savings)]],
    { styles: { fontSize: 10, fontStyle: "bold", cellPadding: 2.5 }, headStyles: { fillColor: [239, 248, 250], textColor: [95, 112, 124], fontStyle: "normal", fontSize: 7.5 } });
  heading("1. Executive summary");
  report.executive_summary.forEach((p) => para(p));
  y += 2;
  heading("2. Bid evaluation and ranking");
  table(["Pos.", "Bidder", "Rank", "Quoted total", "At BOQ qty", "Evaluated cost", "Scope", "Technical", "Overall", "Qualified / remarks"],
    report.vendor_summary.map((v) => [v.position ?? "-", v.vendor, v.rank, m(v.quoted_total), m(v.normalised_base), m(v.evaluated_cost), `${Math.round(v.coverage_pct)}%`,
      v.technical_score !== null ? `${v.technical_score.toFixed(1)}%` : "-", v.overall_score ?? "-", v.qualified ? "Yes" : `No - ${v.reasons.join("; ")}`]),
    { columnStyles: { 3: { halign: "right" }, 4: { halign: "right" }, 5: { halign: "right", fontStyle: "bold" }, 9: { cellWidth: 70 } },
      didParseCell: (d) => { if (d.section === "body" && report.vendor_summary[d.row.index]?.vendor === k.recommended_vendor) d.cell.styles.fillColor = [217, 238, 243]; } });
  if (report.scoring.basis) para(report.scoring.basis);
  heading("3. Weighted scoring (0-100)");
  const wk = Object.keys(report.scoring.weights);
  table(["Bidder", ...wk.map((x) => `${x[0].toUpperCase() + x.slice(1)} (${Math.round(report.scoring.weights[x])}%)`), "Overall"],
    report.scoring.rows.map((r) => [r.vendor, ...wk.map((x) => r[x] ?? "-"), r.overall ?? "-"]));
  heading("4. Evaluated cost build-up");
  table(["Bidder", "At BOQ qty", "Discount", "Freight", "Packing", "Missing scope", "Payment terms", "Delivery", "Evaluated cost", "GST", "Incl. GST"],
    report.cost_build_up.map((b) => [b.vendor, m(b.normalised_base), m(-(b.discount || 0)), m(b.freight), m(b.packing), m(b.missing_item_loading), m(b.payment_financing),
      m(b.delivery_loading), m(b.evaluated_cost), m(b.tax_amount), m(b.evaluated_with_tax)]),
    { columnStyles: Object.fromEntries([...Array(10).keys()].map((i) => [i + 1, { halign: "right" }])) });
  heading("5. Commercial terms");
  table(["Bidder", "Ref / date", "Price basis", "Payment", "Delivery", "Warranty", "Validity", "Freight", "Taxes"],
    report.commercial_terms.map((t) => [t.vendor, `${t.reference}\n${t.quote_date}`, t.price_basis, t.payment, t.delivery, t.warranty, t.validity, t.freight, t.taxes]));
  const pc = report.price_comparison;
  if (pc.rows.length) {
    doc.addPage(); y = TOP;
    heading("6. Line-item comparison (unit rates)");
    table(["Item", "Description", "Qty", "Unit", "Budget", ...pc.vendors, "Spread"],
      pc.rows.map((r) => [r.item_no, r.description, r.qty ?? "", r.unit || "", m(r.est_rate), ...r.rates.map((c) => (c.rate === null ? "Not quoted" : m(c.rate))), r.spread_pct !== null ? `${Math.round(r.spread_pct)}%` : "-"]),
      { columnStyles: { 1: { cellWidth: 70 } },
        didParseCell: (d) => {
          if (d.section !== "body" || d.column.index < 5 || d.column.index >= 5 + pc.vendors.length) return;
          d.cell.styles.halign = "right";
          const c = pc.rows[d.row.index].rates[d.column.index - 5];
          if (c.rate === null) d.cell.styles.fillColor = [252, 235, 233]; else if (c.lowest) { d.cell.styles.fillColor = [229, 243, 235]; d.cell.styles.fontStyle = "bold"; }
        } });
    para("Shaded green: lowest rate for the item. Shaded red: not quoted (loaded at the highest competing rate).", 7.5);
  }
  const tc = report.technical_compliance;
  if (tc.rows.length) {
    heading("7. Technical compliance");
    const fill = { compliant: [229, 243, 235], deviation: [252, 235, 233], clarify: [252, 241, 223], not_stated: [238, 241, 244] };
    table(["Group", "Parameter", "Requirement", "Crit.", ...tc.vendors], tc.rows.map((r) => [r.group.replace(/^[A-Z]\.\s*/, ""), r.parameter, r.required, r.critical ? "Yes" : "",
      ...r.cells.map((c) => `${c.offered || "-"}\n${STATUS[c.status] || "-"}`)]),
    { didParseCell: (d) => { if (d.section === "body" && d.column.index >= 4) { const c = tc.rows[d.row.index].cells[d.column.index - 4]; if (fill[c.status]) d.cell.styles.fillColor = fill[c.status]; } } });
  }
  doc.addPage(); y = TOP;
  heading(`8. Discrepancies (${report.discrepancies.length})`);
  const sevFill = { high: [252, 235, 233], medium: [252, 241, 223], low: [231, 240, 247] };
  table(["Ref.", "Severity", "Category", "Bidder", "Item", "Finding", "Impact"], report.discrepancies.map((d) => [d.id, d.severity[0].toUpperCase() + d.severity.slice(1), d.category, d.vendor, d.item || "",
    d.message + (d.detail ? ` (${d.detail})` : ""), d.impact ? m(d.impact) : ""]),
  { columnStyles: { 5: { cellWidth: 100 }, 6: { halign: "right" } }, didParseCell: (d) => { if (d.section === "body" && d.column.index === 1) d.cell.styles.fillColor = sevFill[report.discrepancies[d.row.index].severity]; } });
  heading("9. Savings opportunities");
  table(["Ref.", "Category", "Opportunity", "Est. value", "Confidence", "Actions"], report.optimisation.map((o) => [o.id, o.category, `${o.title}\n${o.description}`,
    o.savings ? m(o.savings) : "To be quantified", o.confidence, (o.actions || []).map((x) => `- ${x}`).join("\n")]), { columnStyles: { 2: { cellWidth: 110 }, 3: { halign: "right" } } });
  heading("10. Recommended next steps");
  report.next_steps.forEach((x, i) => para(`${i + 1}. ${x}`));
  heading("11. Basis of evaluation");
  report.methodology.forEach((x) => para(`- ${x}`, 8.5));
  heading("12. Documents evaluated");
  table(["Document", "Type", "Bidder", "Line items", "Parameters"], report.documents.map((d) => [d.filename, d.type, d.vendor, d.line_items, d.spec_params]));
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    doc.setFont("helvetica", "bold"); doc.setFontSize(9); doc.setTextColor(...INK);
    doc.text(pdfText(BRAND.wordmark), M, 10);
    doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(95, 112, 124);
    doc.text(pdfText(`${BRAND.product}  |  ${report.title}`), M + doc.getTextWidth(BRAND.wordmark) * 1.25 + 4, 10);
    doc.text(pdfText(report.doc_no), W - M, 10, { align: "right" });
    doc.setDrawColor(...BRANDC); doc.setLineWidth(0.6); doc.line(M, 12.5, W - M, 12.5);
    doc.setDrawColor(214, 222, 228); doc.setLineWidth(0.2); doc.line(M, 200, W - M, 200);
    doc.setFont("helvetica", "normal"); doc.setFontSize(7); doc.setTextColor(100);
    doc.text(pdfText(`Confidential - ${BRAND.legalName} - for internal use only`), M, 204);
    doc.text(`Page ${i} of ${n}`, W - M, 204, { align: "right" });
  }
  return doc;
}

// ---------------------------------------------------------------------------------------------
// Excel
// ---------------------------------------------------------------------------------------------
export async function buildXlsx(report) {
  const XLSX = await getXLSX();
  const wb = XLSX.utils.book_new();
  const add = (name, rows, widths) => {
    const ws = XLSX.utils.aoa_to_sheet(rows);
    if (widths) ws["!cols"] = widths.map((w) => ({ wch: w }));
    XLSX.utils.book_append_sheet(wb, ws, name);
  };
  const k = report.kpis;
  add("Summary", [[`${BRAND.legalName} - ${report.title}`], [report.project.name], [], ...report.doc_control, ["Currency", report.currency], [],
    ["Recommended bidder", k.recommended_vendor], ["Evaluated cost (recommended)", k.recommended_cost], ["Lowest evaluated (L1)", k.l1_vendor], ["L1 evaluated cost", k.l1_cost],
    ["Budget (BOQ estimate)", k.estimate_total], ["Savings identified", k.addressable_savings], ["Discrepancies high / medium / low", `${k.discrepancies.high} / ${k.discrepancies.medium} / ${k.discrepancies.low}`],
    ["Documents analysed", k.documents], ["BOQ items", k.reference_items], ["Specification parameters", k.spec_parameters], [],
    ["Executive summary"], ...report.executive_summary.map((p) => [p]), [], ["Next steps"], ...report.next_steps.map((x) => [x]), [], [`Confidential - ${BRAND.legalName} - for internal use only`]], [40, 120]);
  add("Bid Evaluation", [["Position", "Bidder", "Rank", "Quoted total", "At BOQ qty", "Evaluated cost", "Incl. GST", "Coverage %", "Technical %", "Critical deviations", "Overall", "Qualified", "Remarks"],
    ...report.vendor_summary.map((v) => [v.position, v.vendor, v.rank, v.quoted_total, v.normalised_base, v.evaluated_cost, v.evaluated_with_tax, v.coverage_pct, v.technical_score,
      v.critical_deviations, v.overall_score, v.qualified ? "Yes" : "No", v.reasons.join("; ")])], [9, 34, 8, 15, 15, 15, 15, 11, 11, 11, 9, 10, 50]);
  const wk = Object.keys(report.scoring.weights);
  add("Scoring", [["Bidder", ...wk.map((x) => `${x} (${report.scoring.weights[x]}%)`), "Overall"], ...report.scoring.rows.map((r) => [r.vendor, ...wk.map((x) => r[x]), r.overall])], [34, 14, 14, 14, 14, 14, 12]);
  add("Cost Build-up", [["Bidder", "At BOQ qty", "Discount", "Freight", "Packing", "Missing scope", "Payment terms", "Delivery loading", "Evaluated cost", "GST", "Incl. GST"],
    ...report.cost_build_up.map((b) => [b.vendor, b.normalised_base, b.discount, b.freight, b.packing, b.missing_item_loading, b.payment_financing, b.delivery_loading, b.evaluated_cost, b.tax_amount, b.evaluated_with_tax])],
  [34, 15, 12, 12, 12, 16, 16, 14, 15, 13, 15]);
  const pc = report.price_comparison;
  add("Line Items", [["Item", "Description", "Qty", "Unit", "Budget rate", ...pc.vendors.map((v) => `${v} rate`), ...pc.vendors.map((v) => `${v} amount`), "Spread %"],
    ...pc.rows.map((r) => [r.item_no, r.description, r.qty, r.unit, r.est_rate, ...r.rates.map((c) => (c.rate === null ? "Not quoted" : c.rate)), ...r.rates.map((c) => c.amount), r.spread_pct])],
  [8, 55, 8, 8, 14, ...pc.vendors.flatMap(() => [16, 16]), 10]);
  const tc = report.technical_compliance;
  add("Technical Compliance", [["Group", "Parameter", "Required", "Critical", ...tc.vendors.map((v) => `${v} offered`), ...tc.vendors.map((v) => `${v} status`)],
    ...tc.rows.map((r) => [r.group, r.parameter, r.required, r.critical ? "Yes" : "", ...r.cells.map((c) => c.offered), ...r.cells.map((c) => STATUS[c.status] || "")])],
  [18, 30, 18, 9, ...tc.vendors.flatMap(() => [22]), ...tc.vendors.map(() => 13)]);
  add("Discrepancies", [["Ref.", "Severity", "Category", "Bidder", "Item", "Finding", "Detail", "Impact"],
    ...report.discrepancies.map((d) => [d.id, d.severity, d.category, d.vendor, d.item || "", d.message, d.detail || "", d.impact])], [7, 9, 22, 30, 36, 80, 30, 13]);
  add("Savings", [["Ref.", "Category", "Opportunity", "Description", "Est. value", "Confidence", "Addressable", "Actions"],
    ...report.optimisation.map((o) => [o.id, o.category, o.title, o.description, o.savings, o.confidence, o.addressable ? "Yes" : "No", (o.actions || []).join("\n")])], [6, 18, 45, 90, 14, 11, 11, 50]);
  add("Commercial Terms", [["Bidder", "Reference", "Date", "Price basis", "Payment", "Delivery", "Warranty", "Validity", "Freight", "Taxes"],
    ...report.commercial_terms.map((t) => [t.vendor, t.reference, t.quote_date, t.price_basis, t.payment, t.delivery, t.warranty, t.validity, t.freight, t.taxes])], [30, 18, 12, 20, 45, 30, 32, 24, 30, 22]);
  add("Documents", [["Document", "Type", "Bidder", "Line items", "Parameters", "Extraction"], ...report.documents.map((d) => [d.filename, d.type, d.vendor, d.line_items, d.spec_params, d.method])], [45, 15, 34, 11, 15, 12]);
  add("Basis of Evaluation", [["Basis of evaluation and assumptions"], ...report.methodology.map((x) => [x])], [150]);
  return XLSX.write(wb, { type: "array", bookType: "xlsx" });
}

export async function exportXlsx(report) {
  const data = await buildXlsx(report);
  downloadBlob(new Blob([data], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `${safeName(report.doc_no)}-evaluation.xlsx`);
}

export async function exportPdfFile(report) {
  const doc = await exportPdf(report);
  doc.save(`${safeName(report.doc_no)}-evaluation.pdf`);
}
