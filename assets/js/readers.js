// Read PDF, Excel, Word, CSV and text files (in the browser) into plain text + grid tables.
// Libraries are loaded lazily from a CDN, so the site itself stays tiny.
import { clean, isNumericCell, median } from "./utils.js";
import { lineHeaderMap, specHeaderMap } from "./extract.js";

export const SUPPORTED = [".pdf", ".xlsx", ".xlsm", ".xls", ".csv", ".tsv", ".docx", ".txt", ".md"];

const CDN = {
  pdfjs: "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs",
  pdfWorker: "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs",
  xlsx: "https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs",
  jszip: "https://cdn.jsdelivr.net/npm/jszip@3.10.1/+esm",
};
const LIBS = {};
export function setLibs(libs) { Object.assign(LIBS, libs); }

export async function getXLSX() {
  if (!LIBS.XLSX) LIBS.XLSX = await import(CDN.xlsx);
  return LIBS.XLSX;
}
async function getPdfjs() {
  if (!LIBS.pdfjs) {
    LIBS.pdfjs = await import(CDN.pdfjs);
    LIBS.pdfjs.GlobalWorkerOptions.workerSrc = CDN.pdfWorker;
  }
  return LIBS.pdfjs;
}
async function getJSZip() {
  if (!LIBS.JSZip) LIBS.JSZip = (await import(CDN.jszip)).default;
  return LIBS.JSZip;
}

const rowsToText = (rows) => rows.filter((r) => r.some(Boolean)).map((r) => r.filter(Boolean).join(" | ")).join("\n");

function dropEmpty(rows) {
  rows = rows.filter((r) => r.some((c) => c));
  if (!rows.length) return rows;
  const width = Math.max(...rows.map((r) => r.length));
  rows = rows.map((r) => [...r, ...Array(width - r.length).fill("")]);
  const keep = [...Array(width).keys()].filter((i) => rows.some((r) => r[i]));
  return rows.map((r) => keep.map((i) => r[i]));
}

export function extOf(name) {
  const m = /\.[^.]+$/.exec(name || "");
  return m ? m[0].toLowerCase() : "";
}

export async function readDocument(name, buffer) {
  const ext = extOf(name);
  if (ext === ".pdf") return readPdf(buffer);
  if ([".xlsx", ".xlsm", ".xls"].includes(ext)) return readExcel(buffer);
  if (ext === ".docx") return readDocx(buffer);
  if (ext === ".csv" || ext === ".tsv") return readCsv(buffer, ext);
  if (ext === ".txt" || ext === ".md") return readText(buffer);
  throw new Error(`Unsupported file type '${ext}'. Supported: ${SUPPORTED.join(", ")}`);
}

// ---------------------------------------------------------------------------------------------
// Excel / CSV / text
// ---------------------------------------------------------------------------------------------
async function readExcel(buffer) {
  const XLSX = await getXLSX();
  const wb = XLSX.read(new Uint8Array(buffer), { type: "array" });
  const tables = [], texts = [];
  for (const sheetName of wb.SheetNames) {
    const rows = dropEmpty(XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, raw: true, defval: "", blankrows: false })
      .map((r) => r.map(clean)));
    if (rows.length) {
      tables.push(rows);
      texts.push(`[Sheet: ${sheetName}]\n${rowsToText(rows)}`);
    }
  }
  return { text: texts.join("\n"), tables, pages: tables.length || 1, kind: "xlsx", warnings: [] };
}

function decode(buffer) {
  return new TextDecoder("utf-8").decode(buffer).replace(/^\ufeff/, "");
}

function parseCsv(text, delim) {
  const rows = [];
  let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === delim) { row.push(cell); cell = ""; } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

function readCsv(buffer, ext) {
  const text = decode(buffer);
  const first = text.split(/\r?\n/).slice(0, 5).join("\n");
  let delim = ext === ".tsv" ? "\t" : ",";
  if (ext !== ".tsv") {
    const counts = [",", ";", "\t", "|"].map((d) => [d, first.split(d).length]);
    delim = counts.sort((a, b) => b[1] - a[1])[0][0];
  }
  const rows = dropEmpty(parseCsv(text, delim).map((r) => r.map(clean)));
  return { text: rowsToText(rows), tables: rows.length ? [rows] : [], pages: 1, kind: "csv", warnings: [] };
}

function readText(buffer) {
  const text = decode(buffer);
  const tables = [];
  let block = [];
  for (const line of [...text.split(/\r?\n/), ""]) {
    if ((line.match(/\|/g) || []).length >= 2) {
      const cells = line.trim().replace(/^\||\|$/g, "").split("|").map(clean);
      if (!cells.every((c) => /^[-: ]*$/.test(c))) block.push(cells);
    } else {
      if (block.length >= 2) tables.push(dropEmpty(block));
      block = [];
    }
  }
  return { text, tables, pages: 1, kind: "txt", warnings: [] };
}

