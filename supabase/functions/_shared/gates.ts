import type { Config, Policy } from "./config.ts";

export const CATALYSTS = ["earnings_beat", "guidance_raise", "ma_target", "regulatory_approval", "contract_win", "analyst_upgrade", "buyback", "other"] as const;
export type Catalyst = typeof CATALYSTS[number];
/** Base conviction per catalyst class (hypothesis, not established fact: recalibrated by the learning ledger). */
export const BASE: Record<Catalyst, number> = { earnings_beat: 52, guidance_raise: 54, ma_target: 56, regulatory_approval: 54, contract_win: 48, analyst_upgrade: 40, buyback: 42, other: 0 };

export interface Candidate {
  symbol: string; eventId: string; catalyst: Catalyst; direction: "positive" | "negative" | "unclear"; confidence: number;
  eventAgeHours: number; price: number; avgDollarVolume: number; spreadPct: number; chasePct: number; relVolume: number;
  tradable: boolean; usEquity: boolean; sources: { name: string; primary: boolean; credibility: number }[];
  sector: string; recentlyTraded: boolean;
}
export type GateResult = { pass: true } | { pass: false; gate: string; reason: string };

/** Ordered gates. The first failing gate and its reason are stored with the rejection. */
export function runGates(x: Candidate, c: Config, p: Policy): GateResult {
  const g = c.gates;
  const f = (gate: string, reason: string): GateResult => ({ pass: false, gate, reason });
  if (p.pause_entries) return f("G10-policy", "entries paused by email policy");
  if (p.exclude_tickers.includes(x.symbol)) return f("G10-policy", `${x.symbol} excluded by email policy`);
  if (p.exclude_sectors.map((s) => s.toLowerCase()).includes(x.sector.toLowerCase())) return f("G10-policy", `sector ${x.sector} excluded`);
  if (!x.tradable || !x.usEquity) return f("G1-tradable", "not an active tradable US equity");
  if (x.catalyst === "other" || x.direction !== "positive") return f("G4-catalyst", `catalyst ${x.catalyst}/${x.direction} not in long-only whitelist`);
  if (x.eventAgeHours > g.max_event_age_hours) return f("G3-fresh", `event ${x.eventAgeHours.toFixed(1)}h old (max ${g.max_event_age_hours})`);
  if (x.price < g.min_price) return f("G2-price", `price ${x.price} below ${g.min_price}`);
  if (x.avgDollarVolume < g.min_adv_usd) return f("G2-liquidity", `ADV $${Math.round(x.avgDollarVolume)} below $${g.min_adv_usd}`);
  if (x.spreadPct > g.max_spread_pct) return f("G2-spread", `spread ${x.spreadPct.toFixed(2)}% above ${g.max_spread_pct}%`);
  if (x.chasePct > g.max_chase_pct) return f("G5-chase", `already moved ${x.chasePct.toFixed(1)}% (max ${g.max_chase_pct}%)`);
  if (x.recentlyTraded) return f("G6-repeat", `${x.symbol} traded in last ${g.relock_sessions} sessions or event already used`);
  if (!x.sources.some((s) => s.primary) && new Set(x.sources.map((s) => s.name)).size < 2) return f("G8-corroboration", "single non-primary source");
  return { pass: true };
}

/** 0-100 score. Source credibility, catalyst, interpretation confidence and market reaction are SEPARATE terms. */
export function score(x: Candidate): { total: number; parts: Record<string, number> } {
  const cred = Math.max(...x.sources.map((s) => s.credibility), 0);             // learned source weight 0..1
  const parts = {
    catalyst: BASE[x.catalyst],                                                    // 0..56
    source: Math.round(cred * 14),                                                 // 0..14
    interpretation: Math.round(clampN(x.confidence, 0, 1) * 14),                  // 0..14 (LLM classifier)
    reaction: x.relVolume >= 2 ? 10 : x.relVolume >= 1.3 ? 6 : 2,                  // 2..10 (execution/market confirmation)
    corroboration: x.sources.length >= 2 ? 6 : x.sources[0]?.primary ? 4 : 0,      // 0..6
  };
  return { total: Object.values(parts).reduce((a, b) => a + b, 0), parts };
}
const clampN = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export type Tier = "A" | "B" | "none";
/** A needs score>=70 AND verifier agree; B is 55..69 or verifier uncertain; below 55 or disagree: none. */
export function tier(total: number, verdict: "agree" | "uncertain" | "disagree", c: Config): Tier {
  if (verdict === "disagree" || total < c.scoring.tier_b) return "none";
  if (total >= c.scoring.tier_a && verdict === "agree") return "A";
  return "B";
}
