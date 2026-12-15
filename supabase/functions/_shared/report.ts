export interface TradeRow { symbol: string; qty: number; entry_price: number | null; exit_price: number | null; exit_reason: string | null; ret_pct: number | null; pnl: number | null; thesis: string; catalyst: string; tier: string; link: string; evidenceLink: string; status: string; entry_session: string }
export interface ReportData {
  forSession: string; generatedAt: string; nav: number; cash: number; startCash: number; dayPnl: number;
  bought: TradeRow[]; sold: TradeRow[]; open: TradeRow[]; rejectedCount: number; topRejections: { symbol: string; gate: string; reason: string }[];
  completed: number; target: number; paceNote: string; llmCostToday: number; infraCostToday: number;
  policyChanges: string[]; incidents: string[]; dashboardUrl: string; lastSessionOfPilot: boolean; sessionsLeft: number;
}
const money = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pct = (n: number | null) => (n == null ? "n/a" : `${n >= 0 ? "+" : ""}${n.toFixed(2)}%`);
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

export function renderReport(d: ReportData): { subject: string; text: string; html: string } {
  const quiet = d.bought.length === 0 && d.sold.length === 0;
  const subject = `Anchorline pilot — report before US open ${d.forSession}: ${quiet ? "no trades" : `${d.bought.length} bought, ${d.sold.length} sold`} | NAV ${money(d.nav)}`;
  const L: string[] = [];
  L.push(`Anchorline Capital — paper-account pilot report for the ${d.forSession} US session (generated ${d.generatedAt}).`);
  L.push(`Portfolio: NAV ${money(d.nav)} (${pct((d.nav - d.startCash) / d.startCash * 100)} since start), cash ${money(d.cash)}, last session P&L ${money(d.dayPnl)}.`);
  L.push(`Completed trades: ${d.completed} of ${d.target} target. ${d.paceNote}`);
  L.push("");
  const trade = (t: TradeRow, kind: string) => {
    L.push(`${kind} ${t.symbol} x${t.qty}${t.entry_price ? ` @ ${t.entry_price.toFixed(2)}` : ""}${t.exit_price ? ` -> ${t.exit_price.toFixed(2)} (${t.exit_reason}, ${pct(t.ret_pct)}, ${t.pnl != null ? money(t.pnl) : ""})` : ""} [${t.catalyst}, tier ${t.tier}]`);
    L.push(`  Why: ${t.thesis}`);
    L.push(`  News: ${t.link}   Our evidence snapshot: ${t.evidenceLink}`);
  };
  if (quiet) L.push(`NOTHING WAS TRADED. ${d.rejectedCount} candidate(s) were examined and none met every gate. ${d.topRejections.slice(0, 5).map((r) => `${r.symbol}: ${r.gate} (${r.reason})`).join("; ") || "No qualifying news was found."} A quiet day is allowed: a trade without a good reason is worse than no trade.`);
  if (d.bought.length) { L.push("BOUGHT:"); d.bought.forEach((t) => trade(t, "  BUY")); }
  if (d.sold.length) { L.push("SOLD / CLOSED:"); d.sold.forEach((t) => trade(t, "  SELL")); }
  L.push(`OPEN POSITIONS (${d.open.length}):`);
  d.open.forEach((t) => L.push(`  ${t.symbol} x${t.qty} entered ${t.entry_session} @ ${t.entry_price?.toFixed(2) ?? "?"} — ${t.thesis.slice(0, 120)}`));
  if (!d.open.length) L.push("  none");
  if (d.policyChanges.length) { L.push("INSTRUCTIONS RECEIVED / CONDITION CHANGES:"); d.policyChanges.forEach((p) => L.push(`  ${p}`)); }
  L.push(`COST: model ${money(d.llmCostToday)} + infrastructure ${money(d.infraCostToday)} today.`);
  L.push(d.incidents.length ? `INCIDENTS / DATA ISSUES:\n${d.incidents.map((i) => `  - ${i}`).join("\n")}` : "INCIDENTS: none recorded.");
  if (d.lastSessionOfPilot) L.push("This is the final pilot session; all positions are flattened before its close.");
  L.push(`Dashboard: ${d.dashboardUrl}`);
  L.push("Learning exercise on a paper account (no real money). Not investment advice.");
  const text = L.join("\n");
  const row = (t: TradeRow, kind: string) => `<tr><td>${kind}</td><td><b>${esc(t.symbol)}</b> x${t.qty}</td><td>${t.entry_price?.toFixed(2) ?? ""}${t.exit_price ? ` → ${t.exit_price.toFixed(2)}` : ""}</td><td>${esc(t.thesis)}<br><a href="${esc(t.link)}">news</a> · <a href="${esc(t.evidenceLink)}">evidence</a></td></tr>`;
  const html = `<div style="font-family:system-ui,Arial,sans-serif;max-width:720px"><h2>Anchorline pilot — ${esc(d.forSession)}</h2><p>NAV <b>${money(d.nav)}</b> · cash ${money(d.cash)} · completed trades <b>${d.completed}/${d.target}</b></p>${quiet ? `<p><b>No trades.</b> ${esc(d.topRejections.slice(0, 5).map((r) => `${r.symbol}: ${r.gate}`).join("; ") || "No qualifying news.")}</p>` : ""}<table cellpadding="6" border="1" style="border-collapse:collapse">${d.bought.map((t) => row(t, "BUY")).join("")}${d.sold.map((t) => row(t, "SELL")).join("")}</table><p>Open: ${d.open.map((t) => esc(t.symbol)).join(", ") || "none"}</p>${d.policyChanges.length ? `<p>Instructions: ${esc(d.policyChanges.join("; "))}</p>` : ""}<p>Cost today: ${money(d.llmCostToday + d.infraCostToday)} · ${esc(d.paceNote)}</p><p>${d.incidents.length ? esc(d.incidents.join("; ")) : "No incidents."}</p><p><a href="${esc(d.dashboardUrl)}">Dashboard</a></p><p style="color:#666">Paper account; learning exercise, not investment advice.</p></div>`;
  return { subject, text, html };
}
export function fallbackReport(forSession: string, err: string, dashboardUrl: string): { subject: string; text: string; html: string } {
  const text = `Anchorline pilot — report for ${forSession}.\nThe detailed report could not be built (${err}). The system is running; see the dashboard: ${dashboardUrl}\nPaper account; learning exercise, not investment advice.`;
  return { subject: `Anchorline pilot — report ${forSession} (plain fallback)`, text, html: `<pre>${esc(text)}</pre>` };
}
