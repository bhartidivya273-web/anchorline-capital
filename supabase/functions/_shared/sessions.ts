import { DateTime } from "luxon";
import type { Config } from "./config.ts";

export interface Session { date: string; open: Date; close: Date }
/** Build sessions from Alpaca /v2/calendar rows (times are exchange-local, America/New_York). */
export function toSessions(rows: { date: string; open: string; close: string }[]): Session[] {
  return rows.map((r) => ({
    date: r.date,
    open: DateTime.fromISO(`${r.date}T${r.open}`, { zone: "America/New_York" }).toJSDate(),
    close: DateTime.fromISO(`${r.date}T${r.close}`, { zone: "America/New_York" }).toJSDate(),
  }));
}
export const addMin = (d: Date, m: number) => new Date(d.getTime() + m * 60000);

/** Trading-day count: entry session = 1. */
export function sessionNumber(entryDate: string, today: string, sessions: Session[]): number {
  const ds = sessions.map((s) => s.date);
  const a = ds.indexOf(entryDate), b = ds.indexOf(today);
  return a < 0 || b < 0 ? 0 : b - a + 1;
}
export const inWindow = (date: string, c: Config) => date >= c.pilot.start_date && date <= c.pilot.end_date;
export const lastSessionOfPilot = (today: string, sessions: Session[], c: Config) => {
  const inw = sessions.filter((s) => inWindow(s.date, c));
  return inw.length > 0 && inw[inw.length - 1].date === today;
};

export type ExitReason = "final_flatten" | "hard_max_hold" | "planned" | "policy_flatten" | "breaker" | "overdue";
export interface ExitCtx { n: number; now: Date; close: Date; lastDay: boolean; maxSessions: number; flatten: boolean; breaker: boolean; c: Config }
/** Exits that are due now, in priority order. Stops/TP are broker-side; this is the time/rule-based part. */
export function dueExit(x: ExitCtx): ExitReason | null {
  const s = x.c.schedule;
  if (x.n > x.maxSessions) return "overdue";                       // exit first thing, including at the open
  if (x.flatten) return "policy_flatten";
  if (x.breaker) return "breaker";
  if (x.lastDay && x.now >= addMin(x.close, -s.final_flatten_before_close_min)) return "final_flatten"; // nothing may remain after the pilot
  if (x.n >= x.maxSessions && x.now >= addMin(x.close, -s.hard_exit_before_close_min)) return "hard_max_hold";
  const planned = Math.min(2, x.maxSessions - 1);                  // planned exit: session 2 (or earlier if hold tightened)
  if (planned >= 1 && x.n >= planned && x.now >= addMin(x.close, -s.planned_exit_before_close_min) && x.maxSessions > 1) return "planned";
  if (x.maxSessions === 1 && x.now >= addMin(x.close, -s.hard_exit_before_close_min)) return "hard_max_hold";
  return null;
}
