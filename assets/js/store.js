// Browser persistence (IndexedDB) and the document-processing pipeline. Nothing is uploaded to a server.
import { extOf, readDocument, SUPPORTED } from "./readers.js";
import { extractStructured } from "./extract.js";
import { assistantOn, assistantRead, explainFailure, loadSettings } from "./assistant.js";
import { fetchRetry } from "./utils.js";

const DB_NAME = "recova-sourcing", DB_VERSION = 1;
let dbp = null;

function db() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const d = req.result;
      d.createObjectStore("projects", { keyPath: "id" });
      d.createObjectStore("documents", { keyPath: "id" }).createIndex("project_id", "project_id");
      d.createObjectStore("files", { keyPath: "id" });
      d.createObjectStore("messages", { keyPath: "id", autoIncrement: true }).createIndex("project_id", "project_id");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

async function tx(stores, mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(stores, mode);
    let result;
    Promise.resolve(fn(t)).then((r) => (result = r));
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error("Transaction aborted"));
  });
}
const req2p = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export const uid = (p = "") => p + (globalThis.crypto && crypto.randomUUID ? crypto.randomUUID().replace(/-/g, "").slice(0, 12) : Math.random().toString(36).slice(2, 14));
const now = () => new Date().toISOString().slice(0, 19);

// ---- projects -----------------------------------------------------------------------------------
export async function listProjects() {
  const [projects, docs] = await Promise.all([
    tx(["projects"], "readonly", (t) => req2p(t.objectStore("projects").getAll())),
    tx(["documents"], "readonly", (t) => req2p(t.objectStore("documents").getAll())),
  ]);
  const counts = {};
  docs.forEach((d) => (counts[d.project_id] = (counts[d.project_id] || 0) + 1));
  return projects.map((p) => ({ ...p, document_count: counts[p.id] || 0 })).sort((a, b) => (b.updated_at || "").localeCompare(a.updated_at || ""));
}
export const getProject = (id) => tx(["projects"], "readonly", (t) => req2p(t.objectStore("projects").get(id)));
export async function saveProject(p) {
  const rec = { settings: {}, client: "", description: "", created_at: now(), ...p, updated_at: now() };
  if (!rec.id) rec.id = uid("p");
  await tx(["projects"], "readwrite", (t) => t.objectStore("projects").put(rec));
  return rec;
}
export async function touchProject(id) { const p = await getProject(id); if (p) await saveProject(p); }
/** Store a project record as-is (no updated_at change) - used for cached summaries. */
export const putProjectRaw = (p) => tx(["projects"], "readwrite", (t) => t.objectStore("projects").put(p));
export async function deleteProject(id) {
  const docs = await listDocuments(id);
  await tx(["projects", "documents", "files", "messages"], "readwrite", async (t) => {
    t.objectStore("projects").delete(id);
    for (const d of docs) { t.objectStore("documents").delete(d.id); t.objectStore("files").delete(d.id); }
    const idx = t.objectStore("messages").index("project_id");
    const keys = await req2p(idx.getAllKeys(id));
    keys.forEach((k) => t.objectStore("messages").delete(k));
  });
}

// ---- documents ----------------------------------------------------------------------------------
export async function listDocuments(projectId) {
  const docs = await tx(["documents"], "readonly", (t) => req2p(t.objectStore("documents").index("project_id").getAll(projectId)));
  return docs.sort((a, b) => (a.uploaded_at || "").localeCompare(b.uploaded_at || "") || a.filename.localeCompare(b.filename));
}
export const getDocument = (id) => tx(["documents"], "readonly", (t) => req2p(t.objectStore("documents").get(id)));
export const putDocument = (d) => tx(["documents"], "readwrite", (t) => t.objectStore("documents").put(d));
const getStoredFile = (id) => tx(["files"], "readonly", (t) => req2p(t.objectStore("files").get(id)));
/** Original file: from browser storage, or from the workspace library for pre-loaded documents. */
export async function getFile(id) {
  const f = await getStoredFile(id);
  if (f) return f;
  const doc = await getDocument(id);
  if (doc && doc.source_url) {
    const r = await fetchRetry(doc.source_url);
    if (r.ok) return { id, blob: await r.blob(), name: doc.filename };
  }
  return null;
}
export async function deleteDocument(id) {
  await tx(["documents", "files"], "readwrite", (t) => { t.objectStore("documents").delete(id); t.objectStore("files").delete(id); });
}

// ---- messages -----------------------------------------------------------------------------------
export const listMessages = (pid) => tx(["messages"], "readonly", (t) => req2p(t.objectStore("messages").index("project_id").getAll(pid)));
export const addMessage = (pid, role, content, meta = {}) => tx(["messages"], "readwrite", (t) => t.objectStore("messages").add({ project_id: pid, role, content, meta, created_at: now() }));
export async function clearMessages(pid) {
  await tx(["messages"], "readwrite", async (t) => {
    const keys = await req2p(t.objectStore("messages").index("project_id").getAllKeys(pid));
    keys.forEach((k) => t.objectStore("messages").delete(k));
  });
}

// ---- pipeline -----------------------------------------------------------------------------------
export async function addFile(project, file, service) {
  const ext = extOf(file.name);
  if (!SUPPORTED.includes(ext)) throw new Error(`${file.name}: unsupported file type '${ext}'. Supported: ${SUPPORTED.join(", ")}`);
  if (file.size > 30 * 1024 * 1024) throw new Error(`${file.name}: larger than 30 MB`);
  const id = uid("d");
  const doc = { id, project_id: project.id, filename: file.name, size: file.size, doc_type: "other", vendor: "", type_override: null, vendor_override: null,
    status: "pending", error: null, text: "", extracted: null, uploaded_at: now() };
  await tx(["documents", "files"], "readwrite", (t) => { t.objectStore("documents").put(doc); t.objectStore("files").put({ id, blob: file, name: file.name }); });
  return processDocument(id, project, undefined, service);
}

