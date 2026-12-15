# PROGRESS (read this first in a fresh session)

**Date of last update:** 2026-12-15. **Window:** 14–18 Dec 2026 (day 1 already passed; confirm if extended).
**Stack:** Supabase Edge Functions (`tick`, `api`) + pg_cron per minute + Postgres; Vercel static dashboard (`web/`). Node installed at `~/.local/node` (add to PATH: `export PATH=~/.local/node/bin:$PATH`).

## Done
- Repo scaffold, config (`_shared/pilot.json`, zod), paper guard, risk/sizing, gates/score/tier, email policy+authority, sessions/exits, learning, pacing, report renderer, LLM wrapper, Alpaca client, news prefilter + EDGAR corroboration, engine (ingest→triage→decide→order→OCO→reconcile→exits→close-out→learning, mail, outbox, reports, wrap-up), mail transport, API, dashboard, migration `0001_init.sql`.
- 38 unit/property tests pass; typecheck clean. Decision log: `docs/decision_log.md`. Results: `docs/validation_results.md`.

## Blocked on the user (single batch)
1. Alpaca **paper** key pair (+ optional 2nd paper account for tests) → Supabase secrets `ALPACA_KEY_ID`, `ALPACA_SECRET`.
2. Anthropic API key (spend limit) → `ANTHROPIC_API_KEY`.
3. Gmail mailbox + app password → `MAIL_ADDRESS`, `MAIL_APP_PASSWORD`, `SEC_CONTACT_EMAIL`, `DASHBOARD_URL`.
4. Approve creating Supabase project `anchorline` (free, $0) — create call was denied by the permission classifier; user must allow it.
5. Confirm pilot dates (default 14–18 Dec) and GitHub repo visibility (public recommended).

## Next
Create Supabase project → apply `supabase/migrations/0001_init.sql` → deploy `tick` + `api` (verify_jwt=false) → set secrets → schedule `pg_cron` → deploy `web/` to Vercel (set `web/config.js` API_URL) → run T1/T2/T6/T8 + walking skeleton on first minutes of session → fill validation_results → go-live checklist.
