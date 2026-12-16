"use strict";
/* Anchorline — helpers, journey model, charts. Reads only recorded data; unavailable data is labelled, never invented. */
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const RM = matchMedia("(prefers-reduced-motion: reduce)").matches;
const S = { k: "k", views: [], data: {}, ev: {}, evP: {}, sel: null, stage: 0, f: { q: "", date: "", source: "", out: "all", gate: "" }, range: "pilot", fetchedAt: 0, genAt: 0, err: null, demo: false, play: 0, shown: {}, jf: { q: "", t: "all", n: 20 }, preview: null, firstPaint: true };
const nowMs = () => (S.genAt ? S.genAt + (Date.now() - S.fetchedAt) : Date.now()); // server clock, immune to local skew
const usd = (n, d = 2) => n == null || isNaN(n) ? "—" : (n < 0 ? "−" : "") + "$" + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
const pct = (n, d = 2, sign = true) => n == null || isNaN(n) ? "—" : (sign && n > 0 ? "+" : n < 0 ? "−" : "") + Math.abs(n).toFixed(d) + "%";
const tzf = (t, tz, o) => new Date(t).toLocaleString("en-GB", { timeZone: tz, hourCycle: "h23", ...o });
const ist = t => t ? tzf(t, "Asia/Kolkata", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) + " IST" : "—";
const etT = t => t ? tzf(t, "America/New_York", { hour: "2-digit", minute: "2-digit" }) + " ET" : "";
const both = t => t ? `${ist(t)} <span class="mono" style="opacity:.6">(${etT(t)})</span>` : "—";
const dparts = (d, o) => new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { timeZone: "UTC", ...o });
const dday = d => dparts(d, { day: "numeric", month: "short" }), dshort = d => dparts(d, { weekday: "short" }) + " " + dday(d);
const hm = m => (m >= 60 ? Math.floor(m / 60) + "h " : "") + (m % 60) + "m";
const agoS = s => s < 5 ? "just now" : s < 90 ? Math.round(s) + " s ago" : s < 5400 ? Math.round(s / 60) + " min ago" : Math.round(s / 3600) + " h ago";
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;
const ICO = {
  news: '<path d="M4 5h13v14H6a2 2 0 0 1-2-2V5zm13 3h3v9a2 2 0 0 1-2 2M7 9h7M7 12h7M7 15h4"/>', cls: '<path d="M12 3l1.8 4.6L18.5 9l-4.7 1.4L12 15l-1.8-4.6L5.5 9l4.7-1.4zM18 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/>',
  idea: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>', shield: '<path d="M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6z"/><path d="M9 12l2.2 2.2L15.5 10"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', gavel: '<path d="M14 4l6 6M12 6l6 6M4 20l8-8M9 5l6 6M3 21h8"/>',
  bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>', flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>'
};
const ic = k => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICO[k]}</svg>`;

/* ---------- plain-English meaning of every recorded gate ---------- */
const GATE_LABEL = { "T0-budget": "Daily AI reading limit", "T1-not-actionable": "Not a tradeable event", "T1-model-failed": "Classifier gave no answer", "G0-data": "Market data unusable", "G2-spread": "Spread too wide", "G2-liquidity": "Too thinly traded", "G2-price": "Price below $5", "G8-corroboration": "Single source only", "B-breaker": "Loss circuit-breaker", "S-score": "Score below minimum", "G12-verification": "Reviewer did not agree", "G10-policy": "Paused by instruction", "X-order": "Broker order failed" };
const GATE_PLAIN = {
  "T0-budget": "The daily limit on AI reading had been reached, so the classifier never looked at this headline.",
  "T1-not-actionable": "The AI classifier judged this headline is not a clear, tradeable company event.",
  "T1-model-failed": "The classifier returned no valid answer, so the system failed safe and did nothing.",
  "G0-data": "Market data for this stock was missing or stale, so no price could be trusted.",
  "G2-spread": "The gap between the buy and sell price was too wide — entering would cost too much.",
  "G2-liquidity": "Too few shares trade hands to enter and exit safely.",
  "G2-price": "The share price was under the $5 minimum.",
  "G8-corroboration": "Only one source reported this; a second independent source is required.",
  "B-breaker": "A loss circuit-breaker was active, so new entries were paused.",
  "S-score": "The opportunity scored below the 55-point minimum.",
  "G12-verification": "The independent reviewer did not agree strongly enough to approve.",
  "G10-policy": "New entries were paused by an authorised instruction.",
  "X-order": "The broker order failed, so no position was opened."
};
const gl = g => GATE_LABEL[g] || g || "—";
const STAGES = ["News discovery", "AI classification", "Investment thesis", "Risk & quality checks", "Independent verification", "Decision", "Trade execution", "Outcome & learning"];
const STAGE_ICON = ["news", "cls", "idea", "shield", "eye", "gavel", "bolt", "flag"];
const stageOf = g => !g ? -1 : g === "T0-budget" || g.startsWith("T1") ? 1 : g === "G12-verification" ? 4 : g === "X-order" ? 6 : 3;
const isApproved = d => d.status && d.status !== "pending" && d.status !== "rejected";
const outcomeOf = d => d.status === "rejected" ? "bad" : isApproved(d) ? "ok" : "warn";
const outcomeLabel = d => d.status === "rejected" ? "Rejected" : isApproved(d) ? "Approved" : "Pending";
const SCOLOR = { passed: "var(--lime)", analysed: "var(--lav)", pending: "var(--amber)", rejected: "var(--coral)", blocked: "var(--coral)" };

/* ---------- market clock (schedule-based; exchange holidays are not checked) ---------- */
function etParts(ms) { const o = {}; new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(ms).forEach(p => o[p.type] = p.value); return { date: `${o.year}-${o.month}-${o.day}`, wd: o.weekday, min: +o.hour * 60 + +o.minute }; }
function market(ms) { const p = etParts(ms), wk = !["Sat", "Sun"].includes(p.wd); let st = "closed", txt = "US market closed";
  if (wk && p.min >= 570 && p.min < 960) { st = "open"; txt = `US market open · closes in ${hm(960 - p.min)}`; } else if (wk && p.min >= 240 && p.min < 570) { st = "pre"; txt = `Pre-market · opens in ${hm(570 - p.min)}`; } else if (wk && p.min >= 960 && p.min < 1200) { st = "after"; txt = "After-hours"; }
  return { st, txt, p }; }
function sessions(pilot, ms) { const all = []; for (let d = new Date(pilot.start_date + "T12:00:00Z"); d <= new Date(pilot.end_date + "T12:00:00Z"); d = new Date(+d + 864e5)) { const w = d.getUTCDay(); if (w > 0 && w < 6) all.push(d.toISOString().slice(0, 10)); }
  const p = etParts(ms), done = all.filter(s => s < p.date || (s === p.date && p.min >= 960)).length, i = all.indexOf(p.date); return { all, done, remaining: all.length - done, idx: i < 0 ? null : i + 1, total: all.length, today: p.date }; }

/* ---------- AI core: state is derived only from recorded engine activity ---------- */
function coreState(k) {
  if (!k) return { st: "idle", line: "No engine data in this view." };
  const f = k.freshness || {}, ref = nowMs(), src = Object.fromEntries((f.sources || []).map(s => [s.source, s]));
  const hb = (f.heartbeat_age_s ?? 0) + (Date.now() - S.fetchedAt) / 1000, age = n => src[n]?.last_ok ? (ref - +new Date(src[n].last_ok)) / 1000 : Infinity;
  const bad = ["alpaca_news", "ingest", "decide", "reconcile"].filter(n => src[n]?.last_error_at && (!src[n].last_ok || src[n].last_error_at > src[n].last_ok));
  if (hb >= 180 || bad.length) return { st: "error", line: hb >= 180 ? `Engine heartbeat is ${Math.round(hb / 60)} min old.` : `Fault recorded in: ${bad.join(", ")}.` };
  const tr = (k.trades || []).find(t => t.status === "pending" || (t.entry_time && ref - +new Date(t.entry_time) < 120000));
  if (tr) return { st: "executing", line: `Placing / protecting an order for ${tr.symbol}.` };
  const recent = (k.decisions || []).filter(x => ref - +new Date(x.created_at) < 150000);
  if (recent.some(x => x.verdict || x.first_gate === "G12-verification")) return { st: "verifying", line: "Independent reviewer recently weighed in on a signal." };
  if (recent.length) return { st: "analysing", line: `Classified ${recent.length} new headline${recent.length > 1 ? "s" : ""} in the last 2.5 min.` };
  const mk = market(ref); if (age("ingest") < 90 && mk.st !== "closed") return { st: "scanning", line: `Polling the news wire · last sweep ${Math.round(age("ingest"))} s ago.` };
  return { st: "idle", line: `Standing by · last news sweep ${age("ingest") < 1e6 ? agoS(age("ingest")) : "not recorded"}${mk.st === "closed" ? " (market closed)" : ""}.` };
}
const CORE_NAMES = ["idle", "scanning", "analysing", "verifying", "executing", "error"];
function coreSVG() {
  const ell = (rx, ry, rot, cls, sw = 1) => `<g class="ring ${cls}" style="transform:rotate(${rot}deg)"><ellipse rx="${rx}" ry="${ry}" fill="none" stroke="var(--c1)" stroke-width="${sw}" stroke-dasharray="${cls === "r3" ? "3 6" : "none"}" opacity=".55"/><circle class="sat" cx="${rx}" cy="0" r="4.5" fill="var(--c2)"/></g>`;
  return `<svg class="core" data-state="idle" viewBox="-160 -160 320 320" role="img" aria-label="Anchorline AI core, visual state shown below">
  <defs><radialGradient id="cg" cx="38%" cy="32%" r="75%"><stop offset="0" stop-color="#fff" stop-opacity=".95"/><stop offset=".25" stop-color="var(--c2)"/><stop offset=".7" stop-color="var(--c1)" stop-opacity=".75"/><stop offset="1" stop-color="#111310"/></radialGradient>
  <radialGradient id="ch" r="50%"><stop offset="0" stop-color="var(--c1)" stop-opacity=".38"/><stop offset="1" stop-color="var(--c1)" stop-opacity="0"/></radialGradient>
  <linearGradient id="sg" x1="0" x2="1"><stop offset="0" stop-color="var(--c2)" stop-opacity="0"/><stop offset="1" stop-color="var(--c2)"/></linearGradient><clipPath id="sc"><circle r="60"/></clipPath></defs>
  <circle r="150" fill="url(#ch)"/>
  <circle class="pulse" r="62" fill="none" stroke="var(--c2)" stroke-width="1.5"/><circle class="pulse p2" r="62" fill="none" stroke="var(--c2)" stroke-width="1.5"/><circle class="pulse p3" r="62" fill="none" stroke="var(--c1)" stroke-width="1.5"/>
  ${ell(138, 50, -22, "r1", 1.2)}${ell(116, 116, 0, "r3")}${ell(140, 46, 58, "r2", 1.2)}
  <g class="sweep"><circle r="96" fill="none" stroke="url(#sg)" stroke-width="3" stroke-dasharray="150 453" stroke-linecap="round"/></g>
  <g class="sphere"><circle r="60" fill="url(#cg)"/><g clip-path="url(#sc)" fill="none" stroke="#fff" stroke-opacity=".22"><ellipse rx="60" ry="22"/><ellipse rx="60" ry="44"/><ellipse rx="22" ry="60"/><ellipse rx="44" ry="60"/><path d="M-60 0H60"/></g><circle r="60" fill="none" stroke="var(--c2)" stroke-opacity=".6"/></g></svg>`;
}

/* ---------- Follow the Signal: one decision → 8 stages, built only from recorded fields ---------- */
const F = (k, v, un) => ({ k, v, un }); const link = (u, t) => u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(t || u)} ↗</a>` : null;
function journey(d, evd, tr) {
  const ev = evd || null, evn = ev?.events || null, tri = ev?.evidence?.triage || null, g = d.status === "rejected" ? d.first_gate : null, rs = stageOf(g), appr = isApproved(d) || !!tr;
  const st = STAGES.map((label, i) => ({ i, label, state: "notreached", sub: "Not reached", why: "", facts: [] }));
  const set = (i, state, sub, why, facts = []) => Object.assign(st[i], { state, sub, why, facts });
  // 0 discovery
  set(0, "passed", "Recorded", "The headline entered the engine from a news feed and was stored before any decision was made.", [
    F("Headline", evn ? (link(evn.url, evn.headline) || esc(evn.headline)) : null, ev ? "Not recorded" : "Loading…"), F("Source", evn ? esc(evn.source) : null, ev ? "Not recorded" : "Loading…"),
    F("Published by source", evn ? both(evn.published_at) : null, ev ? "Not recorded" : "Loading…"), F("Received by Anchorline", both(d.created_at)), F("Stock", `<b class="mono">${esc(d.symbol)}</b>`), F("Event ID", evn ? `<span class="mono">${esc(evn.id)}</span>` : null, ev ? "Not recorded" : "Loading…")]);
  // 1 classification + 2 thesis
  if (g === "T0-budget") set(1, "blocked", "Cap reached", GATE_PLAIN[g], [F("Recorded reason", esc(d.reason || "—")), F("Classifier output", null, "None — the classifier was never called for this headline")]);
  else if (g === "T1-model-failed") set(1, "rejected", "No valid answer", GATE_PLAIN[g], [F("Recorded reason", esc(d.reason || "—"))]);
  else if (tri) {
    const facts = [F("Judged a tradeable event?", tri.relevant ? "Yes" : "No"), F("Direction", esc(tri.direction)), F("Confidence", Math.round(tri.confidence * 100) + "%", null), F("Catalyst class", esc((tri.catalyst || "").replace(/_/g, " ")))];
    if (g === "T1-not-actionable") { facts.push(F("Classifier explanation", esc(tri.thesis))); set(1, "rejected", "Not actionable", GATE_PLAIN[g], facts); }
    else set(1, "analysed", "Actionable · " + (tri.catalyst || "").replace(/_/g, " "), "An AI model read the headline and returned a structured judgement. It can only classify; it cannot place or size orders.", facts);
  } else set(1, "unavailable", ev ? "Not recorded" : "Loading…", "Classifier output is stored with the evidence record.", [F("Classifier output", null, ev ? "Not recorded for this signal" : "Loading…")]);
  if (st[1].state === "analysed") set(2, tri?.thesis ? "analysed" : "unavailable", tri?.thesis ? "Recorded" : "Not recorded", "A one-sentence reason why this event could move the stock, written by the classifier. It is a hypothesis, not a decision.", [F("Thesis", tri?.thesis ? esc(tri.thesis) : null, "Not recorded"), F("Sector", esc(ev?.evidence?.sector || ""), "Not recorded")]);
  // 3 risk & quality checks
  const sp = ev?.score_parts || d.score_parts, scoreFacts = [F("Score (0–100)", d.score != null ? String(d.score) : null, "Not recorded")];
  if (sp && typeof sp === "object") Object.entries(sp).forEach(([k, v]) => scoreFacts.push(F("· " + k.replace(/_/g, " "), typeof v === "number" ? String(Math.round(v * 100) / 100) : esc(JSON.stringify(v)))));
  scoreFacts.push(F("Per-rule pass log", null, "Only the first failing rule is stored; if none failed, every rule passed"));
  if (rs === 3) set(3, "rejected", gl(g), GATE_PLAIN[g] || "A rule failed.", [F("Failed rule", `<span class="mono">${esc(g)}</span> — ${esc(gl(g))}`), F("Recorded reason", esc(d.reason || "—")), ...scoreFacts]);
  else if (rs === -1 && d.status === "pending" && st[1].state === "analysed") set(3, "pending", "Awaiting cycle", "Risk and quality checks run in the next scheduled decision cycle after the US open. Nothing has failed yet.", [F("Status", "Queued for the next decision cycle")]);
  else if ((rs === 4 || appr) && st[1].state === "analysed") set(3, "passed", "All rules passed", "Data quality, spread, liquidity, price, corroboration, circuit-breakers and the minimum score were all satisfied.", scoreFacts);
  // 4 verification
  if (rs === 4) set(4, "rejected", "Reviewer declined", GATE_PLAIN[g], [F("Reviewer verdict", esc(d.verdict || "—")), F("Tier", esc(d.tier || "none")), F("Recorded reason", esc(d.reason || "—"))]);
  else if (appr && st[3].state === "passed") set(4, d.verdict ? "analysed" : "unavailable", d.verdict ? "Verdict: " + d.verdict : "Not recorded", "A second AI model, without sight of the first model's reasoning, was asked whether the event really supports the claim. It must agree for a trade to be allowed.", [F("Reviewer verdict", esc(d.verdict), "Not recorded"), F("Approval tier", esc(d.tier), "Not recorded")]);
  else if (st[3].state === "pending") set(4, "notreached", "After checks", "");
  // 5 decision
  if (appr) set(5, "passed", "Approved" + (d.tier ? " · tier " + d.tier : ""), "Every gate passed. The rules engine — not a model — sized the position and sent the order.", [F("Approval tier", esc(d.tier), "Not recorded"), F("Order recorded", tr ? both(tr.entry_time) : null, "Not yet recorded")]);
  else if (d.status === "pending") set(5, "pending", "Awaiting", "A final approve/reject decision is made after the checks above.", []);
  else set(5, "notreached", "Rejected earlier", `The decision was made at “${STAGES[Math.max(rs, 0)]}”.`, [F("Final outcome", "No trade")]);
  // 6 execution, 7 outcome
  if (g === "X-order") set(6, "rejected", "Order failed", GATE_PLAIN[g], [F("Recorded reason", esc(d.reason || "—"))]);
  else if (tr) {
    set(6, tr.status === "pending" ? "pending" : "passed", tr.status === "pending" ? "Order pending" : "Filled", "A limit order was placed through the paper broker and a protective stop was armed.", [F("Quantity", String(tr.qty)), F("Entry price", usd(+tr.entry)), F("Entry time", both(tr.entry_time)), F("Protective stop", tr.stop ? usd(+tr.stop) : null, "Not recorded"), F("Take-profit", tr.tp ? usd(+tr.tp) : null, "Not recorded"), F("Order ID", `<span class="mono">${esc(d.id)}</span>`)]);
    if (tr.status === "closed") set(7, "passed", (+tr.pnl >= 0 ? "Gain " : "Loss ") + usd(Math.abs(+tr.pnl)), "The position was sold by a rule (target, stop, planned exit or time limit).", [F("Exit price", usd(+tr.exit)), F("Exit reason", esc((tr.exit_reason || "").replace(/_/g, " "))), F("Profit / loss", `<b class="mono">${usd(+tr.pnl)}</b> (${pct(+tr.ret_pct)})`), F("Closed", both(tr.exit_time)), F("Source-reliability update", null, "Not exposed by the dashboard API")]);
    else set(7, "pending", "Position open", "Open positions are sold within 3 trading sessions by rule.", [F("Planned exit", "Within 3 trading sessions of entry"), F("Source-reliability update", null, "Recorded after the position closes")]);
  } else if (appr) set(6, "pending", "Not yet recorded", "The approval is recorded; the broker fill is not visible yet.", []);
  const reached = st.map((s, i) => ["passed", "analysed", "pending", "rejected", "blocked"].includes(s.state) ? i : -1), last = Math.max(...reached);
  let v; const sym = d.symbol;
  if (appr) v = { cls: "ok", eyebrow: "Why this became a trade", text: `${sym} was bought because ${(tri?.thesis || d.thesis || "the event passed every rule").replace(/\.$/, "")}.`, small: "Every stage below passed. Open any node to see the recorded evidence." };
  else if (g) v = { cls: "bad", eyebrow: "Why there was no trade", text: GATE_PLAIN[g] || `Rule ${g} failed.`, small: `Rejected at “${STAGES[rs]}” · recorded reason: ${d.reason || "—"}` };
  else v = { cls: "warn", eyebrow: "Where this stands", text: `${sym} was read and judged potentially tradeable. It is waiting for the next decision cycle’s risk and verification checks.`, small: "Nothing has been rejected yet. This view updates by itself." };
  return { st, last, v, rs, appr };
}

