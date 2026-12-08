# Findings

- 2026-12-08: Antigravity FAQ (changed 2026-12-01) allows the unmodified `agy -p` from another harness or third-party UI. Still banned: OAuth tokens outside agy, raw model proxy, sharing one person's access. https://antigravity.google/docs/faq/
- Headless agy can refuse a command and still report `status: SUCCESS` with an empty `response`. Treat empty as failure.
- agy per-run permissions go in `--settings '{"permissions":{...}}'` and are never saved to the user's agy settings.
- Claude Code's commit co-author setting is now `attribution` (`includeCoAuthoredBy` is deprecated). https://code.claude.com/docs/en/settings-reference.md
- `claude -p` starts in Manual mode (v2.1.302+): calls needing approval are denied. Jobs use `--permission-mode acceptEdits` plus `--allowedTools` for the done-check; reviews and planning use `plan`. `--json-schema` returns `structured_output`. https://code.claude.com/docs/en/headless.md
- Cloud remote folder tools can't write inside `.claude/` and can't create new top-level project folders.
- `readline/promises` `question()` fails with "readline was closed" when answers are piped in. The CLI uses its own line queue, and answers "n" once input ends.
- On macOS `/tmp` is `/private/tmp`; compare real paths in tests.
- Testing "runs side by side" by event order is timing-dependent (it failed on macOS CI). The fake agents use a start barrier instead.
- agy has a Windows installer (`irm https://antigravity.google/cli/install.ps1 | iex`, per how2shout.com, not yet confirmed on Google's own page). The engine runs done-checks with cmd on Windows; the tests still need Windows-friendly fakes.
- 2026-12-08 real run on the Mac (claude 2.1.339, agy 1.5.25): `claude -p --permission-mode acceptEdits` started from *inside* a Claude Code session (Remote Control) had every Write denied, even in a fresh worktree outside the repo. The child inherits the parent session's CLAUDE_CODE_* variables. Not yet confirmed from a plain Terminal. The CLI now warns when CLAUDECODE is set.
- agy's allow rule needs program names, not the whole done-check line: `command(grep -q 'x' f)` didn't match. Fixed with checkPrograms().
- `npm link` fails on that Mac (/usr/local owned by root). Run the CLI by its path or use an alias.
- Electron 45 downloads its binary on first launch; parallel Playwright workers raced on it (spawn ETXTBSY) in CI. App tests run with one worker.
- `agy usage --json` (agy 1.5.25) reports `command.data.groups[].buckets[]` with `window` ("5h"/"weekly"), `remaining_fraction` and `reset_time` (1970 = not used yet). It uses no quota. Claude Code has no quota command; its `-p` JSON has `usage` and `total_cost_usd` (API list price, not a Pro bill), so the Claude meter shows what this project's runs used, not what's left.
- Electron 45's npm package has no install script: it downloads its binary the first time `require('electron')` runs (e.g. `electron-vite dev`). npm 11's allow-scripts warning is about esbuild and fsevents only. Opening `Electron.app` directly needs that first download.
- macOS file systems ignore case: `office.ts` and `Office.tsx` in one folder broke the macOS typecheck (TS1261) while Linux passed. Keep file names unique ignoring case.
- Security review (2026-12-08, focused, not a full audit): the renderer used to send the plan back to main for `run:start` and `merge`. Done-checks in that plan run as shell commands, so a tampered renderer could have run any command. Main now keeps the plan it made and the renderer only names the repo. `review:read` now accepts only `t<number>` ids (it could read any `.md` file by `../`). The window denies new windows and navigation. Still true by design: the done-check runs as a shell command after the user approves the plan (it's shown on the plan screen), and agy may run that check's programs, so a check like `python3 -m pytest` lets agy run any `python3`. Do a full audit before the public release.
