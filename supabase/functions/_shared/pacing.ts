/** Pace controller: reports completed-trade progress; may only advance the pre-registered discovery ladder (never gates/risk). */
export interface Pace { needed: number; ladder: 1 | 2 | 3 | 4; note: string }
export function pace(completed: number, openPlanned: number, remainingSessions: number, target = 20): Pace {
  const needed = Math.max(0, (1.25 * target - completed - openPlanned) / Math.max(1, remainingSessions));
  // Ladder widens WHERE we look: W1 core streams, W2 +watch-list & more filings, W3 +all tier-2 news, W4 +every decision slot.
  const ladder = needed <= 2 ? 1 : needed <= 4 ? 2 : needed <= 6 ? 3 : 4;
  return { needed: Math.round(needed * 10) / 10, ladder, note: `${completed} completed + ${openPlanned} open/planned of ${target}; ${remainingSessions} sessions left -> need ~${needed.toFixed(1)}/session (ladder W${ladder}). Quality gates never relaxed.` };
}
