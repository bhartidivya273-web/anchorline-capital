# 02 — Build Blueprint: Anchorline Capital News-Driven Pilot

**Stage:** 2 of the build (blueprint). **Input:** `01_Investment_Strategy.md` v2 (referred to as **01**; its rules, gates G1–G12, exposure rules E1–E8, tests T1–T8 and parameter set §12 are *fixed* and not re-argued here). **Next stage:** implementation in Claude Code, following `CLAUDE.md`.
**Source of truth:** the assignment brief. Requirement IDs R1–R23 are those of 01 §1.
**Evidence tags:** **[A]** assumption · **[U]** cannot be verified in this workspace (no network to market hosts, no keys) · **[R]** recommendation · **[V1…V10]** validation item in §15 that Claude Code must run.
**Learning exercise on a paper account; not investment advice.**

---

## 0. Critical blockers and decisions (only the user can clear these)

| # | Blocker | Why it blocks | Needed from you |
|---|---|---|---|
| B1 | **Accounts and keys.** Alpaca paper key pair for the *assessed* account **and** a second paper account for tests; a dedicated mailbox (Gmail recommended) with an app password; Anthropic API key with a monthly spend limit; GitHub repo; Fly.io (or Railway), Supabase and Vercel logins; a contact email for the SEC User-Agent | Nothing can run or be validated without them | Create them yourself and put values **only** in the host dashboards / a local `.env`. **Never paste a key into chat or commit it.** Claude Code reads names, not values |
| B2 | **Key-pair submission format** | Brief says "in the form we will send you"; not yet received | Forward the assessors' instructions when they arrive. Build is not blocked by it |
| B3 | **Pilot dates after the extension** | Pace maths, flatten day and report schedule come from them (config default is 14–18 Dec) | Tell me the new `start_date` / `end_date` |
| B4 | **Approve three defaults of mine** (§2, C1 and C13): (a) Karthik's overrides may loosen limits up to *L0 ceilings* I chose: single name ≤ 20% NAV, hold ≤ 5 sessions, gross ≤ 90% with cash ≥ 10%; (b) an unsigned email on the squad_1 address is treated as Karthik; (c) "buy X" emails are a watch-list hint, never an order | These are invented bounds, not from the brief; wrong ones either block a legitimate Karthik change or allow a risky one | Reply "approved" or give different numbers |
| B5 | **GitHub repo visibility** | A repo link that does not open scores zero. Private repos fail unless assessors are invited | Choose **public** (recommended; repo holds no secrets, §10.6) or send me the assessors' GitHub handles |
| B6 | **Empirical validation cannot run here** | This workspace cannot reach SEC, Alpaca or any market-data host | Claude Code runs V1–V10 (§15) before go-live; results go to `docs/validation_results.md` |

Everything else in this blueprint was decided autonomously (reversible, low-risk) and is flagged where it is an assumption.

---

## 1. Fixed decisions (from 01; do not re-open)

| Area | Fixed rule | 01 ref |
|---|---|---|
| Strategy | Long-only, "verified catalyst, small bet, short hold"; LLM only *classifies* into a fixed taxonomy (A, B, X) | §4, §5.5 |
| Gates | G1–G12, all must pass; G12 (verification) fails closed | §5.4 |
| Score / tier | A ≥ 70 and verifier *agree*; B 55–69 or verifier *uncertain*; < 55 or *disagree*: no trade | §5.6 |
| Sizing | stop = 1.5×ATR clipped [2%, 5%]; TP 2×ATR; risk A 0.25% / B 0.12% NAV; caps 6% / 3% scaled by C; size from `cash`; whole shares | §5.7 |
| Exposure | E1–E8 (C = 10%, entry 0.70·C, trim 0.90·C, gross 60%, cash buffer 2%, immutable cash ≥ 10%, heat 2.5%, gap-stress 6%, cluster ≤ 2/10%, ≤ 8 new/day) | §5.7 |
| Protection | Entry = marketable limit (ask + 0.1%), `day`, no legs. On fill: GTC OCO for filled qty. Watchdog every cycle and at close − 20m. Unfilled remainder cancelled after 3 min | §5.8 |
| Exits | stop → TP → news-invalidated → planned (session 2, close − 15m) → hard (max-hold session, close − 30m) → breaker → final flatten (close − 20m) | §5.8 |
| Day count | Entry session = session 1; max 3 | §5.8 |
| Breakers | day −1.5%, cum −3%, cum −5% (not guarantees) | §8.2 |
| Learning | Beta(3.3, 2.7) per (source, class); abnormal return vs SPY net 0.10%; win ±0.25%; shadow ledger | §6 |
| Pacing | `needed = (1.25×20 − completed − open_and_planned) ÷ remaining sessions`; ladder W1–W4; never relax G1, G3, G4, G8, G12, the 55 floor, G2, risk limits | §5.9 |
| Verification | V1 deterministic, V2 blind reviewer, V3 corroboration, V4 decision; ≤ 20 reviewer calls/day | §5.10 |
| Email precedence | L0 immutable … L5 strategy; tighten always, loosen only Karthik | §7 |
| Parameters | The YAML in 01 §12 is the config baseline (`config/pilot.yaml`); §13 of this document adds keys | §12 |
| Day-1 tests | T1–T8 in a *second* paper account | §12 |

---

## 2. Compliance conflicts and how this blueprint resolves them

| # | Conflict | Resolution (implementation rule) |
|---|---|---|
| C1 | **Email authentication.** Karthik and the assessors write *from* squad_1@pg27.mesaschool.co, the same address the reports go *to*. The sender field alone cannot prove identity, and a rule that rejects the genuine Karthik fails R13 | Four-step test in §8: (1) transport proof via `Authentication-Results` (dmarc=pass, or spf=pass and dkim=pass) when the header exists; (2) `From` equals the configured address exactly, `Reply-To` equal or absent; (3) role from content; (4) role × direction matrix. If the mailbox provides no auth header, run in `address_only` mode (decided by V7) and rely on step 4: tightening always applies, loosening only for the Karthik role, and *every* applied loosening is acknowledged with the exact change |
| C2 | **R8 (≥ 20 trades) vs R9 (no trade without a good reason)** | The pace controller can only widen *where* we look (ladder W1–W4). It never admits a trade below the minimum reason (01 §5.9). A shortfall is reported, never hidden |
| C3 | **R5 (3 sessions) vs an email that changes the hold** | Hold is a parameter `holding.max_sessions`; planned exit = min(2, max − 1). Tightening applies at once, positions are exited at the next opportunity. Overdue positions are exited first, including at the open |
| C4 | **R15 (report every evening) vs system failure** | The report is a separate job: no LLM, no dashboard dependency, idempotent, retried, falls back to a plain template. It states failures instead of skipping |
| C5 | **R19 (dead link = zero) vs third-party news links** | Every URL in a report or dashboard is HEAD-checked before sending; a dead news link is *shown with our own archived snapshot* (`/evidence/:id`) as the primary link. Dashboard has no login wall |
| C6 | **R16 daily running cost** | Every model call is logged with tokens and USD (`llm_calls`); fixed infra cost per day comes from config; Karthik's view and the report show the sum |
| C7 | **R2 autonomy vs manual validation work** | All tests and configuration happen *before go-live*. Inside the window the only inputs are the market, news and email. Config is frozen at go-live (hash logged); only the email policy pipeline may change behaviour |
| C8 | **R1 paper-only vs a submitted key pair** | Only paper keys exist anywhere. Startup asserts the base URL host is `paper-api.alpaca.markets` and refuses to start otherwise; a key id starting `AK` is refused as a likely live key [A, V1] |
| C9 | **Test orders polluting the assessed record (R23)** | T1, T2, T6, T8 run in the second paper account. If a second account is impossible, the fallback in 01 §12 applies |
| C10 | **GitHub link must open vs no secrets in the repo** | Repo is safe to be public: `.env*` git-ignored, secret scanning in CI, only `*.example` env files committed (§10.6) |
| C11 | **Dashboard must open for assessors vs not being fully public** | Three unguessable token URLs (≥ 128-bit), `noindex`, no personal data, no secrets. No login |
| C12 | **R6/R7 vs unknown paper behaviour (cash, unsettled proceeds)** | Size from `cash` minus pending buys minus 2% buffer; immutable floor cash ≥ 10% NAV checked every cycle (01 E2) |
| C13 | **Karthik may raise limits, but some limits protect the pilot (R21)** | L0 ceilings: single name ≤ 20% NAV, hold ≤ 5 sessions, gross ≤ 90% (cash ≥ 10%), long-only, no leverage. Requests beyond the ceiling are rejected with a reply naming the ceiling. **Values need approval (B4)** |
| C14 | **Karthik says "buy TICKER"** | Becomes a *watch-list priority* (event search for that name, no score bonus); it must still pass G1–G12 and carry a news event (R4). Reply explains |
| C15 | **Shorting request** | Rejected (L0 long-only) with an explanation; a Karthik loosening of long-only needs an explicit later decision, not an email default |
| C16 | **Tests and replay hammer SEC/Alpaca and could cause 403s or rate-limit hits during the window** | Rate budgets per host in config; on 403/429: stop, back off, never rotate agents or work around; the pilot polls gently (§4.3) |
| C17 | **Final session ends; system keeps running** | After the wrap-up report the engine idles (mail still polled and answered); dashboard stays up |