/* ---------- aggregates for the funnel, heat-map and risk radar ---------- */
function funnel(dec) {
  const n = dec.length, c = k => dec.filter(x => x.first_gate === k).length, T0 = c("T0-budget"), MF = c("T1-model-failed"), NA = c("T1-not-actionable"), pend = dec.filter(x => x.status === "pending").length;
  const rk = dec.filter(x => x.status === "rejected" && stageOf(x.first_gate) === 3), ver = c("G12-verification"), xo = c("X-order"), ap = dec.filter(isApproved).length;
  const by = {}; rk.forEach(x => by[x.first_gate] = (by[x.first_gate] || 0) + 1);
  const classified = n - T0 - MF, actionable = classified - NA;
  return [{ label: "Headlines received", n, drops: [] }, { label: "Read by the AI classifier", n: classified, drops: [["T0-budget", T0], ["T1-model-failed", MF]] }, { label: "Judged a tradeable event", n: actionable, drops: [["T1-not-actionable", NA]] },
    { label: "Passed risk & quality checks", n: ver + ap + xo, drops: Object.entries(by), pend }, { label: "Approved & traded", n: ap, drops: [["G12-verification", ver], ["X-order", xo]], last: true }];
}
function heat(dec) { const m = {}, days = new Set(); dec.forEach(x => { const p = etParts(+new Date(x.created_at)), h = Math.floor(p.min / 60); days.add(p.date); (m[p.date] ??= {})[h] = (m[p.date][h] || 0) + 1; }); return { m, days: [...days].sort(), max: Math.max(1, ...Object.values(m).flatMap(o => Object.values(o))) }; }
const LIMITS = { name: 10, gross: 60, cashFloor: 10, hold: 3, newDay: 8, budget: 4, triage: 250 }; // mandatory rules + frozen-config values (see config hash on screen)
function radar(k) {
  const nav = k.nav || 1, pos = k.positions_now || [], maxp = Math.max(0, ...pos.map(p => p.v)) / nav * 100, inv = Math.max(0, nav - k.cash) / nav * 100, cashp = k.cash / nav * 100;
  const open = (k.trades || []).filter(t => ["open", "exiting", "pending"].includes(t.status)), today = etParts(nowMs()).date;
  const sess = d => { let n = 0; for (let x = new Date(d + "T12:00:00Z"); x.toISOString().slice(0, 10) < today; x = new Date(+x + 864e5)) { const w = x.getUTCDay(); if (w > 0 && w < 6) n++; } return n; };
  const hold = Math.max(0, ...open.map(t => sess(t.entry_session))), nd = (k.trades || []).filter(t => t.entry_session === today).length;
  return [{ k: "Single-stock size", u: maxp / LIMITS.name, v: maxp.toFixed(1) + "% of " + LIMITS.name + "%" }, { k: "Gross exposure", u: inv / LIMITS.gross, v: inv.toFixed(1) + "% of " + LIMITS.gross + "%" }, { k: "Cash floor", u: LIMITS.cashFloor / Math.max(cashp, 1), v: cashp.toFixed(1) + "% cash (min " + LIMITS.cashFloor + "%)" },
    { k: "Holding period", u: hold / LIMITS.hold, v: hold + " of " + LIMITS.hold + " sessions" }, { k: "New positions today", u: nd / LIMITS.newDay, v: nd + " of " + LIMITS.newDay }, { k: "AI spend today", u: (k.costs?.today_llm_usd || 0) / LIMITS.budget, v: usd(k.costs?.today_llm_usd || 0, 3) + " of " + usd(LIMITS.budget, 0) }];
}
function treemap(items) { const out = []; (function rec(a, x, y, w, h) { if (a.length === 1) { out.push({ ...a[0], x, y, w, h }); return; } const t = a.reduce((s, i) => s + i.v, 0); let acc = 0, i = 0; while (i < a.length - 1 && acc + a[i].v < t / 2) { acc += a[i].v; i++; } i = Math.max(1, i); const sa = a.slice(0, i).reduce((s, q) => s + q.v, 0) / t; if (w >= h) { rec(a.slice(0, i), x, y, w * sa, h); rec(a.slice(i), x + w * sa, y, w * (1 - sa), h); } else { rec(a.slice(0, i), x, y, w, h * sa); rec(a.slice(i), x, y + h * sa, w, h * (1 - sa)); } })(items, 0, 0, 100, 100); return out; }

