# Findings

- 2026-12-08: Antigravity FAQ (changed 2026-12-01) allows the unmodified `agy -p` from another harness or third-party UI. Still banned: OAuth tokens outside agy, raw model proxy, sharing one person's access. https://antigravity.google/docs/faq/
- Headless agy can refuse a command and still report `status: SUCCESS` with an empty `response`. Treat empty as failure.
- agy per-run permissions go in `--settings '{"permissions":{...}}'` and are never saved to the user's agy settings.
- Claude Code's commit co-author setting is now `attribution` (`includeCoAuthoredBy` is deprecated). https://code.claude.com/docs/en/settings-reference.md
- `claude -p` starts in Manual mode (v2.1.302+): calls needing approval are denied. Jobs use `--permission-mode acceptEdits` plus `--allowedTools` for the done-check; reviews and planning use `plan`. `--json-schema` returns `structured_output`. https://code.claude.com/docs/en/headless.md
- Cloud remote folder tools can't write inside `.claude/` and can't create new top-level project folders.
