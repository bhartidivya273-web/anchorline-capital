// Local preview server for the static dashboard: node web/dev-server.mjs [port]
// Mirrors web/vercel.json: stakeholder routes and /evidence/:id all serve index.html.
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const root = path.dirname(fileURLToPath(import.meta.url)); const port = Number(process.argv[2] || 4173);
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png" };
const vj = JSON.parse(fs.readFileSync(path.join(root, "vercel.json"), "utf8")), rootRedirect = (vj.redirects || []).find(x => x.source === "/")?.destination;
http.createServer((q, r) => {
  if (q.url.split("?")[0] === "/" && !q.url.includes("demo") && rootRedirect) { r.writeHead(307, { location: rootRedirect }); return r.end(); }
  const p = decodeURIComponent(q.url.split("?")[0]); let f = p === "/demo.js" ? path.join(root, "..", "web-dev", "demo.js") : path.join(root, p);
  if ((p !== "/demo.js" && !f.startsWith(root)) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(root, "index.html");
  r.writeHead(200, { "content-type": types[path.extname(f)] || "text/html", "cache-control": "no-store" }); r.end(fs.readFileSync(f));
}).listen(port, () => console.log(`Anchorline preview on http://localhost:${port}`));
