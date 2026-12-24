# Cadre user journeys

This document describes the nine journeys Cadre (`packages/app`) should support. It is written for a reader who opens only this file.

## What Cadre is and the rules it never breaks

Cadre is a Mac-first desktop app built with Electron, React, and TypeScript (`packages/app`) on top of an orchestration engine (`packages/engine`). You give it a coding goal. One agent plans the work in read-only mode. After you approve the plan, Claude Code (`claude`) and Google's Antigravity CLI (`agy`) work on the subtasks side by side in separate git worktrees. Each agent reviews the other's work. Nothing is merged into your branch until you approve it.

Four rules stay true in every journey (`CLAUDE.md`, `packages/engine/README.md`):

- **Plan approval comes first.** No agent edits files until you approve the plan.
- **Merge approval comes last.** Work stays on `orch/` branches until you choose what to merge.
- **Cadre never pushes.** You push from your own Terminal when you are ready.
- **Official CLIs only.** Cadre only starts the unmodified `claude` and `agy` commands, signed in with your own accounts. It never reads, copies, or stores login tokens.

## How to read this document

Each journey is a numbered list of steps. Every step shows:

- **User sees** — what should be on screen.
- **User decides** — the choice the user makes at that point.
- **Today** — what the current code actually does, with the file names behind each claim.

Steps are marked with one of three tags:

- **`[Works today]`** — the current app already supports this step.
- **`[Partially today]`** — part of the step works, and part can't be done today.
- **`[Can't do today]`** — the current app does not support this step yet.

*Note on opening past runs:* The code on this branch already includes reopening saved past runs from the sidebar (`packages/app/src/renderer/src/App.tsx`, `packages/app/src/renderer/src/Sidebar.tsx`, `packages/app/src/renderer/src/MergeScreen.tsx`, `packages/engine/src/orchestrate.ts`). Where a gap remains in leaving and coming back, this document notes the exact missing piece.

---

## 1. First launch: checking that `claude` and `agy` are installed and signed in

A new user opens Cadre for the first time. They may be new to Terminal and may not have installed or signed into both CLIs yet.

1. **Open Cadre while it checks both tools** — **`[Partially today]`**
   - **User sees:** The Cadre window opens cleanly and shows a short "Checking Claude Code and Antigravity…" state while both tools are checked.
   - **User decides:** Wait a few seconds while the check finishes.
   - **Today:** On launch, `packages/app/src/main/path.ts` loads the user's shell `PATH` so `claude` and `agy` can be found when opened from Finder or the Dock. `packages/app/src/renderer/src/App.tsx` runs `checkAgents()` on mount, which runs `claude auth status` and `agy usage --json` in parallel (`packages/engine/src/setup.ts`, up to 20 seconds timeout each, reading only exit codes). **Can't do today:** While `checks` is still `null`, there is no loading message. The Send button is silently disabled with no explanation (`App.tsx`, `packages/app/src/renderer/src/Setup.tsx`). Also, `setup.ts` does not check whether `git` itself is installed.

2. **See what is ready and what needs setup** — **`[Partially today]`**
   - **User sees:** A clear checklist showing each tool (`Claude Code` and `Antigravity CLI`) as Ready, Not installed, or Not signed in. If a tool needs setup, the card shows step-by-step instructions: first the install command (if missing), then the sign-in command, each with its own Copy button and a plain-language note of what will happen in Terminal.
   - **User decides:** Which missing or signed-out tool to fix first.
   - **Today:** `packages/app/src/renderer/src/Setup.tsx` shows an amber "Before you start" card above the greeting only for failing agents, with one copyable command and a short hint from `packages/engine/src/setup.ts`. **Can't do today:** Passing agents aren't shown as "Ready", so a user fixing one agent can't tell the other passed. When an agent is missing, only the install command has a Copy button; the follow-up sign-in step (`claude` or `agy`) is plain text inside a faint hint (`Setup.tsx`, `setup.ts`).

3. **Run the setup command in Terminal** — **`[Partially today]`**
   - **User sees:** A "Copy" button for the command and an "Open Terminal" button so a Terminal beginner doesn't have to hunt for Terminal in Applications.
   - **User decides:** Copy the command, open Terminal, paste and run it, and finish signing in with their own account (in the browser or Terminal).
   - **Today:** `Setup.tsx` has a "Copy" button that writes the command to the clipboard and changes to "Copied". **Can't do today:** There is no "Open Terminal" button (`Setup.tsx`, `packages/app/src/main/bridge.ts`).

4. **Return to Cadre and confirm setup** — **`[Partially today]`**
   - **User sees:** When the user switches back to the Cadre window (or clicks "Check again"), Cadre re-runs the check, briefly confirms both tools are ready, clears the setup card, and unlocks the goal box.
   - **User decides:** Start typing a goal, or fix the second tool if one is still not ready.
   - **Today:** Clicking "Check again" in `Setup.tsx` calls `recheck()` in `App.tsx`, and the card disappears once both pass. **Can't do today:** Cadre does not re-check automatically when the window regains focus (`App.tsx`), shows no "All set" confirmation when setup completes (`Setup.tsx`), and has no way to re-run the check later in a session if an account signs out (`App.tsx`). Also, if only one CLI is ready, the user is blocked from even chatting with that agent because `agentsReady` requires every check to pass (`App.tsx`).

5. **See starting usage at a glance** — **`[Works today]`**
   - **User sees:** The bottom meter strip shows Antigravity's remaining 5-hour and weekly quota right away (fetched free), and shows either Claude's last saved reading or a "Check now" button with a note that checking sends one tiny message.
   - **User decides:** Leave Claude's meter unchecked until the first run, or click "Check now" to see it immediately.
   - **Today:** Implemented in `packages/app/src/renderer/src/Meters.tsx`, `packages/engine/src/usage.ts`, and `packages/engine/src/claude.ts` (`checkClaudeLimits`).

---

## 2. A task in a project

The core Cadre loop: pick an existing git project, describe a coding goal, approve the plan, watch both agents work and review each other, and approve the merge.