/* ---------- performance chart (re-measured on resize; compact state when unchanged) ---------- */
function perfChart(host, d, opt = {}) {
  const w = Math.max(260, host.clientWidth || 600), series = d.series || [];
  if (series.length < 2) { host.innerHTML = '<div class="empty"><b>Collecting the first snapshots</b>The value line appears once two 5-minute snapshots exist.</div>'; return; }
  let ser = series; if (S.range === "day") { const day = etParts(+new Date(series.at(-1).t)).date; const s2 = series.filter(p => etParts(+new Date(p.t)).date === day); if (s2.length > 1) ser = s2; }
  const ys = ser.map(p => p.nav), lo0 = Math.min(...ys), hi0 = Math.max(...ys);
  if (hi0 - lo0 < 0.5) { const lastDay = ist(ser[0].t);
    host.innerHTML = `<div class="flatnote"><svg viewBox="0 0 120 34" aria-hidden="true"><path d="M2 17H118" stroke="var(--chart)" stroke-width="2.5" stroke-linecap="round" class="ln" pathLength="1" fill="none"/><circle cx="118" cy="17" r="4" fill="var(--chart)"/></svg><div><b>Unchanged at ${usd(ys.at(-1))}</b><br>${ser.length} snapshots since ${lastDay}. ${d.open ? "Positions are open but flat." : "All capital is in cash — nothing has been bought, so nothing can gain or lose."}</div></div>`; return; }
  const H = opt.h || 230, L = 58, R = 16, T = 12, B = 26, start = d.start; let lo = Math.min(lo0, S.range === "day" ? lo0 : start), hi = Math.max(hi0, S.range === "day" ? hi0 : start); const pad = (hi - lo) * .15; lo -= pad; hi += pad;
  const t0 = +new Date(ser[0].t), t1 = +new Date(ser.at(-1).t), X = t => L + (+new Date(t) - t0) / ((t1 - t0) || 1) * (w - L - R), Y = v => T + (hi - v) / (hi - lo) * (H - T - B);
  const step = Math.ceil(ser.length / 500), pts = ser.filter((_, i) => i % step === 0 || i === ser.length - 1), line = pts.map((p, i) => (i ? "L" : "M") + X(p.t).toFixed(1) + "," + Y(p.nav).toFixed(1)).join("");
  let g = ""; for (let i = 0; i <= 3; i++) { const v = lo + (hi - lo) * i / 3; g += `<line x1="${L}" x2="${w - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end" font-size="10.5" fill="var(--tx3)" font-family="IBM Plex Mono,monospace">${usd(v, 0)}</text>`; }
  [...new Set(pts.map(p => etParts(+new Date(p.t)).date))].forEach(dd => { const p = pts.find(q => etParts(+new Date(q.t)).date === dd); g += `<text x="${Math.min(X(p.t) + 3, w - 44)}" y="${H - 7}" font-size="10.5" fill="var(--tx3)">${dday(dd)}</text>`; });
  const up = ys.at(-1) >= (S.range === "day" ? ys[0] : start), col = up ? "var(--chart)" : "var(--coral)", sl = S.range === "day" ? "" : `<line x1="${L}" x2="${w - R}" y1="${Y(start)}" y2="${Y(start)}" stroke="var(--tx3)" stroke-dasharray="4 5"/><text x="${w - R}" y="${Y(start) - 6}" text-anchor="end" font-size="10.5" fill="var(--tx3)">start ${usd(start, 0)}</text>`;
  host.innerHTML = `<div class="chart"><svg viewBox="0 0 ${w} ${H}" height="${H}" role="img" aria-label="Portfolio value from ${usd(ys[0])} to ${usd(ys.at(-1))}"><defs><linearGradient id="pg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${col}" stop-opacity=".28"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></linearGradient></defs>${g}${sl}<path d="${line}L${X(pts.at(-1).t)},${H - B}L${L},${H - B}Z" fill="url(#pg)" style="animation:fade 1.2s .4s both"/><path class="ln" pathLength="1" d="${line}" fill="none" stroke="${col}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${X(pts.at(-1).t)}" cy="${Y(ys.at(-1))}" r="4.5" fill="${col}" stroke="var(--tile)" stroke-width="2"/><line id="xh" y1="${T}" y2="${H - B}" stroke="var(--tx3)" opacity="0"/><circle id="xd" r="4.5" fill="${col}" stroke="var(--tile)" stroke-width="2" opacity="0"/><rect id="hit" x="${L}" y="${T}" width="${w - L - R}" height="${H - T - B}" fill="transparent"/></svg><div class="tip"></div></div>`;
  const hit = $("#hit", host), tip = $(".tip", host), xh = $("#xh", host), xd = $("#xd", host);
  hit.onmousemove = e => { const r = hit.getBoundingClientRect(), t = t0 + (e.clientX - r.left) / r.width * (t1 - t0); let b = pts[0]; for (const p of pts) if (Math.abs(+new Date(p.t) - t) < Math.abs(+new Date(b.t) - t)) b = p; const px = X(b.t), py = Y(b.nav);
    xh.setAttribute("x1", px); xh.setAttribute("x2", px); xh.setAttribute("opacity", .35); xd.setAttribute("cx", px); xd.setAttribute("cy", py); xd.setAttribute("opacity", 1); tip.textContent = `${usd(b.nav)} · ${ist(b.t)}`; tip.style.left = Math.min(Math.max(px, 90), w - 90) + "px"; tip.style.top = py + "px"; tip.style.opacity = 1; };
  hit.onmouseleave = () => { tip.style.opacity = 0; xh.setAttribute("opacity", 0); xd.setAttribute("opacity", 0); };
}

/* ---------- living numbers: tween only when the recorded value really changes ---------- */
function liveNum(el) {
  const key = el.dataset.key, to = +el.dataset.to, f = FMT[el.dataset.f] || String, from = key in S.shown ? S.shown[key] : (S.firstPaint ? 0 : to); S.shown[key] = to;
  if (RM || from === to || isNaN(to)) { el.textContent = f(to); return; }
  const t0 = performance.now(), D = from === 0 ? 1100 : 700; const tick = t => { const k = Math.min(1, (t - t0) / D), e = 1 - Math.pow(1 - k, 3); el.textContent = f(from + (to - from) * e); if (k < 1) requestAnimationFrame(tick); else el.textContent = f(to); }; requestAnimationFrame(tick);
}
const FMT = { usd2: v => usd(v, 2), usd0: v => usd(v, 0), int: v => String(Math.round(v)), pct2: v => pct(v, 2), pct1: v => pct(v, 1, false) };
const nm = (key, to, f, cls = "") => `<span class="num ${cls}" data-key="${key}" data-to="${to}" data-f="${f}">${FMT[f](to)}</span>`;