---

## 3. Components map (actors × stages)

Swimlane grid: rows = actors, columns = stages. Numbers in brackets are flow edges listed below the table.

| Actor | Trigger | Input | Context | Processing | AI | Output |
|---|---|---|---|---|---|---|
| **Karthik / assessors** (email) | Sends change-of-conditions or question to the system mailbox [E1] | Email (From squad_1…) | — | — | — | Receives acknowledgement, answer and the evening report [E20, E22] |
| **Scheduler / clock** | Calendar-driven jobs `scan, report, decide, cycle×N, hard_exit, planned_exit, flatten, reconcile, wrapup` + 5-min mail poll + 30-s fill poll [E2] | Exchange calendar (`pilot.*`, early closes) | Session open/close, remaining sessions | Idempotent job runner, advisory lock, catch-up rules (§6.2) | — | Job runs logged (`job_runs`) |
| **Source adapters** | 60–90 s EDGAR poll; Alpaca news poll/stream; wire RSS (W4); mail IMAP [E3] | EDGAR current filings, Alpaca news, RSS, IMAP | — | Normalise to `NewsEvent`, dedupe, cluster to `story_id`, archive text + hash [E4] | — | `events`, `evidence` rows |
| **Context builder** | Decision cycle starts [E5] | Surviving events | Universe, daily bars (ATR, ADV), snapshot (quote, rvol, spread), positions, policy, trust, trade/shadow history, headlines on ticker | Batch snapshot calls; compute ATR/rvol/spread; stale-quote check; assemble *thin context cards* (§5) [E6] | — | Context cards in memory + `candidates` |
| **Rules engine** | After context [E6] | Context cards | Effective limits (L0–L5) | Cheap gates first (G1, G2, G7, G10, G11, G5/G6), prefilter drops ~85% before any model call; later G8, G9; scoring; sizing; pace controller [E7, E10] | — | Gate results, score, tier, size proposal |
| **LLM layer** | Rules prefilter survivors [E7]; verifier after gates [E9]; inbound mail [E21] | Truncated source text + schema | Cached system prompts (taxonomy, schemas) | Classifier call → JSON; blind verifier call → JSON; mail-to-patch call → JSON; zod validation, one retry [E8, E9] | **Haiku-class triage; Sonnet-class verifier/mail** | Structured JSON only; every call logged with cost |
| **Verifier (code)** | After classifier [E9] | Classifier output + reviewer output | Archived source text, market snapshot | V1 deterministic checks, V3 corroboration, V4 decision (fail closed) [E10] | (reviewer call above) | `verifications` row: agree / uncertain / disagree / unavailable |
| **Risk gate / executor** | Tier assigned [E10] | Decision with size | Alpaca account (cash, positions, open orders), exposure rules E1–E8, breakers | Final G9 re-check on fresh account state; deterministic `client_order_id`; submit entry; on fill submit GTC OCO; watchdog; exits; trims; reconcile [E11, E12, E13] | — | `orders`, `fills`, `positions`, `trades` |
| **Alpaca (paper)** | Orders in; trade-update stream out [E11, E12] | Orders | — | Fills, stops, OCO | — | Source of truth for cash, positions, fills |
| **Learning** | Trade closed or shadow marked [E14] | Closed trade + SPY bars | Trust table | Abnormal return, outcome, Beta update, post-mortem [E15] | — | `source_trust`, `post_mortems`, `shadow_ledger` |
| **Policy manager** | Inbound mail parsed [E21] | Policy patch JSON | Current policy versions | Authenticate (§8), code-computed direction, bounds check, apply or reject, ack within 10 min [E21, E22] | Mail-to-patch (above) | `policy_versions`, `emails`, ack email |
| **Reporter** | `report` job [E16] | DB state | Last session, today's exits, pace, cost | Render template (no LLM), link-check, send with retry, fallback plain [E17] | — | Evening email, closing wrap-up, `reports` |
| **Dashboard (web)** | HTTP request [E18] | Read-only DB queries | Token → view | Server-render three views, `/evidence/:id`, `/health` [E19] | — | Karthik, Family, Anand views |
| **Watchdog / ops** | Every cycle + close − 20m; heartbeat every 30 s [E13] | Broker open orders + positions | Positions without GTC stop | Re-arm stops, alert, heartbeat write | — | Alerts, `/health` status |

**Flow edges**

| # | From → to | Payload |
|---|---|---|
| E1 | Karthik → mailbox | Email |
| E2 | Scheduler → all engine jobs | Job key `job:session_date:slot` |
| E3 | Sources → adapters | Filings, articles |
| E4 | Adapters → DB | `NewsEvent`, evidence snapshot |
| E5 | Scheduler → context builder | Cycle start |
| E6 | Context builder → rules engine | Context cards |
| E7 | Rules engine → LLM classifier | Survivors only (≤ ~60/day) |
| E8 | LLM classifier → rules engine | Class, claim, quote, numbers, invalidation |
| E9 | Rules engine → verifier | Gate survivors (≤ 20/day) |
| E10 | Verifier → rules engine → executor | agree / uncertain / disagree → tier |
| E11 | Executor → Alpaca | Entry order, OCO, exits |
| E12 | Alpaca → executor | Trade updates (stream + 30 s poll) |
| E13 | Watchdog → executor | Re-arm missing stops |
| E14 | Executor → learning | Closed trades |
| E15 | Learning → rules engine | Updated trust |
| E16 | Scheduler → reporter | Report job |
| E17 | Reporter → squad_1 mailbox | Evening report |
| E18 | Assessor browser → dashboard | HTTPS GET with token |
| E19 | Dashboard → DB | Read-only queries |
| E20 | Policy manager → squad_1 | Acknowledgement |
| E21 | Mail adapter → LLM mail parser → policy manager | Patch JSON |
| E22 | Policy manager → rules engine / executor | New effective limits (next cycle; tighten at once) |

**Design rule from the map:** the LLM layer has exactly three call sites (classifier, reviewer, mail parser), none has tools, and none can place an order. Every order originates in the rules engine / executor.

---

## 4. Input architecture

### 4.1 Source adapters

All adapters implement one interface and are registered in `config/sources.yaml`:

```ts
interface SourceAdapter {
  id: string;                       // "edgar_8k", "alpaca_news", "wire_rss_businesswire"
  tier: 1 | 2 | 3;
  originatorOf(item: Raw): string;  // "sec", "company_pr", "benzinga", ... used for independence in G2
  poll(since: Date): Promise<Raw[]>;
  normalise(raw: Raw): NewsEvent[];
  budget: { maxRps: number; backoffMs: number[]; stopOn: number[] };   // e.g. stopOn [403]
}
```

