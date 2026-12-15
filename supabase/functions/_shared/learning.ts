/** Source learning: Beta(a,b) per (source, catalyst class). Prior Beta(3.3, 2.7) (mean 0.55) — a hypothesis, replaced by evidence as trades close. */
export interface SourceStat { a: number; b: number; n: number }
export const PRIOR: SourceStat = { a: 3.3, b: 2.7, n: 0 };
export const weight = (s: SourceStat) => s.a / (s.a + s.b);
/** abnormal = trade return - SPY return over the same hold, minus 0.10% costs; win if > +0.25%, loss if < -0.25%, else neutral (no update). */
export function abnormal(tradeRetPct: number, spyRetPct: number): number { return tradeRetPct - spyRetPct - 0.10; }
export function update(s: SourceStat, abn: number): SourceStat {
  if (abn > 0.25) return { a: s.a + 1, b: s.b, n: s.n + 1 };
  if (abn < -0.25) return { a: s.a, b: s.b + 1, n: s.n + 1 };
  return { ...s, n: s.n + 1 };
}
