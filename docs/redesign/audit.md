# Cadre today: an audit

This looks at the Cadre app as the code has it today (`packages/app/src`). It's the starting point for the redesign. I didn't see the app running, so everything here comes from reading the code and tests. Anything I couldn't check says "not confirmed".

## What the app is for, and who it's for

**For:** you type one coding goal. Cadre has an agent write a plan with 2 to 6 jobs, and each job goes to Claude Code (`claude`) or Antigravity (`agy`). Both agents work at the same time, each in its own git worktree. Each side then reviews the other's work, and you choose what gets merged. The app never pushes. (`README.md`, `packages/engine/README.md`)

**Who:** someone who already pays for Claude and Google's Antigravity and wants both working on one goal without juggling two Terminals. They may be new to git and Terminal. The setup card gives copy-and-paste Terminal lines, and the done screen says "Push from your own Terminal". (`Setup.tsx`, `App.tsx`)

**Rules any design must keep:** plan approval comes first, merge approval comes last, the app never pushes, and it only starts the official `claude` and `agy` commands. (`CLAUDE.md`)

## How the app is put together

- One window. A sidebar on the left (`Sidebar.tsx`). On the right: a header bar, then one screen at a time, then the usage meters along the bottom (`App.tsx`, `Meters.tsx`).
- The screen depends on a "stage": `start`, `planning`, `plan`, `running`, `merge`, `done` (`App.tsx`). There's no routing and no back button. The stage only moves forward, or back to the start.
- The header shows the Cadre mark, the name, the folder button (folder name and branch), and a row of steps: Goal, Plan, Run, Merge (`App.tsx`).
- The look: dark only, a "dispatch desk at night". Claude is orange (`#d97757`), Antigravity is blue (`#6e9bea`), and green, amber and red mean pass, changes and problem. It uses the system font and has rounded corners of 9, 14 and 20 px (`styles.css`). Motion is turned off when the Mac asks for reduced motion (`styles.css`). There's no light theme.

## The journey, screen by screen

### 1. First launch and the setup card

The app checks both agents as soon as it opens (`App.tsx`, `api.checkAgents`). If one is missing or signed out, a "Before you start" card sits above the greeting. Each problem gets a Terminal line with a Copy button and a "Check again" button (`Setup.tsx`). You can't plan until both agents are ready (`App.tsx` `agentsReady`; test `setup.spec.ts`).

- **Works:** clear fixes you can copy, and planning stays blocked until both agents are ready. The card hides once both are fine.
- **Confusing:** while the first check runs, nothing says so. The send button is just greyed out, with no reason given (`canPlan` in `Home.tsx`). The card says "Open Terminal and run:", but if both lines are missing it doesn't say which order to run them in.
- **Missing:** no welcome or one-line "what is this" for a first-time user. Nothing explains worktrees, waves or reviews before the first run. You can't use Cadre with only one agent: both must be ready (`checks.every`).

### 2. Start screen

A greeting with the mark ("Good morning" and so on), one goal box, and a row underneath (`Home.tsx`):
- **Folder menu** ("Project or folder"): "Choose project folder", "Just a task" (a new folder in `~/Orchestrator/tasks`), and lists "From Claude Code" and "From Antigravity" with projects those agents already know (test `imports.spec.ts`).
- **Plans with:** who writes the plan, Claude or Antigravity (test `chat.spec.ts`).
- **Claude** and **Antigravity** menus: model and effort for each. These are remembered (test `home.spec.ts`). Antigravity's models load only when you open its menu.
- **Mic:** voice typing through macOS Dictation, with a live waveform and a menu that links to Dictation settings (`Voice.tsx`, test `home.spec.ts`).
- **Send** (arrow button, or ⌘↵).
- If the folder has uncommitted changes, an error shows under the row (test `shell.spec.ts`).

