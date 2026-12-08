# Progress

## 2026-12-08
- Repo created and pushed (rules, license, README, ignore files, attribution off).
- `feat/engine`: TypeScript engine package with CLI. Modules: proc, ledger, agy, claude, plan, prompts, git, orchestrate, cli. 48 tests with fake claude/agy, green on Linux and macOS in GitHub Actions.
- End-to-end check with the built CLI and fake agents: plan, y, parallel jobs, cross-review, y, merge. Works.
- Not done yet: a real run of the new engine on the user's Mac with the real `claude` and `agy`; Windows CI (fake agents are sh scripts).
