# Progress

## 2026-12-08
- Repo created and pushed (rules, license, README, ignore files, attribution off).
- `feat/engine`: TypeScript engine package with CLI. Modules: proc, ledger, agy, claude, plan, prompts, git, orchestrate, cli. 48 tests with fake claude/agy, green on Linux and macOS in GitHub Actions.
- End-to-end check with the built CLI and fake agents: plan, y, parallel jobs, cross-review, y, merge. Works.
- First real run on the Mac failed on permissions: agy allow rule took the whole check line (fixed: checkPrograms), and claude was started from inside a Claude session (inherited env, every Write denied).
- Second real run from the user's own Terminal (orch-practice): plan -> y -> claude t1 + agy t2 in parallel -> cross-review PASS/PASS, checks pass -> merge gate. v1 engine flow confirmed.
- Not done yet: real Google usage-cap path; Windows CI (fake agents are sh scripts); step 4 app screens.
- `feat/app-screens` (from feat/app-shell + feat/engine): IPC bridge, goal box, plan approval in two lanes (Claude / agy), live board with cross-review badges, between-waves merge prompt, review and merge screen. 5 Playwright Electron tests with fake agents, green on Linux and macOS CI. `npm run app` opens it.
- `feat/usage-meters` (from feat/app-screens): engine `usage.ts` reads `agy usage --json` (Gemini 5-hour and weekly quota left, refill time) and sums this repo's claude run files (runs, tokens, list-price cost). The app shows them in a bottom gauge strip that refreshes every minute and after each job. 59 engine tests, 7 Playwright tests.
- Pixel-office live view (same branch, `feat/usage-meters`): while a run is going, a Board/Office switch shows Claude and agy as pixel characters at their desks. Each desk's mood (waiting, working, reviewing, fixing, on hold, done) comes from engine events (`desks.ts` reducer). Stepped CSS animations on transform/opacity only, off under reduced motion. 9 Playwright tests, including both desks working at once and agy on hold at its cap while Claude keeps working.
- Mac packaging: electron-builder makes an ad-hoc signed (no Apple account) .dmg for arm64 and x64. The `mac-build` CI job on macOS uploads them as the `orchestrator-mac` artifact. Apple signing and notarization wait until launch (the person chose unsigned for now).
- `feat/plain-tasks` (from development): "Just a task" on the start screen. No folder to pick; when you ask for a plan the app makes a fresh git folder in ~/Orchestrator/tasks/<slug> (engine `newTaskFolder`), then the usual plan approval, parallel run, cross-review and merge approval. The done screen shows where the files are, with "Show in Finder".