1. **Choose a project folder** — **`[Partially today]`**
   - **User sees:** A folder picker under the goal box (offering Finder browse plus recent projects from Claude Code and Antigravity) or the project list in the left sidebar. Once picked, Cadre checks the folder and shows its name and current git branch. If the folder isn't a git repo or has uncommitted changes, Cadre explains why in plain words, gives the exact Terminal step to commit or stash, and offers a "Check again" button for that same folder.
   - **User decides:** Which project to work in (or whether to commit/stash uncommitted changes first).
   - **Today:** `packages/app/src/renderer/src/Home.tsx`, `packages/app/src/main/bridge.ts`, and `packages/engine/src/imports.ts` show "Choose project folder", "Just a task", and up to 6 recent git repos each from `~/.claude/projects` and `~/.gemini/config/projects/*.json`. `packages/engine/src/git.ts` (`preflight`) verifies the git repo, adds `orchestrator/` to `.git/info/exclude`, checks for uncommitted changes, and reads the branch. `App.tsx` blocks sending while `checking` is true. **Can't do today:** While `checkRepo` runs, there is no loading indicator on the folder picker (`Home.tsx`). If `preflight` fails (for example, uncommitted changes), `App.tsx` clears `repo` and shows an error line without a plain-language Terminal fix or a retry button — the user must pick the folder again (`App.tsx`, `Home.tsx`, `git.ts`).

2. **Write the goal and optionally pick models or planner** — **`[Partially today]`**
   - **User sees:** A clean goal box (with macOS voice typing and live waveform), plus quiet pickers underneath for who writes the plan ("Plans with") and each agent's model and effort, showing the currently chosen model/effort without having to open each menu.
   - **User decides:** What to ask for, whether to dictate or type, and whether to change the planner or model/effort defaults. Clicks Send (or presses ⌘↵).
   - **Today:** Typing, ⌘↵, macOS Dictation with waveform (`Home.tsx`, `packages/app/src/renderer/src/Voice.tsx`), "Plans with" (`claude` or `agy`), and per-agent model/effort menus (saved in `localStorage`) all work (`Home.tsx`, `packages/app/test/home.spec.ts`). **Can't do today:** The closed "Claude" and "Antigravity" buttons do not show which model or effort is currently picked (`Home.tsx`, `packages/app/test/home.spec.ts`). Users cannot attach or reference specific project files in the goal box (`Home.tsx`).

3. **Wait while the planner reads the project** — **`[Partially today]`**
   - **User sees:** A live working indicator with elapsed time showing which agent is reading the project (read-only) to build the plan, plus a Cancel button if they notice a typo or change their mind.
   - **User decides:** Wait for the plan, or cancel and edit the goal.
   - **Today:** `packages/app/src/renderer/src/Working.tsx` shows animated dots, a cycling verb, and elapsed seconds (`Home.tsx`). **Can't do today:** There is no Cancel button while planning is running (`App.tsx`, `Home.tsx`, `bridge.ts`), and the indicator does not say which agent is planning (`Working.tsx`).

4. **Review and adjust the plan (Plan approval — Gate 1)** — **`[Partially today]`**
   - **User sees:** The goal, a one-line summary of the job split, and job cards grouped by agent and wave order (making it obvious which jobs run together and which wait for earlier ones). Each card shows its title, allowed files, and done-check command clearly enough that the user knows what shell commands they are approving. Below the cards sits a box to ask the planner for changes.
   - **User decides:** Drag cards between agents, ask for plan changes, edit a job, cancel, or click "Approve and start".
   - **Today:** `App.tsx` and `packages/app/src/renderer/src/Lanes.tsx` show two agent lanes with 2–6 cards, drag-and-drop plus a "Give to [other agent]" button (`plan:move` in `bridge.ts`), a "Change the plan" input (`askEdit` in `App.tsx`), "Cancel", and "Approve and start". **Can't do today:** Done-checks (which run as shell commands after approval) and allowed files are hidden inside collapsed `<details>` toggles (`Lanes.tsx`, `packages/app/test/polish.spec.ts`). Wave order is only plain text ("Starts after…") rather than visual grouping (`Lanes.tsx`). Users cannot directly edit a card's title, files, or done-check without asking the planner to rewrite the plan, and cannot cancel a plan revision in flight (`App.tsx`, `Lanes.tsx`).

