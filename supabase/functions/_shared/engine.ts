import { robustSpread } from "./quality.ts";
import { DateTime } from "luxon";
import { baseConfig, basePolicy, configHash, effective, type Config, type Policy } from "./config.ts";
import { Alpaca, type Order, type Position } from "./alpaca.ts";
import { addMin, dueExit, inWindow, lastSessionOfPilot, sessionNumber, toSessions, type Session } from "./sessions.ts";
import { runGates, score, tier, type Candidate } from "./gates.ts";
import { breaker, sizeEntry, trimShares, type Pos } from "./risk.ts";
import { callJson, MailSchema, ReviewSchema, SYSTEM_MAIL, SYSTEM_REVIEW, SYSTEM_TRIAGE, TriageSchema, type LlmDeps } from "./llm.ts";
import { loadCikMap, prefilter, recent8K, sanitize, sourceName } from "./news.ts";
import { ackText, applyPatch, decide, handleMail, parseIntents, type InboundMail, type Intent } from "./policy.ts";
import { PRIOR, abnormal, update, weight } from "./learning.ts";
import { pace } from "./pacing.ts";
import { fallbackReport, renderReport, type ReportData, type TradeRow } from "./report.ts";

// deno-lint-ignore no-explicit-any
type DB = any;
export interface MailPort { send(to: string, subject: string, text: string, html?: string): Promise<void>; fetchUnseen(): Promise<(InboundMail & { messageId: string })[]> }
export interface Deps { db: DB; alp: Alpaca; env: { get(k: string): string | undefined }; now: () => Date; mail?: MailPort; fetchFn?: typeof fetch }

const N = (x: unknown) => Number(x ?? 0);
const r2 = (x: number) => Math.round(x * 100) / 100;
const flat = (os: Order[]): Order[] => os.flatMap((o) => [o, ...(o.legs ?? [])]);

export class Engine {
  cfg!: Config; policy!: Policy; sessions: Session[] = []; today = ""; incidents: string[] = [];
  constructor(public d: Deps) {}
  get db() { return this.d.db; }
  nyDate(t: Date) { return DateTime.fromJSDate(t, { zone: "America/New_York" }).toISODate()!; }

  // ---------- infra helpers ----------
  async once(key: string, fn: () => Promise<unknown>): Promise<boolean> {
    const { error } = await this.db.from("job_runs").insert({ key, status: "running" });
    if (error) {
      if (error.code !== "23505") throw new Error(error.message);
      const { data } = await this.db.from("job_runs").select("status,detail").eq("key", key).single();
      const attempts = Number(data?.detail?.attempts ?? 1);
      if (data?.status !== "failed" || attempts >= 3) return false;
      await this.db.from("job_runs").update({ status: "running", detail: { attempts: attempts + 1 } }).eq("key", key);
    }
    try { const detail = await fn(); await this.db.from("job_runs").update({ status: "done", ts: this.d.now().toISOString(), detail: detail ?? {} }).eq("key", key); return true; }
    catch (e) { await this.db.from("job_runs").update({ status: "failed", detail: { error: String(e), attempts: 1 } }).eq("key", key); await this.fresh(key.split(":")[0], false, String(e)); return false; }
  }
  async fresh(source: string, ok: boolean, err?: string, backoffMin = 0) {
    const now = this.d.now().toISOString();
    const row: Record<string, unknown> = { source }; if (ok) row.last_ok = now; else { row.last_error = (err ?? "").slice(0, 300); row.last_error_at = now; if (backoffMin) row.backoff_until = new Date(this.d.now().getTime() + backoffMin * 60000).toISOString(); }
    await this.db.from("freshness").upsert(row, { onConflict: "source" });
    if (!ok) this.incidents.push(`${source}: ${(err ?? "").slice(0, 120)}`);
  }
  async log(kind: string, summary: unknown) { await this.db.from("cycle_log").insert({ kind, summary }); }
  async spentToday(): Promise<number> { const { data } = await this.db.from("llm_calls").select("cost_usd").eq("session_date", this.today); return (data ?? []).reduce((s: number, r: { cost_usd: number }) => s + N(r.cost_usd), 0); }
  async callsToday(purpose: string): Promise<number> { const { count } = await this.db.from("llm_calls").select("id", { count: "exact", head: true }).eq("session_date", this.today).eq("purpose", purpose); return count ?? 0; }
  llm(): LlmDeps | null {
    const k = this.d.env.get("GEMINI_API_KEY"); if (!k) return null;
    return { apiKey: k, budgetUsd: this.cfg.llm.daily_budget_usd, fetchFn: this.d.fetchFn, spentToday: () => this.spentToday(), log: async (row) => { await this.db.from("llm_calls").insert({ ...row, session_date: this.today }); } };
  }

