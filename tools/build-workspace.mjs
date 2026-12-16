// Build workspace/index.json: every workspace document is read and
// extracted with the same browser modules, so the workspace opens instantly with real, consistent data.
//
//   npm i --no-save xlsx@https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz jszip@3.10.1 pdfjs-dist@4.10.38
//   node tools/build-workspace.mjs [--check]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const R = await import(path.join(ROOT, "assets/js/readers.js"));
const E = await import(path.join(ROOT, "assets/js/extract.js"));
const G = await import(path.join(ROOT, "assets/js/engine.js"));
const NM = process.env.NODE_MODULES || path.join(ROOT, "node_modules");
const lib = (file) => import(pathToFileURL(path.join(NM, file)).href);
R.setLibs({ pdfjs: await lib("pdfjs-dist/legacy/build/pdf.mjs"), XLSX: await lib("xlsx/xlsx.mjs"), JSZip: (await lib("jszip/lib/index.js")).default });

// Calendar date the event dates below are written against; the app moves them forward to the day it is opened.
const AS_OF = "2026-12-16";
const BUYER = "Recova Materials Pvt Ltd";
const EVENTS = [
  { id: "evt-2026-014", code: "RFQ-2026-014", name: "HMP-2 Leaching & Purification Package", site: "Hydrometallurgy Plant 2, Hosur", category: "Hydrometallurgy",
    owner: "Arjun Menon", status: "Under evaluation", bid_due: "2026-12-05", created_at: "2026-11-12T10:20:00", updated_at: "2026-12-16T09:40:00",
    description: "Leach reactors, filtration, heat exchange, PVDF-lined piping, fume scrubbing and controls for the black-mass leaching line (NMC / LFP feed, 12,000 tpa)." },
  { id: "evt-2026-017", code: "RFQ-2026-017", name: "Battery Discharge & Dismantling Stations", site: "Pre-treatment Plant 1, Chakan", category: "Pre-treatment & shredding",
    owner: "Neha Kulkarni", status: "Under evaluation", bid_due: "2026-12-12", created_at: "2026-11-20T11:05:00", updated_at: "2026-12-15T17:25:00",
    description: "Regenerative discharge stations, dismantling workstations, manipulators, quarantine containers and cell sorting for the EV pack intake area." },
  { id: "evt-2026-011", code: "RFQ-2026-011", name: "Pre-treatment Line 2 - Shredding & Black-Mass Separation", site: "Pre-treatment Plant 1, Chakan", category: "Pre-treatment & shredding",
    owner: "Neha Kulkarni", status: "Recommended", bid_due: "2026-10-28", created_at: "2026-10-02T09:30:00", updated_at: "2026-12-09T15:10:00",
    description: "Inert-atmosphere shredding, granulation, classification and dust collection for a second 2 t/h black-mass line." },
  { id: "evt-2026-009", code: "RFQ-2026-009", name: "MVR Crystalliser - Nickel & Cobalt Sulphate", site: "Hydrometallurgy Plant 2, Hosur", category: "Hydrometallurgy",
    owner: "Arjun Menon", status: "Clarifications", bid_due: "2026-10-16", created_at: "2026-09-18T14:00:00", updated_at: "2026-12-11T12:45:00",
    description: "MVR evaporation-crystallisation, centrifuges and drying for battery-grade nickel and cobalt sulphate." },
  { id: "evt-2026-006", code: "RFQ-2026-006", name: "Effluent Treatment & ZLD Plant, 150 KLD", site: "Hydrometallurgy Plant 2, Hosur", category: "Utilities & effluent treatment",
    owner: "Rohit Iyer", status: "Awarded", bid_due: "2026-08-20", created_at: "2026-07-21T10:00:00", updated_at: "2026-09-30T16:30:00",
    description: "Neutralisation, precipitation, UF/RO and thin-film drying for zero liquid discharge. PO 4500018273 issued to Ionix Water Solutions on 30 Sep 2026." },
  { id: "evt-2026-019", code: "RFQ-2026-019", name: "ICP-OES Analyser for Metals Assay", site: "Central Quality Laboratory, Hosur", category: "Laboratory & analytics",
    owner: "Kavya Reddy", status: "Draft", bid_due: "2027-01-08", created_at: "2026-12-10T10:15:00", updated_at: "2026-12-14T11:00:00",
    description: "Dual-view ICP-OES with autosampler and microwave digestion for black-mass, liquor and product assay." },
];

const out = { format: "recova-workspace", version: 2, as_of: AS_OF, built_at: new Date().toISOString().slice(0, 19), events: [] };
for (const ev of EVENTS) {
  const dir = path.join(ROOT, "workspace", ev.code);
  const files = fs.readdirSync(dir).filter((f) => /\.(pdf|xlsx|docx)$/.test(f)).sort((a, b) => (/^BOQ/.test(a) ? -1 : /Specification/.test(a) && !/^BOQ/.test(b) ? -1 : 0) || a.localeCompare(b));
  const documents = [];
  for (const [n, f] of files.entries()) {
    const buf = fs.readFileSync(path.join(dir, f));
    const raw = await R.readDocument(f, buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    const ex = E.extractStructured(f, raw, { excludeNames: [BUYER] });
    const uploaded = new Date(new Date(ev.created_at).getTime() + (n + 1) * 86400000 * (ex.doc_type === "quotation" ? 6 : 0.1));
    documents.push({ id: `${ev.id}-d${n + 1}`, filename: f, size: buf.length, doc_type: ex.doc_type, vendor: ex.vendor || "", status: "processed",
      text: raw.text, extracted: ex, source_url: `/workspace/${ev.code}/${encodeURIComponent(f)}`, uploaded_at: uploaded.toISOString().slice(0, 19) });
  }
  const project = { ...ev, client: BUYER, settings: {} };
  const a = G.analyse(project, documents.map((d) => ({ ...d, project_id: ev.id })), new Date("2026-12-16T00:00:00Z"));
  const s = a.summary;
  console.log(`${ev.code} ${ev.status.padEnd(17)} docs=${documents.length} bids=${s.quotations} rec=${s.recommended_vendor || "-"} cost=${s.recommended_cost ?? "-"} ` +
    `L1=${s.l1_vendor || "-"} disc=${s.discrepancies.high}/${s.discrepancies.medium}/${s.discrepancies.low} savings=${s.addressable_savings}`);
  for (const d of documents) {
    const st = d.extracted.stats;
    console.log(`   ${d.doc_type.padEnd(13)} ${d.filename.padEnd(46)} items=${st.line_items} params=${st.spec_params} vendor=${d.vendor} ccy=${d.extracted.currency} warn=${d.extracted.warnings.length}`);
  }
  if (process.argv.includes("--check")) for (const v of a.vendors) console.log(`      ${v.name}: eval=${v.commercial.evaluated_cost} tech=${v.technical.score} crit=${v.technical.critical_deviations} overall=${v.scores.overall} q=${v.scores.qualified} ${(v.scores.disqualification_reasons || []).join("; ")}`);
  out.events.push({ project, documents });
}
fs.writeFileSync(path.join(ROOT, "workspace", "index.json"), JSON.stringify(out));
console.log("workspace/index.json", (fs.statSync(path.join(ROOT, "workspace", "index.json")).size / 1024).toFixed(0), "KB");
