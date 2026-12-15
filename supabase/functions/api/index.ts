import { createClient } from "@supabase/supabase-js";
import { baseConfig } from "../_shared/config.ts";

const H = { "access-control-allow-origin": "*", "cache-control": "no-store", "x-robots-tag": "noindex" };
const N = (x: unknown) => Number(x ?? 0);
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...H, "content-type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: { ...H, "access-control-allow-headers": "*" } });
  const url = new URL(req.url);
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  if (url.searchParams.has("health")) { const { data } = await db.from("heartbeat").select("ts,note").eq("id", 1).maybeSingle(); return json({ ok: true, heartbeat: data }); }
  const ev = url.searchParams.get("evidence");
  if (ev) {
    const { data: d } = await db.from("decisions").select("id,symbol,session_date,status,first_gate,reason,catalyst,score,score_parts,tier,verdict,thesis,evidence,created_at,events(headline,summary,url,source,published_at)").eq("id", ev).maybeSingle();
    return d ? json({ evidence: d }) : json({ error: "not found" }, 404);
  }
  const token = url.searchParams.get("token") ?? "";
  const { data: tk } = await db.from("view_tokens").select("view,family_id").eq("token", token).maybeSingle();
  if (!tk) return json({ error: "invalid link" }, 404);

  const [{ data: snaps }, { data: trades }, { data: llm }, { data: fresh }, { data: hb }] = await Promise.all([
    db.from("nav_snapshots").select("ts,nav,cash,positions").order("ts", { ascending: true }).limit(5000),
    db.from("trades").select("*").neq("status", "failed").order("created_at", { ascending: false }),
    db.from("llm_calls").select("session_date,cost_usd,purpose,status"),
    db.from("freshness").select("*"),
    db.from("heartbeat").select("ts,note").eq("id", 1).maybeSingle(),
  ]);
  const series = (snaps ?? []).filter((_: unknown, i: number, a: unknown[]) => a.length < 600 || i % Math.ceil(a.length / 600) === 0).map((s: any) => ({ t: s.ts, nav: N(s.nav) }));
  const last = (snaps ?? []).at(-1) as any;
  const start = baseConfig.account.starting_cash_usd, nav = last ? N(last.nav) : start, cash = last ? N(last.cash) : start;
  const closed = (trades ?? []).filter((t: any) => t.status === "closed");
  const openT = (trades ?? []).filter((t: any) => ["open", "exiting", "pending"].includes(t.status));
  const wins = closed.filter((t: any) => N(t.pnl) > 0).length;
  const base = { generated_at: new Date().toISOString(), start, nav, cash, return_pct: (nav / start - 1) * 100, completed: closed.length, open: openT.length, win_rate: closed.length ? wins / closed.length : null, realized_pnl: closed.reduce((s: number, t: any) => s + N(t.pnl), 0), series, target: 20, pilot: baseConfig.pilot };
  const pub = (t: any) => ({ id: t.decision_id, symbol: t.symbol, qty: t.qty, entry: t.entry_price, exit: t.exit_price, exit_reason: t.exit_reason, ret_pct: t.ret_pct, pnl: t.pnl, status: t.status, entry_session: t.entry_session, entry_time: t.entry_time, exit_time: t.exit_time, tier: t.tier, catalyst: t.catalyst, thesis: t.thesis, news_url: t.evidence_url, stop: t.stop_price, tp: t.tp_price, stop_armed_at: t.protected_at });

  if (tk.view === "anand") return json({ view: "anand", ...base, best: [...closed].sort((a: any, b: any) => N(b.pnl) - N(a.pnl)).slice(0, 3).map(pub), worst: [...closed].sort((a: any, b: any) => N(a.pnl) - N(b.pnl)).slice(0, 3).map(pub) });
  if (tk.view === "family") {
    const fam = baseConfig.families.find((f) => f.id === tk.family_id) ?? baseConfig.families[0]; const sh = fam.share_pct / 100;
    return json({ view: "family", family: fam.name, share_pct: fam.share_pct, note: "Illustrative allocation: the brief gives no family split; each family's share is assumed fixed (config.families).", ...base, start: start * sh, nav: nav * sh, cash: cash * sh, realized_pnl: base.realized_pnl * sh, series: series.map((p: any) => ({ t: p.t, nav: p.nav * sh })), trades: (trades ?? []).slice(0, 60).map((t: any) => ({ ...pub(t), qty_share: Math.round(N(t.qty) * sh * 100) / 100, pnl: t.pnl != null ? N(t.pnl) * sh : null })) });
  }
  // karthik: full picture
  const [{ data: dec }, { data: pol }, { data: mails }, { data: jobs }, { data: reports }, { data: cl }] = await Promise.all([
    db.from("decisions").select("id,created_at,session_date,symbol,status,first_gate,reason,catalyst,score,tier,verdict,thesis").order("created_at", { ascending: false }).limit(150),
    db.from("policy_versions").select("v,created_at,note,policy").order("v", { ascending: false }).limit(20),
    db.from("emails").select("received_at,from_addr,subject,role,transport,decisions").order("received_at", { ascending: false }).limit(20),
    db.from("job_runs").select("key,status,ts").order("ts", { ascending: false }).limit(25),
    db.from("reports").select("session_date,subject,sent_at,created_at").order("session_date", { ascending: false }),
    db.from("config_state").select("hash,frozen_at").eq("id", 1).maybeSingle(),
  ]);
  const posVal = ((last?.positions ?? []) as any[]).map((p) => ({ s: p.s, v: N(p.v) }));
  const maxPos = posVal.reduce((m, p) => Math.max(m, p.v), 0);
  const noStop = openT.filter((t: any) => t.status === "open" && !t.protected_at).length;
  const compliance = [
    { rule: "Paper account only", ok: true, detail: "broker host guard enforced at startup (paper-api.alpaca.markets)" },
    { rule: "Single stock ≤ 10% of portfolio", ok: maxPos <= 0.1 * nav + 1, detail: `largest position ${nav ? (maxPos / nav * 100).toFixed(1) : "0"}% of NAV` },
    { rule: "Never out of cash (cash ≥ 10% NAV)", ok: cash >= 0.1 * nav, detail: `cash ${nav ? (cash / nav * 100).toFixed(1) : "100"}%` },
    { rule: "Every open position has a stop", ok: noStop === 0, detail: `${noStop} unprotected` },
    { rule: "Sold within 3 trading days", ok: !openT.some((t: any) => t.status === "open" && (Date.now() - new Date(t.entry_time ?? Date.now()).getTime()) > 5 * 86400000), detail: "checked by exit engine each minute" },
    { rule: "≥ 20 completed trades (target)", ok: closed.length >= 20, detail: `${closed.length}/20 completed; quality gates are never relaxed to chase this` },
  ];
  const today = new Date().toISOString().slice(0, 10);
  const cost = (llm ?? []).reduce((s: number, r: any) => s + N(r.cost_usd), 0);
  const byDay: Record<string, number> = {}; for (const r of llm ?? []) byDay[(r as any).session_date ?? "n/a"] = (byDay[(r as any).session_date ?? "n/a"] ?? 0) + N((r as any).cost_usd);
  const hbAge = hb ? (Date.now() - new Date(hb.ts).getTime()) / 1000 : null;
  return json({ view: "karthik", ...base, trades: (trades ?? []).map(pub), decisions: dec, compliance, policies: pol, emails: mails, jobs, reports, config: cl, costs: { total_llm_usd: cost, by_day: byDay, infra_per_day_usd: baseConfig.infra.monthly_usd / 30, today_llm_usd: byDay[today] ?? 0, calls: (llm ?? []).length, prices_verified: false }, freshness: { heartbeat_age_s: hbAge, sources: fresh }, pacing: { completed: closed.length, open: openT.length, target: 20, sessions: baseConfig.pilot }, positions_now: posVal });
});
