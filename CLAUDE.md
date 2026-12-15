# Cadre

## What we're building
An open-source desktop app (Electron + React + TypeScript, Mac first) that takes a coding goal, plans it, splits the jobs between Claude Code (`claude`) and Google's Antigravity CLI (`agy`) running side by side in separate git worktrees, has each side review the other's work, and asks me before merging. Under the app sits an engine: its own TypeScript npm package with a CLI. The public name is Cadre. The GitHub repo, the npm packages and the CLI are still called "orchestrator" for now.

## Hard rules (never break these)
- Only start the official, unmodified `claude` and `agy` commands, each signed in by the user. Never read, copy, store or forward login (OAuth) tokens.
- Never use agy as a raw model pipe. Never plug a Claude Pro login into a third-party agent framework or the API/SDK. No Gemini CLI.
- In the app: plan approval first, merge approval last, the app never pushes.
- Treat an empty agy answer as a failure (headless agy can refuse commands and still report success). Keep the usage-cap exit (code 3) path.
- agy jobs run in "accept edits" mode and reviews in read-only "plan" mode. agy is never allowed git, deleting, downloads or sudo.
- Don't build anything until I say go. Ask before anything you can't undo.
- Talk to me in plain language and give exact step-by-step Terminal commands when I need to do something. I use the Claude desktop app and Terminal, not VS Code.

## Repo setup (do this once, after the first commit)
1. Add an MIT LICENSE (copyright: Lterckski, 2026), a README with the one-sentence goal, a .gitignore for Node/Electron (include `orchestrator/` run folders and `.env`), and a .env.example with no real values.
2. Create a public GitHub repo named `orchestrator` under my account (github.com/Lterckski) with `gh repo create orchestrator --public --source=. --remote=origin`. If `gh` isn't installed or signed in, give me the exact commands to do it. Push main.
3. If the v1 engine folder at ~/Desktop/projects/orchestrator exists, read its README.md, skills/orchestrate/SKILL.md and skills/orchestrate/agy-task.sh as reference before writing the engine. If SKILL.md doesn't exist, that's expected: write the engine from the README and agy-task.sh.

## Commits (important)
- Commit early and often while building a feature: each small working step gets its own commit (a function plus its test, one screen, one fix), even when the feature isn't finished.
- Never save up a whole feature, or a whole day, into one big commit. If a change touches unrelated things, split it into separate commits.
- Use a branch per feature (`feat/<short-name>`) and short messages that say what changed (`engine: add agy runner with empty-output check`).
- Run the tests before each commit. Don't commit failing tests unless the commit message says `wip:` and the branch isn't main.
- Push the feature branch regularly. Merge to main only after I approve.

## Claude credit on GitHub (40%)
- I'm the commit author on every commit.
- Add the `Co-Authored-By: Claude <noreply@anthropic.com>` trailer to only about 40% of commits: at most 4 in every 10 on a branch. Put it on the commits where you wrote most of the change, and leave it off the rest.
- Turn off Claude Code's automatic co-author trailer for this repo in .claude/settings.json, so you add the trailer yourself only where the rule above says to. Check Claude Code's current docs for the exact setting name.
- Leave "Generated with Claude Code" lines out of commit messages. In pull request descriptions, one short credit line is fine.

## Planning files
Keep task_plan.md, findings.md and progress.md in the repo root. Update progress.md at the end of each session and findings.md whenever you learn something non-obvious. "Done" for v1: a user types a goal, approves a plan, watches Claude and agy jobs run in parallel, and approves the merge.

## Skills to use (by stage)
Use the skill when its stage comes up. If a skill isn't installed in this session, say so and carry on without it.
- Planning: superpowers:brainstorming for open design questions; superpowers:writing-plans before each milestone; planning-with-files for the three plan files.
- Prompts and task briefs: prompt-master whenever you write a prompt or job brief for `claude` or `agy`, including the engine's built-in brief and review templates.
- Every coding task: ponytail (smallest change that works), karpathy-guidelines, superpowers:test-driven-development (test first), superpowers:systematic-debugging for any bug, superpowers:verification-before-completion before saying anything is done.
- Branches: superpowers:using-git-worktrees for feature work; superpowers:finishing-a-development-branch when a feature is done.
- Engine package: test-driven-development with fake `claude` and `agy` binaries, so tests never use real subscription limits.
- App UI (Electron + React): interface-design, unslop, emil-kowalski-skills:emil-design-eng, design-review.
- Pixel-office view: emil-kowalski-skills:animate, choreograph, animation-performance.
- Usage meters and status tiles: dataviz.
- App testing: anthropic-coding-skills:webapp-testing (Playwright supports Electron), emil-kowalski-skills:break-ui.
- Review before merging: superpowers:requesting-code-review, ponytail:ponytail-review, code-review.
- Security: security-audit before the first public release and after any change to how the CLIs are started or what agy may run.
- Docs: copy-editing and humanizer for the README and CONTRIBUTING; architecture-diagram for a diagram of the Claude/agy flow.
- Launch (later): marketing-skills:product-marketing, launch, social; brag or hyperframes for the demo video.
- Not for this project: claude-api (the app must not call the API with a Pro login).
- No Electron skill exists: follow Electron's own docs for packaging, Mac signing and notarization.

## Build order
1. Full end-to-end v1 run on a real repo, then test the real Google usage-cap path.
2. Engine as a TypeScript package + CLI (ported test-first).
3. Electron + React + TS app shell.
4. Goal box and plan approval, task board with live job status, review and merge screen.
5. Usage meters (first check whether `claude` and `agy` expose usage at all).
6. Pixel-office live view.
7. CONTRIBUTING guide, security-audit, packaging and signing the Mac build.
8. Demo video and launch posts.
