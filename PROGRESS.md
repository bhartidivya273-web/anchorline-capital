# PROGRESS (read this first in a fresh session)

**Date of last update:** 2026-12-15. **Window:** 14–18 Dec 2026 (day 1 already passed; confirm if extended).
**Stack:** Supabase Edge Functions (`tick`, `api`) + pg_cron per minute + Postgres; Vercel static dashboard (`web/`). Node installed at `~/.local/node` (add to PATH: `export PATH=~/.local/node/bin:$PATH`).

## Done
- Repo scaffold, config (`_shared/pilot.json`, zod), paper guard, risk/sizing, gates/score/tier, email policy+authority, sessions/exits, learning, pacing, report renderer, LLM wrapper, Alpaca client, news prefilter + EDGAR corroboration, engine (ingest→triage→decide→order→OCO→reconcile→exits→close-out→learning, mail, outbox, reports, wrap-up), mail transport, API, dashboard, migration `0001_init.sql`.
- 38 unit/property tests pass; typecheck clean. Decision log: `docs/decision_log.md`. Results: `docs/validation_results.md`.

## Blocked on the user (single batch)
1. Neon: create a free project, copy the connection string. 2. `cp .env.example .env` and fill it LOCALLY (Alpaca paper key pair, Anthropic key, Gmail + app password, DATABASE_URL, SEC_CONTACT_EMAIL) — never paste in chat. 3. `npx supabase login` once. 4. Confirm pilot dates (default 14–18 Dec) and repo visibility.

## State
Neon is the DB (D13). Supabase project `anchorline` (ref `udgxqkuecqvkdvvpisis`) hosts functions + pg_cron only; its old tables from migration 0001 are unused (drop them). 48 tests pass (core + pgdb adapter). Migration is now `db/migrations/0001_init.sql` (text dates, pgcrypto, no RLS).

## Next (after the user's steps)
`pnpm db:migrate` → `pnpm deploy:secrets` → apply cron (pg_cron + pg_net, every minute → `/functions/v1/tick`) on the Supabase project → read new view tokens from Neon → set `web/config.js` (already points to the api) → deploy `web/` to Vercel → set DASHBOARD_URL, redeploy secrets → live checks (curl tick, T1/T2/T6/T8, first report) → record in validation_results.md.

## 15 Dec update
- DONE: Neon schema applied; `.env` has DATABASE_URL + Alpaca paper keys; pg_cron job scheduled on Supabase (tick URL returns 404 until functions are deployed).
- BLOCKED (user): `npx supabase login` (then I run `pnpm deploy:secrets`); Vercel team access approval (then I deploy web/); ANTHROPIC_API_KEY, MAIL_ADDRESS, MAIL_APP_PASSWORD still empty in .env.
