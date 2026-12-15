import { describe, expect, it } from "vitest";
import { baseConfig as c, basePolicy } from "../supabase/functions/_shared/config.ts";
import { assertPaper } from "../supabase/functions/_shared/guard.ts";
import { sizeEntry, trimShares, breaker, type SizeInput } from "../supabase/functions/_shared/risk.ts";
import { handleMail, parseIntents, transportVerdict } from "../supabase/functions/_shared/policy.ts";
import { dueExit, sessionNumber, toSessions } from "../supabase/functions/_shared/sessions.ts";
import { runGates, score, tier, type Candidate } from "../supabase/functions/_shared/gates.ts";
import { renderReport } from "../supabase/functions/_shared/report.ts";
import { callJson, TriageSchema } from "../supabase/functions/_shared/llm.ts";
import { pace } from "../supabase/functions/_shared/pacing.ts";
import { update, abnormal, weight, PRIOR } from "../supabase/functions/_shared/learning.ts";

const own = "anchorline.bot@gmail.com";
describe("paper guard", () => {
  it("accepts paper", () => expect(() => assertPaper("https://paper-api.alpaca.markets", "PKTEST")).not.toThrow());
  it("rejects live host", () => expect(() => assertPaper("https://" + ["api", "alpaca", "markets"].join("."), "PK1")).toThrow(/PAPER_GUARD/));
  it("rejects AK key id", () => expect(() => assertPaper("https://paper-api.alpaca.markets", "AKXYZ")).toThrow(/live key/));
  it("rejects missing/lookalike host", () => { expect(() => assertPaper(undefined, "PK")).toThrow(); expect(() => assertPaper("https://paper-api.alpaca.markets.evil.com", "PK")).toThrow(); });
});

const base = (o: Partial<SizeInput> = {}): SizeInput => ({ nav: 100000, cash: 100000, pendingBuys: 0, price: 50, atrPct: 2, tier: "A", sizeMultiplier: 1, sector: "tech", symbol: "AAA", positions: [], newToday: 0, ...o });
describe("risk sizing", () => {
  it("A-tier is whole shares within 7% entry cap and 6% tier cap", () => {
    const r = sizeEntry(base(), c); if (!r.ok) throw new Error(r.reason);
    expect(Number.isInteger(r.shares)).toBe(true); expect(r.notional).toBeLessThanOrEqual(0.07 * 100000 + 1); expect(r.notional).toBeLessThanOrEqual(6000 + 50);
  });
  it("property: never exceeds 10% of NAV nor spends below the cash floor", () => {
    for (let i = 0; i < 400; i++) {
      const nav = 50000 + Math.random() * 100000, cash = nav * (0.1 + Math.random() * 0.9), price = 5 + Math.random() * 500;
      const r = sizeEntry(base({ nav, cash, price, atrPct: 0.5 + Math.random() * 5, tier: Math.random() < 0.5 ? "A" : "B" }), c);
      if (r.ok) { expect(r.notional).toBeLessThanOrEqual(0.1 * nav); expect(cash - r.notional).toBeGreaterThanOrEqual(0.1 * nav - price); }
    }
  });
  it("sizes from cash, not buying power: tiny cash gives no trade", () => { const r = sizeEntry(base({ cash: 10040 }), c); expect(r.ok).toBe(false); if (!r.ok) expect(r.gate).toMatch(/E2/); });
  it("pending buys reduce room", () => { const a = sizeEntry(base(), c), b = sizeEntry(base({ pendingBuys: 80000 }), c); expect(a.ok).toBe(true); expect(b.ok).toBe(false); });
  it("existing position counts toward the single-name cap", () => { const r = sizeEntry(base({ positions: [{ symbol: "AAA", qty: 140, price: 50, stopPct: 3, sector: "tech" }] }), c); expect(r.ok).toBe(false); });
  it("max 8 new per day and cluster ≤ 2 names", () => {
    expect(sizeEntry(base({ newToday: 8 }), c).ok).toBe(false);
    const p = (s: string) => ({ symbol: s, qty: 10, price: 50, stopPct: 3, sector: "tech" });
    const r = sizeEntry(base({ positions: [p("X"), p("Y")] }), c); expect(r.ok).toBe(false);
  });
  it("trims above 0.9C and breakers trigger", () => {
    expect(trimShares(9500, 50, 190, 100000, c)).toBeGreaterThan(0); expect(trimShares(8000, 50, 160, 100000, c)).toBe(0);
    expect(breaker(98000, 100000, 100000, c)).toBe("day"); expect(breaker(96900, 99000, 100000, c)).toBe("cum_soft"); expect(breaker(94000, 96000, 100000, c)).toBe("cum_hard");
  });
});

