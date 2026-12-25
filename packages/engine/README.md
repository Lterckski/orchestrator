# @orchestrator/engine

The engine under the orchestrator app. Give it a coding goal and it:

1. Asks Claude Code, read-only, for a plan of 2 to 6 subtasks, each owned by `claude` or `agy`. You approve it.
2. Runs each wave of subtasks at the same time, each in its own git worktree on a branch `orch/<run>/<id>`. A later wave starts by itself, on top of the reviewed work it needs. Nothing is merged before the end.
3. Has the other side review each change (Claude reviews agy's work, agy reviews Claude's). On "changes", the author gets one fix round. Jobs that use another job's files wait for it, and every brief carries the goal and the other jobs.
   When two or more jobs are done, they are combined in a separate worktree, their checks run there, and one agent checks whether they work together and whether the whole is good enough for the person who asked. In the app it also gets pictures of the page in use. What it finds is fixed once, by a job on top of the others, and checked again before you are asked to merge. If something is still wrong after that, it comes back to you as "changes".
4. Shows you the results and merges only the subtasks you approve. It never pushes.

If one side hits its usage limit, that side's jobs that haven't started are held and the other side keeps working.

## Rules it keeps

- It only starts the official `claude` and `agy` commands, signed in by you. It never reads or stores login tokens.
- agy jobs run with `--mode accept-edits`, agy reviews with `--mode plan` (read-only). Claude jobs run with `--permission-mode acceptEdits`, Claude reviews and planning with `--permission-mode plan`.
- Jobs may run read-only commands and the subtask's done-check. git, rm, sudo, curl and wget are always refused.
- An agy run that reports success with an empty answer counts as a failure.

## Use it

From inside a git repo with everything committed:

```bash
orchestrator start "add a settings page and tests for it"
orchestrator status
orchestrator start --only claude "fix the typos in the docs"   # or --only agy
```

With `--only`, that one agent plans, does the jobs and reviews them (each review is a separate read-only run). If it hits its usage limit, its jobs wait on hold until you resume.

Everything a run produces goes in `orchestrator/` inside your repo (git ignores it): the current plan (`plan.json`, `plan.md`), raw runs and `ledger.jsonl`. Each run also keeps its own plan, briefs, handoffs and reviews in `orchestrator/history/<run>/`, so an older run can be reopened and merged later.

Set `CLAUDE_BIN` or `AGY_BIN` if those commands aren't on your PATH.

## From code

```ts
import { makePlan, runAll, mergeApproved } from '@orchestrator/engine';

const plan = await makePlan(repo, goal);            // show it, wait for a yes
await runAll(repo, plan, { onEvent: console.log }); // live events for a UI, with each job's steps and current action
await mergeApproved(repo, plan, ['t1', 't2']);       // after a second yes
```

## Develop

```bash
npm install
npm test     # uses fake claude and agy, never your real limits
```
