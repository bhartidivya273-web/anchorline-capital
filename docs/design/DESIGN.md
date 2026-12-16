# Anchorline dashboard — design decision

## Purpose and audience
A read-only window onto an autonomous paper-trading pilot. Three readers, one product:
- **Karthik** (investment lead): needs proof that every rule held, fast. Dense but scannable.
- **A family representative**: non-expert; needs reassurance and plain words, not jargon.
- **Mr Anand** (executive): wants the answer in ten seconds: how much, how are we doing, anything wrong?

Desired feeling: **calm, accountable, trustworthy.** Many hours of this pilot are legitimately quiet (no trade is allowed), so the design must make "nothing happened, and that is correct" feel intentional, not broken.

## Three directions explored (same Overview screen, `directions.html`)
| | A · Ledger | B · Floor | C · Clear |
|---|---|---|---|
| Idea | Private-bank statement: warm paper, ink-green, serif figures | Trading-desk terminal: warm graphite, amber, monospace | Modern wealth app: cool white, teal, big radius |
| Refs | FT, Mercury statements, Monzo Business | Bloomberg, IBKR TWS, Koyfin | Wealthfront, Betterment, Vanguard |
| Usability | High: roomy, clear hierarchy | Medium: dense; family/Anand readers struggle | High |
| Readability | Ink 16.4:1, secondary 6.5:1 on paper; light works on projector and print | Good on screen, tiring for long reading, poor in print | High |
| Distinctiveness | High: not a SaaS look, not dark navy | High, but reads "hacker" not "advisor" | Low: the default fintech look |
| Accessibility | Status never colour-only (glyph + text); series palette validated | Amber/green on dark needs care for colour-blind readers | Fine |
| Product fit | Trust, record-keeping, accountability | Speed and density (wrong for 2 of 3 readers) | Friendly but generic |

**Chosen: A · Ledger.** A trading pilot that must be audited is a *record*, and a ledger look says that. It is the most readable on a bright screen, prints cleanly, and is distinct from the dark-navy dashboard default.

## Tokens (implemented in `web/index.html` as CSS custom properties)
- Surfaces: `--bg #f4efe4`, `--side #ece6d7`, `--surface #fbf8f1`, `--raised #fff`; borders `#ddd5c2` / `#c9bfa8`.
- Type: ink `#1b1a17` (16.4:1), secondary `#5e5a50` (6.5:1). Serif display `Iowan Old Style / Palatino / Georgia` for headings and hero figures; system sans for UI and tables; tabular numerals everywhere.
- Brand: primary ink-green `#14403a` (10.9:1), accent vermilion `#c8452d` (4.6:1, used sparingly for emphasis, never for body text).
- Status: success `#1f6b3a` (6.1:1), warning `#8a5a00` (5.6:1), error `#b3261e` (6.2:1), each with a pale tint for fills. Always paired with a glyph (▲ ▼ ✓ !) and a word.
- Data viz: one series = ink-green; categorical `#1f5fa8 #c2571a #1f8a6a #b88400 #a23b72 #5b5bd6` (validated with the dataviz palette checker on the paper surface: lightness band, chroma, CVD separation worst adjacent ΔE 9.4 (>=8), normal-vision floor 18.5, contrast all >=3:1). More than six holdings fold into "Other"; cash is a neutral.
- Radius 6/10, spacing scale 4/8/12/16/24/32, one elevation (hairline border, no shadows or glass).

## Motion (purposeful, all disabled under `prefers-reduced-motion`)
- Numbers count up once on first load, so the eye lands on the headline figure; later refreshes only flash the tiles whose value changed.
- Chart line draws in left to right (communicates time direction); allocation segments grow in; hovering a segment or legend row highlights its twin.
- View changes cross-fade (keeps context); skeleton shimmer while loading (shows structure, not a spinner).
- Heartbeat dot pulses while the engine is fresh and turns static red when delayed. "Updated Ns ago" ticks live; data auto-refreshes every 60 s.
- Keys 1 / 2 / 3 switch views; visible focus rings throughout.
