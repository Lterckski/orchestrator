# Task plan

Goal for v1: a user types a goal, approves a plan, watches Claude and agy jobs run in parallel, and approves the merge.

| # | Step (from CLAUDE.md build order) | Status |
|---|---|---|
| 1 | Full v1 run on a real repo, then the real Google usage-cap path | in progress (run done on PinPoint; cap path still to test, needs the user) |
| 2 | Engine as a TypeScript package + CLI | done on `feat/engine`, real run on the Mac passed 2026-12-08 |
| 3 | Electron + React + TS app shell | done on `feat/app-shell` |
| 4 | Goal box + plan approval, task board, review and merge screen | built on `feat/app-screens` (e2e with fake agents green); needs a real try on the Mac |
| 5 | Usage meters (check what claude/agy expose first) | not started |
| 6 | Pixel-office live view | not started |
| 7 | CONTRIBUTING, security audit, Mac packaging and signing | not started |
| 8 | Demo video and launch posts | not started |
| 9 | Redesign (`docs/redesign/proposal.md`): runs as pages, waves, per-job changes, fix and hand over, done screen | built on `claude/project-thread-2qb9db` (e2e with fake agents green); needs a real try on the Mac |