  // ---------- main tick ----------
  async tick(): Promise<Record<string, unknown>> {
    const now = this.d.now(); this.incidents = [];
    await this.db.from("heartbeat").upsert({ id: 1, ts: now.toISOString() });
    // config freeze + policy
    const { data: cs } = await this.db.from("config_state").select("hash").eq("id", 1).maybeSingle();
    const h = await configHash(baseConfig);
    if (!cs) await this.db.from("config_state").insert({ id: 1, hash: h, config: baseConfig });
    else if (cs.hash !== h) throw new Error("CONFIG_FROZEN: config changed after go-live; refusing to run (redeploy matches frozen hash or reset deliberately)");
    const { data: pv } = await this.db.from("policy_versions").select("policy").order("v", { ascending: false }).limit(1).maybeSingle();
    this.policy = pv?.policy ?? basePolicy(); this.cfg = effective(baseConfig, this.policy);
    const clock = await this.d.alp.clock();
    this.today = this.nyDate(now);
    const cal = await this.d.alp.calendar(DateTime.fromISO(this.today).minus({ days: 10 }).toISODate()!, DateTime.fromISO(this.today).plus({ days: 10 }).toISODate()!);
    this.sessions = toSessions(cal);
    const sess = this.sessions.find((s) => s.date === this.today);
    const out: Record<string, unknown> = { today: this.today, open: clock.is_open };

    await this.safe("mail", () => this.processMail());
    const acct = await this.d.alp.account(); const poss = await this.d.alp.positions();
    await this.snapshot(acct, poss, now);
    await this.safe("outbox", () => this.flushOutbox());
    await this.safe("report", () => this.reportJobs(now, acct));
    if (sess && inWindow(this.today, baseConfig)) {
      if (now >= addMin(sess.open, -300) && now <= sess.close) {
        const slot = Math.floor(now.getTime() / 300000);
        await this.safe("ingest", () => this.once(`ingest:${this.today}:${slot}`, () => this.ingest(now)));
      }
      if (clock.is_open) {
        await this.safe("reconcile", () => this.reconcile(acct, poss, sess, now));
        await this.safe("exits", () => this.exits(acct, poss, sess, now));
        const lastDay = lastSessionOfPilot(this.today, this.sessions, baseConfig);
        for (const off of this.cfg.schedule.decide_offsets_min_after_open.concat(this.extraSlots(sess, now))) {
          if (now >= addMin(sess.open, off) && now < addMin(sess.close, -(lastDay ? 60 : 45))) await this.safe("decide", () => this.once(`decide:${this.today}:${off}`, () => this.decideCycle(acct, poss, sess, now)));
        }
      }
    }
    await this.safe("wrapup", () => this.wrapup(now, acct));
    await this.log("tick", { ...out, incidents: this.incidents });
    return { ...out, incidents: this.incidents };
  }
  extraSlots(s: Session, now: Date): number[] { // ladder W3/W4 adds half-hourly decision slots (where we look, never the gates)
    const mins = Math.floor((now.getTime() - s.open.getTime()) / 60000);
    return this.paceLadder >= 3 && mins > 0 ? [Math.floor(mins / 30) * 30] : [];
  }
  paceLadder = 1;
  async safe(name: string, fn: () => Promise<unknown>) { try { await fn(); await this.fresh(name, true); } catch (e) { await this.fresh(name, false, String((e as Error).message ?? e)); } }

  async snapshot(acct: { cash: string; equity: string }, poss: Position[], now: Date) {
    const slot = new Date(Math.floor(now.getTime() / 300000) * 300000).toISOString();
    await this.db.from("nav_snapshots").upsert({ ts: slot, nav: N(acct.equity), cash: N(acct.cash), positions: poss.map((p) => ({ s: p.symbol, q: N(p.qty), v: N(p.market_value) })) }, { onConflict: "ts", ignoreDuplicates: true });
  }

  // ---------- news ingest + triage ----------
  async ingest(now: Date) {
    const { data: fr } = await this.db.from("freshness").select("backoff_until").eq("source", "alpaca_news").maybeSingle();
    if (fr?.backoff_until && new Date(fr.backoff_until) > now) return { skipped: "backoff" };
    let news; try { news = (await this.d.alp.news(new Date(now.getTime() - 24 * 3600e3).toISOString(), 50)).news; await this.fresh("alpaca_news", true); }
    catch (e) { const st = (e as { status?: number }).status; await this.fresh("alpaca_news", false, String(e), st === 429 ? 30 : 0); throw e; }
    let kept = 0, dropped = 0, triaged = 0;
    const llm = this.llm();
    for (const n of news) {
      const pf = prefilter({ ...n, summary: n.summary ?? "" });
      if (!pf.keep) { dropped++; continue; }
      const { data: ev } = await this.db.from("events").upsert({ source: "alpaca_news", ext_id: String(n.id), headline: sanitize(n.headline, 300), summary: sanitize(n.summary ?? "", 800), url: n.url, symbols: n.symbols, published_at: n.created_at, raw: { source: n.source, author: n.author } }, { onConflict: "source,ext_id" }).select("id").single();
      const { count } = await this.db.from("decisions").select("id", { count: "exact", head: true }).eq("event_id", ev.id);
      if (count) continue; kept++;
      if (!llm) { kept--; continue; } // outage of the model key must not permanently reject news: retry next cycle
      if ((await this.callsToday("triage")) >= this.cfg.llm.max_triage_per_day) { await this.db.from("decisions").insert({ event_id: ev.id, session_date: this.today, symbol: n.symbols[0], stage: "triage", status: "rejected", first_gate: "T0-budget", reason: "triage call cap reached" }); continue; }
      const tr = await callJson(llm, { purpose: "triage", model: this.d.env.get("MODEL_TRIAGE") ?? "gemini-3.5-flash-lite", system: SYSTEM_TRIAGE, user: `Symbols: ${n.symbols.join(",")}\nHeadline: ${sanitize(n.headline, 300)}\nSummary: ${sanitize(n.summary ?? "", 800)}`, schema: TriageSchema, maxTokens: this.cfg.llm.max_tokens });
      triaged++;
      if (!tr) { await this.db.from("decisions").insert({ event_id: ev.id, session_date: this.today, symbol: n.symbols[0], stage: "triage", status: "rejected", first_gate: "T1-model-failed", reason: "classifier unavailable or invalid JSON (fail closed)" }); continue; }
      const sym = tr.symbol && n.symbols.includes(tr.symbol) ? tr.symbol : null;
      const ok = tr.relevant && sym && tr.direction === "positive" && tr.catalyst !== "other";
      await this.db.from("decisions").insert({ event_id: ev.id, session_date: this.today, symbol: sym ?? n.symbols[0], stage: "triage", status: ok ? "pending" : "rejected", first_gate: ok ? null : "T1-not-actionable", reason: ok ? null : `classifier: relevant=${tr.relevant} ${tr.catalyst}/${tr.direction}`, catalyst: tr.catalyst, thesis: tr.thesis, evidence: { triage: tr, sector: tr.sector } });
    }
    return { fetched: news.length, kept, dropped, triaged };
  }

