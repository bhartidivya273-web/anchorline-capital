import type { Config, Policy } from "./config.ts";

export type Role = "karthik" | "anand" | "family" | "other";
export interface InboundMail { from: string; replyTo?: string | null; subject: string; body: string; authResults?: string | null; autoSubmitted?: boolean; precedence?: string | null }
export type Transport = "verified" | "failed" | "unknown";

export function transportVerdict(authResults: string | null | undefined, domain: string): Transport {
  if (!authResults) return "unknown";
  const a = authResults.toLowerCase();
  const d = domain.toLowerCase();
  const dmarc = /dmarc=pass/.test(a);
  const spf = /spf=pass/.test(a), dkim = new RegExp(`dkim=pass[^;]*header\\.[di]=@?[^;\\s]*${d.replace(/\./g, "\\.")}`).test(a) || /dkim=pass/.test(a);
  if (dmarc || (spf && dkim)) return "verified";
  if (/(dmarc|spf|dkim)=(fail|softfail|none|temperror|permerror)/.test(a)) return "failed";
  return "unknown";
}
export function addrOf(h: string): string { const m = h.match(/<([^>]+)>/); return (m ? m[1] : h).trim().toLowerCase(); }

export function classifyRole(m: InboundMail): Role {
  const t = `${m.subject}\n${m.body}`.toLowerCase();
  if (/\bmr\.? ?anand\b|\banand\b/.test(t) && !/karthik/.test(t)) return "anand";
  if (/\bfamily\b.*\b(contact|point of contact)\b|\bfrom the \w+ family\b/.test(t)) return "family";
  return "karthik"; // brief: condition changes arrive from the squad address; unsigned = Karthik (decision D4)
}

export type Intent =
  | { kind: "pause" } | { kind: "resume" } | { kind: "flatten" }
  | { kind: "cap"; pct: number } | { kind: "hold"; sessions: number } | { kind: "gross"; pct: number }
  | { kind: "per_day"; n: number } | { kind: "exclude_sector"; v: string } | { kind: "exclude_ticker"; v: string }
  | { kind: "watch"; v: string } | { kind: "short" } | { kind: "question" } | { kind: "unknown" };