- **Works:** it looks like Claude's own app (greeting, one box, quiet menus), so it's easy to start. Choices are remembered. Voice typing is a nice touch.
- **Confusing:**
  - With no folder picked, sending quietly makes a new task folder (`makePlan` in `App.tsx`). The folder menu just says "Project or folder", so it isn't clear that "nothing picked" means "Just a task".
  - Enter alone makes a new line, and only ⌘↵ sends (`Home.tsx`). Claude's app sends on Enter, so people may expect that. The plan-change box on the plan screen does send on Enter (`App.tsx`), so the two boxes don't match.
  - "Your default" for model and effort means whatever the CLI uses in Terminal, which a new user won't know.
  - There are four menus in a row under the box. That's a lot for a first screen.
- **Missing:** no example goals or hints about what makes a good goal. No way to see or pick the base branch: the header just shows it (`repo.base`).

### 3. Chat reply

If the planner decides your message isn't a coding goal, it replies instead of planning. The reply shows as chat bubbles in place of the greeting, and the next message carries the conversation along (`App.tsx` `makePlan`, `Chat` in `Home.tsx`; test `chat.spec.ts`).

- **Works:** a "hi" or a question doesn't start a run.
- **Confusing:** the button still says "Make a plan" and nothing hints that you're in a chat. You can't say "plan this now". It's up to the planner whether a message counts as a goal. With no folder picked, even a chat message makes a new task folder first (`makePlan` calls `api.newTask` before asking the planner), so a "hi" may leave an empty task in the sidebar. Not confirmed in a running app.
- **Missing:** there's no way to clear the chat except "New" in the sidebar, and the chat isn't saved. Once you leave, it's gone.

### 4. Planning

The goal box locks and a "Working" line shows a changing playful word ("Plotting", "Brewing") and the seconds passed (`Working.tsx`; test `polish.spec.ts`).

- **Works:** you can see it's alive and how long it has taken.
- **Missing:** no Cancel. You can't stop the planner while it thinks. No hint of how long planning usually takes.

### 5. Plan approval

The eyebrow "The plan", the goal (long goals fold, with "Show the whole goal"), and a summary line ("5 jobs: Claude takes 3, Antigravity takes 2…"). Then **Cancel** and **Approve and start** (`App.tsx`). Below that are two lanes, one per agent, with job cards (`Lanes.tsx`). Each card shows its title and "Starts after …", plus folded "Details": files, the "Done when" check, and "Give to …". You can drag cards to the other lane. Under the lanes is a box to "Ask for a change" (test `chat.spec.ts`). A broken plan shows why and starts nothing (test `flow.spec.ts`).

- **Works:** plan approval really does come first. You can move jobs by dragging or with a button, so it works without a mouse too. You can change the plan in plain words.
- **Confusing:**
  - The order of jobs and the waves show only as "Starts after …" text. You can't see which jobs run together and which wait.
  - The "Done when" check is a shell command that will really run (`findings.md`, security note), but it sits folded inside Details and is easy to miss.
  - Cancel throws the plan away with no "are you sure".
  - The approve button is at the top and the change box at the bottom, so the eye has to jump around.
- **Missing:** you can't edit a job's title, files or check by hand, delete a job or add one. You can only ask the planner. There's room for exactly two lanes (`LANES` in `Lanes.tsx`), so a third agent has no place.

### 6. The run: Board, Office and meters

The eyebrow "Running side by side", the goal, a "Working" timer, and a **Board / Office** switch that's remembered (`App.tsx`).
- **Board:** the same two lanes. Each card gets a status (Waiting, Working, Reviewed, On hold, Failed, Merged), a live line like "claude reviewing", the review verdict in the reviewer's colour, and the reason if it failed or is on hold (`Lanes.tsx`).
- **Office:** two pixel-art desks, one per agent. Each shows a mood (working, reviewing, fixing, on hold with a mug and "zZ", done), the jobs it's on or how many it has finished (`Office.tsx`, `desks.ts`; test `office.spec.ts`).
- A notice appears when one side hits its usage cap, and the other side keeps going (`App.tsx` `held`; test `office.spec.ts`).
- **Meters** stay along the bottom on every screen (`Meters.tsx`). For agy: each window (5 hours, weekly) as % left and when it refills. For Claude: the same, but taken from its last report, with "as of 2h ago" once the reading is old and a "Check now" or "Refresh" button that spends a tiny bit of your allowance. You also see how many Claude runs happened in this project and what they'd cost at API list price (tests `meters.spec.ts`). A meter turns "low" under 20%.

