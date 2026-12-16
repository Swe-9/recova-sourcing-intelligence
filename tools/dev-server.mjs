// Local server: serves the site with the headers from vercel.json and runs api/assistant.js the way Vercel does.
// Secrets are read from .env.local.   Usage: node tools/dev-server.mjs [port]
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const PORT = Number(process.argv[2] || process.env.PORT || 3000);
const envFile = join(ROOT, ".env.local");
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && !line.trim().startsWith("#") && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
const { default: assistantHandler } = await import(join(ROOT, "api", "assistant.js"));
const HEADER_RULES = (JSON.parse(readFileSync(join(ROOT, "vercel.json"), "utf8")).headers || [])
  .map((r) => ({ re: new RegExp(`^${r.source.replace(/\(\.\*\)/g, ".*")}$`), headers: r.headers }));
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml", ".json": "application/json", ".pdf": "application/pdf", ".png": "image/png", ".csv": "text/csv; charset=utf-8",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document" };
const PRIVATE = /^\/(\.|tools\/|tests\/|docs\/|README|package\.json|vercel\.json)/;

createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  for (const rule of HEADER_RULES) if (rule.re.test(url.pathname)) for (const h of rule.headers) res.setHeader(h.key, h.value);
  if (url.pathname === "/api/assistant") {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    try { req.body = raw ? JSON.parse(raw) : {}; } catch { req.body = raw; }
    res.status = (code) => { res.statusCode = code; return res; };
    res.json = (obj) => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(obj)); return res; };
    try { await assistantHandler(req, res); } catch (e) { res.status(500).json({ error: e.message }); }
    return;
  }
  let path = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, "");
  if (path.endsWith("/")) path += "index.html";
  const file = join(ROOT, path);
  const notFound = async () => {
    res.writeHead(404, { "Content-Type": TYPES[".html"] });
    res.end(await readFile(join(ROOT, "404.html")).catch(() => "Not found"));
  };
  if (!file.startsWith(ROOT) || PRIVATE.test(path)) return notFound();
  try {
    if (!(await stat(file)).isFile()) throw new Error("not a file");
    res.writeHead(200, { "Content-Type": TYPES[extname(file)] || "application/octet-stream", "Cache-Control": "no-cache" });
    res.end(await readFile(file));
  } catch {
    await notFound();
  }
}).listen(PORT, "127.0.0.1", () => {
  const configured = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || process.env.OPENAI_API_KEY;
  console.log(`Recova Sourcing Intelligence on http://127.0.0.1:${PORT}  (company assistant account: ${configured ? "configured" : "not configured"})`);
});
