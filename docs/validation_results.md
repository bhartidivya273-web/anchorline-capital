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