// ---------------------------------------------------------------------------------------------
// Word (.docx) - parsed directly from the OOXML in body order
// ---------------------------------------------------------------------------------------------
const xmlDecode = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

function paraText(xml) {
  let out = "";
  const re = /<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\/>|<w:br\/>/g;
  let m;
  while ((m = re.exec(xml))) out += m[1] !== undefined ? xmlDecode(m[1]) : m[0] === "<w:tab/>" ? "\t" : "\n";
  return clean(out);
}

function matchingClose(xml, start, tag) {
  const open = new RegExp(`<${tag}[ >]|</${tag}>`, "g");
  open.lastIndex = start;
  let depth = 0, m;
  while ((m = open.exec(xml))) {
    if (m[0].startsWith("</")) { depth--; if (depth === 0) return m.index + m[0].length; } else depth++;
  }
  return xml.length;
}

function parseTable(xml) {
  const rows = [];
  for (const tr of xml.match(/<w:tr[ >][\s\S]*?<\/w:tr>/g) || []) {
    const cells = (tr.match(/<w:tc[ >][\s\S]*?<\/w:tc>/g) || []).map((tc) =>
      (tc.match(/<w:p[ >][\s\S]*?<\/w:p>/g) || []).map(paraText).filter(Boolean).join(" "));
    rows.push(cells.map(clean));
  }
  return dropEmpty(rows);
}

async function readDocx(buffer) {
  const JSZip = await getJSZip();
  const zip = await JSZip.loadAsync(buffer);
  const file = zip.file("word/document.xml");
  if (!file) throw new Error("Not a valid .docx file (word/document.xml missing)");
  const xml = await file.async("string");
  const bodyStart = xml.indexOf("<w:body");
  const parts = [], tables = [];
  const re = /<w:tbl[ >]|<w:p[ >]|<w:p\/>/g;
  re.lastIndex = bodyStart;
  let m;
  while ((m = re.exec(xml))) {
    if (m[0] === "<w:p/>") continue;
    if (m[0].startsWith("<w:tbl")) {
      const end = matchingClose(xml, m.index, "w:tbl");
      const rows = parseTable(xml.slice(m.index, end));
      if (rows.length) { tables.push(rows); parts.push(rowsToText(rows)); }
      re.lastIndex = end;
    } else {
      const end = xml.indexOf("</w:p>", m.index);
      if (end < 0) break;
      const t = paraText(xml.slice(m.index, end));
      if (t) parts.push(t);
      re.lastIndex = end + 6;
    }
  }
  return { text: parts.join("\n"), tables, pages: 1, kind: "docx", warnings: [] };
}

// ---------------------------------------------------------------------------------------------
// PDF - text lines from pdf.js positions, tables rebuilt from header column positions
// ---------------------------------------------------------------------------------------------
function pageLines(items) {
  const its = items.filter((it) => it.str && it.str.trim())
    .map((it) => ({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width, h: Math.abs(it.transform[3]) || it.height || 8 }))
    .sort((a, b) => b.y - a.y || a.x - b.x);
  const lines = [];
  for (const it of its) {
    const ln = lines[lines.length - 1];
    if (ln && Math.abs(ln.y - it.y) <= Math.max(2, 0.3 * it.h)) ln.items.push(it);
    else lines.push({ y: it.y, h: it.h, items: [it] });
  }
  for (const ln of lines) {
    ln.items.sort((a, b) => a.x - b.x);
    const cells = [];
    for (const it of ln.items) {
      const c = cells[cells.length - 1];
      const gap = c ? it.x - c.x1 : Infinity;
      if (c && gap < Math.max(3.5, 0.45 * it.h)) {
        c.text += (gap > 0.6 && !c.text.endsWith(" ") && !it.str.startsWith(" ") ? " " : "") + it.str;
        c.x1 = Math.max(c.x1, it.x + it.w);
      } else cells.push({ text: it.str, x0: it.x, x1: it.x + it.w, gapBefore: gap });
    }
    cells.forEach((c) => (c.text = clean(c.text)));
    ln.cells = cells;
    ln.text = cells.map((c, i) => (i && c.gapBefore > 10 ? " | " : i ? " " : "") + c.text).join("");
  }
  return lines;
}

function headerKind(cells) {
  const texts = cells.map((c) => c.text);
  if (lineHeaderMap(texts)) return "line";
  if (specHeaderMap(texts)) return "spec";
  return null;
}

function descColumn(kind, headerTexts) {
  const map = kind === "line" ? lineHeaderMap(headerTexts) : specHeaderMap(headerTexts);
  return kind === "line" ? map.description : map.parameter;
}