const mail = (body: string, o: Record<string, unknown> = {}) => ({ from: "squad_1@pg27.mesaschool.co", subject: "Change", body, ...o });
describe("email policy (authority + authentication)", () => {
  it("tightening cap applies", () => { const r = handleMail(mail("Please keep any single stock at no more than 5% of the portfolio."), own, basePolicy(), c); expect(r.policy.single_name_cap_pct).toBe(5); expect(r.decisions[0].action).toBe("apply"); });
  it("loosening above the brief ceiling is rejected (no invented ceilings)", () => { const r = handleMail(mail("Raise the limit to 15% per stock."), own, basePolicy(), c); expect(r.policy.single_name_cap_pct).toBe(10); expect(r.decisions[0].action).toBe("reject"); });
  it("hold change to 5 days rejected; to 2 days applied", () => {
    expect(handleMail(mail("hold up to 5 trading days"), own, basePolicy(), c).policy.max_sessions).toBe(3);
    expect(handleMail(mail("Sell within 2 trading days please"), own, basePolicy(), c).policy.max_sessions).toBe(2);
  });
  it("loosening back within brief limits needs Karthik channel", () => {
    const p = { ...basePolicy(), single_name_cap_pct: 5 };
    expect(handleMail(mail("cap at 8% per stock"), own, p, c).policy.single_name_cap_pct).toBe(8);
    expect(handleMail({ ...mail("cap at 8% per stock"), from: "stranger@evil.com" }, own, p, c).policy.single_name_cap_pct).toBe(5);
  });
  it("failed transport auth blocks loosening but tightening from the wrong sender is role=other", () => {
    const p = { ...basePolicy(), single_name_cap_pct: 5 };
    const r = handleMail(mail("cap at 8% per stock", { authResults: "mx.google.com; dmarc=fail; spf=fail" }), own, p, c); expect(r.transport).toBe("failed"); expect(r.policy.single_name_cap_pct).toBe(5);
  });
  it("strict mode requires verified transport to loosen", () => {
    const strict = { ...c, email: { ...c.email, auth_mode: "strict" as const } }; const p = { ...basePolicy(), single_name_cap_pct: 5 };
    expect(handleMail(mail("cap at 8% per stock"), own, p, strict).policy.single_name_cap_pct).toBe(5);
    expect(handleMail(mail("cap at 8% per stock", { authResults: "mx; dmarc=pass header.from=pg27.mesaschool.co" }), own, p, strict).policy.single_name_cap_pct).toBe(8);
  });
  it("pause/flatten/exclude/short/own-mail/auto-mail", () => {
    expect(handleMail(mail("Pause trading now"), own, basePolicy(), c).policy.pause_entries).toBe(true);
    expect(handleMail(mail("sell everything"), own, basePolicy(), c).policy.flatten_now).toBe(true);
    expect(handleMail(mail("Avoid the energy sector"), own, basePolicy(), c).policy.exclude_sectors).toContain("energy");
    expect(handleMail(mail("Avoid TSLA"), own, basePolicy(), c).policy.exclude_tickers).toContain("TSLA");
    expect(handleMail(mail("go short and use leverage"), own, basePolicy(), c).decisions[0].action).toBe("reject");
    expect(handleMail({ ...mail("pause"), from: own }, own, basePolicy(), c).ignored).toBeTruthy();
    expect(handleMail(mail("pause", { autoSubmitted: true }), own, basePolicy(), c).ignored).toBeTruthy();
  });
  it("'buy X' is only a watch-list hint, never an order", () => { const r = handleMail(mail("Buy NVDA today"), own, basePolicy(), c); expect(r.decisions[0].action).toBe("hint"); expect(r.policy.watchlist).toContain("NVDA"); });
  it("transport parsing", () => { expect(transportVerdict(null, "x.com")).toBe("unknown"); expect(transportVerdict("mx; spf=pass; dkim=pass header.i=@x.com", "x.com")).toBe("verified"); expect(transportVerdict("mx; dmarc=fail", "x.com")).toBe("failed"); });
  it("parses cap phrasing variants", () => { expect(parseIntents("Limit exposure to any one company to 7%")[0]).toMatchObject({ kind: "cap", pct: 7 }); });
});

