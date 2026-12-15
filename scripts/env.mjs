import { readFileSync, existsSync } from "node:fs";
export function loadEnv(path = ".env") {
  if (!existsSync(path)) throw new Error(`${path} not found. Copy .env.example to .env and fill the values locally (never paste them in chat).`);
  const o = {}; for (const l of readFileSync(path, "utf8").split("\n")) { const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*(?:#.*)?$/); if (m && m[2]) o[m[1]] = m[2].replace(/^['"]|['"]$/g, ""); }
  return o;
}