/** readMode: undefined = from settings, "always" = assistant first, "off" = standard reading only. */
export async function processDocument(id, project, readMode, serviceSettings) {
  const doc = await getDocument(id);
  const f = await getFile(id);
  try {
    if (!f) throw new Error("Original file is missing from browser storage.");
    const raw = await readDocument(doc.filename, await f.blob.arrayBuffer());
    let ex = extractStructured(doc.filename, raw, { forcedType: doc.type_override, forcedVendor: doc.vendor_override, excludeNames: [project.client || ""] });
    const service = serviceSettings || loadSettings();
    const mode = readMode || service.doc_reading;
    const needsAssistant = ex.doc_type === "other" || (["quotation", "boq"].includes(ex.doc_type) && !ex.line_items.length) || (ex.doc_type === "specification" && !ex.spec_params.length);
    if (assistantOn(service) && raw.text.trim() && (mode === "always" || (mode === "fallback" && needsAssistant))) {
      try {
        ex = await assistantRead(service, doc.filename, raw.text, ex, mode === "always" ? "always" : "fallback");
        if (doc.type_override) ex.doc_type = doc.type_override;
        if (doc.vendor_override) ex.vendor = doc.vendor_override;
      } catch (e) {
        const text = explainFailure(e, service.provider);
        ex.warnings.push(`The assistant could not read this document. ${text}`);
        ex.assistant_issue = { reason: e.reason || "error", text };
      }
    } else if (readMode === "always") ex.warnings.push("The assistant is switched off, so the document was read with standard extraction only.");
    Object.assign(doc, { doc_type: ex.doc_type, vendor: ex.vendor || "", status: "processed", error: null, text: raw.text, extracted: ex });
  } catch (e) {
    Object.assign(doc, { status: "error", error: e.message || String(e) });
  }
  await putDocument(doc);
  await touchProject(project.id);
  return doc;
}

export async function updateDocumentMeta(id, project, { docType, vendor }) {
  const doc = await getDocument(id);
  if (docType !== undefined) doc.type_override = docType || null;
  if (vendor !== undefined) doc.vendor_override = vendor || null;
  await putDocument(doc);
  return processDocument(id, project, "off");
}

export async function saveCorrections(id, extracted) {
  const doc = await getDocument(id);
  extracted.extraction_method = `${(doc.extracted || {}).extraction_method || "standard"}+edited`.replace(/(\+edited)+$/, "+edited");
  Object.assign(doc, { extracted, doc_type: extracted.doc_type || doc.doc_type, vendor: extracted.vendor ?? doc.vendor });
  await putDocument(doc);
  return doc;
}

export async function exportBackup() {
  const [projects, documents, messages] = await Promise.all([
    tx(["projects"], "readonly", (t) => req2p(t.objectStore("projects").getAll())),
    tx(["documents"], "readonly", (t) => req2p(t.objectStore("documents").getAll())),
    tx(["messages"], "readonly", (t) => req2p(t.objectStore("messages").getAll())),
  ]);
  return { format: "recova-backup", version: 1, exported_at: now(), projects, documents, messages };
}

export async function importBackup(data) {
  if (!data.format === "recova-backup") throw new Error("This file is not a workspace backup");
  await tx(["projects", "documents", "messages"], "readwrite", (t) => {
    data.projects.forEach((p) => t.objectStore("projects").put(p));
    data.documents.forEach((d) => t.objectStore("documents").put(d));
    data.messages.forEach(({ id, ...m }) => t.objectStore("messages").add(m));
  });
  return data.projects.length;
}

/** Load the standard workspace (events with pre-read documents). Originals are fetched on demand. */
export async function importWorkspace(seed, today = new Date()) {
  if (seed.format !== "recova-workspace") throw new Error("Unexpected workspace file");
  // Keep the event calendar current: move all dates forward in whole weeks to the day the workspace is opened.
  const asOf = Date.parse(`${(seed.as_of || seed.built_at || "").slice(0, 10)}T00:00:00Z`);
  const days = Number.isNaN(asOf) ? 0 : Math.floor((Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) - asOf) / 86400000);
  const shiftDays = days >= 14 ? Math.floor(days / 7) * 7 : 0;
  const shift = (v) => {
    if (!shiftDays || typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(v)) return v;
    const d = new Date(v.length === 10 ? `${v}T00:00:00Z` : `${v.slice(0, 19)}Z`);
    d.setUTCDate(d.getUTCDate() + shiftDays);
    return v.length === 10 ? d.toISOString().slice(0, 10) : d.toISOString().slice(0, v.length);
  };
  await tx(["projects", "documents"], "readwrite", (t) => {
    for (const ev of seed.events) {
      const p = { ...ev.project };
      for (const k of ["bid_due", "created_at", "updated_at", "awarded_on"]) if (p[k]) p[k] = shift(p[k]);
      t.objectStore("projects").put(p);
      for (const d of ev.documents) {
        const ex = d.extracted ? { ...d.extracted, terms: { ...(d.extracted.terms || {}) } } : d.extracted;
        if (ex) for (const k of ["quote_date", "valid_until"]) if (ex.terms[k]) ex.terms[k] = shift(ex.terms[k]);
        t.objectStore("documents").put({ ...d, extracted: ex, uploaded_at: shift(d.uploaded_at), project_id: p.id, type_override: null, vendor_override: null, error: null });
      }
    }
  });
  return seed.events.map((e) => e.project.id);
}