/** Regex-first parser for simple commands. Anything else returns unknown (the LLM parser may refine it, whitelist-validated). */
export function parseIntents(text: string): Intent[] {
  const t = text.replace(/\s+/g, " ").toLowerCase();
  const out: Intent[] = [];
  if (/\b(resume|restart) (trading|entries|buying)\b|\bunpause\b/.test(t)) out.push({ kind: "resume" });
  else if (/\b(pause|stop|halt|suspend)\b[^.]{0,20}\b(trading|buying|entries|new (trades|positions))\b|\bpause\b/.test(t)) out.push({ kind: "pause" });
  if (/\b(flatten|sell everything|close (all|every)|liquidate)\b/.test(t)) out.push({ kind: "flatten" });
  let m = t.match(/(?:cap|limit|max(?:imum)?|no more than|not (?:more|exceed)[a-z ]*?)[^.%\d]{0,40}?(\d+(?:\.\d+)?)\s*%[^.]{0,40}?(?:per|single|each|any|one)?[^.]{0,20}?(?:stock|name|position|company|holding)/);
  if (!m) m = t.match(/(?:single|each|any one|per) (?:stock|name|position|company)[^.%\d]{0,40}?(\d+(?:\.\d+)?)\s*%/);
  if (m) out.push({ kind: "cap", pct: Number(m[1]) });
  m = t.match(/(?:hold|holding|sell within|exit within|keep)[^.\d]{0,30}?(\d+)\s*(?:trading )?(?:day|session)/) ?? t.match(/(\d+)\s*(?:trading )?(?:day|session)s?\s*(?:max|maximum|at most|holding)/);
  if (m) out.push({ kind: "hold", sessions: Number(m[1]) });
  m = t.match(/(?:gross|invested|exposure|deploy)[^.%\d]{0,30}?(\d+(?:\.\d+)?)\s*%/);
  if (m) out.push({ kind: "gross", pct: Number(m[1]) });
  m = t.match(/(?:no more than|at most|max(?:imum)?(?: of)?)\s*(\d+)\s*(?:new )?(?:trades|positions|buys)[^.]{0,20}(?:per|a|each) day/);
  if (m) out.push({ kind: "per_day", n: Number(m[1]) });
  for (const x of t.matchAll(/(?:avoid|exclude|no|stay away from|don'?t (?:buy|trade))\s+(?:the\s+)?([a-z]+(?: [a-z]+)?)\s+(?:sector|stocks|industry|companies)/g)) out.push({ kind: "exclude_sector", v: x[1].trim() });
  for (const x of text.matchAll(/(?:avoid|exclude|don'?t (?:buy|trade)|do not (?:buy|trade)|stay away from)\s+\$?([A-Za-z]{1,5})\b/gi)) if (x[1] === x[1].toUpperCase() && !["THE", "ALL", "ANY"].includes(x[1])) out.push({ kind: "exclude_ticker", v: x[1] });
  for (const x of text.matchAll(/\b(?:buy|add|watch|focus on)\s+\$?([A-Za-z]{2,5})\b/gi)) if (x[1] === x[1].toUpperCase() && !["THE", "ALL", "ANY"].includes(x[1])) out.push({ kind: "watch", v: x[1] });
  if (/\b(short|go short|sell short|leverage|margin|options?)\b/.test(t) && /\b(short|leverage|margin)\b/.test(t) && !/avoid|no short/.test(t)) out.push({ kind: "short" });
  if (!out.length) out.push(/\?/.test(text) ? { kind: "question" } : { kind: "unknown" });
  return out;
}

export interface Decision { intent: Intent; direction: "tighten" | "loosen" | "neutral"; action: "apply" | "reject" | "answer" | "hint" | "ignore"; reason: string; patch: Partial<Policy> }

/** Direction is computed in code by comparing with the current effective value. Brief limits are hard ceilings. */
export function decide(intent: Intent, p: Policy, c: Config, role: Role, transport: Transport): Decision {
  const d = (direction: Decision["direction"], action: Decision["action"], reason: string, patch: Partial<Policy> = {}): Decision => ({ intent, direction, action, reason, patch });
  const loosenOk = role === "karthik" && transport !== "failed" && (transport === "verified" || c.email.auth_mode === "address_only");
  const numeric = (cur: number, next: number, key: keyof Policy, ceil: number, name: string, floor = 0): Decision => {
    if (!(next >= floor)) return d("neutral", "reject", `${name} ${next} below floor ${floor}`);
    const dir = next < cur ? "tighten" : next > cur ? "loosen" : "neutral";
    if (dir === "neutral") return d("neutral", "ignore", `${name} already ${cur}`);
    if (dir === "tighten") return d("tighten", "apply", `${name} ${cur} -> ${next}`, { [key]: next });
    if (next > ceil) return d("loosen", "reject", `${name} ${next} exceeds the pilot rule of ${ceil} set in the brief; not applied`);
    if (!loosenOk) return d("loosen", "reject", `loosening needs the verified Karthik channel (role=${role}, transport=${transport})`);
    return d("loosen", "apply", `${name} ${cur} -> ${next} (within brief limit ${ceil})`, { [key]: next });
  };
  switch (intent.kind) {
    case "pause": return d("tighten", "apply", "entries paused", { pause_entries: true });
    case "resume": return loosenOk ? d("loosen", "apply", "entries resumed", { pause_entries: false }) : d("loosen", "reject", "resume needs the Karthik channel");
    case "flatten": return d("tighten", "apply", "flatten all positions at next opportunity and pause entries", { flatten_now: true, pause_entries: true });
    case "cap": return numeric(p.single_name_cap_pct, intent.pct, "single_name_cap_pct", c.hard_ceilings.single_name_cap_pct, "single-name cap %", 1);
    case "hold": return numeric(p.max_sessions, intent.sessions, "max_sessions", c.hard_ceilings.max_hold_sessions, "max hold sessions", 1);
    case "gross": return numeric(p.gross_pct, intent.pct, "gross_pct", c.limits.gross_pct, "gross exposure %", 0);
    case "per_day": return numeric(p.new_per_day, intent.n, "new_per_day", c.limits.new_per_day, "new positions/day", 0);
    case "exclude_sector": return d("tighten", "apply", `exclude sector ${intent.v}`, { exclude_sectors: [...p.exclude_sectors, intent.v] });
    case "exclude_ticker": return d("tighten", "apply", `exclude ${intent.v}`, { exclude_tickers: [...p.exclude_tickers, intent.v] });
    case "watch": return d("neutral", "hint", `${intent.v} added to the watch-list; it still needs its own news event and every gate`, { watchlist: [...p.watchlist, intent.v] });
    case "short": return d("loosen", "reject", "shorting/leverage is outside the pilot (long-only, cash only)");
    case "question": return d("neutral", "answer", "question");
    default: return d("neutral", "ignore", "no recognised instruction; nothing changed");
  }
}

export function applyPatch(p: Policy, patch: Partial<Policy>): Policy {
  const q = { ...p, ...patch };
  q.exclude_tickers = [...new Set(q.exclude_tickers)]; q.exclude_sectors = [...new Set(q.exclude_sectors.map((s) => s.toLowerCase()))]; q.watchlist = [...new Set(q.watchlist)].slice(0, 20);
  return q;
}

/** Whole mail -> decisions. Own-address / auto mail is ignored (loop guard). */
export function handleMail(m: InboundMail, own: string, p: Policy, c: Config): { role: Role; transport: Transport; decisions: Decision[]; policy: Policy; ignored?: string } {
  const from = addrOf(m.from), domain = from.split("@")[1] ?? "";
  const transport = transportVerdict(m.authResults, domain);
  if (from === own.toLowerCase()) return { role: "other", transport, decisions: [], policy: p, ignored: "own address" };
  if (m.autoSubmitted || /bulk|list|junk/i.test(m.precedence ?? "")) return { role: "other", transport, decisions: [], policy: p, ignored: "automated mail" };
  const channelOk = from === c.email.channel_address.toLowerCase() && (!m.replyTo || addrOf(m.replyTo) === from);
  let role: Role = channelOk && transport !== "failed" ? classifyRole(m) : "other";
  const decisions: Decision[] = []; let cur = p;
  for (const i of parseIntents(`${m.subject}\n${m.body}`)) {
    const dec = decide(i, cur, c, role, transport);
    decisions.push(dec);
    if (dec.action === "apply" || dec.action === "hint") cur = applyPatch(cur, dec.patch);
  }
  return { role, transport, decisions, policy: cur };
}

export function ackText(r: ReturnType<typeof handleMail>): string {
  if (r.ignored) return "";
  const lines = r.decisions.map((d) => {
    const s = d.action === "apply" ? "APPLIED" : d.action === "hint" ? "NOTED" : d.action === "reject" ? "NOT APPLIED" : d.action === "answer" ? "ANSWER" : "NO CHANGE";
    return `- ${s}: ${d.reason}`;
  });
  return `Hello,\n\nI read your email (sender check: ${r.transport}; role: ${r.role}). Result:\n${lines.join("\n")}\n\nTightening changes take effect immediately; loosening applies to new entries from the next cycle. Existing stops are never widened.\nThe pilot's hard limits from the brief (10% per stock, sold within 3 trading days, long-only) are not exceeded by email.\n\nAnchorline pilot system (paper account; learning exercise, not investment advice)`;
}