- **Works:** both sides are visibly busy at once. The cap path is real: the capped side is held and the other keeps going. The Office view has personality. The meters are honest about how old Claude's numbers are.
- **Confusing:**
  - The live line uses raw words ("claude task ok · PASS") built straight from engine events (`App.tsx` `agent-end`).
  - The verdict says "agy review", but everywhere else the app says "Antigravity" (`Lanes.tsx`, `MergeScreen.tsx`).
  - There's no overall progress, like "3 of 5 done" or which wave you're in.
  - "$x at list price" may worry people on a Pro plan, even though the tooltip says they aren't billed.
  - The meters are tiny text in a footer, so a cap you're about to hit is easy to miss.
- **Missing:**
  - No Stop or Pause for a run.
  - You can't see what an agent is actually doing (its output or log). Only one status line.
  - No time per job and no notification when a run ends. The window must stay open to see it.
  - Navigation is locked: the sidebar and folder button are disabled while running (`free={!busy}`), so you can't look at anything else.
  - If the app closes mid-run, nothing in the app picks the run back up. Reopening a past run from the sidebar is being built separately (coming soon).

### 7. The merge question between waves

When later jobs build on earlier ones, a box appears on the run screen: "The next jobs build on t1, t2. Merge them into main now so they can start?" with **Stop here** and **Merge and continue** (`App.tsx` `gate`).

- **Works:** nothing merges without a yes, even halfway through.
- **Confusing:** it names jobs by id (t1, t2), not by title. You're asked to merge before you've seen the review text or the changes. That only happens later, on the merge screen. It isn't clear what "Stop here" leaves behind.
- **Missing:** no link to the reviews or the changes from inside this question.

### 8. Review and merge

The heading "Review and merge", then "N ready · merges into main · never pushes" (`MergeScreen.tsx`). Every reviewed job gets a card with a checkbox, its id, title and author, the review note, and the full review text. Jobs that passed are ticked to start with. Failed or held jobs are listed below as plain lines. Buttons: **Resume held jobs** (only when some are on hold), **Not now**, and **Merge N into main** (tests `flow.spec.ts`).

- **Works:** merge approval really is last, and you pick job by job. Passed work is ticked to start with. "Never pushes" is said right there. Held jobs can be resumed.
- **Confusing:**
  - The review text is raw text in a `pre` box: long, and not formatted.
  - A job that got CHANGES sits right next to one that passed. Only the missing tick tells them apart.
  - Failed jobs are a one-line "t3 title: failed (reason)", with nothing you can do about them.
  - "Resume held jobs" says (only in its tooltip) to wait until the meter refills.
  - If the run itself errors, the app still moves on to this screen (`start` in `App.tsx` sets `merge` either way), with the error at the top.
- **Missing:**
  - **You can't see the diff.** There's nothing that shows which lines changed. You merge on the reviewer's word.
  - No "retry this failed job" and no "send it back for another fix".
  - Nothing tells you where the `orch/<id>` branches are or how to look at them yourself.

### 9. Done

"Merged t1, t2 into main." or "Nothing was merged." For a task folder, it shows where the files are with "Show in Finder". Otherwise it says "Nothing was pushed. Push from your own Terminal…" or "The work stays on the orch/<id> branches." Then **New goal** (`App.tsx`).

- **Works:** clear and short, and it doesn't push.
- **Confusing:** it names jobs by id. "Push from your own Terminal" doesn't give the command, even though CLAUDE.md asks for exact Terminal lines.
- **Missing:** no summary of what was done (files changed, time taken, usage spent). No "Show in Finder" for a project folder, only for tasks.

### 10. Sidebar

**+ New**, a search box, then three sections: Pinned, Projects, and Tasks. Each project folds open to its recent goals (5 shown, then "View all N"), and projects can be pinned. A task is labelled by its last goal. Clicking a goal opens its project with that goal typed into the box (`Sidebar.tsx`; test `sidebar.spec.ts`). Everything is disabled while planning or running.

