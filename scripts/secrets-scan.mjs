import { execSync } from "node:child_process"; import { readFileSync } from "node:fs";
const files = execSync("git ls-files -co --exclude-standard", { encoding: "utf8" }).split("\n").filter(Boolean);
const pats = [/PK[A-Z0-9]{18,}/, /\bAK[A-Z0-9]{18,}/, /sk-ant-[A-Za-z0-9_-]{20,}/, /sbp_[a-f0-9]{30,}/, /eyJhbGciOi[A-Za-z0-9_-]{30,}/, /(?<!paper-)(?<!data\.)api\.alpaca\.markets/ ];
let bad = 0; for (const f of files) { let t; try { t = readFileSync(f, "utf8"); } catch { continue; } for (const p of pats) if (p.test(t) && !f.endsWith("secrets-scan.mjs")) { console.log("POSSIBLE SECRET:", f, p); bad++; } }
console.log(bad ? `FAIL ${bad}` : "secrets scan clean"); process.exit(bad ? 1 : 0);
