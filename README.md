# Anchorline Capital — news-driven paper-trading pilot
Autonomous US-equity system on an **Alpaca paper account** ($100,000). Each position is opened for a specific news event, protected by a GTC stop, and sold within 3 trading days. Single stock ≤ 10% of portfolio; cash never exhausted. Evening report email; three dashboard views. **Learning exercise, paper money only, not investment advice.**
See `docs/decision_log.md`, `docs/02_Build_Blueprint.md`, `PROGRESS.md`, `docs/validation_results.md`.
Run tests: `export PATH=~/.local/node/bin:$PATH; pnpm install; pnpm test; pnpm typecheck`.
Secrets live only in Supabase secrets / local `.env` (git-ignored). See `.env.example` for names.