const cal = toSessions(["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18"].map((date) => ({ date, open: "09:30", close: "16:00" })));
describe("sessions and exits", () => {
  it("session numbering: entry = 1", () => { expect(sessionNumber("2026-12-15", "2026-12-15", cal)).toBe(1); expect(sessionNumber("2026-12-15", "2026-12-17", cal)).toBe(3); });
  it("NY times are DST-correct (Dec = UTC-5)", () => { expect(cal[1].open.toISOString()).toBe("2026-12-15T14:30:00.000Z"); expect(cal[1].close.toISOString()).toBe("2026-12-15T21:00:00.000Z"); });
  const x = (n: number, minBeforeClose: number, o: Record<string, unknown> = {}) => ({ n, now: new Date(cal[3].close.getTime() - minBeforeClose * 60000), close: cal[3].close, lastDay: false, maxSessions: 3, flatten: false, breaker: false, c, ...o });
  it("planned exit on session 2 near close; not earlier", () => { expect(dueExit(x(2, 14))).toBe("planned"); expect(dueExit(x(2, 60))).toBeNull(); expect(dueExit(x(1, 14))).toBeNull(); });
  it("hard exit on session 3; overdue first; final flatten on last pilot day", () => { expect(dueExit(x(3, 29))).toBe("hard_max_hold"); expect(dueExit(x(4, 300))).toBe("overdue"); expect(dueExit(x(1, 19, { lastDay: true }))).toBe("final_flatten"); expect(dueExit(x(1, 100, { lastDay: true }))).toBeNull(); });
  it("tightened hold to 1 exits same day", () => expect(dueExit(x(1, 29, { maxSessions: 1 }))).toBe("hard_max_hold"));
});

const cand = (o: Partial<Candidate> = {}): Candidate => ({ symbol: "AAA", eventId: "1", catalyst: "guidance_raise", direction: "positive", confidence: 0.8, eventAgeHours: 2, price: 50, avgDollarVolume: 5e7, spreadPct: 0.1, chasePct: 1, relVolume: 2.5, tradable: true, usEquity: true, sources: [{ name: "company_wire", primary: true, credibility: 0.6 }], sector: "tech", recentlyTraded: false, ...o });
describe("gates and tiers", () => {
  it("clean candidate passes and scores into A/B", () => { expect(runGates(cand(), c, basePolicy()).pass).toBe(true); const s = score(cand()); expect(s.total).toBeGreaterThanOrEqual(55); });
  it("first failing gate is returned in order", () => {
    const r = runGates(cand({ tradable: false, price: 2, chasePct: 20 }), c, basePolicy()); expect(r.pass).toBe(false); if (!r.pass) expect(r.gate).toBe("G1-tradable");
    const r2 = runGates(cand({ chasePct: 9 }), c, basePolicy()); if (!r2.pass) expect(r2.gate).toBe("G5-chase");
    const r3 = runGates(cand({ sources: [{ name: "benzinga", primary: false, credibility: 0.5 }] }), c, basePolicy()); if (!r3.pass) expect(r3.gate).toBe("G8-corroboration");
  });
  it("policy exclusion and pause block", () => { expect(runGates(cand(), c, { ...basePolicy(), exclude_tickers: ["AAA"] }).pass).toBe(false); expect(runGates(cand(), c, { ...basePolicy(), pause_entries: true }).pass).toBe(false); });
  it("tier logic: disagree never trades; A needs agree", () => { expect(tier(90, "disagree", c)).toBe("none"); expect(tier(90, "uncertain", c)).toBe("B"); expect(tier(90, "agree", c)).toBe("A"); expect(tier(50, "agree", c)).toBe("none"); });
  it("old events are rejected", () => { const r = runGates(cand({ eventAgeHours: 30 }), c, basePolicy()); expect(r.pass).toBe(false); });
});

describe("report", () => {
  it("quiet day says nothing was done and why", () => {
    const r = renderReport({ forSession: "2026-12-15", generatedAt: "x", nav: 100000, cash: 100000, startCash: 100000, dayPnl: 0, bought: [], sold: [], open: [], rejectedCount: 3, topRejections: [{ symbol: "ZZ", gate: "G5-chase", reason: "moved 9%" }], completed: 0, target: 20, paceNote: "n", llmCostToday: 0.1, infraCostToday: 0, policyChanges: [], incidents: [], dashboardUrl: "https://d", lastSessionOfPilot: false, sessionsLeft: 4 });
    expect(r.text).toContain("NOTHING WAS TRADED"); expect(r.text).toContain("G5-chase"); expect(r.subject).toContain("no trades");
  });
});

