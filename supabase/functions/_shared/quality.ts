/** Quote-quality helpers. IEX top-of-book is one venue, so one instantaneous IEX quote can be far wider than the tradable market. */
export interface Q { ap: number; bp: number; t?: string }
const pct = (q: Q) => (q.ap > 0 && q.bp > 0 && q.ap >= q.bp ? (q.ap - q.bp) / ((q.ap + q.bp) / 2) * 100 : NaN);
const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/**
 * Spread used by gate G2 = the WIDER of (a) median of recent IEX quotes (not one instant) and (b) the consolidated (delayed-SIP) quote.
 * Fail closed: fewer than minSamples valid recent IEX quotes, or a latest IEX quote older than maxAgeSec, gives ok=false (G0-data).
 * The 0.4% limit is untouched; only the measurement is made robust and cross-checked against a consolidated source.
 */
export function robustSpread(recent: Q[], latest: Q | undefined, delayed: Q | undefined, nowMs: number, opts = { minSamples: 5, maxAgeSec: 180 }):
  { ok: boolean; spreadPct: number; n: number; why: string } {
  const vals = recent.map(pct).filter((x) => Number.isFinite(x));
  if (vals.length < opts.minSamples) return { ok: false, spreadPct: 99, n: vals.length, why: `only ${vals.length} usable IEX quotes in window` };
  if (!latest?.t || (nowMs - new Date(latest.t).getTime()) / 1000 > opts.maxAgeSec) return { ok: false, spreadPct: 99, n: vals.length, why: "latest IEX quote stale" };
  const med = median(vals), d = delayed ? pct(delayed) : NaN;
  return { ok: true, spreadPct: Number.isFinite(d) ? Math.max(med, d) : med, n: vals.length, why: Number.isFinite(d) ? "median IEX and delayed consolidated" : "median IEX only" };
}
