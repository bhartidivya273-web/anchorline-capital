# Capital in Motion — preview notes (branch `redesign/capital-in-motion`, NOT deployed)

Run locally (read-only against the live API; no backend change):
    node web/dev-server.mjs          # then open the printed links
    http://localhost:4173/all/<k>/<f>/<a>   live data (tokens in docs/links.local.md)
    http://localhost:4173/?demo=1           SIMULATED fixtures (approved/closed trades, policies, emails)
    http://localhost:4173/?demo=1&autoplay=1  auto-plays Follow the Signal on an approved trade
Keys 1/2/3 switch stakeholder views. Screenshots: docs/design/preview/.

Decisions: stage order follows the real engine (risk checks BEFORE independent verification);
market status is schedule-based (holidays not checked); demo.js is dev-only and must be removed from any production upload.

Unavailable (shown honestly, never invented): source-reliability scores, per-rule pass log, benchmark,
heat/gap-stress utilisation, report bodies, cost per trade while 0 trades.