5. **Watch the agents work and review side by side** — **`[Partially today]`**
   - **User sees:** A live view of the run, toggleable between Board (every job's status, current phase, and review verdict) and Office (pixel workstations for each agent). Clicking a working job lets the user see what step it is on or read live progress, and a Stop button lets them halt the run safely if something looks wrong.
   - **User decides:** Watch on Board or Office, switch to another task while it runs, or stop the run.
   - **Today:** `App.tsx`, `Lanes.tsx`, `packages/app/src/renderer/src/Office.tsx`, and `packages/app/src/renderer/src/desks.ts` support Board and Office views, live status badges (`Waiting`, `Working`, `Reviewed`, `On hold`, `Failed`, `Merged`), short activity text (like `"claude working"`), and review verdicts (`PASS`/`CHANGES`). **Can't do today:** There is no Stop/Cancel button mid-run (`App.tsx`, `bridge.ts`, `orchestrate.ts`), no detailed live progress or log viewer per job (`Lanes.tsx`), and in Office view you cannot see the list of individual jobs or their titles without switching back to Board (`Office.tsx`).

6. **Approve a merge between waves (only when Wave 2 depends on Wave 1)** — **`[Partially today]`**
   - **User sees:** When Wave 2 jobs depend on finished Wave 1 jobs, Cadre pauses and asks whether to merge those Wave 1 jobs into the base branch so Wave 2 can start. Right inside or next to that prompt, the user can read the Wave 1 review notes and diffs before saying yes.
   - **User decides:** Inspect Wave 1's results, then click "Merge and continue" or "Stop here".
   - **Today:** `orchestrate.ts` pauses via `approveMergeBetweenWaves`, and `App.tsx` displays a bottom dialog (`.gate`) naming the job IDs with "Stop here" and "Merge and continue". **Can't do today:** The user cannot read the Wave 1 review text or diff from that dialog before approving the merge (`App.tsx`, `Lanes.tsx`).

7. **Review finished jobs and approve the merge (Merge approval — Gate 2)** — **`[Partially today]`**
   - **User sees:** Every reviewed job with its pass/changes verdict, done-check result, handoff summary, reviewer comments, and a way to inspect the diff (see Journey 8). Passing jobs are checked by default; jobs with `CHANGES` are unchecked.
   - **User decides:** Which jobs to merge now, then clicks "Merge N into `<branch>`" or "Not now".
   - **Today:** `packages/app/src/renderer/src/MergeScreen.tsx` shows reviewed jobs with checkboxes (pre-checked only when `s.note` matches `PASS`), status notes, and full review markdown from `reviews/<id>.md`, plus "Merge N into `<base>`" and "Not now". `orchestrate.ts` (`mergeApproved`) merges in plan order, checks that the repo is still on `plan.base`, and aborts on conflict without pushing (`git.ts`). **Can't do today:** No diff or `HANDOFF.md` view (`MergeScreen.tsx`, `bridge.ts`), and if a merge hits a git conflict partway through a multi-job merge, the error appears in the top alert with no guided conflict resolution or per-job retry (`App.tsx`, `MergeScreen.tsx`).

8. **Finish on the Done screen** — **`[Partially today]`**
   - **User sees:** Confirmation of which jobs were merged into which branch (or that nothing was merged and the `orch/` branches were kept), a clear reminder that nothing was pushed, a button to open the folder in Finder, a copyable `git push` command for Terminal beginners, and a "New goal" button.
   - **User decides:** Open the project to test/push from Terminal, or start a new goal.
   - **Today:** `App.tsx` shows `"Merged t1, t2 into main."` (or `"Nothing was merged."`), a reminder to push from Terminal (or reopen from the sidebar if unmerged), and a "New goal" button. **Can't do today:** "Show in Finder" only appears in task mode, not for project runs (`App.tsx`), and there is no summary of merged titles or copyable push command (`App.tsx`).

---

## 3. A quick task with no folder

The user wants help with a self-contained job (writing scripts, organizing files, generating a small tool or document) without setting up a git repository first.

1. **Start without picking a project folder** — **`[Partially today]`**
   - **User sees:** Either leaves the folder picker on its clear default ("No folder — new task") or picks "Just a task" from the folder menu. The UI clearly shows that Cadre will create a fresh folder in `~/Orchestrator/tasks` once a plan is made.
   - **User decides:** Confirm they want a fresh task folder rather than an existing project.
   - **Today:** Leaving the folder unpicked or clicking "Just a task" in `Home.tsx` clears `repo` and sets `taskMode`. `packages/engine/src/tasks.ts` (`newTaskFolder`) creates `~/Orchestrator/tasks/<slug>` with a `README.md` and an initial git commit only when `makePlan` runs (`App.tsx`, `packages/app/test/tasks.spec.ts`). **Can't do today:** The folder button still reads `"Project or folder"` even after clicking "Just a task" (`Home.tsx`, `tasks.spec.ts`), so nothing on screen tells the user a new folder will be created automatically. Also, if the user types a plain question with no folder selected, `App.tsx` calls `api.newTask()` *before* `api.askPlanner()`, creating an unwanted task folder on disk even for a greeting (`App.tsx`).

2. **Describe the task (and optionally drop in files)** — **`[Partially today]`**
   - **User sees:** The same goal box, plus an optional way to drop or attach input files (like photos, notes, or CSVs) that the task should work on.
   - **User decides:** What the task should produce, then clicks Send.
   - **Today:** Typing or dictating the goal works (`Home.tsx`). **Can't do today:** There is no way to attach or drop files into a quick task (`Home.tsx`, `bridge.ts`).

3. **Approve the plan** — **`[Partially today]`**
   - **User sees:** A plan sized to the task — 1 job if the task is truly small, or 2–6 jobs if it splits naturally — with plain descriptions and no unnecessary git jargon.
   - **User decides:** Adjust the plan if needed, then click "Approve and start".
   - **Today:** The plan screen works identically to a project run (`App.tsx`, `Lanes.tsx`). **Can't do today:** `packages/engine/src/plan.ts` (`validatePlan`) strictly requires 2 to 6 subtasks (`list.length < 2 || list.length > 6`), forcing even a simple one-file task to be split in two.

4. **Watch the task run** — **`[Works today]`**
   - **User sees:** Board or Office view while the agents work and cross-review in isolated worktrees inside the task folder.
   - **User decides:** Watch or wait for completion.
   - **Today:** Works through the same run flow as projects (`App.tsx`, `Lanes.tsx`, `Office.tsx`, `tasks.spec.ts`).

5. **Review and accept the results** — **`[Partially today]`**
   - **User sees:** The review notes, what files were created or changed, and plain-language buttons like "Save to task folder" and "Not now" instead of git branch wording.
   - **User decides:** Check the outputs and approve saving them into the task folder.
   - **Today:** `MergeScreen.tsx` still gates acceptance behind approval (`tasks.spec.ts`). **Can't do today:** `MergeScreen.tsx` still displays git terminology (`merges into main · never pushes`, `Merge 2 into main`), and does not preview the created files or diff (`MergeScreen.tsx`, `bridge.ts`).

6. **Open the finished files** — **`[Partially today]`**
   - **User sees:** Confirmation of where the files live (`~/Orchestrator/tasks/<slug>`), a "Show in Finder" button, and a clickable list of the files created.
   - **User decides:** Open the folder in Finder, inspect the files, or click "New goal".
   - **Today:** `App.tsx` displays `"Your files are in <path>"` with a working "Show in Finder" button (`bridge.ts` `folder:show`, tested in `tasks.spec.ts`). **Can't do today:** The Done screen still says `"Merged t1, t2 into main."` (`App.tsx`) and does not list or preview the created files inside Cadre.

---

## 4. A question or chat that turns into a plan

The user isn't ready to give a full spec yet. They want to ask questions about the codebase, think out loud with the planner, and then turn the conversation into a real plan.

1. **Pick a project (or ask a general question) and send a message** — **`[Partially today]`**
   - **User sees:** The start screen input box, worded neutrally so it welcomes both questions and coding goals, with a Send button that doesn't insist it will immediately "Make a plan".
   - **User decides:** What to ask first (for example, "How does the sidebar load projects?" or "Should we add a settings modal or a drawer?"), and which planner (`Claude` or `Antigravity`) to talk to.
   - **Today:** `Home.tsx` lets you type any message and pick the planner via "Plans with". `orchestrate.ts` (`planOrReply`) and `prompts.ts` (`planPrompt`) tell the planner to return `{"reply": "..."}` when the message is not a request to change code. **Can't do today:** The Send button's accessible name and tooltip always say `"Make a plan"` (`Home.tsx`), and the working indicator always says planning verbs (`Working kind="planning"`). Worse, if no project folder is picked yet, sending a question creates an empty git folder in `~/Orchestrator/tasks` before calling the planner (`App.tsx` `makePlan`). Also, if one of the two CLIs isn't set up, chat is completely blocked (`App.tsx` `agentsReady`).

2. **Read the planner's reply and continue chatting** — **`[Partially today]`**
   - **User sees:** A readable conversation thread (with clear formatting for lists, code snippets, and file paths) showing who replied (`Claude` or `Antigravity`), with the input box cleared and ready for the next turn.
   - **User decides:** Ask follow-up questions, refine the approach, or decide it's time to build.
   - **Today:** `Home.tsx` (`Chat`) replaces the greeting with bubbles (`you` on the right, `claude`/`agy` on the left) and clears the input box (`App.tsx`, `packages/app/test/chat.spec.ts`). `bridge.ts` (`historyFrom`) sends up to the last 20 turns (4,000 characters each) to the planner. **Can't do today:** Replies render as raw unformatted text (`white-space: pre-wrap` in `styles.css`), with no markdown formatting or clickable file paths (`Home.tsx`). Chat history is never saved to disk — closing the app, clicking "+ New", or switching projects wipes it (`App.tsx`).

3. **Turn the conversation into a plan** — **`[Partially today]`**
   - **User sees:** Either types an explicit instruction ("Great, let's build option B") or clicks a clear "Turn this into a plan" action. The planner uses the full conversation to build a plan, and transitions to the Plan screen.
   - **User decides:** Confirm it's time to plan, without repeating what was already discussed.
   - **Today:** Typing a coding request passes the `chat` array into `planPrompt` (`orchestrate.ts`, `prompts.ts`, verified in `chat.spec.ts`), and returns a plan that opens the Plan screen (`App.tsx`). **Can't do today:** There is no explicit "Make a plan from this chat" button or mode switch — whether a message chats or plans depends purely on how the model interprets the prompt (`prompts.ts`, `Home.tsx`).

4. **Refine the plan while keeping conversation context visible** — **`[Partially today]`**
   - **User sees:** On the Plan screen, the user can still expand or glance back at the chat that produced the plan, and can keep chatting in the "Change the plan" box as a real multi-turn thread until the plan looks right.
   - **User decides:** Ask for tweaks, ask clarifying questions about a subtask, drag cards, or approve and start.
   - **Today:** `App.tsx` has a "Change the plan" box (`askEdit`) that updates the plan or shows a plain text reply if the planner answered instead of editing (`chat.spec.ts`). **Can't do today:** Moving to `stage === 'plan'` hides the earlier start-screen `chat` (`App.tsx`). On the Plan screen, only a single latest `editNote` bubble is shown (`App.tsx`), and earlier plan-edit turns are not appended to `chat` history (`App.tsx` `askEdit`).

---

## 5. A job that fails, or gets CHANGES in review

Things go wrong in real coding runs: an agent gets refused a command, produces no edits, crashes, or fails cross-review. The user needs clear explanations and clean recovery without touching Terminal.

### Path A: A job gets `CHANGES` in review

1. **See the automatic fix round happen live** — **`[Works today]`**
   - **User sees:** On the Board, the job card shows the reviewer's `CHANGES` verdict and then updates to show the author fixing review points (`"claude fixing review points"`). In Office view, that agent's desk switches to the amber "Fixing review points" state.
   - **User decides:** Nothing yet — wait for the one automatic fix round and second review to complete.
   - **Today:** In `packages/engine/src/orchestrate.ts` (`runOne`), when the first review returns `CHANGES` (and the author isn't capped), the engine automatically runs `fixBrief`, re-runs `doneCheck`, commits `"fixes from review"`, and runs a second review. `App.tsx`, `Lanes.tsx`, `Office.tsx`, and `desks.ts` all display the `fix` phase live.

2. **Inspect a job that still has `CHANGES` on the Review screen** — **`[Partially today]`**
   - **User sees:** On Review and Merge, the job is unchecked by default, clearly flagged with `CHANGES`, and shows: what failed in the done-check (full output, not just the exit code), the reviewer's latest points, and (expandable) what the first review asked for and what changed in the fix round.
   - **User decides:** Whether the remaining review points are minor (safe to merge), whether to ask for one more fix with a short hint, or whether to skip the job.
   - **Today:** `MergeScreen.tsx` leaves non-`PASS` jobs unchecked by default and shows the final `reviews/<id>.md` text and the one-line `s.note`. **Can't do today:** Round 1's review file is overwritten by Round 2 (`orchestrate.ts` line 181), so the user cannot compare what was fixed. The full `doneCheck` failure output is not shown on `MergeScreen.tsx` (only `check.split('\n')[0]`, such as `FAIL (exit 1)`, is saved in `s.note` in `orchestrate.ts`).

3. **Request another fix round or hand off to the other agent** — **`[Can't do today]`**
   - **User sees:** On that job card, options to "Ask for another fix" (with an optional one-line note from the user) or "Give to [other agent] to fix", alongside the checkbox if they choose to merge as-is.
   - **User decides:** Retry with guidance, hand off to the other agent, merge anyway, or leave it unmerged.
   - **Today:** `MergeScreen.tsx` only lets the user check the box to merge the `CHANGES` job as-is or leave it unchecked (`MergeScreen.tsx`, `orchestrate.ts`). `"Run unfinished jobs again"` only reruns `held` and `failed` jobs, not `reviewed` jobs with `CHANGES` (`orchestrate.ts` `resumeHeld`). Similarly, if a review itself did not finish (`review did not finish`), there is no "Re-run review" button (`MergeScreen.tsx`, `orchestrate.ts`).

### Path B: A job fails outright

4. **See why the job failed in plain language** — **`[Partially today]`**
   - **User sees:** On the Board during the run and on Review and Merge afterward, the failed job explains in plain words what happened (for example: "Antigravity tried to run `npm install`, which isn't allowed", "Claude made no file changes", or the exact error message), with a "Show error log" toggle for details. Any later job that depended on it is clearly marked as waiting on that failed job.
   - **User decides:** Whether the failure was a one-off glitch, a missing permission/done-check issue, or something the other agent would handle better.
   - **Today:** `orchestrate.ts` records short notes like `"it was refused a command it needed"`, `"no changes"`, or `"the agent failed; see orchestrator/runs"`, and marks dependent Wave 2 jobs `held` (`"waiting on an earlier subtask"`). `Lanes.tsx` and `MergeScreen.tsx` display those lines (verified in `packages/app/test/flow.spec.ts`). **Can't do today:** The app cannot show the raw error log or name the exact refused command inside the UI — it tells a non-Terminal user to `"see orchestrator/runs"` (`orchestrate.ts`, `MergeScreen.tsx`).

5. **Recover without losing finished work** — **`[Partially today]`**
   - **User sees:** Finished jobs from the same run stay ready to merge. On the failed job, the user can click "Retry this job", "Switch to [other agent] and retry", or edit its brief/done-check before retrying — OR click "Run unfinished jobs again" to retry everything unfinished (including dependent jobs).
   - **User decides:** Merge the working jobs first or retry the failed job (with the same agent or the other one).
   - **Today:** `MergeScreen.tsx` shows `"Run unfinished jobs again"` whenever any job is `held` or `failed`, calling `resumeHeld` (`orchestrate.ts`), which keeps finished/merged jobs intact, discards worktrees of all `held` and `failed` jobs, and reruns them from scratch (`flow.spec.ts`). **Can't do today:** Users cannot retry just one failed job (`resumeHeld` resets all held and failed jobs together), cannot switch a failed job to the other agent before retrying (`moveJob` only works for `planned` jobs in `orchestrate.ts`, and `MergeScreen.tsx` has no reassign UI), and cannot tweak the job's brief or done-check before retrying (`MergeScreen.tsx`, `bridge.ts`).

---

## 6. One side hitting its usage cap

Claude Pro/Max and Antigravity each have 5-hour and weekly usage limits. A core feature of Cadre is keeping the other side moving when one side hits its cap.

1. **Spot low quota before starting (prevention)** — **`[Partially today]`**
   - **User sees:** The bottom meter strip shows remaining 5-hour and weekly quota for both sides, turns amber under 20%, and shows refill times. On the Plan screen, if one side is at 0% (or very low) and has jobs assigned, Cadre shows a quiet heads-up suggesting shifting jobs to the other side.
   - **User decides:** Start anyway, shift jobs to the side with quota left, or wait for the refill.
   - **Today:** `Meters.tsx` shows remaining bars for `agy` (live via `agy usage --json`) and `Claude` (from `~/.orchestrator/claude-limits.json`, with stale-age indicator after 15 minutes and a `"Refresh"` / `"Check now"` button), turning amber below 20% with refill times (`packages/app/test/meters.spec.ts`). **Can't do today:** The Start and Plan screens do not warn when an assigned agent is already out of quota or suggest rebalancing (`Home.tsx`, `App.tsx`, `Lanes.tsx`).

2. **Handle a cap hit while planning** — **`[Partially today]`**
   - **User sees:** If the chosen planner hits its usage limit, Cadre explains which side hit its limit, shows when it refills (if known), and offers a one-click "Plan with [other agent] instead" button.
   - **User decides:** Switch planners immediately or wait.
   - **Today:** `orchestrate.ts` (`planOrReply`) throws `"<Name> has hit its usage limit, so it cannot plan right now."`, shown in the red alert bar (`App.tsx`). **Can't do today:** There is no one-click button to switch to the other planner and retry — the user has to open the "Plans with" menu, switch manually, and click Send again (`App.tsx`, `Home.tsx`).

3. **Keep the other side working when a cap hits mid-run** — **`[Partially today]`**
   - **User sees:** An amber banner explains which agent hit its limit, when its quota refills, and that its unstarted jobs are on hold while the other agent keeps working. On the Board, held cards dim with `"On hold"`. In Office view, the capped agent's desk shows the coffee mug and `zZ` (`"On hold: Out of quota"`) while the other agent keeps typing.
   - **User decides:** Let the active side finish its work.
   - **Today:** `orchestrate.ts` detects caps (via `CAP_PATTERN`, `CLAUDE_CAP`, or Claude's `rate_limit_event` `status: "rejected"` in `agy.ts` and `claude.ts`), emits `held`, puts that side's remaining jobs on hold, keeps the other side running, and falls back to self-review for the active side's finished jobs (`orchestrate.ts` line 174). `App.tsx`, `Lanes.tsx`, `Office.tsx`, and `desks.ts` all show the held state live (`packages/app/test/office.spec.ts`). **Can't do today:** The amber warning banner does not include the refill time (`App.tsx`, `orchestrate.ts`).

4. **Decide what to do with finished and held jobs on Review and Merge** — **`[Partially today]`**
   - **User sees:** Finished jobs from the active side are ready to merge — and any job that had to be self-reviewed because the other side was capped is clearly labeled `"Self-reviewed (Antigravity hit its limit)"` so the user knows to look extra closely. Held jobs appear below with the refill time and two clear options: "Reassign held jobs to [active agent] and run now" or "Wait for refill and resume later".
   - **User decides:** Merge the finished work now (or wait), and either hand the held jobs to the other agent now or come back after the refill.
   - **Today:** `MergeScreen.tsx` lets the user merge the finished jobs now and shows `"Run unfinished jobs again"` for the held jobs (`packages/app/test/flow.spec.ts`). **Can't do today:** Self-reviewed jobs are not explicitly flagged as lacking cross-review (the user only sees `by Claude` and `claude review: PASS`, `MergeScreen.tsx`). The refill time isn't shown next to the resume button (`MergeScreen.tsx`). Held jobs cannot be reassigned to the uncapped agent to finish immediately (`MergeScreen.tsx`, `orchestrate.ts`).

5. **Resume held jobs once quota refills** — **`[Partially today]`**
   - **User sees:** When the refill time passes (or when the user returns to the run from the sidebar), the meter shows available quota again and (optionally) Cadre notifies them that the held jobs are ready to resume. Clicking "Run unfinished jobs again" picks up only the held jobs and leaves already-merged jobs alone.
   - **User decides:** Click "Run unfinished jobs again" to finish the remaining jobs.
   - **Today:** Reopening the run from the sidebar (`openRun` in `orchestrate.ts`, `openPast` in `App.tsx`) and clicking `"Run unfinished jobs again"` works (`flow.spec.ts`, `reopen.spec.ts`). `Meters.tsx` polls `agy` every 60 seconds. **Can't do today:** Cadre never notifies the user when a capped side refills (`Meters.tsx`, `main/index.ts`), and Claude's quota meter never auto-refreshes after its reset time without the user clicking `"Refresh"` (`Meters.tsx`).

---

## 7. Leaving and coming back to a run

Real runs take minutes, and users leave runs unmerged while they test, eat lunch, switch projects, or restart their Mac.

1. **Switch to another app while a run is going** — **`[Partially today]`**
   - **User sees:** While the user is in a browser or Terminal, Cadre keeps running in the background. When the run hits a between-waves merge question, finishes, or hits a usage cap, macOS shows a notification (or Dock badge) so the user knows to come back.
   - **User decides:** Keep working in other apps until notified, then return to Cadre.
   - **Today:** The Electron window keeps running in the background while unfocused. **Can't do today:** Cadre sends no macOS notifications and sets no Dock badge when a wave gate opens or a run finishes (`packages/app/src/main/index.ts`, `bridge.ts`).

2. **Look at another project inside Cadre while a run is going** — **`[Can't do today]`**
   - **User sees:** Clicking another project or past run in the sidebar opens it cleanly, while a live dot/spinner on the active run in the sidebar lets the user jump right back to the running Board or Office.
   - **User decides:** Check an older run or draft a note in another project, then click the active run to return to it.
   - **Today:** While `stage === 'planning' || stage === 'running'`, `App.tsx` passes `free={!busy}` to `Sidebar.tsx`, disabling every sidebar item, the "+ New" button, and the header repo button (`App.tsx`, `Sidebar.tsx`).

3. **Close the window or quit Cadre mid-run** — **`[Partially today]`**
   - **User sees:** If the user tries to quit while a run is active, Cadre asks for confirmation ("A run is still going — quit anyway?"). On macOS, if they only close the window (red close button) and click the Dock icon later, the window reattaches to the live run in progress. If the app was actually quit, reopening that run later clearly shows which jobs were cut off and lets them resume.
   - **User decides:** Keep the run going, cancel and quit, or resume cut-off jobs after restarting.
   - **Today:** On quit and restart, `packages/engine/src/orchestrate.ts` (`openRun`) cleanly marks any `working` or `planned` subtasks from a cut-off run as `held` (`"cut off before it finished"`), so the user can resume them via `"Run unfinished jobs again"`. **Can't do today:** There is no quit-confirmation prompt during an active run (`main/index.ts`). On macOS, closing the window leaves `main` running (`main/index.ts` line 49), so the engine keeps running in the background, **but** reopening the window from the Dock starts a blank Start screen that cannot reattach to the live run — and clicking that run in the sidebar returns an error: `"This project has a run going. Wait for it to finish first."` (`bridge.ts` line 75, `main/index.ts`).

4. **Leave a finished run unmerged and come back later** — **`[Works today]`**
   - **User sees:** After clicking "Not now" (or quitting on the Review screen), the work stays safe on its `orch/<run>/<id>` branches. Later — even after restarting Cadre or running other goals in the same project — clicking that goal in the sidebar reopens the exact run with its Board, reviews, and checkboxes for every still-unmerged job.
   - **User decides:** Inspect the run again, merge some or all remaining jobs, click "Plan again", or close it.
   - **Today:** Implemented in `orchestrate.ts` (`openRun`, per-run folders in `orchestrator/history/<run>/`, per-run branches `orch/<run>/<id>`), `bridge.ts` (`run:open`), `App.tsx` (`openPast`), `MergeScreen.tsx` (`past` mode), and verified in `packages/app/test/reopen.spec.ts`. Even if the repo currently has uncommitted changes, you can still view the past run; only clicking Merge checks for a clean repo and matching base branch (`reopen.spec.ts`, `orchestrate.ts`). (Saved runs are refused if `orchestrator/` is tracked by git, `orchestrate.ts`.)

5. **Leave an unapproved plan and come back to approve it** — **`[Works today]`**
   - **User sees:** Clicking a planned-but-never-started goal in the sidebar reopens it directly on the Plan screen, with all its cards ready to edit, drag, or approve.
   - **User decides:** Edit, cancel, or click "Approve and start".
   - **Today:** Implemented in `App.tsx` (`openPast` checks whether any subtask left `'planned'` and routes to `'plan'` if not) and verified in `packages/app/test/reopen.spec.ts`.

6. **Spot unmerged or interrupted runs when returning to Cadre** — **`[Can't do today]`**
   - **User sees:** On reopen, the sidebar shows a small status cue beside each goal (for example: Ready to merge, On hold, Plan waiting, Merged), so the user immediately sees what needs attention without clicking through old entries.
   - **User decides:** Which unfinished or unmerged run to open first.
   - **Today:** `Sidebar.tsx` displays only the raw goal text for each entry (`packages/engine/src/projects.ts` `GoalNote` stores only `at`, `goal`, and `run`, with no status). Also, Cadre always launches to a blank Start screen rather than remembering your last open project (`App.tsx`).

---

## 8. Reading the diff before merging

The user never wants to merge code blindly, even when the other agent said `PASS`. Today, this is the biggest gap in the app: the engine computes diffs for cross-review (`diffAgainst` in `packages/engine/src/git.ts`) and saves each job's `HANDOFF.md` (`orchestrate.ts`), but the app never exposes either one to the user (`bridge.ts`, `MergeScreen.tsx`).

1. **See a plain summary of what each job changed** — **`[Partially today]`**
   - **User sees:** On Review and Merge (and on the between-waves merge prompt), each job card shows at a glance: title, agent, verdict (`PASS`/`CHANGES`), done-check result, number of files changed, and lines added/removed (`+42 −8`).
   - **User decides:** Which jobs look straightforward and which need a closer look.
   - **Today:** `MergeScreen.tsx` shows job id, title, owner, one-line status note (verdict + first line of done-check), and the reviewer's text. **Can't do today:** No list of changed files, no added/removed line counts, and no summary at all on the between-waves merge dialog (`MergeScreen.tsx`, `App.tsx`, `bridge.ts`).

2. **Read the author's handoff alongside the reviewer's notes** — **`[Partially today]`**
   - **User sees:** Two readable tabs or sections per job: the reviewer's verdict and numbered points (`reviews/<id>.md`), and the author's `HANDOFF.md` (what it did, what it left undone, and what the reviewer needed to know).
   - **User decides:** Whether the author's explanation matches the reviewer's assessment.
   - **Today:** `MergeScreen.tsx` reads and displays `reviews/<id>.md` via `review:read` (`bridge.ts`) in a scrollable monospace box (`styles.css`). **Can't do today:** `handoffs/<id>.md` is saved by `orchestrate.ts`, but `bridge.ts` and `MergeScreen.tsx` never read or display it.

3. **Open the file-by-file diff inside Cadre** — **`[Can't do today]`**
   - **User sees:** Clicking "View changes" (or expanding a file name) opens a clean, syntax-readable diff showing added lines in green, removed lines in red, and file badges (`Added`, `Changed`, `Deleted`). Long diffs collapse by file so the user isn't buried in a wall of text.
   - **User decides:** Read the actual edits line by line to confirm they make sense.
   - **Today:** `packages/engine/src/git.ts` has `diffAgainst(repo, base, id)`, used only internally to build the review prompt in `orchestrate.ts`. Neither `packages/app/src/main/bridge.ts` nor `packages/app/src/preload/index.ts` exposes a diff channel, and `MergeScreen.tsx` has no diff view.

4. **Spot out-of-scope edits or surprises** — **`[Can't do today]`**
   - **User sees:** If an agent modified a file that wasn't in its approved `files` list, deleted a large block of code, or left a failing done-check, Cadre highlights that warning right next to the file list.
   - **User decides:** Reject/uncheck the job or ask for a fix instead of merging an unexpected change.
   - **Today:** Neither `orchestrate.ts` nor `MergeScreen.tsx` compares the git diff's file list against `subtask.files` or flags out-of-scope edits in the UI.

5. **Open a file or worktree externally when more context is needed** — **`[Can't do today]`**
   - **User sees:** A quiet "Show worktree in Finder" (or "Open in editor") action on the job card for times when the user wants to inspect the full file around a diff.
   - **User decides:** Inspect full surrounding files outside Cadre, then return to merge.
   - **Today:** `bridge.ts` only exposes `folder:show` for the main repo root, and `App.tsx` only displays `"Show in Finder"` on the Done screen for quick tasks. There is no way to open a job's worktree from `MergeScreen.tsx`.

6. **Approve or withhold each job individually** — **`[Partially today]`**
   - **User sees:** Per-job checkboxes (plus an optional "Ask for a fix" button if the user spots something in the diff) and the main `"Merge N into <branch>"` button.
   - **User decides:** Check only the jobs they trust and click Merge, or click "Not now".
   - **Today:** Per-job checkboxes, `"Merge N into <base>"`, and `"Not now"` work in `MergeScreen.tsx` (tested in `flow.spec.ts` and `reopen.spec.ts`). **Can't do today:** Cannot request a fix based on something spotted in the diff (`MergeScreen.tsx`, `bridge.ts`).

---

## 9. Running several goals over time

A regular user comes back to Cadre day after day across several projects and one-off tasks.

1. **Find the right project or past run quickly** — **`[Partially today]`**
   - **User sees:** The left sidebar organized into Pinned projects, recent Projects, and Tasks, with search across projects and goals, status cues on each goal (Merged, Ready to merge, On hold, Plan), and clear relative dates ("Today", "Yesterday", "Dec 18") so older runs don't blur together.
   - **User decides:** Pin favourite projects, search for a past goal, or pick where to work next.
   - **Today:** `Sidebar.tsx` has Pinned, Projects, and Tasks sections, live search across names and goal text, expand/collapse per project (showing 5 goals, expandable to up to 20 per project; up to 30 tasks in `bridge.ts`), and pin/unpin (`packages/app/test/sidebar.spec.ts`). **Can't do today:** No status badge per run (`Sidebar.tsx`, `projects.ts`), dates only appear in a hover tooltip (`Sidebar.tsx`), there is no time grouping, and the sidebar cannot be collapsed or resized (`styles.css`, fixed 248px).

2. **Start a follow-up goal in the same project** — **`[Partially today]`**
   - **User sees:** Clicking a project opens the Start screen ready for a new goal on that project's current branch — even if an earlier run is still unmerged. From any past run, the user can choose "Plan again" (to redo the same goal) or "Follow up" (to build on what that run just did).
   - **User decides:** Start a fresh goal, redo an old goal, or follow up on a finished run.
   - **Today:** Per-run history folders and per-run branches (`orch/<run>/<id>` in `orchestrate.ts`) mean a second goal works even when the first run hasn't been merged yet (`reopen.spec.ts`). Clicking a project opens the Start screen for it, and past runs on `MergeScreen.tsx` have a `"Plan again"` button that copies the old goal into the Start box (`App.tsx`, `reopen.spec.ts`). **Can't do today:** There is no "Follow up on this run" flow that passes a summary of the completed run into the next goal's planning context (`App.tsx`, `MergeScreen.tsx`).

3. **Keep track of unpushed commits and branches** — **`[Can't do today]`**
   - **User sees:** Next to the project's branch name, a quiet hint if the branch has local commits not pushed yet (for example, `"main · 3 unpushed"`), reminding the user to push from Terminal when ready — while keeping the hard rule that Cadre itself never pushes.
   - **User decides:** Push from Terminal, switch branches in Terminal before starting the next goal, or keep stacking local goals.
   - **Today:** `App.tsx` and `Home.tsx` only show the branch name (`repo.base`), never whether it is ahead of a remote (`git.ts` `preflight` doesn't check ahead/behind).

4. **Clean up old runs, branches, and projects** — **`[Can't do today]`**
   - **User sees:** Simple housekeeping controls: "Discard unmerged work" on an abandoned past run (with confirmation, removing its `orch/<run>/*` worktrees and branches), "Delete task" for old quick tasks, and "Remove from sidebar" for projects they no longer use (without touching the folder on disk).
   - **User decides:** Keep disk space and git branches tidy over weeks of use.
   - **Today:** None of these exist (`Sidebar.tsx`, `MergeScreen.tsx`, `bridge.ts`, `projects.ts`). Unmerged `orch/<run>/*` worktrees and branches stay on disk forever unless deleted manually in Terminal, projects can never be removed from `~/.orchestrator/projects.json` unless the folder itself is deleted (`bridge.ts` line 84), and the sidebar cuts off after 20 goals per project and 30 tasks with no archive view (`bridge.ts` lines 85–86).

5. **See usage across projects over time** — **`[Partially today]`**
   - **User sees:** Account-wide 5-hour and weekly quota bars for both agents so they know how much room is left today, plus a lightweight per-project summary when they care to check how many runs a project took.
   - **User decides:** Pace heavy goals across the 5-hour and weekly windows, or switch models/effort (for example, Sonnet or lower effort) when quota gets tight.
   - **Today:** `Meters.tsx` shows account-wide remaining quota for `agy` and `Claude` (when available), plus Claude's run count and API list-price equivalent for the currently selected repo (`usage.ts` `claudeRunUsage`). **Can't do today:** There is no per-project run count for Antigravity (`usage.ts`), and no history or breakdown across projects (not confirmed whether the user wants deeper stats beyond the bottom strip).

---

## Open questions

Only the owner can decide these. Each comes with a suggested answer.

1. **Can Cadre work with one agent when the other isn't ready or is out of quota?**
   - *Context:* Today, `App.tsx` blocks both chat and planning unless both `claude` and `agy` pass setup, and `MergeScreen.tsx` cannot hand held jobs to the uncapped agent.
   - *Suggested answer:* Keep both CLIs required during first-time setup so Cadre delivers its core side-by-side review promise. Once set up, allow chatting with whichever agent is available, and allow reassigning held or failed jobs to the uncapped agent (with a clear "Self-reviewed" warning badge on the Merge screen).

2. **Should quick tasks ("Just a task") allow a 1-subtask plan?**
   - *Context:* Today, `packages/engine/src/plan.ts` rejects any plan with fewer than 2 subtasks.
   - *Suggested answer:* Yes — allow 1-subtask plans when the goal is small, still cross-reviewed by the other agent before finishing. Keep 2–6 subtasks as the default whenever work can run in parallel.

3. **Should quick tasks hide git words like `main`, `merge`, and `never pushes`?**
   - *Context:* Today, `MergeScreen.tsx` and `App.tsx` show `"Merge 2 into main"` and `"merges into main · never pushes"` even when the user chose "Just a task".
   - *Suggested answer:* Yes. Keep git worktrees under the hood so the engine stays simple and safe, but show plain language in the UI for quick tasks (for example, `"Save 2 finished jobs to your task folder"`).

4. **How rich should the in-app diff viewer be in v1 of the redesign?**
   - *Context:* Today, there is no diff viewer at all (`MergeScreen.tsx` only shows review text).
   - *Suggested answer:* Start with a collapsible file-by-file unified diff per job (files changed, `+N / -N` counts, green/red lines, and a warning badge if a file wasn't in the approved plan), plus a `"Show worktree in Finder"` link for deep inspection. Leave inline line-by-line commenting for later.

5. **Should users be able to browse other projects while a run is going — and run two projects at once?**
   - *Context:* Today, `Sidebar.tsx` locks all navigation while planning or running.
   - *Suggested answer:* Unlock browsing other projects and reading past runs right away (with a live running pill in the sidebar to jump back). Do **not** run two projects simultaneously yet, because both runs pull from the same 5-hour Claude and Antigravity quotas and would race each other into caps.

6. **On a `CHANGES` or failed job, how much retry control belongs on Review and Merge?**
   - *Context:* Today, `MergeScreen.tsx` has only one global `"Run unfinished jobs again"` button for held/failed jobs, and no retry button for `CHANGES` jobs.
   - *Suggested answer:* Add three simple per-job actions: `"Retry"`, `"Give to [other agent] and retry"`, and (for `CHANGES`) `"Ask for one more fix"` with an optional one-line note. Avoid turning the merge screen into a full code editor.

7. **Should chat conversations before a plan be saved to disk?**
   - *Context:* Today, chat lives only in React state (`App.tsx`) and disappears when you switch projects or close Cadre.
   - *Suggested answer:* Yes. Keep an active draft chat per project until the user clicks "+ New", and save the chat inside the run's history folder once it turns into a plan so you can look back at why a plan was shaped that way.

8. **Should Cadre offer a one-click "Open Terminal" button on Setup and Done screens?**
   - *Context:* Today, `Setup.tsx` only copies the install/sign-in command, and the Done screen reminds the user to push from Terminal without helping them open it.
   - *Suggested answer:* Yes — add `"Open Terminal"` (opening Terminal.app on Mac, without auto-running anything) next to Copy on the Setup card, and `"Open project in Terminal"` / `"Show in Finder"` on the Done screen.

9. **How should old unmerged runs and leftover `orch/` branches be cleaned up?**
   - *Context:* Today, there is no UI to delete old worktrees/branches, remove a project from the sidebar, or delete a quick task folder.
   - *Suggested answer:* Add `"Discard unmerged work"` inside an unmerged past run (asking for confirmation first, since it deletes branches), `"Remove from list"` on sidebar projects (never deleting the user's folder), and `"Move task folder to Trash"` on quick tasks (with confirmation).