## 2026-12-15
- Public name chosen: Cadre. App name, window title, header, Mac appId and README now say Cadre. The repo, the `@orchestrator/*` packages, the `orchestrator` CLI, `window.orchestrator`, the `orchestrator/` run folder and `~/Orchestrator/tasks` keep the old name for now, so open branches merge cleanly and existing runs are still found.
- Start screen redesign: a greeting, one centered goal box, and under it a "Project or folder" menu (choose a folder, or Just a task) plus a model and effort picker for each agent. No folder picked means the goal runs as a task. Picks are kept in localStorage and reach every claude/agy plan, job and review as `--model` / `--effort` (engine `agentFlags`, which drops any value that isn't a plain name). agy's model list comes from `agy models`, asked only when its picker opens.

## 2026-12-24
- Logo chosen: Handoff, a C in two pieces. It replaces the two dots in the header and greeting (`Mark.tsx`) and is the Mac app icon (`packages/app/assets/icon.png`, source `icon.svg`). `npm run launch` shows it in the Dock too.
- Reopen past runs (issue #13): every run now has its own folder, `orchestrator/history/<run>/` (plan, briefs, handoffs, reviews), and its own branches, `orch/<run>/<id>`. Clicking a past goal in the sidebar shows that run: the plan to approve if it never started, otherwise the board, reviews and what can still be merged or resumed. "Plan again" fills the goal in for a new plan. Goals from before this change have no saved run, so they still just fill in the goal box.
- Stop button: in the goal box while planning, next to "Change plan", and on the run screen. Stopping planning brings the goal back to edit. Stopping a run keeps finished jobs ready to merge and puts the rest on hold, so "Run unfinished jobs again" starts them again. Quitting the app now stops the agents too. Engine: `signal` (an AbortSignal) on `planOrReply`, `runAll` and `resumeHeld`.
- Live steps in the Office view: under each agent's card, every running job shows its own step list (done, in progress, not started), what the agent is doing now and how long the job has run. The engine sends `progress` events; reviews show the action and time only. Tested with fake agents, not yet with the real `claude` and `agy`.
- Claude only / Antigravity only: a "Both agents" menu on the start screen (CLI: `start --only claude|agy`). The picked agent plans, does every job and reviews them in separate read-only runs. The other one needn't be installed or signed in. The plan keeps the choice (`plan.only`), so edits, resumes and reopened runs stay with that agent.

## 2026-12-24 (first run of Cadre on its own repo)
- Goal: `docs/redesign/goal.md`. The audit was written and merged; the journeys job failed on a refused `sort`, which left the proposal job on hold.
- Fixed: agy may use sort, uniq, cut and tr; deleting forms of find are denied; "Run unfinished jobs again" (and `orchestrator resume`) retries failed jobs as well as held ones; a review that didn't finish says so and starts no empty fix round.

## 2026-12-24 (redesign built)
- Every goal is a page you can leave and come back to while it runs. The sidebar shows each run's status and, at the bottom, what each agent has left. One run at a time in each project.
- Plan: jobs in waves with a column per agent; edit, add, remove, give to the other agent, or discard. Run: progress, plain status words, a panel with a job's live steps, a banner with the refill time when an agent is out, and a question between waves that names the jobs. Review: each job's changes per file (files outside the plan are marked), its review and handoff, and Ask for the fix, Try again or Give to the other agent. Done: totals and the push command to copy.
- Engine: `waves`, `runStatus`, `rerunJobs`, `handOver`, `jobDiff`, `editJob`, `addJob`, `removeJob`, `discardPlan`, `pushCommand`. 155 engine tests, 55 app tests with fake agents. Not yet tried with the real `claude` and `agy`.
- Left out of this round: clean-up beyond Discard, saved chats, light theme.

## 2026-12-25
- Sidebar in two parts, like Claude's app: Projects (folders, each with its goals under it, foldable) and Chats (goals without a project, called Tasks before). "+" beside Projects adds a folder, "+" beside Chats starts a goal without one, "+" on a project starts a goal in it. Clicking a project's name now folds it. A goal being planned shows in its own project or under Chats, and a folded project still says when something in it is running or waits for you.

## 2026-12-25 (pixel agents)
- Office view: the plain figures are now a red panda (Claude) and a floating octopus (Antigravity), each in its own room, picked by the person from three mockups. They type, check work with a magnifying glass, fix with a wrench, toss a ball while waiting, nap on hold, and get confetti once when done. Drawn on a 192x72 canvas at 8 frames a second (`critters.ts`, `Scene.tsx`); one still frame with reduced motion. 59 app tests with fake agents.

## 2026-12-25
- Office view: both agent cards keep one height and the jobs under them start on one line, however long the titles are.
- An agent with nothing left to do has a "View its work" button. It lists the jobs and reviews it finished, and each one opens in the Review screen. A job's changes can be read as soon as it is built, before its review is in. After the window is reloaded, the list only holds what finished since.

## 2026-12-25 (open issues)
- #21: chatting without a project folder makes no task folder. The chat and the plan live in `~/.orchestrator/drafts/`; approving the plan makes `~/Orchestrator/tasks/<goal>` and moves the plan there. A discarded plan's draft is deleted, and drafts of chats without a plan are cleared at the next start once they are a day old.
- #19: the fake agents read the task id without a pipe and fail when there is none, instead of writing a file named `.txt`.

## 2026-12-25
- Fixed: Antigravity could stop with no plan in a new task folder, because it checked which tools are installed (`ls -la && which node python3 || true`) and `which` and `true` weren't allowed. They are now, the planning prompt lists the allowed commands, and a refused command gives a plain message instead of agy's advice to skip permissions.

## 2026-12-25 (jobs that fit together)
- After the calculator run: a job that uses another job's file waits for it (the planner is told so, and a title that names the file is enough). Briefs and reviews carry the goal and the other jobs, and guesses about unseen code go in an "Assumes" section.
- When two or more jobs are done, Cadre combines them in a separate worktree, runs their checks there and has one agent read whether they work together. The result shows on the Run, Review and Done screens, and the job that has to change can be sent back with "Ask for the fix". This costs one extra agent run per goal.
- A job stopped by a refused command gets one more go on top of its work before it counts as failed.
- Tested with fake agents only: 174 engine tests, 65 app tests.

## 2026-12-25 (browser preview)
- A Preview button on Review and Done opens what a run made in a browser inside Cadre. On Review it shows the ticked jobs together before anything is merged (with none ticked, or between waves, the job that is open); on Done, the project as it is now. HTML files open right away. A project with a `dev` or `start` script is started after a yes in a dialog, and stopped when the preview closes. Everything happens in a throwaway copy. Engine: `openPreview`, `closePreview`, `localUrl`.
- Checked with fake agents, and with a real Vite project on Linux. Not yet tried on the Mac.

## 2026-12-25 (usage shown as used)
- The sidebar meters, the usage popup and the plan's low-usage warning say "% used" instead of "% left". The bars fill up as usage grows. The amber (80% used) and red (all used) points are the same as before.

## 2026-12-25 (Review, live)
- Review opens as soon as a run starts. The job that is open shows its agent's steps and current action, and its changes as they are written (read again every two seconds). While the other agent reviews or a fix is going, the same card says so above the tabs.
- A list of the project's files is beside the changes: new, changed and deleted ones are marked, folders with changes are open. A changed file goes to its changes, any other one opens to read. Engine: `jobFiles` (replaces `jobDiff`), `jobFile`.
- Tested with fake agents only.

## 2026-12-25 (chat on Run and Review)
- A message box at the bottom of Run and Review. "Question" is answered on the side by a read-only agent while the jobs go on (also with `/btw` in front). "Change" goes to one job: before it starts, after what its agent is doing now, or as one more round on finished work, and it is reviewed again. The chat is saved with the run (`chat.json`) and says what became of each change.
- Asking for a change while Cadre waits for a yes between waves takes that question back until the change is made. A merged job can only be asked about.
- Engine: `askAbout`, `askChange`, `readChat`, `rerunJobs` with a `message`. Every question or change is an extra agent run. Tested with fake agents only.

## 2026-12-25 (clearer plan screen)
- Plan and Run board: each wave is a numbered step on a line, with its jobs in one block. On the plan, a diamond between waves says where the person checks and merges. An agent without a job in a wave shows "No job in this wave" instead of a blank space.
- Approve and start and Discard sit in the bar at the bottom, beside "Ask for a change to the plan", so they stay in view while the plan scrolls. 72 app tests with fake agents.

## 2026-12-25 (goal page header)
- The goal takes at most two lines, 680px wide, with a "Show full goal" button when there is more. Plan, Run, Review and Done are now numbered steps on their own row, starting at the left with Stop next to them: ticked green when behind the goal, filled when on screen, ringed where the goal is while you look at another stage. Checked at 920 and 2200px wide with fake agents.

## 2026-12-25 (plain folders)
- Picking a folder that isn't a git repo asks "Set up … for Cadre?" in a Mac dialog. After a yes it becomes a git repo with its files in one commit; `.env`, key files and installed packages are left out through `.git/info/exclude`. After a no nothing changes. Cadre's own tasks folder, the home folder and a folder with other projects in it are explained instead of offered.
- When a folder can't be used, the note under the goal box is no longer a red box, and says the goal can still be planned in a new task folder.
- 186 engine tests, 74 app tests with fake agents, on Linux. Not yet tried on the Mac.

## 2026-12-25 (better results)
- Plans say what good looks like for each job, in points a person can check ("What good looks like" on the plan cards). Briefs and reviews hold the work to them, one job owns a screen and its behaviour, and a check that only greps for words is no longer asked for.
- The app opens the finished page out of sight, does the steps the job wrote down (`TRY_IT.json`), and gives the final checker a picture after each one, also at phone size. Projects with a dev server are not opened, because starting one needs a yes.
- What the final check finds is fixed once and checked again before Review asks for a merge, also when it is in a job that was merged between waves. That costs up to two more agent runs, only when something is found.
- Tested with fake agents only: 206 engine tests, 79 app tests. The browser step was also tried on the calculator from the real run, and its pictures show the missing operator.

## 2026-12-25 (wide windows)
- On a big monitor every goal page is one centred column, at most 1360px wide (`--side` in styles.css). The goal is on the left with the stages beside it, both lined up with the jobs below; in a smaller window the stages go under the goal. "Nothing runs until you approve" and "Add a job" stand next to their headings. Checked at 920, 1900 and 2200px wide with fake agents.

## 2026-12-25 (faster runs)
- Measured on a real calculator run: 14:18 of agent work, 11:15 of it Antigravity, and about three quarters of Antigravity's output was thinking. The two waits for a merge yes cost another 1:44.
- Antigravity builds with `--effort medium` when the user picked no model or effort. Its reviews keep its own default, because one found a real layout bug. The calculator's logic job, run again on the Mac with the same brief: 329 s without a setting, 197 s at medium (same checks pass), 103 s at low (three edge cases wrong). One run each.
- Later jobs start by themselves on top of the reviewed work they need (`from`). The merge question between waves is gone: the only merge yes is in Review, at the end. A job can only be merged together with the jobs it builds on, and ticking one there ticks those too. A job whose review still asks for changes after its fix round no longer stops the jobs after it; the final check sees the whole.
- Every finished job adds a line to `~/.orchestrator/jobs.jsonl`: kind (from the plan), agent, times, review results, lines added. No goal, project or file names. Nothing reads it yet: it is for choosing agents by results later.

## 2026-12-25 (final check)
- The first real run with the browser step showed two gaps: text typed at the page was put in without key presses, so a calculator never saw it, and the checker noticed the empty display and passed it. Typing is now one key press per character, and a step that visibly did nothing can't be passed.

## 2026-12-25 (changes after merging)
- Question and Change can always both be picked. A change to a merged job becomes a new job on top of the merged work (`after`), with the same agent, files and check. It is reviewed, checked with the rest and merged with a yes, like any other job. Another change to the same job goes into that new job until it is merged. "Ask for a change" on Done opens the jobs.
- Before, Change was switched off once a job was merged, and nothing said why.
- Tested with fake agents only: 215 engine tests, 86 app tests.

## 2026-12-27 (jobs left out of a merge)
- In the budget tracker run, the job with the app's pages was left unticked (its second review still had two small points) and the README on top of it too. Two of four jobs were saved, Done showed "good to go", and Preview had no page to open.
- Review now names finished jobs that aren't ticked, above the merge button. Done says "2 of 4 jobs", lists what is not in yet and why, and its main button opens those jobs. An empty preview names them too. What gets ticked at the start is the same as before.
- Tested with fake agents only, on Linux.