describe("llm wrapper fails closed", () => {
  const mk = (replies: string[], spent = 0) => { const logs: any[] = []; let i = 0; return { logs, d: { apiKey: "k", budgetUsd: 1, spentToday: async () => spent, log: async (r: any) => { logs.push(r); }, fetchFn: (async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: replies[Math.min(i++, replies.length - 1)] }] } }], usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 50 } }))) as typeof fetch } }; };
  const good = JSON.stringify({ relevant: true, symbol: "AAA", catalyst: "guidance_raise", direction: "positive", confidence: 0.7, thesis: "t" });
  const o = { purpose: "triage", model: "gemini-3.5-flash-lite", system: "s", user: "u", schema: TriageSchema, maxTokens: 100 };
  it("returns validated JSON and logs cost", async () => { const m = mk([good]); const r = await callJson(m.d, o); expect(r?.symbol).toBe("AAA"); expect(m.logs[0].cost_usd).toBeGreaterThan(0); });
  it("one repair retry then success", async () => { const m = mk(["nope", good]); expect((await callJson(m.d, o))?.catalyst).toBe("guidance_raise"); expect(m.logs.length).toBe(2); });
  it("two invalid replies => null (no trade)", async () => expect(await callJson(mk(["x", "y"]).d, o)).toBeNull());
  it("budget exhausted => null without calling", async () => { const m = mk([good], 5); expect(await callJson(m.d, o)).toBeNull(); expect(m.logs[0].status).toBe("budget_stop"); });
});

describe("pacing and learning", () => {
  it("ladder advances with need but shortfall is only reported", () => { expect(pace(0, 0, 4).ladder).toBe(4); expect(pace(20, 3, 1).ladder).toBe(1); expect(pace(0, 0, 4).note).toMatch(/never relaxed/); });
  it("Beta update: wins raise and losses lower a source's weight", () => { const w = weight(update(PRIOR, abnormal(3, 0))); expect(w).toBeGreaterThan(weight(PRIOR)); expect(weight(update(PRIOR, abnormal(-3, 0)))).toBeLessThan(weight(PRIOR)); });
});

import { robustSpread } from "../supabase/functions/_shared/quality.ts";
describe("quote quality (fixtures from 15 Dec 2026 live observations)", () => {
  const now = Date.parse("2026-12-15T16:50:58Z");
  const tight = (ask: number, bid: number) => ({ ap: ask, bp: bid });
  const many = (n: number, ask: number, bid: number) => Array.from({ length: n }, () => tight(ask, bid));
  it("one transient wide IEX quote no longer fails a liquid name (DIS 2.21% instant vs 0.05% typical)", () => {
    const rec = [...many(9, 131.02, 130.95), tight(133.8, 130.9)];
    const r = robustSpread(rec, { ap: 133.8, bp: 130.9, t: "2026-12-15T16:50:56Z" }, tight(130.82, 130.78), now);
    expect(r.ok).toBe(true); expect(r.spreadPct).toBeLessThan(0.4);
  });
  it("persistently wide name still fails (CEG-style 3.8% IEX book, consolidated tight => uses the wider median)", () => {
    const r = robustSpread(many(10, 254.46, 245.02), { ap: 254.46, bp: 245.02, t: "2026-12-15T16:50:57Z" }, tight(243.61, 243.32), now);
    expect(r.ok).toBe(true); expect(r.spreadPct).toBeGreaterThan(0.4);
  });
  it("wide consolidated quote fails even when IEX looks tight", () => {
    const r = robustSpread(many(10, 100.02, 100.0), { ap: 100.02, bp: 100, t: "2026-12-15T16:50:57Z" }, tight(101, 100), now);
    expect(r.spreadPct).toBeGreaterThan(0.4);
  });
  it("too few samples or a stale latest quote fails closed", () => {
    expect(robustSpread(many(3, 10.01, 10), { ap: 10.01, bp: 10, t: "2026-12-15T16:50:57Z" }, undefined, now).ok).toBe(false);
    expect(robustSpread(many(10, 10.01, 10), { ap: 10.01, bp: 10, t: "2026-12-15T16:40:00Z" }, undefined, now).ok).toBe(false);
  });
});
