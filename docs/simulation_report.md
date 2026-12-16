# SIMULATION REPORT — dummy data, not real trading

Generated 2026-12-16T18:40:48.232Z by `pnpm sim`. **Every ticker (SIMxx), price, news item, model reply and email below is fabricated test input.** The real engine code ran against an in-process Postgres, a simulated paper broker and a scripted model/mailbox. Nothing touched the assessed Alpaca account, Neon, Gmail or Gemini. These results are **not** pilot results and must not be reported as trades.

Clock: 5 sessions (2026-12-14 to 2026-12-18), one tick every 5 minutes (555 ticks). End NAV $102051.21 (sim P&L $2036.48).

## Rule checks
| Check | Result | Detail |
|---|---|---|
| Every trade has event, evidence snapshot, thesis and verifier verdict | PASS | 27 trades |
| client_order_id = decision_id on every entry | PASS | checked against broker orders |
| Protective stop armed within 60 s of fill | PASS | sim clock |
| Watchdog re-armed a missing stop | PASS | 3 re-arm(s) after chaos cancel |
| Every position sold within 3 sessions | PASS | max 2 sessions |
| No stock above 10% of portfolio | PASS | max 5.67% |
| Cash never below 10% of NAV | PASS | min 66.8% |
| Gross exposure <= 60% | PASS | max 33.2% |
| Flat at end of pilot (no open positions/orders) | PASS | 0 positions left |
| All trades completed | PASS | 27 completed |
| >= 20 completed trades (given enough genuine events) | PASS | 27 |
| Rejected news never traded (irrelevant / bad JSON / reviewer disagree / noise / injection / single source) | PASS | fail closed |
| Karthik tightening applied (cap 5%) | PASS | v1,v2,v3 |
| Unauthorised sender ignored | PASS | other |
| Loosening beyond L0 ceiling refused | PASS | cap never > 10% |
| Pause/resume honoured | PASS |  |
| Report before every session + final wrap-up | PASS | 5 reports, 6 report emails |
| Every inbound mail acknowledged | PASS | 5 acks |

## Decisions by first failing gate
approved: 27 · G8-corroboration: 6 · G10-policy: 3 · T1-not-actionable: 2 · T1-model-failed: 1

## Simulated trades
| Symbol | Entry session | Qty | Entry | Exit | Reason | Return % | Tier |
|---|---|---|---|---|---|---|---|
| SIMAB | 2026-12-14 | 57 | 61.00 | 61.22 | planned | 0.36 | A |
| SIMAA | 2026-12-14 | 95 | 58.39 | 61.87 | take_profit | 5.96 | A |
| SIMAC | 2026-12-14 | 86 | 64.00 | 61.12 | stop | -4.5 | A |
| SIMAD | 2026-12-14 | 82 | 67.00 | 71.02 | take_profit | 6 | A |
| SIMAE | 2026-12-14 | 50 | 70.00 | 70.25 | planned | 0.36 | A |
| SIMAF | 2026-12-14 | 95 | 58.00 | 61.48 | take_profit | 6 | A |
| SIMBB | 2026-12-15 | 43 | 70.00 | 70.25 | planned | 0.36 | A |
| SIMBA | 2026-12-15 | 44 | 67.45 | 71.47 | take_profit | 5.96 | A |
| SIMBC | 2026-12-15 | 41 | 73.00 | 69.72 | stop | -4.49 | A |
| SIMBD | 2026-12-15 | 39 | 76.00 | 80.56 | take_profit | 6 | A |
| SIMBE | 2026-12-15 | 38 | 79.00 | 79.28 | planned | 0.35 | A |
| SIMBF | 2026-12-15 | 45 | 67.00 | 71.02 | take_profit | 6 | A |
| SIMCA | 2026-12-16 | 39 | 76.51 | 81.07 | take_profit | 5.96 | A |
| SIMCB | 2026-12-16 | 38 | 79.00 | 79.28 | planned | 0.35 | A |
| SIMCC | 2026-12-16 | 37 | 82.00 | 78.31 | stop | -4.5 | A |
| SIMCD | 2026-12-16 | 35 | 85.00 | 90.10 | take_profit | 6 | A |
| SIMCE | 2026-12-16 | 34 | 88.00 | 88.31 | planned | 0.35 | A |
| SIMCF | 2026-12-16 | 39 | 76.00 | 80.56 | take_profit | 6 | A |
| SIMDD | 2026-12-17 | 32 | 94.00 | 99.64 | take_profit | 6 | A |
| SIMDF | 2026-12-17 | 35 | 85.00 | 90.10 | take_profit | 6 | A |
| SIMDE | 2026-12-17 | 31 | 97.00 | 97.34 | final_flatten | 0.35 | A |
| SIMEB | 2026-12-18 | 31 | 97.00 | 96.98 | final_flatten | -0.02 | A |
| SIMEA | 2026-12-18 | 32 | 94.63 | 96.63 | final_flatten | 2.11 | A |
| SIMEC | 2026-12-18 | 30 | 100.00 | 97.60 | final_flatten | -2.4 | A |
| SIMED | 2026-12-18 | 29 | 103.00 | 104.50 | final_flatten | 1.46 | A |
| SIMEF | 2026-12-18 | 32 | 94.00 | 94.66 | final_flatten | 0.7 | A |
| SIMEE | 2026-12-18 | 28 | 106.00 | 106.05 | final_flatten | 0.05 | A |

## Email policy
- <sim-1>: role karthik, cap->apply
- <sim-2>: role other, cap->reject, hold->reject
- <sim-3>: role karthik, unknown->ignore
- <sim-4>: role karthik, pause->apply
- <sim-5>: role karthik, resume->apply

## Incidents seen during the run
- stop re-armed for SIMAB
- stop re-armed for SIMAE
- stop re-armed for SIMBB