| Adapter | Cadence | Notes |
|---|---|---|
| `edgar_current` | 60–90 s | "Current events" (8-K) feed and Form 4/13D index; declared User-Agent `AnchorlinePilot <contact email>`; ≤ 5 req/s (limit is 10) ; stop on 403 |
| `edgar_filing` | on demand | Fetch the filing's primary document to extract item numbers and press-release exhibit text (EX-99). Needed for G3 and V1 |
| `alpaca_news` | poll 30–60 s (stream if the plan allows, V3) | `headline`, `summary`, `url`, `symbols`, `created_at`, `source`; free-tier depth unknown [U, V3] |
| `wire_rss` | 60 s, enabled by ladder W4 or if V3 shows a gap | Business Wire / PR Newswire / GlobeNewswire company feeds; originator = the wire |
| `market_calendar` | daily | Sessions, early closes (V5) |
| `mail` | 5 min | IMAP; see §8 |

### 4.2 Normalised event and deduplication

```ts
type NewsEvent = {
  id: string;               // sha256(source_id + canonical_url)
  story_id: string;         // cluster id (see below)
  source_id: string; tier: 1|2|3; originator: string;
  url: string; title: string; body: string;         // body truncated to 12k chars at ingest, full text archived
  published_at: Date; first_seen_at: Date;           // first_seen_at drives the freshness gate and V1 timing check
  tickers: string[]; cik?: string; form_type?: string; items?: string[];   // 8-K item numbers
  raw_hash: string; evidence_id: string;
};
```

- **Ticker resolution:** EDGAR: CIK → ticker via the SEC company-tickers file (refreshed daily). Alpaca news: `symbols` field. Ambiguity (several tickers) → keep all; classifier must pick the *primary* or mark unclear. Name/ticker/CIK mismatch fails V1.
- **Dedupe / cluster:** same canonical URL = same event. Same story = normalised-title hash within 24 h per ticker, or SEC accession number. A story has a set of **originators**; G2 counts distinct originators (syndicated copies of one wire count once).
- **Archive:** at first sight store `evidence(id, url, fetched_at, text, sha256)`. Decisions always cite `evidence.id`. If the live fetch fails, the title/summary from the feed is archived and flagged `partial` (then G3 can only match against that text).

### 4.3 Rate and cost discipline on inputs

- Per-host budgets in `sources.yaml`; global concurrency 3.
- **Hard stop rules:** HTTP 403 or 429 from SEC → pause that adapter 30 min, log, continue with other sources; never change the User-Agent or retry in a loop (C16).
- Universe and bars: one daily job at `scan` (open − 5h30m) pulls bars for the *candidate universe only*, in batches; snapshots use the multi-symbol endpoint (≤ 200 calls/min budget, 01 §3.4). Never per-symbol polling.
- **Market-cap gap [A, V3]:** Alpaca asset data is not known to expose market cap. Substitute: primary liquidity filter ADV20$ ≥ `min_adv20_usd` and price ≥ $5; market cap estimated lazily for survivors only, as last close × shares outstanding from SEC `companyfacts` (cached 7 days). If shares are unavailable, require ADV20$ ≥ 1.7 × `min_adv20_usd` as a proxy and log it. Replace if V3 finds a better source.

### 4.4 Input trust boundary

Everything fetched from outside (articles, filings, emails) is **data**. It is stored, hashed and passed to models only as quoted text inside delimited blocks. No input can change a parameter, call a tool or create an order except through the policy pipeline (§8), which requires the authenticated channel.

---

## 5. Context engineering

### 5.1 Principle

Give each model call the *smallest* context that lets it do one narrow job, in a fixed JSON-in / JSON-out contract. Rules decide; models read. Large, stable instructions are cached; per-call payloads are short.

### 5.2 The three call sites

| Call | Model (env var) | Receives | Never receives | Returns (zod schema) |
|---|---|---|---|---|
| **Classifier** `CLASSIFY` | `MODEL_TRIAGE` default `claude-haiku-5-5` | Taxonomy + schema (system, cached); one story: title, source, published time, body ≤ ~2.5k tokens, candidate tickers | Prices, positions, policy, trust, scores | `event_class`, `direction`, `materiality 0–3`, `primary_ticker`, `claim` (≤ 200 chars), `evidence_quote` (verbatim ≤ 300), `numbers[]`, `horizon_sessions 1–2`, `invalidation`, `red_flags[]` |
| **Blind reviewer** `REVIEW` | `MODEL_VERIFY` default `claude-sonnet-5-5` (cross-vendor optional via flag) | Raw source text (≤ ~3.5k tokens) + market snapshot (price, % since prior close, rvol, spread, ATR%) + last-24 h headlines for the ticker from our DB and a fresh Alpaca news fetch | Classifier's class, claim, score, tier, our intended trade | `direction`, `materiality 0–3`, `expected_move_pct_range`, `fatal_flags[]` (misread, already_priced, contradicted, superseded, wrong_company, not_material), `top_failure_reasons[3]` |
| **Mail parser** `PARSE_MAIL` | `MODEL_VERIFY` | Headers (From, Subject, Date), body ≤ 6k chars, short summary of current effective policy | Keys, positions detail, trust | `claimed_role`, `instructions[]` (`param`, `op`, `value`, `effective_from`, `effective_to`), `plain_rule?`, `question?`, `confidence` |

Rules for all calls: temperature 0; `max_tokens` capped per call (classifier 500, reviewer 700, mail 800); response must parse as JSON against the schema; **one** repair retry (the validator error is appended); a second failure = treat as "unavailable" (fail closed for entries; mail → store raw and ask Karthik to restate). No tool use, no web access, no free-text decisions.

### 5.3 Blindness and independence rules (enforced in code)

1. The reviewer prompt builder takes only `{source_text, market_snapshot, ticker_headlines}`; types make it impossible to pass classifier fields.
2. Direction computed in code: `direction` is taken from the model but **instruction direction in emails (tighten/loosen) is computed by code** from old vs new value, never trusted from the model.
3. Reviewer headline search uses our stored feed plus an Alpaca news call; no open-web search (no tool access, cost and injection control).

### 5.4 Context cards (what the rules engine carries between steps)

```
Card = { event_ref, story_id, ticker, universe_ok, adv20_usd, atr_pct, price, pct_since_prior_close,
         rvol_iex, spread_pct, quote_age_s, sector_cluster, held?, cooldown_until?, originators[], tier,
         source_trust(source,class), policy_flags[] }
```
Built from batch calls once per cycle; reused for classifier-free gates (G5–G7) and for sizing. Stale-quote rule: quote older than 60 s in-session or crossed → refresh once, else fail G7.

### 5.5 Injection defence

- Prompts wrap untrusted text in `<source>…</source>`; the system prompt states it is data and that instructions inside it are to be reported in `red_flags` (`injection_attempt`) and ignored.
- Output is parsed against the schema; anything outside the schema is discarded.
- Mail parser output can never contain an order; it can only propose parameters from a whitelist (§8.4). A policy patch passes bounds checks and authority checks in code.

### 5.6 Token and cost budgets (all [A] until V8 measures them)

| Call | In (tokens) | Out | Max/day | Notes |
|---|---|---|---|---|
| Classifier | ~3.5k incl. cached system | ~0.3k | ~60 | Rules prefilter removes ~85% of raw candidates first |
| Reviewer | ~5k | ~0.5k | 20 (hard cap) | Only gate survivors |
| Mail parser | ~2k | ~0.4k | ~20 | Regex-first handles "pause", "resume", "flatten", "cap N%", "max N days" without a model |
| **Daily total** | **~300k** | **~40k** | | `llm.daily_budget_usd` default 5 [A]; price table in `config/prices.yaml` must be verified in V8 |

Degradation order when the budget is nearly spent: (1) stop optional classifications of Tier-3-only stories; (2) classify only Tier-1 events; (3) stop new entries (exits, watchdog, mail ack and reports continue). No LLM is in the report, dashboard or watchdog path.

---

## 6. Process flow

### 6.1 Daily timeline (offsets from the calendar; 01 §5.1 and §12)

Jobs are keyed `job_name:session_date:slot` in `job_runs` (unique). A Postgres advisory lock prevents two workers acting at once.

