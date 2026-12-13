# Contributing

Thanks for helping. This file covers how to get the code running, how the tests work, and the few rules every change has to follow.

## Setup

You need Node 20 or newer and git.

```sh
git clone https://github.com/Lterckski/orchestrator.git
cd orchestrator
npm ci
npm test          # engine tests
npm run app       # builds the engine and opens the app in dev mode
npm run launch    # builds everything and opens the app as a normal build
```

You don't need `claude` or `agy` installed to work on the code. The tests use small fake versions of both (see `packages/engine/test/agents.ts`), so they never touch anyone's subscription limits.

## Layout

- `packages/engine`: the TypeScript engine and the `orchestrator` CLI. It plans a goal, runs jobs in git worktrees, runs cross-reviews and merges only what you approve.
- `packages/app`: the Electron + React app on top of the engine.

## The rules

These are the hard rules. A pull request that breaks one won't be merged.

1. Start only the official, unmodified `claude` and `agy` commands, signed in by the user. Never read, copy, store or forward login tokens.
2. Never use agy as a raw model pipe, and never plug a Claude login into the API, an SDK or another agent framework.
3. The user approves the plan before anything runs and approves each merge. The app never pushes.
4. An empty agy answer counts as a failure. Keep the usage-cap path working.
5. agy jobs run in "accept edits" mode and reviews in read-only "plan" mode. agy is never allowed git, deleting, downloads or sudo.

If you change how either CLI is started or what it may run, say so in the pull request so it gets a security review.

## Making a change

- Branch per feature: `feat/<short-name>` or `fix/<short-name>`.
- Write the test first. Engine tests use vitest; app tests use Playwright driving Electron.
- Keep commits small, one working step each, with messages like `engine: add agy runner with empty-output check`.
- Run the tests before each commit:

  ```sh
  npm test
  npm run build -w @orchestrator/engine && npm run build -w @orchestrator/app
  cd packages/app && npx playwright test
  ```

  On Linux without a screen, run the Playwright line as `xvfb-run -a npx playwright test`.

## Known gaps

- Windows: the engine runs done-checks with `cmd` on Windows, but the fake agents are shell scripts, so the tests don't run there yet.
- Claude Code doesn't report how much quota is left, so the Claude meter shows what this project's runs used instead.