  // ---------- decision cycle ----------
  async decideCycle(acct: { cash: string; equity: string }, poss: Position[], sess: Session, now: Date) {
    const nav = N(acct.equity), cash = N(acct.cash);
    const { data: pend } = await this.db.from("decisions").select("*, events(*)").eq("status", "pending").order("created_at");
    const { data: cashRow } = await this.db.from("nav_snapshots").select("nav").gte("ts", `${this.today}T00:00:00Z`).order("ts").limit(1);
    const brk = breaker(nav, N(cashRow?.[0]?.nav ?? nav), this.cfg.account.starting_cash_usd, this.cfg);
    if (!pend?.length) return { pending: 0 };
    const syms = [...new Set<string>(pend.map((p: { symbol: string }) => p.symbol))];
    const start = DateTime.fromISO(this.today).minus({ days: 40 }).toISODate()!;
    const [snaps, bars, delayed] = await Promise.all([this.d.alp.snapshots(syms), this.d.alp.bars(syms, start).catch(() => ({ bars: {} as Record<string, never[]> })), this.d.alp.snapshots(syms, "delayed_sip").catch(() => ({}))]);
    const { data: openT } = await this.db.from("trades").select("*").in("status", ["pending", "open", "exiting"]);
    const { data: newT } = await this.db.from("trades").select("decision_id").eq("entry_session", this.today);
    let newToday = newT?.length ?? 0;
    const positions: Pos[] = poss.map((p) => { const t = (openT ?? []).find((x: { symbol: string }) => x.symbol === p.symbol); return { symbol: p.symbol, qty: N(p.qty), price: N(p.current_price), stopPct: N(t?.stop_pct ?? 3), sector: t?.sector ?? p.symbol }; });
    let pendingBuys = ((await this.d.alp.orders("open")).filter((o) => o.side === "buy")).reduce((s, o) => s + N(o.qty) * N(o.limit_price ?? 0), 0);
    const results: unknown[] = []; const askBy: Record<string, number> = {};
    const scored: { dec: any; cand: Candidate; sc: ReturnType<typeof score>; atr: number }[] = [];
    let cik: Record<string, number> | null = null;
    for (const dec of pend) {
      const rej = async (gate: string, reason: string, extra: Record<string, unknown> = {}) => { await this.db.from("decisions").update({ status: "rejected", first_gate: gate, reason, ...extra }).eq("id", dec.id); results.push({ s: dec.symbol, gate, reason }); };
      const sym: string = dec.symbol, ev = dec.events;
      const sn = (snaps as Record<string, { latestTrade?: { p: number }; latestQuote?: { ap: number; bp: number }; dailyBar?: { c: number; v: number }; prevDailyBar?: { c: number; v: number } }>)[sym]; const bs = bars.bars?.[sym] ?? [];
      if (!sn?.latestTrade || bs.length < 15) { await rej("G0-data", "no quote or fewer than 15 daily bars"); continue; }
      const asset = await this.d.alp.asset(sym);
      const price = sn.latestTrade.p, ask = sn.latestQuote?.ap ?? 0, bid = sn.latestQuote?.bp ?? 0; askBy[sym] = ask;
      const trs = bs.slice(-15).map((b, i, a) => i === 0 ? b.h - b.l : Math.max(b.h - b.l, Math.abs(b.h - a[i - 1].c), Math.abs(b.l - a[i - 1].c))).slice(1);
      const atrPct = trs.reduce((s, x) => s + x, 0) / trs.length / price * 100;
      const adv = bs.slice(-20).reduce((s, b) => s + b.c * b.v, 0) / Math.min(20, bs.length);
      const prevClose = sn.prevDailyBar?.c ?? bs[bs.length - 1].c;
      const elapsed = Math.max(0.05, Math.min(1, (now.getTime() - sess.open.getTime()) / (sess.close.getTime() - sess.open.getTime())));
      const avgIexVol = (bs.slice(-20).reduce((s, b) => s + b.v, 0) / Math.min(20, bs.length)) * 0.03; // IEX ~3% of consolidated volume (assumption [A])
      const relVol = ((sn.dailyBar?.v ?? 0) / Math.max(1, avgIexVol)) / elapsed;
      const { data: stat } = await this.db.from("source_stats").select("a,b").eq("source", sourceName({ ...ev, symbols: ev.symbols, source: ev.raw?.source ?? "", created_at: ev.published_at, id: 0 })).eq("catalyst", dec.catalyst).maybeSingle();
      const sources = [{ name: sourceName({ ...ev, source: ev.raw?.source ?? "", created_at: ev.published_at, id: 0 }), primary: false, credibility: stat ? weight({ a: N(stat.a), b: N(stat.b), n: 0 }) : weight(PRIOR) }];
      if (/globenewswire|prnewswire|businesswire|sec\.gov/i.test(ev.url ?? "")) sources[0].primary = true;
      // other independent news about the same symbol in 18h = extra source (distinct names only)
      const { data: others } = await this.db.from("events").select("source,url").contains("symbols", [sym]).gte("published_at", new Date(now.getTime() - 18 * 3600e3).toISOString()).neq("id", ev.id);
      for (const o of others ?? []) if (/globenewswire|prnewswire|businesswire/i.test(o.url ?? "")) sources.push({ name: "company_wire", primary: true, credibility: weight(PRIOR) });
      const ua = `AnchorlinePilot/1.0 (${this.d.env.get("SEC_CONTACT_EMAIL") ?? "contact-not-set"})`;
      const { data: fr } = await this.db.from("freshness").select("backoff_until").eq("source", "sec_edgar").maybeSingle();
      if (!(fr?.backoff_until && new Date(fr.backoff_until) > now) && !sources.some((s) => s.primary)) {
        try {
          if (!cik) { const kv = await this.db.from("kv").select("value,ts").eq("key", "cik_map").maybeSingle(); cik = kv.data?.value ?? await loadCikMap(ua, this.d.fetchFn); if (cik && !kv.data) await this.db.from("kv").upsert({ key: "cik_map", value: cik }); }
          if (cik) { const k = await recent8K(sym, cik, ua, DateTime.fromJSDate(now).minus({ days: 1 }).toISODate()!, this.d.fetchFn); if (k.blocked) await this.fresh("sec_edgar", false, "HTTP 403/429: backing off 30 min", 30); else if (k.found) sources.push({ name: "sec_8k", primary: true, credibility: 0.8 }); else await this.fresh("sec_edgar", true); }
        } catch (e) { await this.fresh("sec_edgar", false, String(e)); }
      }
      const rq = await this.d.alp.quotes(sym, new Date(now.getTime() - 10 * 60e3).toISOString()).catch(() => []);
      const rs = robustSpread(rq, sn.latestQuote, (delayed as Record<string, { latestQuote?: { ap: number; bp: number } }>)[sym]?.latestQuote, now.getTime());
      if (!rs.ok) { await rej("G0-data", `quote quality: ${rs.why}`); continue; }
      const { data: recent } = await this.db.from("trades").select("entry_session").eq("symbol", sym).gte("entry_session", DateTime.fromISO(this.today).minus({ days: 10 }).toISODate()!);
      const cand: Candidate = { symbol: sym, eventId: String(ev.id), catalyst: dec.catalyst, direction: "positive", confidence: dec.evidence?.triage?.confidence ?? 0, eventAgeHours: (now.getTime() - new Date(ev.published_at).getTime()) / 3600e3, price, avgDollarVolume: adv, spreadPct: rs.spreadPct, chasePct: Math.max(0, (price - prevClose) / prevClose * 100), relVolume: relVol, tradable: !!asset?.tradable && asset.status === "active", usEquity: asset?.class === "us_equity" && ["NYSE", "NASDAQ", "AMEX", "ARCA", "BATS"].includes(asset.exchange), sources, sector: dec.evidence?.sector ?? "unknown", recentlyTraded: (recent?.length ?? 0) > 0 };
      const g = runGates(cand, this.cfg, this.policy);
      if (!g.pass) { await rej(g.gate, g.reason, { evidence: { ...dec.evidence, candidate: cand } }); continue; }
      if (brk !== "none" || this.policy.flatten_now) { await rej("B-breaker", `entries blocked: breaker=${brk} flatten=${this.policy.flatten_now}`); continue; }
      const sc = score(cand);
      if (sc.total < this.cfg.scoring.tier_b) { await rej("S-score", `score ${sc.total} below ${this.cfg.scoring.tier_b}`, { score: sc.total, score_parts: sc.parts, evidence: { ...dec.evidence, candidate: cand } }); continue; }
      scored.push({ dec, cand, sc, atr: atrPct });
    }
    scored.sort((a, b) => b.sc.total - a.sc.total);
    const llm = this.llm();
    for (const { dec, cand, sc, atr } of scored) {
      const rej = async (gate: string, reason: string, extra: Record<string, unknown> = {}) => { await this.db.from("decisions").update({ status: "rejected", first_gate: gate, reason, score: sc.total, score_parts: sc.parts, ...extra }).eq("id", dec.id); results.push({ s: dec.symbol, gate, reason }); };
      // V2 blind reviewer (fail closed)
      let verdict: "agree" | "uncertain" | "disagree" = "disagree"; let review = null;
      if (llm && (await this.callsToday("review")) < this.cfg.llm.max_review_per_day) {
        review = await callJson(llm, { purpose: "review", model: this.d.env.get("MODEL_VERIFY") ?? "gemini-3.5-flash", system: SYSTEM_REVIEW, user: `Ticker ${cand.symbol}. Claimed catalyst class: ${cand.catalyst}.\nHeadline: ${dec.events.headline}\nSummary: ${dec.events.summary}\nSources: ${cand.sources.map((s) => s.name).join(", ")}\nMarket: price ${cand.price}, move today ${cand.chasePct.toFixed(1)}%, spread ${cand.spreadPct.toFixed(2)}%`, schema: ReviewSchema, maxTokens: this.cfg.llm.max_tokens });
        if (review) verdict = review.verdict;
      }
      if (!review) { await rej("G12-verification", "reviewer unavailable/invalid: fail closed", { verdict: "none" }); continue; }
      const tr = tier(sc.total, verdict, this.cfg);
      if (tr === "none") { await rej("G12-verification", `verdict ${verdict} (${review.reason})`, { verdict, tier: "none" }); continue; }
      const sz = sizeEntry({ nav, cash, pendingBuys, price: cand.price, atrPct: atr, tier: tr, sizeMultiplier: this.policy.size_multiplier, sector: cand.sector, symbol: cand.symbol, positions, newToday }, this.cfg);
      if (!sz.ok) { await rej(sz.gate, sz.reason, { verdict, tier: tr }); continue; }
      const evidence = { ...dec.evidence, candidate: cand, review, snapshot: { headline: dec.events.headline, summary: dec.events.summary, url: dec.events.url, fetched_at: now.toISOString() } };
      await this.db.from("decisions").update({ status: "approved", score: sc.total, score_parts: sc.parts, tier: tr, verdict, evidence }).eq("id", dec.id);
      const ask = r2(Math.max(askBy[cand.symbol] || 0, cand.price) * 1.001 + 0.005); // marketable limit: ask + 0.1%
      await this.db.from("trades").insert({ decision_id: dec.id, symbol: cand.symbol, qty: sz.shares, entry_session: this.today, stop_price: sz.stopPrice, tp_price: sz.tpPrice, stop_pct: sz.stopPct, status: "pending", source: cand.sources[0].name, catalyst: cand.catalyst, tier: tr, thesis: dec.thesis, evidence_url: dec.events.url, sector: cand.sector });
      try {
        const o = await this.d.alp.submit({ symbol: cand.symbol, qty: String(sz.shares), side: "buy", type: "limit", limit_price: String(ask), time_in_force: "day", client_order_id: dec.id });
        await this.db.from("trades").update({ entry_order_id: o.id }).eq("decision_id", dec.id);
        newToday++; pendingBuys += sz.shares * ask; positions.push({ symbol: cand.symbol, qty: sz.shares, price: cand.price, stopPct: sz.stopPct, sector: cand.sector });
        await this.settleEntry(dec.id, 6);
        results.push({ s: dec.symbol, ordered: sz.shares });
      } catch (e) { await this.db.from("trades").update({ status: "failed" }).eq("decision_id", dec.id); await this.db.from("decisions").update({ status: "rejected", first_gate: "X-order", reason: String(e).slice(0, 200) }).eq("id", dec.id); }
    }
    return { pending: pend.length, results, ladder: this.paceLadder };
  }