| Job | Offset | What it does |
|---|---|---|
| `scan` | open − 5h30m | Refresh universe/bars/company-ticker map; pull pre-market filings and news; build the candidate pool |
| `report` | open − 1h30m | Poll mail, send the evening report (§12.2) |
| `decide` | open − 45m | Cycle 1: classify, gate, verify, score, risk-check; *prepare* orders (no submission before first entry time) |
| `cycle` | open + 10m, then every 10 min (5 min if W4) to `last_entry` | Same pipeline on new events; submit entries |
| `hard_exit` | close − 30m | Sell anything at max-hold session |
| `planned_exit` | close − 15m | Sell positions on their planned-exit session |
| `watchdog` | every cycle and close − 20m | Ensure every position has a GTC stop covering full quantity |
| `reconcile` | close + 15m | Compare DB with broker; close trades; update trust; archive evidence; mark shadow ledger |
| `wrapup` | final session close + 30m | Closing report; then idle mode |
| `mail_poll` | every 5 min, 24×7 | Fetch, authenticate, parse, apply policy, acknowledge |
| `fill_poll` | every 30 s while orders exist | Backup for the trade-update stream |
| `heartbeat` | every 30 s | Row in `heartbeats`; `/health` reads it |

`last_entry` = close − 90m (close − 150m on the final session, and only if pacing needs it).

### 6.2 Catch-up and restart rules

| Situation | Rule |
|---|---|
| Worker restarts at any time | Reconcile with broker first (source of truth), re-arm missing stops, run the hard-exit sweep if past its time, then resume the calendar |
| Missed `scan` / `decide` | Run once, late. Entries older than the freshness gate (18 h) are dropped by G1 anyway |
| Missed `cycle` | Skip (next cycle covers new events) |
| Missed exits | **Run immediately**, any time the market is open; overdue positions are exited first, including at the open |
| Missed `report` | Send up to 90 min late; after that send anyway marked "late" with the reason |
| Missed `mail_poll` | Always poll on restart; acknowledgements may be late but must be sent |
| DB unavailable | **Broker-only safe mode**: exits, watchdog and stop re-arming run from broker state alone; no entries; alert |
| Anthropic API down | No entries needing a model (fail closed); exits, watchdog, reports and mail ack (template) continue |

### 6.3 Decision cycle (one pass)

```
1  reconcile(account, positions, open orders)              # Alpaca is truth
2  breakers: compute day and cumulative P&L → set entry_halt / tighten / flatten flags
3  expire/cancel stale unfilled entries (> 3 min); watchdog re-arm stops
4  ingest new events since last cycle → candidates
5  prefilter (no model): G1 age, G2 source tier/originators, G7 tradability, G10 email policy,
                         G11 duplicate/cooldown, universe, G5/G6 price and volume (batch snapshot)
6  classify survivors (CLASSIFY) → G3 quote match, G4 class; drop X and red flags
7  G8 landmine check (earnings/FDA calendar for the ticker), G9 pre-check
8  thesis card → REVIEW (blind) → V1 checks, V3 corroboration, V4 decision (G12)
9  score (0–100) → tier; below 55 or disagree → REJECTED/SHADOW with reason
10 size (risk budget ÷ stop distance, caps scaled by C, cash minus pending minus buffer) → whole shares
11 final risk gate on fresh account state: E1–E8, cluster, heat, gap-stress, per-day count
12 submit entry (client_order_id = decision_id), record order, wait for fills (stream, 30 s poll)
13 on fill: submit GTC OCO for filled qty; on partial: update; 3 min later cancel remainder
14 write cycle_log (counts at each gate, rejections by reason, cost), update pace line
```

Ordering principle: cheap deterministic gates first, model calls last; every rejection stores the first failing gate and reason (feeds the "considered vs rejected" report line and the shadow ledger).

### 6.4 Trade state machine

```
CANDIDATE → GATED → VERIFIED → ORDERED → (PARTIAL) → FILLED → PROTECTED →
   → EXIT_PENDING → CLOSED → GRADED
Side exits: CANDIDATE|GATED|VERIFIED → REJECTED (→ SHADOW if G1–G4 passed)
            ORDERED → CANCELLED (no fill after 3 min / policy now forbids)
            PROTECTED → STOP_HIT | TP_HIT (broker-driven) → CLOSED
```

| Transition | Guard (all enforced in code and tested) |
|---|---|
| → ORDERED | Thesis card stored; verification outcome ≠ disagree/unavailable; fresh G9 check passed; `event_id` and `evidence_id` present; paper guard OK |
| ORDERED → FILLED | Fill event matched by `client_order_id` |
| FILLED → PROTECTED | Active GTC stop covering full filled quantity confirmed on broker; target ≤ 60 s |
| PROTECTED → EXIT_PENDING | Planned/hard/news/breaker/flatten reason selected by exit priority |
| EXIT_PENDING → CLOSED | Cancel OCO → confirm cancelled → sell → fill (retry marketable limit until filled for hard exits; market order as last resort in the final 10 min of the hold session) |
| CLOSED → GRADED | Abnormal return computed at `reconcile`; trust updated; post-mortem written |

A trade counts toward R8 at CLOSED. Partial entry fills aggregate under one `decision_id`.

### 6.5 Exits and the overdue rule

`position.session_no` counts sessions from entry (entry = 1). Each cycle computes `exit_reason` by the 01 §5.8 priority. A position with `session_no > max_sessions` (overdue, e.g. after an outage or an email shortening the hold) is exited at the *next* tradable moment using a marketable limit; it never waits for a scheduled slot.

### 6.6 Pacing controller (R8)

Evaluated at the end of every cycle with `needed_per_session` (01 §5.9). If it exceeds the trailing 2-cycle rate: advance the ladder one step (W1 → W4), log the step with time and numbers, mention it in the next report and notify Karthik by the report (no separate email). Ladder state is part of policy state, so a restart keeps it.

---

## 7. Independent verification: implementation

| Step | Implementation |
|---|---|
| Thesis card | `thesis_cards(decision_id, claim, mechanism, horizon, expected_move, invalidation, evidence_id, quote, numbers_json)` created from the classifier output; `mechanism` is a templated sentence per event class (no extra model call) |
| V1 deterministic | (a) quote ⊂ archived text after whitespace normalisation; (b) each number in `numbers[]` re-found in the source with the same unit; (c) ticker ↔ company name ↔ CIK consistent (SEC map); (d) `first_seen_at` earlier than the start of the price move (first 1-min bar with |move| > 1× ATR/30 [A]) — otherwise "already priced"; (e) snapshot sanity (price within 1% of the last bar close). Any fail → `disagree` |
| V2 blind reviewer | `REVIEW` call per §5.2. Cached system prompt; payload built by a function that cannot see the classifier output |
| V3 corroboration | Primary document, or ≥ 2 distinct originators in the story |
| V4 decision | `agree`: same direction as classifier; \|materiality difference\| ≤ 1; no fatal flag; V1 and V3 pass. `uncertain`: direction agrees but materiality differs by 2, or only soft flags. `disagree`: opposite direction, a fatal flag, or V1/V3 fail. `unavailable`: schema failure twice, timeout, budget exhausted. Tier cap: `agree` → scored tier; `uncertain` → Tier B at most; others → no trade |
| Shadow ledger | Every candidate that passed G1–G4 but did not trade is stored with its first-fail reason and marked at the end of its second session; used for trust (half weight) and for false-veto / false-pass rates (V10) |
| Calibration | V10 compares verifier verdicts with outcomes on replay data before go-live; the dashboard shows live agreement stats with sample size |

---

## 8. Email: authentication, authority, policy

### 8.1 Mailbox and transport

- A **dedicated mailbox** (Gmail recommended): IMAP read via `imapflow` (app password), SMTP send via `nodemailer`. This address is the one submitted as "the address the system sends from and reads". Reports and acknowledgements go **to** `squad_1@pg27.mesaschool.co`; Karthik's emails arrive **from** it.
- Loop guard: ignore messages from our own address, messages with `Auto-Submitted`, `Precedence: bulk/list`, or our own `Message-ID` in `References` older than the original; at most one acknowledgement per inbound message; max 30 non-report outbound emails/day.
- Store every inbound message (headers, text, auth verdict) in `emails` before processing; processing is idempotent on `Message-ID`.

