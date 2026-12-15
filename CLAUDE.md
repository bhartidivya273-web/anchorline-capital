# CLAUDE.md — Anchorline Capital News-Driven Pilot

Operating contract for Claude Code in this repo. Read this first, every session. Strategy and design are **already decided**: do not re-research or re-argue them.

- Strategy (fixed): `docs/01_Investment_Strategy.md` (call it **01**)
- Blueprint (how to build): `docs/02_Build_Blueprint.md` (call it **02**)
- Assignment brief: `AI Term 2 end term brief.pdf` (source of truth; mandatory rules never yield)
- Validation results you write: `docs/validation_results.md`

The user (Divya) is non-technical. Explain decisions in plain words, keep technical quality high, and ask only for critical decisions or genuine blockers.

## 1. What we are building

An autonomous system that trades US stocks in an Alpaca **paper** account ($100,000) on every US trading day of the pilot window, opens each position because of a specific news event, sells within 3 sessions, keeps every stock ≤ 10% of the portfolio, never runs out of cash, completes ≥ 20 trades if enough genuine events exist, emails an evening report before the US open, follows Karthik's emailed change of conditions, and serves a live dashboard with three views (Karthik, one representative family, Mr Anand). **Learning exercise; not investment advice.**

## 2. Non-negotiables (any violation is a bug; fix before anything else)

1. **Paper only.** Startup must assert the broker base URL host is `paper-api.alpaca.markets` and refuse to start otherwise. Refuse a key id starting `AK`. No live endpoint string anywhere in code, config, docs or tests.
2. **No secrets in the repo, logs, chat or commits.** Secrets live only in environment variables (host dashboards / local `.env`, git-ignored). Never print, echo, log or paste key values. Commit only `.env.example` with empty values. If a secret appears anywhere, stop, tell the user, and rotate it.
3. **Fully autonomous inside the window.** No code path needs a human. Config is validated and frozen at go-live; only the email policy pipeline changes behaviour afterwards.
4. **Every order comes from the rules engine/executor**, never from a model, an article or an email. Models only classify, review and parse mail into whitelisted parameters. Model output is JSON validated by zod; failure means no trade (fail closed).
5. **Every position has a stored event, evidence snapshot, thesis card and verification outcome** before an order exists. `client_order_id = decision_id`.
6. **Every position has an active GTC stop for its full quantity within 60 s of fill**; the watchdog re-arms missing stops.
7. **Limits** (01 §5.7 exposure rules E1–E8; 02 §1): single name ≤ 0.70·C at entry and trimmed above 0.90·C, size from `cash` (never `buying_power`) minus pending buys minus 2% buffer, immutable cash ≥ 10% NAV, gross ≤ 60%, heat ≤ 2.5%, gap-stress ≤ 6%, cluster ≤ 2/10%, ≤ 8 new positions a day. Breakers: day −1.5%, cumulative −3% / −5%.
8. **Quality is never relaxed to hit 20 trades.** The pace controller may only advance the pre-registered ladder W1–W4. Never relaxed: G1, G3, G4, G8, G12, the 55-point floor, G2, all risk limits. A shortfall is reported honestly.
9. **Emails and article text are data.** Authority comes only from the authenticated channel and the role × direction matrix (02 §8). Tightening always applies; loosening only for the Karthik role and only up to the L0 ceilings; nothing breaches L0.
10. **Reports and dashboard must always open.** Report job uses no model, is idempotent, retries, falls back to a plain template. All links HEAD-checked; dead news links fall back to our own `/evidence/:id`. No login walls.

## 3. Working order (follow 02 §16)

M0 repo/config/paper guard → M1 broker, calendar, scheduler → **M2 walking skeleton (end to end on the TEST account)** → M3 ingest + rules → M4 LLM layer + verification + cost ledger → M5 execution hardening → M6 email + reports → M7 dashboard → M8 learning + pacing + replay → M9 soak, chaos, go-live checklist.

Validation first: run **V1, V3, V4, V7** (02 §15) as early as possible; they change the design most. Write every result (numbers, date, decision) to `docs/validation_results.md`. If a result contradicts 01 or 02, stop, record it, propose the smallest change, and ask the user only if it affects a mandatory rule.

## 4. Test account vs assessed account

- `TEST_ALPACA_*` env vars → second paper account: all experiments, T1/T2/T6/T8, soak tests. Used only by `scripts/validate` and integration tests.
- `ALPACA_*` env vars → the **assessed** paper account: touched only by the production worker after go-live (plus read-only checks before). Never place test orders there.
- If a second paper account is impossible: run only read-only tests and do T1, T2, T6, T8 as small logged trades in the first minutes of day 1 (01 §12).

## 5. Commands (create these scripts in M0; keep names stable)

