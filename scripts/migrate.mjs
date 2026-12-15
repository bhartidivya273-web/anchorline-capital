// Forward-only SQL migrations against Neon (DATABASE_URL from local .env). Prints no secrets.
import pg from "pg"; import { readdirSync, readFileSync } from "node:fs"; import { loadEnv } from "./env.mjs";
const url = loadEnv().DATABASE_URL; if (!url) throw new Error("DATABASE_URL missing in .env");
const c = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: true } }); await c.connect();
await c.query("create table if not exists _migrations (name text primary key, ts timestamptz not null default now())");
const done = new Set((await c.query("select name from _migrations")).rows.map((r) => r.name));
for (const f of readdirSync("db/migrations").sort()) { if (done.has(f)) continue; console.log("applying", f); await c.query("begin"); try { await c.query(readFileSync(`db/migrations/${f}`, "utf8")); await c.query("insert into _migrations(name) values ($1)", [f]); await c.query("commit"); } catch (e) { await c.query("rollback"); throw e; } }
const t = await c.query("select view, token from view_tokens order by view"); console.log("tables ok; view tokens:", t.rows.length); await c.end();