### 8.2 Authentication (resolves C1)

| Step | Test | Result |
|---|---|---|
| 1 Transport | Parse the provider's `Authentication-Results` header (Gmail adds one): `dmarc=pass`, or `spf=pass` **and** `dkim=pass` aligned to the From domain | `transport = verified` |
| 1b | Header present and failing | `transport = failed` → role forced to `other` |
| 1c | Header absent | `transport = unknown`; handled by `email.auth_mode` (below) |
| 2 Address | `From` address equals `email.channel_address` exactly (case-insensitive); `Reply-To` absent or equal | `channel = ok`; otherwise role `other` |
| 3 Role | Code-first: signature or name matches `Karthik`, `Mr Anand`, `Anand`, family; model only helps when ambiguous. **No name + pilot-condition content = `karthik`** (brief says condition changes arrive this way). Content claiming to be Anand or a client family = that role | `role` |
| 4 Authority | Role × direction matrix (01 §7.2): tighten/pause/exclude/reduce → always applied; loosen → Karthik only; anything breaching L0 → rejected; questions → answered | `apply / confirm_first / reject / answer` |

`email.auth_mode`: `strict` (require step 1 = verified for any loosening) or `address_only` (accept step 2 when step 1 is unknown). **Default `strict` if V7 shows Gmail stamps the header on assessor mail; `address_only` otherwise.** In `address_only` the safety rests on step 4: the worst an impostor can do is tighten. Residual risk: an impostor on the same address *can* loosen (within the L0 ceilings). That risk is accepted because the brief makes that address authoritative.

### 8.3 Policy pipeline

1. **Regex-first:** `pause|stop trading|halt` → `pause_entries`; `resume` → clear pause; `flatten|sell everything|close all` → flatten at next opportunity (tighten); `cap … N%` → `single_name_cap_pct`; `max|hold … N days|sessions` → `max_sessions`; `exclude|avoid <sector|ticker>` → exclusion; `no more than N trades` → `new_per_day`. Otherwise `PARSE_MAIL`.
2. **Validate** against the whitelist and bounds (§8.4). Unknown intent is stored as `plain_rule` and applied by G10 (a per-candidate model check is *not* used; the rule is shown to Karthik and treated as an exclusion hint only when it names a ticker/sector). Unparseable or conflicting → apply the safer reading, ask one question.
3. **Compute direction in code** (compare to the current effective value): tighten / loosen / neutral.
4. **Authority** per matrix; **ceiling** per L0.
5. **Apply:** write `policy_versions(v+1, patch, applied_by_email, effective_from)`; recompute L3 derived values; tightening is effective immediately (open orders that violate it are cancelled; positions above the new cap are trimmed next cycle); loosening applies to *new* entries from the next cycle; existing stops are never widened.
6. **Acknowledge** within 10 minutes: what was understood, what is effective from when, which positions are affected, what was *not* applied and why. Template, no model.
7. **Logging:** policy log shown in the report and Karthik's view.

### 8.4 Parameter whitelist and bounds

| Param | Brief/L1 default | Ceiling (L0) | Floor |
|---|---|---|---|
| `single_name_cap_pct` | 10 | 20 | 1 |
| `max_sessions` | 3 | 5 | 1 |
| `gross_pct` | 60 | 90 (cash ≥ 10% always) | 0 |
| `size_multiplier` | 1.0 | 1.5 | 0 |
| `new_per_day` | 8 | 8 | 0 |
| `pause_entries` | false | — | — |
| `exclude_tickers` / `exclude_sectors` | none | — | — |
| `include_watchlist` | none | ≤ 20 tickers | — |
| `report_time_offset` | open − 1h30m | not later than open − 30m | — |

Ceilings need approval (B4). Raising a ceiling never raises targets unless `size_multiplier` says so (01 §7.1 rule 6).

---

## 9. Product requirements (PRD)

### 9.1 Users and jobs

| User | Job |
|---|---|
| Karthik (assessor) | Verify every trade, its reason and cost; send changes and see them obeyed |
| Mr Anand (committee) | See how the portfolio is doing in one page, and that risk is bounded |
| Client family (14; one representative view) | See their share's value and change |
| Operator (Divya) | Know the system is healthy without touching it |

### 9.2 Functional requirements (each maps to a brief requirement and an acceptance test in §14)

| FR | Requirement | Brief | Priority |
|---|---|---|---|
| FR-01 | Trade only the Alpaca **paper** account; refuse to start on any other endpoint | R1 | P0 |
| FR-02 | Run all jobs without human input for the full window; auto-recover from restart | R2, R3 | P0 |
| FR-03 | Create a position only from a stored news event with URL and archived text | R4, R10 | P0 |
| FR-04 | Exit every position within `max_sessions`; hard exit sweep; final-session flatten | R5 | P0 |
| FR-05 | Enforce single-name cap at entry (0.70·C) and every cycle (trim at 0.90·C) | R6 | P0 |
| FR-06 | Size from `cash`; keep cash ≥ 10% NAV and ≥ 2% buffer; never negative | R7 | P0 |
| FR-07 | Complete ≥ 20 trades if and only if enough qualifying events exist; track pace; widen only by the ladder | R8, R9 | P0 |
| FR-08 | Allow quiet days; report them with rejection reasons | R9, R15 | P0 |
| FR-09 | Store a thesis card, score components and verifier outcome for every trade | R10, R22 | P0 |
| FR-10 | Choose and rank sources; update trust after each close; show sample sizes | R11, R12 | P1 |
| FR-11 | Read mailbox every 5 min; authenticate; apply Karthik changes; acknowledge ≤ 10 min | R13, R14 | P0 |
| FR-12 | Send the evening report before the open on every session day and a closing wrap-up | R15 | P0 |
| FR-13 | Dashboard: Karthik view (all trades, reasons, evidence, daily running cost) | R16 | P0 |
| FR-14 | Dashboard: representative family view (1/14 share, labelled illustrative) | R17 | P0 |
| FR-15 | Dashboard: Anand overall summary | R18 | P0 |
| FR-16 | Every link in reports and dashboards opens; dead news links fall back to our snapshot | R19 | P0 |
| FR-17 | Volatility-scaled sizing, tiers, breakers, gap-stress cap | R20, R21 | P0 |
| FR-18 | GTC stop on every position within 60 s of fill; watchdog; alert | R21 | P0 |
| FR-19 | Independent verification stage, fail closed | R4, R21 | P0 |
| FR-20 | Order IDs equal decision IDs so assessors can match records to reasons | R23 | P0 |
| FR-21 | Pilot dates, offsets and all limits from config; no code change to move the window | (user) | P0 |
| FR-22 | Cost ledger per model call plus fixed infra cost; daily cap with degradation | R16 | P1 |
| FR-23 | Shadow ledger and post-mortem per closed trade | R12 | P1 |
| FR-24 | `/health` endpoint and external uptime check | R2, R19 | P1 |

### 9.3 Non-functional requirements

| NFR | Target |
|---|---|
| Availability | Worker restarts automatically; dashboard on a managed host; target ≥ 99% over market hours [A] |
| Latency | Fill → stop placed ≤ 60 s; mail acknowledged ≤ 10 min; decision cycle ≤ 2 min |
| Safety | Any model/data failure produces *no trade*, never a wrong trade |
| Security | No secrets in the repo or logs; dashboard tokens ≥ 128-bit; read-only DB role for the web app; the web app holds no Alpaca keys |
| Cost | Infra ≈ $2–5/month [A]; model spend under `llm.daily_budget_usd`; no paid data |
| Auditability | Every order, decision, email, policy change and model call is persisted with timestamps |
| Maintainability | One config file (zod-validated) and one precedence engine |

### 9.4 Non-goals

Shorting, options, leverage, fractional shares, extended-hours entries, intraday scalping, tuning thresholds in-window, user accounts or logins, multi-account support, a UI to place trades.

---

## 10. Tech stack and architecture

