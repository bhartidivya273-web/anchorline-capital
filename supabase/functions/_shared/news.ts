import type { Catalyst } from "./gates.ts";

export interface RawNews { id: number; headline: string; summary: string; created_at: string; url: string; symbols: string[]; source: string; author?: string }

/** Deterministic pre-filter (rules drop most items before any model call). */
const POS = /\b(beats?|tops?|raises?|raised|boosts?|upgrad|approv|clears?|cleared|awarded|wins?|contract|acquire[sd]?|to be acquired|buyout|takeover|merger|buyback|repurchase|record (revenue|earnings|sales)|guidance|outlook|fda|authoriz|partnership)\b/i;
const NOISE = /\b(stocks? (making|moving)|movers|premarket movers|what to know|why .* (shares|stock) (are|is)|options? (activity|flow)|technical|price target (lowered|cut)|downgrad|lawsuit|investigat|class action|top \d+|etf|crypto|bitcoin|weekly|recap|preview|expected to|ahead of)\b/i;
export function prefilter(n: RawNews): { keep: boolean; why: string } {
  if (n.symbols.length === 0) return { keep: false, why: "no ticker" };
  if (n.symbols.length > 2) return { keep: false, why: "multi-ticker roundup" };
  if (NOISE.test(n.headline)) return { keep: false, why: "noise/commentary pattern" };
  if (!POS.test(`${n.headline} ${n.summary ?? ""}`)) return { keep: false, why: "no catalyst keyword" };
  return { keep: true, why: "ok" };
}
export const isWire = (url: string) => /globenewswire|prnewswire|businesswire|accessnewswire|sec\.gov/i.test(url);
export function sourceName(n: RawNews): string { return isWire(n.url) ? "company_wire" : (n.source || "alpaca_news").toLowerCase(); }
export function sanitize(t: string, max = 600): string { return t.replace(/<[^>]+>/g, " ").replace(/[\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").slice(0, max); }

/** SEC EDGAR: used only as PRIMARY-SOURCE corroboration (recent 8-K). Declared UA, gentle, stops on 403/429. */
export async function recent8K(symbol: string, cikMap: Record<string, number>, ua: string, sinceDate: string, f: typeof fetch = fetch): Promise<{ ok: boolean; found: boolean; url?: string; blocked?: boolean }> {
  const cik = cikMap[symbol];
  if (!cik) return { ok: true, found: false };
  const r = await f(`https://data.sec.gov/submissions/CIK${String(cik).padStart(10, "0")}.json`, { headers: { "User-Agent": ua, Accept: "application/json" } });
  if (r.status === 403 || r.status === 429) return { ok: false, found: false, blocked: true };
  if (!r.ok) return { ok: false, found: false };
  const j = await r.json() as { filings: { recent: { form: string[]; filingDate: string[]; accessionNumber: string[]; primaryDocument: string[] } } };
  const rc = j.filings.recent;
  for (let i = 0; i < rc.form.length && i < 40; i++) {
    if (rc.form[i] === "8-K" && rc.filingDate[i] >= sinceDate) return { ok: true, found: true, url: `https://www.sec.gov/Archives/edgar/data/${cik}/${rc.accessionNumber[i].replace(/-/g, "")}/${rc.primaryDocument[i]}` };
  }
  return { ok: true, found: false };
}
export async function loadCikMap(ua: string, f: typeof fetch = fetch): Promise<Record<string, number> | null> {
  const r = await f("https://www.sec.gov/files/company_tickers.json", { headers: { "User-Agent": ua } });
  if (!r.ok) return null;
  const j = await r.json() as Record<string, { cik_str: number; ticker: string }>;
  const m: Record<string, number> = {}; for (const v of Object.values(j)) m[v.ticker] = v.cik_str; return m;
}
export type { Catalyst };
