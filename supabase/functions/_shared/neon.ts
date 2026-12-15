import { neon } from "@neondatabase/serverless";
import { makeDb, type Q } from "./pgdb.ts";

/** Connects to Neon over HTTPS (works in Edge Functions; no TCP pool needed). */
export function connect(url: string) {
  const sql = neon(url) as unknown as { query: (t: string, p: unknown[]) => Promise<Record<string, unknown>[]> };
  const q: Q = (text, params) => sql.query(text, params);
  return makeDb(q);
}