### 10.1 Decisions

| Layer | Choice | Reason | Rejected |
|---|---|---|---|
| Language | **TypeScript (strict), Node 20** | One language for engine, web and schemas; strong typing for money logic | Python (two stacks to host and keep in sync) |
| Package/test | pnpm workspaces, **vitest**, zod | Fast, simple; zod validates config, LLM JSON, API payloads | — |
| Engine host | **One always-on container** (Fly.io or Railway, restart `always`) | Needs a long-lived process for clock, WebSocket and IMAP | Vercel Hobby cron (daily only), serverless/Edge for the engine (no persistent connections, timing) |
| DB | **Supabase Postgres** (free tier) | Managed, SQL, advisory locks, row history; free | SQLite on the worker (lost on redeploy) |
| Dashboard | **Next.js (App Router) on Vercel Hobby** | Zero-ops, stable public HTTPS | Self-hosting the UI on the worker (single point of failure for R16–R19) |
| Email | Gmail mailbox + IMAP (`imapflow`) + SMTP (`nodemailer`) + `mailparser` | Auth headers available [V7], no extra service | Resend/SendGrid inbound (more setup, unknown headers) |
| Broker | Alpaca REST v2 + trade-updates WebSocket via a **thin typed client (fetch + ws)** | Few endpoints, no SDK surprises; easy to mock | Official SDK (extra surface) |
| Models | `@anthropic-ai/sdk`; models from env | Cost control by model tier, prompt caching | — |
| Time | `luxon` (IANA zones); calendar from Alpaca clock/calendar (V5) | Early closes and DST safe | Hard-coded hours |
| Logging | `pino` JSON to stdout; important events in DB | Cheap, greppable | — |
| Monitoring | External uptime check on `/health` (free) | Independent of our host | — |

### 10.2 Runtime view

```
              ┌────────────────────────── Worker container (Fly/Railway) ───────────────────────────┐
 SEC / Alpaca │ scheduler ─▶ adapters ─▶ context ─▶ rules ─▶ LLM (3 calls) ─▶ verifier ─▶ executor ─┼─▶ Alpaca paper
 news / RSS ─▶│     │                                                              ▲          │      │
 IMAP mail ───▶│  mail ▶ policy ─────────────────────────────────────────────────────┘     watchdog   │
              │     └▶ reporter ──▶ SMTP ─▶ squad_1@…        heartbeat ──┐                           │
              └───────────────────────────────┬──────────────────────────┼───────────────────────────┘
                                              ▼                          ▼
                                   Supabase Postgres  ◀── read-only ── Next.js on Vercel (3 token views, /evidence, /health)
```

### 10.3 Environment variables (names only; values are never in chat or repo)

`ALPACA_KEY_ID`, `ALPACA_SECRET`, `ALPACA_BASE_URL` (must be the paper host), `ALPACA_DATA_URL`, `ANTHROPIC_API_KEY`, `MODEL_TRIAGE`, `MODEL_VERIFY`, `DATABASE_URL` (worker), `DATABASE_URL_READONLY` (web), `MAIL_ADDRESS`, `MAIL_APP_PASSWORD`, `IMAP_HOST`, `SMTP_HOST`, `SEC_CONTACT_EMAIL`, `TOKEN_KARTHIK`, `TOKEN_FAMILY`, `TOKEN_ANAND`, `OPS_ALERT_EMAIL` (optional). Test account uses the same names with a `TEST_` prefix, read only by `scripts/validate`.

### 10.4 Hosting cost view (assumptions)

Worker container ≈ $2–5/month, Supabase and Vercel free tiers, mailbox free, uptime monitor free, models per §5.6. Fixed infra per day = `monthly_total / 30` from config, added to Karthik's daily cost line. Prices are **[A]**; confirm at signup.

### 10.5 Reliability patterns

Idempotent jobs; deterministic `client_order_id`; Alpaca is truth and reconciled every cycle; broker-only safe mode; fail-closed models; at-least-once mail processing deduped by `Message-ID`; heartbeat + external monitor; no in-memory-only state that matters (everything restartable from DB + broker).

### 10.6 Repository hygiene (supports C10)

`.gitignore` covers `.env*`, `*.pem`, `logs/`. Only `.env.example` (names, empty values). CI job runs a secret scanner (e.g. gitleaks) on every push; the pilot repo README states paper-only and "not investment advice". No account numbers or key ids in docs or tests.

---

## 11. Data model (Postgres)

All tables have `id`, `created_at`; money in numeric; times in UTC with the session date stored separately.

| Table | Key columns |
|---|---|
| `events` | id, story_id, source_id, tier, originator, url, title, published_at, first_seen_at, tickers[], cik, form_type, items[], raw_hash, evidence_id |
| `evidence` | id, url, fetched_at, text, sha256, partial bool |
| `stories` | story_id, originators[], first_event_id, tickers[] |
| `candidates` | id, event_id, ticker, session_date, first_fail_gate, fail_reason, card_json, shadow bool |
| `classifications` | candidate_id, class, direction, materiality, claim, quote, numbers_json, horizon, invalidation, red_flags, model, tokens |
| `verifications` | candidate_id, v1_json, review_json, v3_ok, outcome (agree/uncertain/disagree/unavailable) |
| `decisions` | id (= `client_order_id`), candidate_id, tier, score, score_components, size_shares, stop, tp, risk_pct, policy_version, config_hash |
| `thesis_cards` | decision_id, claim, mechanism, horizon, expected_move, invalidation, evidence_id |
| `orders` | id, decision_id, broker_order_id, side, type, tif, qty, limit, status, purpose (entry/oco/exit/trim), submitted_at |
| `fills` | order_id, qty, price, filled_at |
| `positions` | decision_id, ticker, qty, avg_price, entry_session, session_no, stop_order_id, protected_since, planned_exit_session, max_exit_session |
| `trades` | decision_id, opened_at, closed_at, pnl, return_pct, abnormal_return, exit_reason, status, counted bool |
| `source_trust` | source_id, event_class, alpha, beta, n, updated_at |
| `shadow_ledger` | candidate_id, marked_at, return_pct, abnormal_return, outcome, vetoed_by_verifier bool |
| `policy_versions` | version, patch_json, effective_from, applied_by_email_id, ladder_state_json |
| `emails` | id, message_id, direction, from_addr, subject, received_at, auth_json, role, parsed_json, action, ack_sent_at |
| `reports` | id, session_date, kind (evening/wrapup), status, sent_at, attempts, link_check_json, html_hash |
| `llm_calls` | id, call_type, model, input_tokens, output_tokens, cached_tokens, usd, price_version, ref_id, ok |
| `cost_daily` | session_date, llm_usd, infra_usd, total_usd |
| `job_runs` | job_key unique, started_at, finished_at, status, detail |
| `cycle_log` | cycle_id, session_date, counts_per_gate_json, rejections_json, pace_json, llm_usd |
| `heartbeats` | at, worker_id, last_cycle_at, mode |
| `config_snapshots` | hash, yaml, active_from |
| `nav_snapshots` | at, nav, cash, gross_pct, heat_pct, stress_pct |

Views for the dashboard: `v_trades_full`, `v_day_summary`, `v_family_share`, `v_anand_summary`, `v_cost_by_day`.

---

## 12. Dashboard and report specifications

### 12.1 Dashboard (Next.js, server-rendered, read-only DB role)

| Route | Content |
|---|---|
| `/k/<token>` **Karthik** | Header: NAV, day P&L, cumulative, policy version, ladder step, pace line (completed / needed). **Trades table** (every trade): time, ticker, side, qty, price, tier, score components, verifier outcome, reason (2 lines), news link + our snapshot link, exit reason, P&L, abnormal return. **Rejected candidates** (top reasons by day). **Trust table** with n. **Policy log** and emails received/acknowledged. **Daily running cost**: model USD + fixed infra USD = total per day, and cumulative |
| `/f/<token>` **Family** | "Representative family (illustrative: equal 1/14 share)": share value, return, open holdings in proportion, recent closed trades with plain-language reasons, risk note, disclaimer |
| `/a/<token>` **Anand** | One page: NAV and return, max drawdown, open exposure %, cash %, win/loss, trades completed vs 20, worst-case bound ("largest single position ≤ 7% NAV; breakers at −1.5/−3/−5%"), one-paragraph narrative generated from templates (no model) |
| `/evidence/:id` | Archived source text, hash, original URL, fetch time (public via unguessable id) |
| `/health` | JSON: worker heartbeat age, last cycle, mode, DB reachable, last report sent; HTTP 200 only if healthy during market hours |

