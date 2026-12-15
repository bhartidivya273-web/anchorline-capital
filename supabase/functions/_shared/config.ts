import { z } from "zod";
import raw from "./pilot.json" with { type: "json" };

const num = z.number();
export const ConfigSchema = z.object({
  pilot: z.object({ start_date: z.string(), end_date: z.string(), tz_display: z.string() }),
  account: z.object({ starting_cash_usd: num }),
  limits: z.object({
    single_name_cap_pct: num, entry_frac_of_cap: num, trim_frac_of_cap: num, max_hold_sessions: num,
    gross_pct: num, cash_buffer_pct: num, min_cash_pct: num, heat_pct: num, gap_stress_pct: num,
    cluster_max_names: num, cluster_max_pct: num, new_per_day: num, risk_a_pct: num, risk_b_pct: num,
    cap_a_pct: num, cap_b_pct: num, stop_min_pct: num, stop_max_pct: num, stop_atr_mult: num, tp_atr_mult: num,
  }),
  hard_ceilings: z.object({ single_name_cap_pct: num, max_hold_sessions: num }),
  breakers: z.object({ day_loss_pct: num, cum_loss_soft_pct: num, cum_loss_hard_pct: num }),
  gates: z.object({ min_price: num, min_adv_usd: num, max_spread_pct: num, max_event_age_hours: num, max_chase_pct: num, relock_sessions: num }),
  scoring: z.object({ tier_a: num, tier_b: num }),
  schedule: z.object({
    report_offset_min_before_open: num, decide_offsets_min_after_open: z.array(num),
    planned_exit_before_close_min: num, hard_exit_before_close_min: num, final_flatten_before_close_min: num, fill_timeout_min: num,
  }),
  llm: z.object({ daily_budget_usd: num, max_triage_per_day: num, max_review_per_day: num, max_tokens: num }),
  infra: z.object({ monthly_usd: num, note: z.string() }),
  email: z.object({ channel_address: z.string(), auth_mode: z.enum(["strict", "address_only"]) }),
  families: z.array(z.object({ id: z.string(), name: z.string(), share_pct: num })),
});
export type Config = z.infer<typeof ConfigSchema>;
export const baseConfig: Config = ConfigSchema.parse(raw);

/** Mutable parameters an email policy may change (whitelist). */
export interface Policy {
  single_name_cap_pct: number; max_sessions: number; gross_pct: number; size_multiplier: number;
  new_per_day: number; pause_entries: boolean; flatten_now: boolean;
  exclude_tickers: string[]; exclude_sectors: string[]; watchlist: string[];
}
export function basePolicy(c: Config = baseConfig): Policy {
  return {
    single_name_cap_pct: c.limits.single_name_cap_pct, max_sessions: c.limits.max_hold_sessions, gross_pct: c.limits.gross_pct,
    size_multiplier: 1, new_per_day: c.limits.new_per_day, pause_entries: false, flatten_now: false,
    exclude_tickers: [], exclude_sectors: [], watchlist: [],
  };
}
/** Effective config = frozen base + current policy. */
export function effective(c: Config, p: Policy): Config {
  return { ...c, limits: { ...c.limits, single_name_cap_pct: p.single_name_cap_pct, max_hold_sessions: p.max_sessions, gross_pct: p.gross_pct, new_per_day: p.new_per_day } };
}
export async function configHash(c: Config): Promise<string> {
  const buf = new TextEncoder().encode(JSON.stringify(c));
  const d = await crypto.subtle.digest("SHA-256", buf);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
