// Локальний перегляд дизайну: node serve.mjs → http://127.0.0.1:5180
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL(".", import.meta.url));
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json" };
createServer(async (req, res) => {
  let p = decodeURIComponent(new URL(req.url, "http://x").pathname).replace(/^[/]+/, ""); if (!p || p.endsWith("/")) p += "index.html"; p = normalize(p);
  const file = join(root, p);
  if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
  try {
    let b = await readFile(file);
    const skip = new URL(req.url, "http://x").searchParams.get("skip"); // dev: ?skip=polish,widgets — вимкнути скрипти для діагностики
    if (skip && file.endsWith("index.html")) b = Buffer.from(b.toString("utf8").replace(/<script src="([a-z0-9_-]+)\.js"><\/script>/g, (m, n) => (skip.split(",").some((k) => n.includes(k)) ? "" : m)));
    res.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream", "cache-control": "no-store" }).end(b);
  }
  catch { res.writeHead(404).end("not found"); }
}).listen(5180, "127.0.0.1", () => console.log("http://127.0.0.1:5180"));