- **Works:** search, pinning, and a sensible split between projects and quick tasks.
- **Confusing:** clicking a past goal only types it into the goal box again. It doesn't show what happened in that run. (Opening a past run is coming soon.) Nothing says whether a past goal was merged, failed or is still waiting.
- **Missing:** a status on each goal. A way to remove or hide old tasks and projects.

## Four lists

### What it can do today
- Check that both CLIs are installed and signed in, and give the Terminal line to fix each one (`Setup.tsx`).
- Take a goal by typing or by voice (`Home.tsx`, `Voice.tsx`).
- Work in a chosen project, in a project known to Claude Code or Antigravity, or in a new task folder (`Home.tsx`).
- Pick who plans, plus model and effort for each agent, all remembered (`Home.tsx`).
- Answer chat instead of planning when the message isn't a goal (`App.tsx`).
- Show a plan in two lanes, change it in plain words, and drag jobs between agents (`App.tsx`, `Lanes.tsx`).
- Run both agents in parallel with live status, as a Board or an Office (`Lanes.tsx`, `Office.tsx`).
- Hold a capped side while the other keeps working, then resume the held jobs later (`App.tsx`, `MergeScreen.tsx`).
- Ask before merging between waves (`App.tsx`).
- Show the reviews and merge only the jobs you tick, never pushing (`MergeScreen.tsx`).
- Show the quota left for both agents, and Claude use in this project (`Meters.tsx`).
- List past projects, tasks and goals, with search and pins (`Sidebar.tsx`).

### What it can't do today
- Show the diff of a job before you merge it.
- Stop, pause or cancel a plan or a run once it's started.
- Show an agent's live output or log.
- Retry one failed job, or send a job back for another fix round.
- Reopen a past run (coming soon), keep a chat after you leave, or show whether a past goal was merged.
- Let you browse other screens while a run is going.
- Edit, add or delete a job by hand on the plan screen.
- Run with only one agent, or with more than two.
- Notify you when a run ends or needs an answer.
- Use a light theme.

### What it should do
- Show each job's diff on the merge screen, and link to it from the merge question between waves.
- Add Stop to planning and to the run, saying plainly what's kept.
- Show waves and overall progress ("Wave 1 of 2 · 3 of 5 done").
- Name jobs by title, not just id, and always say "Antigravity", never "agy".
- Make the cap state loud: a clear banner with the refill time, and Resume right there.
- Put the "Done when" check where it can be seen before you approve.
- Turn failed jobs into cards with a reason and a next step.
- Make it obvious when you're in "Just a task" mode and when you're chatting.
- Use the same send key in both boxes.
- Give the exact push command on the done screen.
- Leave room in the layout for more than two agents.
- Show a status (merged, waiting, failed) on each goal in the sidebar.

### Nice to have
- A Mac notification when a run finishes or asks a question.
- Live output per agent, folded away by default.
- Time and usage per job, and a summary on the done screen.
- Example goals on the start screen.
- A light theme to match the Mac setting.
- "Show in Finder" and "Open in Terminal" for project folders too.
- Hiding or removing old tasks from the sidebar.
- More moods and small moments in the Office (for example, a hand-off animation when a review starts).

## Open questions

These are choices only the owner can make. My suggested answer comes after each one.

1. **Should Enter send the goal, like in Claude's app?** Suggested: yes. Enter sends and Shift+Enter makes a new line, in both boxes.
2. **Should the app work with only one agent signed in?** Suggested: not in v1. Keep the two-agent promise, but design the layout so it could.
3. **Board or Office as the default run view?** Suggested: Board, because it shows more facts. Office stays one click away.
4. **How much of the diff should Cadre show?** A file list with changed lines inside the app, or just "open in your own editor or Terminal"? Suggested: a simple read-only diff in the app, per job.
5. **May the user browse other projects while a run is going?** Suggested: yes, read-only, with the running goal pinned at the top of the sidebar.
6. **Keep the "$ at list price" line in the Claude meter?** Suggested: hide it by default. It worries people on a Pro plan.
7. **Light theme?** Suggested: dark only for v1. Add light later.
8. **Should a chat message with no folder still make a task folder?** Suggested: no. Only make the folder once there's a real plan.
