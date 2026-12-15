# Validation results (only evidence-backed entries count)

## 2026-12-15 — build session 1
| Item | Status | Evidence |
|---|---|---|
| Unit/property tests (paper guard, sizing caps, cash floor, email authority, exits, gates, report, LLM fail-closed, pacing, learning) | **PASS** 38/38 | `pnpm test` |
| Typecheck | **PASS** | `pnpm typecheck` |
| Alpaca endpoints reachable from build machine | reachable (401 without keys) | curl `paper-api.alpaca.markets/v2/clock`, `data.alpaca.markets/v1beta1/news` |
| SEC EDGAR | 403 without declared User-Agent (expected); engine sends UA with contact email and backs off 30 min on 403/429 | curl |
| V1 (Alpaca account/order semantics), V3 (news depth/latency), V4 (replay), V5 (calendar), V7 (mailbox auth header), V8 (prices), T1–T8 | **BLOCKED — no keys/mailbox yet** | needs Alpaca paper keys, Anthropic key, mailbox |
| Walking skeleton (real news → LLM → verify → risk → paper order → fill → stop → exit → record) | **NOT YET RUN** | blocked on keys; code path written (`engine.ts`) |
| IMAP/SMTP transport (`tick/mail.ts`) | **UNVERIFIED** | needs mailbox |
| Edge runtime compatibility (Deno imports) | **UNVERIFIED** until deployed | |

## 15 Dec 2026 — first live deployment (evidence)
- Neon schema applied; `tick` and `api` deployed on Supabase; pg_cron fires every minute (HTTP 200, overlap guard "previous tick still running" seen working).
- Live `tick` run: Alpaca paper account reachable (NAV 100,000, cash 100,000), Alpaca news ingested (12 events, 12 decisions logged), config frozen (hash 1ca347f47b4b), no incidents, 0 model calls. PASS for plumbing (walking skeleton up to classification).
- Bug found and fixed: Edge runtime used neon driver 0.10.4 (no `.query`); pinned 1.2.2 to match local tests.
- Dashboard on Vercel returns 200 for `/`, `/k/*`, `/evidence/*`; the three view tokens load from the API; CORS open. Vercel SSO protection disabled so no login wall.
- NOT DONE: no model key yet (so no classification, no trades — fail closed by design); mail account not configured (IMAP/SMTP, report email, V7 auth header unverified); T1/T2/T6/T8, V1/V3/V4/V5/V8 not run; edge `tick` has `verify_jwt=false` (idempotent jobs).