function mergeWrapped(rows, descCol) {
  const isAnchor = (r) => r.cells.some((c, k) => k !== descCol && c);
  const anchors = rows.filter(isAnchor);
  anchors.forEach((a) => { a.before = []; a.after = []; });
  const gaps = anchors.slice(1).map((r, i) => anchors[i].y - r.y).filter((g) => g > 0);
  const pitch = median(gaps) || 14;
  const out = [];
  for (const r of rows) {
    if (isAnchor(r)) { out.push(r); continue; }
    let best = null, bestD = Infinity;
    for (const a of anchors) { const d = Math.abs(a.y - r.y); if (d < bestD) { bestD = d; best = a; } }
    if (best && bestD <= 0.6 * pitch) (r.y > best.y ? best.before : best.after).push(r);
    else out.push(r);
  }
  return out.map((r) => {
    const cells = [...r.cells];
    if (r.before && r.before.length || r.after && r.after.length) {
      const pre = (r.before || []).sort((a, b) => b.y - a.y).map((x) => x.cells[descCol]);
      const post = (r.after || []).sort((a, b) => b.y - a.y).map((x) => x.cells[descCol]);
      cells[descCol] = clean([...pre, cells[descCol], ...post].join(" "));
    }
    return cells;
  });
}

function buildPdfTables(pages) {
  const tables = [];
  let open = null; // table continuing across a page break
  for (const lines of pages) {
    let i = 0;
    const lineH = median(lines.map((l) => l.h)) || 8;
    while (i < lines.length) {
      let header, kind, start;
      const continuing = !!(open && i === 0);
      if (continuing) {
        ({ header, kind } = open);
        start = 0;
      } else {
        kind = headerKind(lines[i].cells);
        if (!kind) { i++; continue; }
        header = lines[i].cells;
        start = i + 1;
        open = null;
      }
      const bounds = header.map((c, k) => ({
        left: k === 0 ? -Infinity : (header[k - 1].x1 + c.x0) / 2,
        right: k === header.length - 1 ? Infinity : (c.x1 + header[k + 1].x0) / 2,
      }));
      const tableW = header[header.length - 1].x1 - header[0].x0;
      const rows = [], gaps = [];
      let j = start, lastY = start > 0 ? lines[start - 1].y : null, ended = false;
      for (; j < lines.length; j++) {
        const ln = lines[j];
        if (headerKind(ln.cells)) { ended = true; break; }
        if (lastY !== null) {
          const gap = lastY - ln.y;
          const typical = median(gaps.filter((g) => g >= 1.2 * lineH)) || 1.9 * lineH;
          if (gap > Math.max(1.5 * typical, 2.6 * lineH)) { ended = true; break; }
          gaps.push(gap);
        }
        if (ln.cells.length === 1 && ln.cells[0].x1 - ln.cells[0].x0 > 0.6 * tableW && ln.cells[0].text.length > 50) { ended = true; break; }
        const row = header.map(() => []);
        for (const c of ln.cells) {
          const cx = (c.x0 + c.x1) / 2;
          let k = bounds.findIndex((b) => cx >= b.left && cx < b.right);
          if (k < 0) k = 0;
          row[k].push(c.text);
        }
        rows.push({ y: ln.y, cells: row.map((r) => clean(r.join(" "))) });
        lastY = ln.y;
      }
      const headerTexts = header.map((c) => c.text);
      const merged = mergeWrapped(rows, descColumn(kind, headerTexts));
      if (continuing) open.rows.push(...merged);
      else {
        const table = [headerTexts, ...merged];
        tables.push(table);
        open = { header, kind, rows: table };
      }
      if (ended) open = null;
      // A continuation that stops at once (e.g. at a repeated header) must re-scan that line.
      i = continuing ? j : Math.max(j, i + 1);
    }
  }
  return tables.filter((t) => t.length >= 2).map((t) => t.map((r) => r.map((c) => c || "")));
}

async function readPdf(buffer) {
  const pdfjs = await getPdfjs();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buffer), useSystemFonts: true, isEvalSupported: false }).promise;
  const pages = [], texts = [], warnings = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const lines = pageLines(content.items);
    pages.push(lines);
    texts.push(lines.map((l) => l.text).join("\n"));
  }
  const text = texts.join("\n");
  if (text.trim().length < 40) {
    warnings.push("Very little text found - the PDF may be scanned. OCR is not available in the browser; upload a text PDF or the Excel/Word original.");
  }
  let tables = [];
  try { tables = buildPdfTables(pages); } catch (e) { warnings.push(`Table reconstruction failed: ${e.message}`); }
  return { text, tables, pages: doc.numPages, kind: "pdf", warnings };
}

export { isNumericCell };
