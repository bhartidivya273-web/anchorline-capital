import type { Config } from "./config.ts";

export interface Pos { symbol: string; qty: number; price: number; stopPct: number; sector: string }
export interface SizeInput {
  nav: number; cash: number; pendingBuys: number; price: number; atrPct: number; tier: "A" | "B";
  sizeMultiplier: number; sector: string; symbol: string; positions: Pos[]; newToday: number;
}
export type SizeResult =
  | { ok: true; shares: number; stopPct: number; stopPrice: number; tpPrice: number; notional: number; riskPct: number }
  | { ok: false; gate: string; reason: string };

const r2 = (x: number) => Math.round(x * 100) / 100;
export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** Whole-share sizing from `cash` (never buying power). Every limit is checked; first failure is returned. */
export function sizeEntry(i: SizeInput, c: Config): SizeResult {
  const L = c.limits;
  if (i.nav <= 0 || i.price <= 0) return { ok: false, gate: "E0", reason: "invalid nav/price" };
  if (i.newToday >= L.new_per_day) return { ok: false, gate: "E8", reason: `already ${i.newToday} new positions today (max ${L.new_per_day})` };
  const C = L.single_name_cap_pct / 100;
  const stopPct = clamp((L.stop_atr_mult * i.atrPct), L.stop_min_pct, L.stop_max_pct);
  const riskPct = (i.tier === "A" ? L.risk_a_pct : L.risk_b_pct) * i.sizeMultiplier;
  const capPct = (i.tier === "A" ? L.cap_a_pct : L.cap_b_pct) * (C / 0.1) * i.sizeMultiplier;
  const held = i.positions.filter((p) => p.symbol === i.symbol).reduce((s, p) => s + p.qty * p.price, 0);

  const byRisk = (riskPct / 100) * i.nav / (stopPct / 100);
  const byCap = (capPct / 100) * i.nav;
  const byName = L.entry_frac_of_cap * C * i.nav - held;                       // E1
  const byCash = i.cash - i.pendingBuys - (L.cash_buffer_pct / 100) * i.nav;    // E2 (size from cash)
  const byMinCash = i.cash - i.pendingBuys - (L.min_cash_pct / 100) * i.nav;    // immutable cash >= 10% NAV
  const gross = i.positions.reduce((s, p) => s + p.qty * p.price, 0);
  const byGross = (L.gross_pct / 100) * i.nav - gross - i.pendingBuys;          // E3
  const heat = i.positions.reduce((s, p) => s + p.qty * p.price * p.stopPct / 100, 0);
  const byHeat = ((L.heat_pct / 100) * i.nav - heat) / (stopPct / 100);         // E4
  const stress = i.positions.reduce((s, p) => s + p.qty * p.price * Math.max(2 * p.stopPct, 8) / 100, 0);
  const byStress = ((L.gap_stress_pct / 100) * i.nav - stress) / (Math.max(2 * stopPct, 8) / 100); // E5
  const cluster = i.positions.filter((p) => p.sector === i.sector);
  if (cluster.length >= L.cluster_max_names && !cluster.some((p) => p.symbol === i.symbol)) return { ok: false, gate: "E6", reason: `cluster ${i.sector} already has ${cluster.length} names` };
  const byCluster = (L.cluster_max_pct / 100) * i.nav - cluster.reduce((s, p) => s + p.qty * p.price, 0); // E6

  const limits: [string, number][] = [["E7-risk", byRisk], ["E7-cap", byCap], ["E1-name", byName], ["E2-cash", byCash], ["E2-mincash", byMinCash], ["E3-gross", byGross], ["E4-heat", byHeat], ["E5-gapstress", byStress], ["E6-cluster", byCluster]];
  let bind = limits[0];
  for (const l of limits) if (l[1] < bind[1]) bind = l;
  const shares = Math.floor(bind[1] / i.price);
  if (shares < 1) return { ok: false, gate: bind[0], reason: `limit ${bind[0]} leaves $${r2(Math.max(0, bind[1]))}, below one share at $${i.price}` };
  const notional = shares * i.price;
  return {
    ok: true, shares, stopPct, notional, riskPct,
    stopPrice: r2(i.price * (1 - stopPct / 100)),
    tpPrice: r2(i.price * (1 + (L.tp_atr_mult * i.atrPct) / 100)),
  };
}

/** Shares to sell to bring a position back under the trim line (0.90·C), as a fraction down to 0.70·C. */
export function trimShares(posValue: number, price: number, qty: number, nav: number, c: Config): number {
  const C = c.limits.single_name_cap_pct / 100;
  if (posValue <= c.limits.trim_frac_of_cap * C * nav) return 0;
  const target = c.limits.entry_frac_of_cap * C * nav;
  return clamp(Math.ceil((posValue - target) / price), 0, qty);
}

export type Breaker = "none" | "day" | "cum_soft" | "cum_hard";
export function breaker(nav: number, startOfDayNav: number, startCash: number, c: Config): Breaker {
  const cum = (nav - startCash) / startCash * 100;
  if (cum <= -c.breakers.cum_loss_hard_pct) return "cum_hard";
  if (cum <= -c.breakers.cum_loss_soft_pct) return "cum_soft";
  if ((nav - startOfDayNav) / startOfDayNav * 100 <= -c.breakers.day_loss_pct) return "day";
  return "none";
}