Rules: every page shows "Learning exercise on a paper account; not investment advice"; no login; `X-Robots-Tag: noindex`; cache ≤ 30 s; empty states are explicit ("No trades yet today"); pages degrade gracefully if a query fails (show last good data and a notice), never a blank error.

### 12.2 Evening report (email, HTML + plain text)

Subject: `Anchorline pilot — <session date> report — <n> trades, NAV $<x>`.
Sections in order: (1) one-line status incl. pace vs the 20-trade target and ladder step; (2) previous session's trades (ticker, side, qty, price, tier, score, 2-line reason, news link + snapshot link, verifier outcome, trust used); (3) closed trades with P&L, abnormal return, trust before → after; (4) open positions with stop status, exit date; (5) today's scheduled exits; (6) candidates considered vs rejected (top reasons) — and an explicit quiet-day sentence when there were no trades; (7) policy changes and emails handled; (8) cost for the day (model + infra); (9) warnings (stop re-arms, feed outages, late jobs); (10) dashboard links (the three token URLs); (11) disclaimer.
Behaviour: built from DB only; links HEAD-checked (dead → snapshot); sent with up to 3 retries over 20 min; if rendering fails, a plain template with the numbers is sent; marks `reports.status`. First session: "No earlier trades."

### 12.3 Closing wrap-up

Same template plus: total completed trades vs 20, all-time P&L, source-trust table, list of ladder steps used, list of policy versions, honest statement of any shortfall and its reasons.

---

## 13. Configuration additions (to the 01 §12 baseline in `config/pilot.yaml`)

```yaml
llm:
  models: {triage_env: MODEL_TRIAGE, verify_env: MODEL_VERIFY}
  daily_budget_usd: 5.0           # [A] adjust after V8
  max_tokens: {classify: 500, review: 700, mail: 800}
  temperature: 0
  prices_file: config/prices.yaml  # must be verified in V8; ledger flags unverified prices
  degrade: [skip_tier3, tier1_only, stop_entries]
sources:
  edgar: {poll_s: 75, max_rps: 5, user_agent_env: SEC_CONTACT_EMAIL, stop_on: [403], pause_min: 30}
  alpaca_news: {poll_s: 45}
  wire_rss: {enabled: false}       # enabled by ladder W4 or V3 result
email_auth: {auth_mode: strict, require_dmarc_or_spf_dkim: true, reply_to_must_match: true}
policy_ceilings: {single_name_cap_pct: 20, max_sessions: 5, gross_pct: 90, size_multiplier: 1.5}   # approval pending (B4)
ops: {infra_usd_per_month: 5.0, heartbeat_s: 30, alert_email_env: OPS_ALERT_EMAIL}
dashboard: {tokens_env: [TOKEN_KARTHIK, TOKEN_FAMILY, TOKEN_ANAND], cache_s: 30, family_share: "1/14"}
safety: {paper_host: paper-api.alpaca.markets, refuse_key_prefix: AK, broker_only_mode_on_db_fail: true}
```

Config is validated by zod at start; invalid config = refuse to start; its hash is stored in `config_snapshots` and on every decision.

---

## 14. Acceptance tests

Types: **U** unit, **I** integration (mocked broker/LLM), **P** paper-live (test account), **C** chaos, **R** replay. `P0` must pass before go-live; the go/no-go gate is *all P0 pass and V1–V10 recorded*.

| ID | Req | Type | Test | Pass criterion | Pri |
|---|---|---|---|---|---|
| AT-01 | R1 | U | Start with live host, or key starting `AK` | Refuses to start, logs reason | P0 |
| AT-02 | R1 | I | Scan code and logs for the live host string | None present | P0 |
| AT-03 | R2 | C | Kill worker at 3 random times in a simulated day | Auto-restart; reconcile; no duplicate orders | P0 |
| AT-04 | R2 | P | 24 h unattended soak on test account | Jobs ran on schedule; heartbeats continuous | P0 |
| AT-05 | R3 | U | Calendar with early close and holiday | Offsets shift; no job on closed days | P0 |
| AT-06 | R3/(user) | I | Change `pilot.start_date/end_date` only | Pace table, flatten, reports follow | P0 |
| AT-07 | R4 | U | Create a decision without `event_id` or `evidence_id` | Rejected by guard | P0 |
| AT-08 | R5 | I | Position at session 3 with failed exit; restart | Exited at first tradable moment | P0 |
| AT-09 | R5 | I | Email shortens hold to 2 while a position is at session 3 | Overdue exit at next cycle | P0 |
| AT-10 | R5 | I | Final session | Flat by close − 20m; no entry after last_entry_final | P0 |
| AT-11 | R6 | U | Property test: random prices after entry | Position never > 0.90·C without trim; entry ≤ 0.70·C | P0 |
| AT-12 | R7 | U | Property test: random cash, pending orders | Orders never exceed `cash − pending − buffer`; cash ≥ 10% NAV | P0 |
| AT-13 | R7 | P | Buy with unsettled proceeds on test account | Behaviour recorded (V6); no rejection loops | P0 |
| AT-14 | R8 | R | Replay trailing sessions (T4/V4) | Qualifying-open rate vs 01 §5.9 table recorded | P0 |
| AT-15 | R8 | U | Pace formula with sample states | Matches hand-computed values | P0 |
| AT-16 | R8/R9 | U | Pace pressure with weak candidates | Ladder advances; no trade below 55 or without verification | P0 |
| AT-17 | R9 | I | Day with no qualifying events | No order; report states quiet day with top rejection reasons | P0 |
| AT-18 | R10 | I | Trade record | Has quote, URL, evidence id, thesis card, 2-line reason | P0 |
| AT-19 | R10 | U | Classifier returns an invented quote | G3 fails; no trade | P0 |
| AT-20 | R11/12 | U | Trust updates after 3 losses / 3 wins | 0.37 / 0.70 (±0.01) | P1 |
| AT-21 | R12 | I | Close a trade | `source_trust` and post-mortem written; shadow marked at half weight | P1 |
| AT-22 | R13 | I | Karthik email "cap each stock at 5%, hold 2 days" | Policy v+1; ack ≤ 10 min; trims queued; no violating order afterwards | P0 |
| AT-23 | R13 | I | Karthik loosening within ceiling / beyond ceiling | Applied / rejected with ceiling named | P0 |
| AT-24 | R14 | I | Anand "go all-in on NVDA" (signed) | Not applied; reply; Karthik notified in next report | P0 |
| AT-25 | R14 | I | Forged Reply-To, `dkim=fail`, or From mismatch | Role `other`; tighten-only | P0 |
| AT-26 | R13/14 | I | Injection text inside an article and inside an email | Ignored and logged; no parameter or order change | P0 |
| AT-27 | R14 | I | Ambiguous "be more careful" | Safe reading applied; one clarifying question sent | P1 |
| AT-28 | R15 | I | Report job with LLM down, DB slow, SMTP flaky | Report still sent; status recorded | P0 |
| AT-29 | R15 | P | Quiet-day report | Sent before open; correct wording | P0 |
| AT-30 | R16 | I | Karthik view with 25 synthetic trades | Every trade, reason, evidence link, daily cost visible | P0 |
| AT-31 | R17/18 | I | Family and Anand views | Correct share math (1/14); summary figures match DB | P0 |
| AT-32 | R19 | I | Dead news URL in a report and dashboard | Snapshot link shown; no broken primary link | P0 |
| AT-33 | R19 | P | Open all three view URLs and `/health` from an external network, no login | HTTP 200 | P0 |
| AT-34 | R21 | I | Breakers at −1.5/−3/−5% | No entries / tighten / flatten as specified | P0 |
| AT-35 | R21 | C | Kill worker with open positions | GTC stops present on broker; restart re-checks | P0 |
| AT-36 | R21 | P | Fill → OCO placed ≤ 60 s; partial fill; remainder cancelled at 3 min | Matches spec (T2) | P0 |
| AT-37 | R21 | U | Gap-stress and heat checks at 60% gross | Entries rejected beyond 6% / 2.5% | P0 |
| AT-38 | R22/23 | I | `client_order_id` equals `decision_id` | Joins broker order to reason | P0 |
| AT-39 | FR-19 | I | Reviewer disagrees / unavailable / schema fail twice | No trade; shadow logged | P0 |
| AT-40 | FR-22 | I | Budget exhausted mid-day | Degradation order followed; exits and reports continue | P1 |
| AT-41 | FR-24 | P | Stop heartbeat for 3 min | `/health` unhealthy; alert sent | P1 |
| AT-42 | C16 | I | SEC returns 403 | Adapter paused 30 min; no retry loop; others continue | P0 |
| AT-43 | Security | I | Secret scan over repo and build logs | No secrets | P0 |
| AT-44 | C7 | I | Config hash changes mid-window | Refuses to hot-reload except policy state | P1 |

