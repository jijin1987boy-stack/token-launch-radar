# Token Launch Radar

Entry for make.fun bounty token-radar-01. Reads the sealed DefiLlama
snapshot, ranks pre-token protocols by implied launch value, and writes
a static offline dashboard with a board, per-protocol detail view,
filters, and a concrete farm plan for every row.

Model radar-2-category-chain: implied value from TVL, category multiple
(dex/derivatives/lending/yield up, bridge down), chain breadth,
7-day growth, and maturity. No protocol name is special-cased.

Run locally:
  mkdir -p out
  MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>

Outputs board.json (200 rows, watchlist covered), data.js,
dashboard/, screenshots/, dossier.json. Node 22.18+, no dependencies.
License: MIT.

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/jijin1987boy-stack/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/jijin1987boy-stack/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