  /** Poll the entry order for a short time; as soon as it fills, arm the protective OCO for the filled quantity. */
  async settleEntry(decisionId: string, tries: number) {
    for (let i = 0; i < tries; i++) {
      const o = await this.d.alp.orderByClientId(decisionId);
      if (o && N(o.filled_qty) > 0 && (o.status === "filled" || i === tries - 1)) { await this.armProtection(decisionId, o); return; }
      if (o && ["canceled", "expired", "rejected"].includes(o.status)) break;
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
  async armProtection(decisionId: string, entry: Order) {
    const { data: t } = await this.db.from("trades").select("*").eq("decision_id", decisionId).single();
    const q = Math.floor(N(entry.filled_qty)); if (q < 1) return;
    const px = N(entry.filled_avg_price);
    const stopPct = N(t.stop_pct), tpPct = (N(t.tp_price) / (px || 1) - 1) * 100;
    const stop = r2(px * (1 - stopPct / 100)), tp = r2(px * (1 + Math.max(tpPct, stopPct) / 100));
    if (entry.status !== "filled") await this.d.alp.cancel(entry.id); // cancel unfilled remainder
    const p = await this.d.alp.submit({ symbol: t.symbol, qty: String(q), side: "sell", type: "limit", time_in_force: "gtc", order_class: "oco", take_profit: { limit_price: String(tp) }, stop_loss: { stop_price: String(stop) }, client_order_id: `${decisionId}-oco-${q}` });
    await this.db.from("trades").update({ qty: q, entry_price: px, entry_time: entry.filled_at ?? this.d.now().toISOString(), stop_price: stop, tp_price: tp, protect_order_id: p.id, protected_at: this.d.now().toISOString(), status: "open" }).eq("decision_id", decisionId);
  }

  // ---------- reconcile / watchdog / exits ----------
  async reconcile(acct: { equity: string }, poss: Position[], sess: Session, now: Date) {
    const { data: trades } = await this.db.from("trades").select("*").in("status", ["pending", "open", "exiting"]);
    if (!trades?.length) return;
    const open = await this.d.alp.orders("open"); const fo = flat(open);
    const nav = N(acct.equity);
    for (const t of trades) {
      const pos = poss.find((p) => p.symbol === t.symbol);
      if (t.status === "pending") {
        const o = await this.d.alp.orderByClientId(t.decision_id);
        if (o && N(o.filled_qty) > 0) { if (o.status === "filled" || now.getTime() - new Date(o.submitted_at ?? now).getTime() > this.cfg.schedule.fill_timeout_min * 60000) await this.armProtection(t.decision_id, o); }
        else if (o && ["canceled", "expired", "rejected"].includes(o.status)) await this.db.from("trades").update({ status: "cancelled" }).eq("decision_id", t.decision_id);
        else if (o && now.getTime() - new Date(o.submitted_at ?? now).getTime() > this.cfg.schedule.fill_timeout_min * 60000) { await this.d.alp.cancel(o.id); await this.db.from("trades").update({ status: "cancelled" }).eq("decision_id", t.decision_id); }
        continue;
      }
      if (!pos) { await this.closeOut(t, sess); continue; }
      // watchdog: a full-quantity protective sell must exist
      const q = N(pos.qty);
      const prot = fo.filter((o) => o.symbol === t.symbol && o.side === "sell" && ["new", "accepted", "held", "pending_new", "partially_filled"].includes(o.status));
      const covered = prot.some((o) => (o.type === "stop" || o.type === "stop_limit") && N(o.qty) >= q) || prot.some((o) => o.legs?.some((l) => l.type === "stop" && N(l.qty) >= q));
      if (t.status === "open" && !covered) {
        for (const o of prot) await this.d.alp.cancel(o.id);
        await new Promise((r) => setTimeout(r, 1200));
        const px = N(t.entry_price) || N(pos.avg_entry_price);
        const stop = r2(Math.min(N(t.stop_price) || px * 0.97, N(pos.current_price) * 0.995));
        const p = await this.d.alp.submit({ symbol: t.symbol, qty: String(q), side: "sell", type: "limit", time_in_force: "gtc", order_class: "oco", take_profit: { limit_price: String(r2(Math.max(N(t.tp_price), N(pos.current_price) * 1.005))) }, stop_loss: { stop_price: String(stop) }, client_order_id: `${t.decision_id}-rearm-${now.getTime()}` });
        await this.db.from("trades").update({ protect_order_id: p.id, qty: q }).eq("decision_id", t.decision_id);
        await this.log("stop_rearm", { symbol: t.symbol, qty: q }); this.incidents.push(`stop re-armed for ${t.symbol}`);
      }
      // trim rule (single name above 0.90*C)
      const ts = trimShares(N(pos.market_value), N(pos.current_price), q, nav, this.cfg);
      if (ts > 0 && t.status === "open") { for (const o of prot) await this.d.alp.cancel(o.id); await this.d.alp.submit({ symbol: t.symbol, qty: String(ts), side: "sell", type: "market", time_in_force: "day", client_order_id: `${t.decision_id}-trim-${now.getTime()}` }); await this.log("trim", { symbol: t.symbol, shares: ts }); }
    }
  }
  async closeOut(t: any, sess: Session) {
    const closed = flat(await this.d.alp.orders("closed", 100)).filter((o) => o.symbol === t.symbol && o.side === "sell" && o.status === "filled" && N(o.filled_qty) > 0 && (!t.entry_time || new Date(o.filled_at ?? 0) >= new Date(t.entry_time)));
    if (!closed.length) return; // fills not visible yet: try next tick
    const qty = closed.reduce((s, o) => s + N(o.filled_qty), 0), px = closed.reduce((s, o) => s + N(o.filled_qty) * N(o.filled_avg_price), 0) / qty;
    const last = closed.sort((a, b) => +new Date(b.filled_at ?? 0) - +new Date(a.filled_at ?? 0))[0];
    const reason = t.status === "exiting" ? t.exit_reason : last.type === "stop" || last.type === "stop_limit" ? "stop" : last.type === "limit" ? "take_profit" : "exit";
    const entry = N(t.entry_price), ret = (px / entry - 1) * 100, pnl = (px - entry) * N(t.qty);
    await this.db.from("trades").update({ status: "closed", exit_reason: reason, exit_price: r2(px), exit_time: last.filled_at, pnl: r2(pnl), ret_pct: Math.round(ret * 100) / 100 }).eq("decision_id", t.decision_id);
    // learning: update (source, catalyst) vs SPY over the hold (approximation: SPY daily close entry-1 -> exit day)
    try {
      const spy = (await this.d.alp.bars(["SPY"], DateTime.fromISO(t.entry_session).minus({ days: 5 }).toISODate()!)).bars.SPY ?? [];
      const a = [...spy].reverse().find((b) => b.t.slice(0, 10) < t.entry_session), b = spy[spy.length - 1];
      const spyRet = a && b ? (b.c / a.c - 1) * 100 : 0;
      const { data: s } = await this.db.from("source_stats").select("*").eq("source", t.source).eq("catalyst", t.catalyst).maybeSingle();
      const nx = update({ a: N(s?.a ?? PRIOR.a), b: N(s?.b ?? PRIOR.b), n: N(s?.n ?? 0) }, abnormal(ret, spyRet));
      await this.db.from("source_stats").upsert({ source: t.source, catalyst: t.catalyst, a: nx.a, b: nx.b, n: nx.n }, { onConflict: "source,catalyst" });
    } catch (e) { await this.log("learning_skip", { error: String(e) }); }
  }
  async exits(acct: { equity: string }, poss: Position[], sess: Session, now: Date) {
    const { data: trades } = await this.db.from("trades").select("*").in("status", ["open", "exiting"]);
    if (!trades?.length) return;
    const lastDay = lastSessionOfPilot(this.today, this.sessions, baseConfig);
    const nav = N(acct.equity);
    const { data: first } = await this.db.from("nav_snapshots").select("nav").gte("ts", `${this.today}T00:00:00Z`).order("ts").limit(1);
    const brk = breaker(nav, N(first?.[0]?.nav ?? nav), this.cfg.account.starting_cash_usd, this.cfg) !== "none";
    for (const t of trades) {
      const pos = poss.find((p) => p.symbol === t.symbol); if (!pos) continue;
      const n = sessionNumber(t.entry_session, this.today, this.sessions);
      const why = dueExit({ n, now, close: sess.close, lastDay, maxSessions: this.policy.max_sessions, flatten: this.policy.flatten_now, breaker: brk, c: this.cfg });
      if (!why) continue;
      const open = flat(await this.d.alp.orders("open")).filter((o) => o.symbol === t.symbol && o.side === "sell");
      for (const o of open) await this.d.alp.cancel(o.id);
      await new Promise((r) => setTimeout(r, 1000));
      try { await this.d.alp.submit({ symbol: t.symbol, qty: String(Math.floor(N(pos.qty))), side: "sell", type: "market", time_in_force: "day", client_order_id: `${t.decision_id}-exit-${why}` }); }
      catch (e) { if (!String(e).includes("client_order_id")) throw e; }
      await this.db.from("trades").update({ status: "exiting", exit_reason: why }).eq("decision_id", t.decision_id);
      await this.log("exit", { symbol: t.symbol, why, session_no: n });
    }
  }

  // ---------- email ----------
  async processMail() {
    if (!this.d.mail) return;
    const own = this.d.env.get("MAIL_ADDRESS") ?? "";
    let msgs; try { msgs = await this.d.mail.fetchUnseen(); await this.fresh("mail_in", true); } catch (e) { await this.fresh("mail_in", false, String(e)); return; }
    for (const m of msgs) {
      const { error } = await this.db.from("emails").insert({ message_id: m.messageId, from_addr: m.from, subject: m.subject, body: m.body.slice(0, 5000), auth_results: m.authResults });
      if (error) continue; // already stored => processed once
      let r = handleMail(m, own, this.policy, baseConfig);
      if (!r.ignored && r.role !== "other" && r.decisions.every((x) => x.intent.kind === "unknown")) { // LLM parser fallback, whitelist + code-computed direction
        const llm = this.llm();
        const p = llm ? await callJson(llm, { purpose: "mail_parse", model: this.d.env.get("MODEL_TRIAGE") ?? "gemini-3.5-flash-lite", system: SYSTEM_MAIL, user: sanitize(`${m.subject}\n${m.body}`, 3000), schema: MailSchema, maxTokens: 300 }) : null;
        if (p) {
          const ints: Intent[] = p.intents.map((i): Intent => {
            const v = i.value;
            switch (i.kind) { case "cap": return { kind: "cap", pct: Number(v) }; case "hold": return { kind: "hold", sessions: Number(v) }; case "gross": return { kind: "gross", pct: Number(v) }; case "per_day": return { kind: "per_day", n: Number(v) };
              case "exclude_sector": return { kind: "exclude_sector", v: String(v) }; case "exclude_ticker": return { kind: "exclude_ticker", v: String(v).toUpperCase() }; case "watch": return { kind: "watch", v: String(v).toUpperCase() };
              case "pause": case "resume": case "flatten": case "short": case "question": return { kind: i.kind }; default: return { kind: "unknown" }; } });
          let cur = this.policy; const decisions = ints.filter((i) => !(i.kind === "cap" || i.kind === "hold" || i.kind === "gross" || i.kind === "per_day") || Number.isFinite((i as { pct?: number; sessions?: number; n?: number }).pct ?? (i as { sessions?: number }).sessions ?? (i as { n?: number }).n)).map((i) => { const d = decide(i, cur, baseConfig, r.role, r.transport); if (d.action === "apply" || d.action === "hint") cur = applyPatch(cur, d.patch); return d; });
          if (decisions.length) r = { ...r, decisions, policy: cur };
        }
      }
      if (r.ignored) { await this.db.from("emails").update({ note: r.ignored, role: r.role, transport: r.transport }).eq("message_id", m.messageId); continue; }
      if (JSON.stringify(r.policy) !== JSON.stringify(this.policy)) {
        await this.db.from("policy_versions").insert({ policy: r.policy, patch: r.decisions.filter((d) => d.action === "apply" || d.action === "hint").map((d) => d.patch), email_message_id: m.messageId, note: r.decisions.map((d) => d.reason).join("; ") });
        this.policy = r.policy; this.cfg = effective(baseConfig, this.policy);
      }
      await this.db.from("emails").update({ role: r.role, transport: r.transport, decisions: r.decisions }).eq("message_id", m.messageId);
      const to = baseConfig.email.channel_address;
      await this.db.from("outbox").upsert({ kind: "ack", key: `ack:${m.messageId}`, to_addr: to, subject: `Re: ${m.subject}`.slice(0, 200), text_body: ackText(r) }, { onConflict: "key", ignoreDuplicates: true });
    }
  }
  async flushOutbox() {
    if (!this.d.mail) return;
    const { data } = await this.db.from("outbox").select("*").eq("status", "pending").lt("attempts", 8).order("id").limit(5);
    for (const o of data ?? []) {
      try { await this.d.mail.send(o.to_addr, o.subject, o.text_body, o.html_body ?? undefined); await this.db.from("outbox").update({ status: "sent", sent_at: this.d.now().toISOString(), attempts: o.attempts + 1 }).eq("id", o.id); await this.fresh("mail_out", true); }
      catch (e) { await this.db.from("outbox").update({ attempts: o.attempts + 1, last_error: String(e).slice(0, 200) }).eq("id", o.id); await this.fresh("mail_out", false, String(e)); }
    }
  }

  // ---------- reports ----------
  async reportJobs(now: Date, acct: { cash: string; equity: string }) {
    for (const s of this.sessions) {
      if (!inWindow(s.date, baseConfig)) continue;
      if (now >= addMin(s.open, -this.cfg.schedule.report_offset_min_before_open) && now <= s.close) await this.once(`report:${s.date}`, () => this.buildReport(s, now, acct, false));
    }
  }
  async wrapup(now: Date, acct: { cash: string; equity: string }) {
    const inw = this.sessions.filter((s) => inWindow(s.date, baseConfig)); const last = inw[inw.length - 1];
    if (last && now > addMin(last.close, 10)) await this.once(`wrapup:${last.date}`, () => this.buildReport(last, now, acct, true));
  }
  async headOk(url: string): Promise<boolean> { try { const r = await (this.d.fetchFn ?? fetch)(url, { method: "HEAD", redirect: "follow", signal: AbortSignal.timeout(6000) }); return r.status < 400; } catch { return false; } }
  async buildReport(s: Session, now: Date, acct: { cash: string; equity: string }, wrap: boolean) {
    const dash = this.d.env.get("DASHBOARD_URL") ?? "";
    const to = this.d.env.get("REPORT_TO") ?? baseConfig.email.channel_address;
    let rep; const idx = this.sessions.findIndex((x) => x.date === s.date);
    const prev = idx > 0 ? this.sessions[idx - 1].date : s.date;
    try {
      const { data: all } = await this.db.from("trades").select("*").neq("status", "failed").neq("status", "cancelled");
      const rows = await Promise.all((all ?? []).map(async (t: any): Promise<TradeRow & { _d: string }> => {
        const ev = `${dash}/evidence/${t.decision_id}`; const ok = t.evidence_url ? await this.headOk(t.evidence_url) : false;
        return { _d: (t.exit_time ?? t.entry_time ?? t.created_at ?? "").slice(0, 10), symbol: t.symbol, qty: t.qty, entry_price: t.entry_price ? N(t.entry_price) : null, exit_price: t.exit_price ? N(t.exit_price) : null, exit_reason: t.exit_reason, ret_pct: t.ret_pct != null ? N(t.ret_pct) : null, pnl: t.pnl != null ? N(t.pnl) : null, thesis: t.thesis ?? "", catalyst: t.catalyst, tier: t.tier, link: ok ? t.evidence_url : ev, evidenceLink: ev, status: t.status, entry_session: t.entry_session };
      }));
      const bought = rows.filter((t) => t.entry_session >= (wrap ? s.date : prev) && t.entry_session <= (wrap ? s.date : prev));
      const sold = rows.filter((t) => t.status === "closed" && (wrap ? t._d === s.date : t._d === prev));
      const completed = rows.filter((t) => t.status === "closed").length;
      const openT = rows.filter((t) => ["open", "exiting", "pending"].includes(t.status));
      const { data: rej } = await this.db.from("decisions").select("symbol,first_gate,reason").eq("status", "rejected").eq("session_date", prev).limit(40);
      const { data: pol } = await this.db.from("policy_versions").select("note,created_at").order("v", { ascending: false }).limit(5);
      const { data: llmc } = await this.db.from("llm_calls").select("cost_usd").eq("session_date", prev);
      const remaining = this.sessions.filter((x) => x.date >= s.date && inWindow(x.date, baseConfig)).length - (wrap ? 1 : 0);
      const pc = pace(completed, openT.length, Math.max(1, remaining)); this.paceLadder = pc.ladder;
      const { data: first } = await this.db.from("nav_snapshots").select("nav").order("ts", { ascending: false }).limit(300);
      const dayPnl = first?.length ? N(first[0].nav) - N(first[Math.min(first.length - 1, 288)].nav) : 0;
      const data: ReportData = { forSession: s.date, generatedAt: now.toISOString(), nav: N(acct.equity), cash: N(acct.cash), startCash: this.cfg.account.starting_cash_usd, dayPnl, bought, sold, open: openT, rejectedCount: rej?.length ?? 0, topRejections: (rej ?? []).map((r: any) => ({ symbol: r.symbol, gate: r.first_gate, reason: r.reason })), completed, target: 20, paceNote: pc.note, llmCostToday: (llmc ?? []).reduce((a: number, r: any) => a + N(r.cost_usd), 0), infraCostToday: this.cfg.infra.monthly_usd / 30, policyChanges: (pol ?? []).map((p: any) => `${p.created_at.slice(0, 16)}: ${p.note}`), incidents: await this.recentIncidents(), dashboardUrl: dash ? `${dash}` : "(dashboard URL not configured)", lastSessionOfPilot: wrap, sessionsLeft: remaining };
      rep = renderReport(data);
      if (wrap) rep.subject = `FINAL WRAP-UP — ${rep.subject}`;
    } catch (e) { rep = fallbackReport(s.date, String(e).slice(0, 120), dash); }
    await this.db.from("reports").upsert({ session_date: wrap ? `${s.date}` : s.date, subject: rep.subject, text_body: rep.text, html_body: rep.html }, { onConflict: "session_date" });
    await this.db.from("outbox").upsert({ kind: wrap ? "wrapup" : "report", key: `${wrap ? "wrapup" : "report"}:${s.date}`, to_addr: to, subject: rep.subject, text_body: rep.text, html_body: rep.html }, { onConflict: "key", ignoreDuplicates: true });
    return { subject: rep.subject };
  }
  async recentIncidents(): Promise<string[]> {
    const { data } = await this.db.from("freshness").select("source,last_error,last_error_at,last_ok").not("last_error", "is", null);
    const cutoff = Date.now() - 26 * 3600e3;
    return (data ?? []).filter((f: any) => new Date(f.last_error_at).getTime() > cutoff).map((f: any) => `${f.source}: ${f.last_error} (${f.last_error_at.slice(0, 16)}Z)`);
  }
}