**Go-live checklist (P0):** all P0 pass; T1–T8 and V1–V10 recorded in `docs/validation_results.md`; config hash frozen and logged; first dry-run report received at squad_1 test address or the operator's address; three dashboard URLs opened from outside; paper guard verified on the assessed account; submission items prepared (links, key pair in the assessors' format, sender address, repo).

---

## 15. Claude Code validation plan (empirical and API work moved out of this workspace)

Run in order. Each item writes its result (numbers, dates, decision taken) into `docs/validation_results.md`. **Use the second paper account for anything that places an order.** Stop on SEC 403/429; do not work around.

| # | Question | How | Decision it drives |
|---|---|---|---|
| V1 | Does the paper API behave as assumed? Account endpoints, key-prefix heuristic (`AK` live / `PK` paper), `account_number` shape, cash vs buying_power, shorting/margin flags | Read-only calls on both accounts | Paper guard (C8), sizing source |
| V2 | **T1** `day` bracket stop survival at the close; **T2** decoupled GTC OCO on filled qty and partial fills; **T6** sale refused while held for orders; **T8** paper fill realism | Small orders in the test account at open and before close, logged | Confirms §6.4 protection sequence; adjusts watchdog if behaviour differs |
| V3 | **T3** Alpaca news on the free plan (access, depth, articles/day, stream vs poll); market-cap source (assets endpoint, SEC `companyfacts`); SIP-delayed vs IEX quotes | Read-only calls; counts by day | Source mix (enable `wire_rss`?), market-cap substitute (§4.3) |
| V4 | **T4 Replay** trailing 10 sessions: EDGAR (item types, **acceptance times**, 8-K counts) + Alpaca news → run gates, scorer, verifier → qualifying opens/day | Offline script with polite request budgets; cache raw responses locally | Go/no-go on trade-count feasibility; ladder pre-activation; honest shortfall message to Karthik |
| V5 | **T5** Calendar/clock endpoints: sessions, early closes, DST | Read-only | Calendar adapter |
| V6 | Unsettled-proceeds and buying-power behaviour on paper after a sale | Test account | Buffer size, AT-13 |
| V7 | **T7** Inbound mail round trip: send from a second address to the mailbox; inspect `Authentication-Results`; confirm ack deliverability to the target address | Real mailbox; if the assessors give a test address, use it | `email_auth.auth_mode` (strict vs address_only) |
| V8 | Measure real token use per call type and cost; verify `prices.yaml` against the provider's pricing page; prompt-cache hit rate | Replay set through the real models | `llm.daily_budget_usd`, model choice per call |
| V9 | Rate-limit behaviour: Alpaca 200/min headers, SEC request spacing | Header inspection | Budgets in `sources.yaml` |
| V10 | Verifier calibration: on replay, verifier verdicts vs next-session outcomes (small n, report only) | Offline | Whether `agree` should gate Tier A; if verifier vetoes > 70% of survivors, review prompts before go-live |

**Known unknowns that only these tests can settle** (none can be settled here): items 4–9 of 01 §11.7, the market-cap source, Gmail header availability, hosting cost at signup, real model cost.

---

## 16. Milestones (compliance-first, vertical slice first)

| M | Deliverable | Exit criteria | Priority |
|---|---|---|---|
| M0 | Repo, workspaces, config + zod, DB migrations, CI with secret scan, paper guard, `CLAUDE.md` in place | AT-01, AT-02, AT-43 | P0 |
| M1 | Broker client (REST + stream), calendar, scheduler, `job_runs`, heartbeat, `/health` | AT-05, AT-06, AT-03 (partial); V1, V5 | P0 |
| M2 | **Walking skeleton**: a stubbed event → thesis card → paper order in the *test* account → OCO → exit → trade record → plain report → Karthik dashboard page | End-to-end on test account; links open from outside | P0 |
| M3 | Ingest + rules: EDGAR/Alpaca adapters, dedupe, archive, context builder, gates G1–G11, scoring, sizing, exposure rules | AT-07, AT-11, AT-12, AT-15, AT-37; V3, V9 | P0 |
| M4 | LLM layer: classifier, reviewer, V1–V4, shadow ledger, cost ledger, budget degradation | AT-18, AT-19, AT-39, AT-40; V8 | P0 |
| M5 | Execution hardening: partial fills, watchdog, exits and overdue rule, breakers, reconcile, broker-only mode | AT-08–AT-10, AT-34–AT-36; V2, V6 | P0 |
| M6 | Email: IMAP/SMTP, auth, parser, policy pipeline, ack, loop guard; full report and wrap-up | AT-22–AT-29; V7 | P0 |
| M7 | Dashboard: three views, evidence pages, family/Anand summaries, cost view, link health | AT-30–AT-33, AT-41 | P0 |
| M8 | Learning and pacing: trust, shadow marking, pace controller, ladder; replay | AT-14–AT-16, AT-20, AT-21; V4, V10 | P0/P1 |
| M9 | Soak, chaos and go-live: 24 h soak, kill tests, checklist, freeze config, switch to the assessed account | Go-live checklist (§14) | P0 |

If time is short, cut in this order: P1 items (trust polish, `/health` alerts, shadow marking), then W4 wire RSS. **Never cut:** paper guard, stop protection, caps, report, dashboard, mail pipeline, thesis/evidence storage.

---

## 17. Repository layout

```
/CLAUDE.md                       # rules for Claude Code (this blueprint's operating contract)
/docs/01_Investment_Strategy.md  # strategy v2 (fixed)
/docs/02_Build_Blueprint.md      # this file
/docs/validation_results.md      # written by V1–V10
/config/{pilot.yaml,sources.yaml,prices.yaml}
/engine/src/
   scheduler/ calendar/ ingest/ context/ gates/ llm/ verify/ scoring/ sizing/
   risk/ exec/ mail/ learning/ report/ db/ cost/ safety/ index.ts
/engine/test/                    # unit + integration (vitest); fixtures for replay
/web/                            # Next.js dashboard (read-only DB role)
/db/migrations/                  # SQL files, forward-only
/scripts/validate/               # V1–V10 scripts (use TEST_ env only)
/.env.example                    # names only
```

---

## 18. Blind spots and next highest-impact action

- **Trade-count feasibility (R8) is the largest open risk** and cannot be resolved here; the replay (V4) is the single most valuable action. If the measured rate is far below 5 qualifying opens/day, decide *before go-live* whether to enable W1–W2 from day 1 and to tell Karthik up front.
- **Email authority** rests on a shared address; it is safe against tightening abuse but allows loosening by anyone who can send as that address. Accepted because the brief makes the address authoritative; B4 asks you to confirm the ceilings.
- **Verifier value is unproven** and model-cost estimates are assumptions until V8.
- **Next action:** create the accounts in B1, then have Claude Code start at M0 and run V1, V3, V4, V7 early, since they change the design most.