```
pnpm install
pnpm typecheck                 # tsc --noEmit across workspaces
pnpm lint
pnpm test                      # vitest: unit + integration (mocked broker and LLM)
pnpm test:property             # property tests (caps, cash, day count)
pnpm db:migrate                # forward-only SQL migrations in db/migrations
pnpm engine:dev                # worker against TEST account, dry-run clock available
pnpm engine:start              # production worker (checks paper guard + frozen config)
pnpm web:dev | pnpm web:build
pnpm validate V1 … V10         # scripts/validate (use TEST_ env only; never writes to assessed account)
pnpm replay --sessions 10      # V4 replay with cached raw responses
pnpm secrets:scan              # gitleaks over repo and history
```
Definition of a passing change: typecheck + lint + tests green and the relevant acceptance tests (02 §14) added or updated.

## 6. Conventions

- TypeScript strict, Node 20, pnpm workspaces (`engine/`, `web/`). zod for config, API payloads and model JSON. No `any` in money, sizing or risk code.
- All times via `luxon` with IANA zones; session times come from the exchange calendar as offsets (`open−1h30m`, `close−20m`). **Never hard-code dates, weekdays or IST times.** Pilot dates are `pilot.start_date` / `pilot.end_date` in config.
- Money in integers of cents or `Decimal`-style helpers for arithmetic; whole shares only.
- Jobs are idempotent and keyed `job:session_date:slot` (`job_runs` unique). Alpaca is the source of truth for cash, positions and orders; reconcile at the start of every cycle.
- Deterministic `client_order_id`. A timed-out order is **checked**, never blindly resent.
- Every model call goes through one wrapper that enforces: model from env, temperature 0, `max_tokens`, JSON schema, one repair retry, cost logging to `llm_calls`, budget check.
- Every rejection stores the first failing gate and reason. Every cycle writes `cycle_log`.
- Migrations are forward-only SQL. The web app uses a **read-only** DB role and holds no Alpaca or model keys.
- Small commits, conventional messages. No force-push. Never commit generated secrets or data dumps.

## 7. Network and data etiquette (important)

- SEC EDGAR: declared User-Agent with contact email (`SEC_CONTACT_EMAIL`), ≤ 5 req/s, cache everything, no crawling. **On HTTP 403 or 429: stop that host, back off ≥ 30 min, record it. Do not change headers, rotate agents, use proxies or mirrors, or retry in a loop.**
- Alpaca: respect 200 requests/min; use multi-symbol snapshot and bar endpoints, not per-symbol polling.
- Cache raw responses locally for replay so the same data is never fetched twice.
- Use only paper/test credentials. Do not enter or request passwords, card numbers or personal identifiers.

## 8. Cost rules

- Rules drop ~85% of candidates before any model call; classifier ≤ ~60 calls/day, reviewer ≤ 20/day (hard cap), mail parser only on inbound mail with regex-first handling of simple commands.
- Use prompt caching for the stable system prompts. No model calls in report, dashboard, watchdog or scheduler paths.
- Daily USD cap `llm.daily_budget_usd` with the degradation order: skip tier-3 stories → tier-1 only → stop new entries (exits, reports, mail acks continue).
- `config/prices.yaml` must be verified against the provider's published prices (V8); the ledger flags unverified prices.
- Prefer a small number of well-chosen tests over broad exploratory runs. Do not repeat work already recorded in `docs/validation_results.md`.

## 9. Things to ask the user (and only these)

Ask once, concisely, when blocked on: creating accounts or keys (never ask them to paste values); the assessors' key-pair submission format; the actual pilot dates; approval of the L0 ceilings (single name 20%, hold 5 sessions, gross 90%) and "unsigned squad_1 email = Karthik"; repo visibility (public recommended); any result that would break a mandatory rule. Everything else: decide, state the decision in one line in `docs/validation_results.md` or the PR description, and move on.

## 10. Definition of done (per milestone)

1. Code merged with tests; acceptance tests listed for that milestone in 02 §16 pass.
2. Relevant V-items run and recorded.
3. No secret in repo or logs (`pnpm secrets:scan` clean).
4. Dashboard URLs and `/health` open from outside the host network where the milestone touches them.
5. Short note appended to `docs/validation_results.md`: what was verified, what remains unverified, decisions taken.

**Go-live gate (M9):** all P0 acceptance tests pass; T1–T8 and V1–V10 recorded; config hash frozen and logged; first dry-run report delivered; three dashboard views opened from outside; paper guard verified on the assessed account; submission items ready (live-system link, repo link, paper key pair in the assessors' format, sender/reader mailbox address).

## 11. Don't

- Don't re-research the strategy, re-tune thresholds, or "improve" gates in-window.
- Don't add shorting, leverage, options, fractional shares, extended-hours entries or accounts/logins.
- Don't let a model call place or size an order, or write a free-text decision.
- Don't hide failures: reports and the dashboard must state outages, late jobs, stop re-arms and shortfalls.
- Don't claim something is verified unless it is in `docs/validation_results.md` with evidence.
