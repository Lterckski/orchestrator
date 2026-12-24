# Cadre redesign: the proposal

This is the third redesign document. It builds on `docs/redesign/audit.md` (what the app does today) and `docs/redesign/journeys.md` (the nine journeys it should support). You can read it on its own: each claim about today's app names the file behind it. I haven't seen the app running.

## The rules this design keeps

- Plan approval comes first. No agent edits a file before you approve the plan.
- Merge approval comes last. Work stays on `orch/` branches until you pick what to merge.
- Cadre never pushes. The done screen hands you the push command for your own Terminal.
- Cadre only starts the official, unmodified `claude` and `agy` commands, signed in by you.

## The big idea in one paragraph

Today the app is a one-way track: `start → planning → plan → running → merge → done`, with no back button, and the sidebar is locked during a run (`App.tsx`, `free={!busy}`). The redesign turns each goal into a **run** you can open, leave and come back to, like a chat in Claude's app. The sidebar becomes the list of runs, each with a status dot. The main area shows one run, and that run's page changes as it moves through its stages. You can always click away and come back. Nothing about the gates changes. They just get easier to see.

## 1. Structure: screens and how you move between them

```
┌──────────────┬──────────────────────────────────────────────┐
│  SIDEBAR     │  MAIN AREA (one of these)                    │
│              │                                              │
│  + New       │  A. Setup        (only when an agent is off) │
│  Search      │  B. Start        (new goal, or chat)         │
│  ● Running   │  C. Run page     (one goal, all its stages): │
│  Pinned      │       C1 Planning                            │
│  Projects    │       C2 Plan approval     ← gate 1          │
│   └ runs     │       C3 Running (Board / Office)            │
│  Tasks       │       C4 Wave question     ← mid-run gate    │
│              │       C5 Review and merge  ← gate 2          │
│  ── meters ──│       C6 Done                                │
└──────────────┴──────────────────────────────────────────────┘
```

How you move:

- **+ New** (or ⌘N) opens Start for the folder you're in.
- **Clicking a run** in the sidebar opens its run page at its current stage. That works for a running goal, a plan waiting for approval, a run waiting to merge, or one that's done. Reopening past runs is already being built (journeys.md notes `openRun` in `orchestrate.ts` and `openPast` in `App.tsx`). This design builds on it.
- **The live run** stays pinned at the top of the sidebar with a pulsing dot. While it runs, you can browse anything else read-only. You can't start a second run in the same project (see Open questions).
- **The run page header** shows a step row: Plan · Run · Review · Done. Past steps can be clicked to look back read-only (for example the approved plan). You can't move a run backwards. A run left unmerged with "Not now" stays at Review (◆ ready to merge), so reopening it lands on the live Review screen and you can still merge.
- **Setup** takes over the main area only when an agent is missing or signed out. Otherwise it lives in a small Agents panel you open from the meters.
- The usage meters move from the bottom bar (`Meters.tsx`) to the bottom of the sidebar, one row per agent, so they're always in view and have room for more agents.

## 2. Each screen

The sketches are rough layouts, not pixel specs. The four states (empty, loading, error, cap hit) are listed where they apply. "n/a" means the state can't happen on that screen.

### A. Setup (first launch, or an agent signs out)

```
            [C mark]
     Let's get your agents ready

   ┌────────────────────────────────────────┐
   │ ● Claude Code        Ready             │
   │ ○ Antigravity        Not signed in     │
   │   1  agy                    [Copy]     │
   │      Opens a browser to sign in.       │
   │   [Open Terminal]                      │
   └────────────────────────────────────────┘
          Checks again when you come back
```

- Every agent gets a row, including the ones that are ready. Today only failing agents show (`Setup.tsx`). Rows stack, so a third agent is just one more row.
- Install and sign-in are numbered steps, each with Copy.
- Cadre checks again by itself when the window comes back into focus. "Check again" stays as a small link.
- **Loading:** each row shows "Checking…" with a small spinner. Today nothing shows while `checks` is `null` (`App.tsx`).
- **Empty:** n/a.
- **Error:** if the check itself can't run (for example the 20-second timeout in `setup.ts`), the row says "Couldn't check" and offers Try again.
- **All ready:** a short "All set" tick for about one second, then the card fades into Start.
- **Cap hit:** n/a. Caps show in the meters, not here.

### B. Start (new goal, or chat)

```
                   [C mark]
               Good evening

   ┌──────────────────────────────────────────┐
   │ What should we build?                    │
   │                                          │
   │                                          │
   │ [📁 cadre · main ▾]  [⚙ ▾]    [🎤] [↑]  │
   └──────────────────────────────────────────┘
     Fix the flaky login test · Add dark mode toggle
```

- The four menus under the box today (`Home.tsx`: folder, Plans with, Claude, Antigravity) become two. One is the **folder chip**. The other is a **settings chip** that opens a small panel: who plans, plus model and effort per agent, one row per agent. The chip shows a short summary when something isn't the default, like "Opus · high".
- The folder chip always names what will happen: "cadre · main", or "New task folder" when nothing is picked. Today it just says "Project or folder" (`Home.tsx`; journeys.md, journey 3).
- **Enter sends, Shift+Enter makes a new line**, the same as in the plan-change box. Today the goal box needs ⌘↵ but the plan box sends on Enter (`Home.tsx`, `App.tsx`).
- Two or three example goals sit under the box as quiet chips, only while the box is empty and you haven't run anything yet.
- **Chat:** when the planner replies instead of planning, the greeting slides away and the thread takes its place, with replies shown as formatted text (markdown). The send button's label changes from "Plan" to "Send". A small **"Make a plan from this"** button appears above the box after the first reply. The chat is saved with the run.
- No task folder gets made until there's a real plan. Today a "hi" makes one (`makePlan` in `App.tsx`).
- **Empty:** the greeting, plus example chips on first use.
- **Loading:** the folder chip shows a small spinner while `checkRepo` runs. Send waits for it.
- **Error:** a folder problem shows under the box in plain words, with the Terminal line to fix it (for example `git stash`) and **Check again** for the same folder. Today you have to pick the folder again (`App.tsx`).
- **Cap hit:** if the chosen planner is out of quota, the settings chip turns amber and a line under the box says "Claude is out until 4:10 pm · Plan with Antigravity". One click switches the planner.

### C. The run page (shared frame)

```
 ┌─────────────────────────────────────────────────────────────┐
 │ Fix the flaky login test             Plan · Run · Review · Done │
 │ cadre · main                                    [Stop]        │
 ├─────────────────────────────────────────────────────────────┤
 │                  (stage content, below)                     │
 └─────────────────────────────────────────────────────────────┘
```

The title is the goal, folded to one line, and you click it to see all of it. Stop shows only while planning or running.

### C1. Planning

```
   Claude is reading the project…   0:42        [Stop]
   ░░░░░░░░░░░░░░░░░░░░ (soft shimmer, three card ghosts)
```

- It names the planner. Today it doesn't (`Working.tsx`). The playful verb stays.
- **Stop** cancels planning, and the goal goes back into the Start box.
- **Loading:** three ghost cards shimmer where the plan will appear.
- **Error:** the plan was broken or the planner failed. You get one line saying why, then **Try again** and **Edit goal**. A broken plan already shows why today (`flow.spec.ts`).
- **Cap hit:** "Claude hit its limit. Plan with Antigravity instead?" with one button.
- **Empty:** n/a.

### C2. Plan approval (gate 1)

```
   5 jobs · 2 waves                       [Cancel] [Approve and start]

   WAVE 1 ───────────────────────────────────────────────
   Claude ●                       Antigravity ●
   ┌─────────────────────┐        ┌─────────────────────┐
   │ Add retry to login  │        │ Write test fixture  │
   │ src/auth/login.ts   │        │ test/fixtures/*.ts  │
   │ ✓ npm test auth     │        │ ✓ test -s fixture   │
   └─────────────────────┘        └─────────────────────┘
   WAVE 2 · after wave 1 ────────────────────────────────
   ┌─────────────────────┐
   │ Wire retry into UI  │
   └─────────────────────┘

   ┌───────────────────────────────────────────────────┐
   │ Ask for a change…                            [↑] │
   └───────────────────────────────────────────────────┘
```

- **Waves become rows** and **agents become columns.** You can see what runs together and what waits. Today that's only "Starts after…" text (`Lanes.tsx`). The columns come from the list of agents, not a fixed pair, so a third agent is one more column. Today the lanes are hard-coded as `LANES` (`Lanes.tsx`).
- Each card shows its files and its **done-check** in monospace with a ✓ icon, never folded away. The done-check is a real shell command that will run (`findings.md`), so you should see it before you approve.
- Click a card to edit its title, files or check right there, or delete it. **+ Add job** sits at the end of each wave row. Dragging between columns stays, and so does the "Give to…" button for keyboard users.
- Approve sits top right and stays in view as you scroll. The change box is pinned to the bottom, like a chat input. The edit thread keeps every turn, not just the last one (`editNote` in `App.tsx`).
- Cancel asks "Discard this plan?" first. Confirming removes the plan. If you just go elsewhere without cancelling, the plan is saved and stays in the sidebar as "Plan waiting".
- **Empty:** n/a. A valid plan has 1 to 6 jobs (see Open questions on 1-job plans).
- **Loading:** while a change is being made, the cards dim and a thin progress line runs across the top. A Stop button cancels the change.
- **Error:** if a change fails, a line above the box says why and the old plan stays.
- **Cap hit:** a column whose agent has under 10% left gets an amber header: "Antigravity: 6% left · refills 4:10 pm · Move its jobs to Claude". One click moves them.

### C3. Running (Board or Office)

```
   Wave 1 of 2 · 2 of 5 done · 3:12          [Board | Office]  [Stop]
   ━━━━━━━━━━━━━━━━━━━━━━━━━━░░░░░░░░░░░░░░░░

   WAVE 1
   Claude ●                       Antigravity ●
   ┌─────────────────────┐        ┌─────────────────────┐
   │ Add retry to login  │        │ Write test fixture  │
   │ ◐ Reviewing  1:40   │        │ ✓ Passed review     │
   │ › Antigravity review│        │   by Claude         │
   └─────────────────────┘        └─────────────────────┘
```

- **A progress line at the top:** the wave, jobs done out of the total, and time so far. Today there's no overall progress (audit.md).
- Card statuses use plain words and say "Antigravity", never "agy". Today the live line is built from raw events, like "claude task done" or "agy review done · CHANGES" (`App.tsx` `agent-end`; `outcome` is done, cap or failed, and only reviews carry a verdict).
- **Click a card** to open a side panel with that job's live output (the agent's own words, newest at the bottom), how long it has taken, and its review once done. It's folded away by default.
- **Office** keeps the pixel desks (`Office.tsx`, `desks.ts`). It gets the same progress line, and you hover a desk to see its job titles. The desks sit in a row, so a third agent is a third desk.
- **Stop** asks "Stop the run? Finished jobs stay ready to review." Then the run goes to Review with the unfinished jobs marked "Stopped".
- A Mac notification and a Dock badge when the run needs you (wave question, cap hit, done), and only while the window isn't in front.
- **Empty:** n/a.
- **Loading:** cards that are waiting show "Waiting for wave 1". They don't spin.
- **Error:** a failed card turns red, with one plain line ("Antigravity was refused a command it needed") and **Show log**. Cards that depend on it show "Waiting on: Add retry to login".
- **Cap hit:** a sticky amber banner under the progress line: "Antigravity is out of quota until 4:10 pm. Its 2 jobs are on hold. Claude keeps going." Held cards dim. In Office, that desk gets the mug and zZ it has today (`Office.tsx`, `styles.css`; `desks.ts` only sets the held mood). Today's notice doesn't give the refill time (journeys.md, journey 6).

### C4. The wave question (between waves)

```
   ┌────────────────────────────────────────────────────────┐
   │ Wave 1 is reviewed. Merge it into main so wave 2       │
   │ can start?                                             │
   │  ✓ Add retry to login     +42 −8   Passed   [View]     │
   │  ✓ Write test fixture     +60 −0   Passed   [View]     │
   │                        [Stop here]  [Merge and continue] │
   └────────────────────────────────────────────────────────┘
```

- It names jobs by title, not id. Today it says "t1, t2" (`App.tsx` `gate`).
- Each line shows its line counts and verdict. **View** opens the same diff panel as Review (C5), so you never merge blind halfway through either.
- "Stop here" says what it leaves behind in one line: "Wave 1 stays on its branches. Wave 2 won't start."
- **Cap hit:** if the side that would run wave 2 is capped, the main button reads "Merge and wait for refill (4:10 pm)".
- **Loading:** while it merges, the button shows a spinner and says "Merging…".
- **Error:** if the merge hits a conflict, it stops, nothing is half-merged, and it says which job clashed.
- **Empty:** n/a.

### C5. Review and merge (gate 2)

```
   3 ready to merge · into main · never pushes
   ┌──────────────┬──────────────────────────────────────────┐
   │ ☑ Add retry  │  Add retry to login · by Claude          │
   │   Passed     │  Reviewed by Antigravity: Passed         │
   │ ☐ Fixture    │  [Changes] [Review] [Handoff]            │
   │   Changes    │  src/auth/login.ts          +40 −8       │
   │ ⚠ UI wiring  │   - if (!ok) throw err                   │
   │   Failed     │   + if (!ok) return retry(err)           │
   │              │  ⚠ test/extra.ts wasn't in the plan       │
   ├──────────────┴──────────────────────────────────────────┤
   │ [Not now]                              [Merge 1 into main] │
   └─────────────────────────────────────────────────────────┘
```

- A list of jobs on the left and the chosen job on the right, like a mail app. The right side has three tabs:
  - **Changes:** a diff file by file, with green and red lines and `+N −N` per file. Long files start folded. If a file wasn't in the job's approved `files` list, it gets an amber warning. The engine already makes these diffs for reviews (`diffAgainst` in `git.ts`), but the app never shows them (`bridge.ts`, `MergeScreen.tsx`).
  - **Review:** the reviewer's verdict and points as formatted text. Today it's raw text in a `pre` box (`MergeScreen.tsx`). If there was a fix round, the first review stays readable too. Today round 2 overwrites round 1 (`orchestrate.ts`).
  - **Handoff:** the author's `HANDOFF.md`. It's saved today but never shown (`orchestrate.ts`).
- Every job gets the same kind of row. Today failed jobs are plain one-liners (`MergeScreen.tsx`). Its actions sit on its row and in the detail pane:
  - **Passed:** ticked at the start.
  - **Changes:** not ticked, amber. Actions: **Ask for one more fix** (with an optional one-line note), **Give to the other agent**, or tick it to merge as-is.
  - **Failed or stopped:** red. Actions: **Retry**, **Retry with the other agent**, **Show log**.
  - **On hold:** "Waiting for Antigravity's refill at 4:10 pm" with **Resume** (enabled once quota is back) and **Give to Claude now**.
  - **Self-reviewed:** a "Self-reviewed" badge with a tooltip saying the other side was capped, so you look more closely.
- **Show branch in Finder** and **Copy branch name** sit in a small ⋯ menu on each job.
- For a "Just a task" run, the words change: "Save 2 to your task folder". No "main", no "merge".
- **Empty:** "Nothing finished to merge." Retry and Resume stay available if any job can use them.
- **Loading:** the diff pane shows skeleton lines while it loads.
- **Error:** a merge conflict stops at that job and names it, and the jobs before it stay merged. Git already aborts on a conflict (`git.ts`). The screen says in one line which jobs merged and which didn't. If the repo has uncommitted changes, it gives the Terminal fix and **Check again**.
- **Cap hit:** held jobs show their refill time, as above.

### C6. Done

```
                       ✓
          Merged 2 jobs into main
     Add retry to login · Write test fixture
         4 files · +102 −8 · 6 min

   Nothing was pushed. When you're ready:
   ┌───────────────────────────────────┐
   │ cd ~/code/cadre && git push  [Copy] │
   └───────────────────────────────────┘
   [Show in Finder] [Open in Terminal]       [New goal]
```

- Job titles, not ids (today: "Merged t1, t2", `App.tsx`). A short summary: files, lines and time.
- The exact push command with Copy, so "Push from your own Terminal" comes with the line to type.
- Show in Finder for every run, not just tasks (`App.tsx`). Open in Terminal opens Terminal.app in that folder and runs nothing.
- **Nothing merged:** only after "Discard unmerged work" from the sidebar menu: "Nothing was merged. Its branches were removed." (✕ nothing merged). "Not now" never lands here; that run stays at Review as ◆ ready to merge.
- **Task folder:** "Your files are in ~/Orchestrator/tasks/…" with a list of the files made.
- **Loading, error, cap hit:** n/a.

### Sidebar

```
  [C] Cadre               [⌘N +]
  🔍 Search
  ● Fix the flaky login…   3:12      ← the live run, pinned
  PINNED
  ▸ cadre
  PROJECTS
  ▾ website
     ◆ Add dark mode     Ready      Today
     ✓ Fix footer links             Dec 18
     ○ Rework nav        Plan       Dec 15
  TASKS
     ✓ Resize photos                Dec 12
  ─────────────────────────────
  Claude      ▓▓▓▓▓▓░░  62% · 5h
  Antigravity ▓▓░░░░░░  18% · 4:10 pm
```

- Every run gets a status: ● running, ◆ ready to merge, ‖ on hold, ○ plan waiting, ✓ merged, ✕ nothing merged. Each icon has its own shape, so you don't need colour to tell them apart. Short words appear only for the three that need you (Ready, On hold, Plan). Today a goal shows only its text, because `GoalNote` stores no status (`projects.ts`).
- Short dates on each run. Today you only see the date on hover (`Sidebar.tsx`).
- A right-click menu: Pin, Remove from list (never touches the folder), Discard unmerged work (asks first, removes that run's `orch/` branches), Move task to Trash (asks first).
- You can fold the sidebar away with ⌘\. Today its width is fixed at 248 px (`styles.css`).
- **Meters** sit at the bottom, one row per agent with a bar, the % left and the refill time. Under 20% the bar turns amber, and at 0% it turns red with the refill time. Click a row to open the **Agents panel**: both windows (5 hours and weekly), the "as of 2h ago" age note, Check now and Refresh for Claude (`Meters.tsx`), and the setup status. The "$ at list price" line moves into this panel, out of the main view.
- **Empty:** "No goals yet. Start one with + New."
- **Loading:** grey rows while the list loads.
- **Error:** "Couldn't read your projects" with Try again.
- **Cap hit:** that agent's meter row turns red with its refill time, and runs waiting on it show ‖ On hold. Clicking one opens its run page with the cap banner.

## 3. Key interactions

1. **Enter sends** in every box. Shift+Enter makes a new line.
2. **⌘N** new goal. **⌘\\** hides the sidebar. **⌘1 / ⌘2** switch between Board and Office. **⌘↵** is the main button of the current screen (Approve, Merge and continue, Merge). That's always a deliberate press, never automatic.
3. **Drag a card** between agent columns on the plan, or use "Give to…" from the keyboard. Both stay (`Lanes.tsx`).
4. **Click a card** to edit it on the plan screen, or to open its live panel while running.
5. **Stop** is always in the same spot in the run header, always asks first, and always says what stays.
6. **Every risky action asks first:** Cancel plan, Stop, Discard unmerged work, Move to Trash. Merge doesn't get an extra dialog. The Merge button is already the approval, and it names the count and the branch.
7. **Focus comes back:** when the window returns to the front, setup re-checks, the meters refresh, and a finished run's page is shown.
8. **Notifications** only when the window isn't in front, and only for: wave question, cap hit, run done, error.

## 4. Visual direction

**Feel:** Claude's desktop app at night. Calm, roomy, one column of focus, with warm type. Cadre's own character comes from the **Handoff mark**, the round C in two pieces where one piece hands over to the other (`Mark.tsx`). That idea of handing over shows up in three places: the agent colours, the review handoff motion, and the progress line.

### Colour

Keep today's dark palette (`styles.css`). It already fits:

| Token | Value | Use |
|---|---|---|
| `--ink` | `#0e1014` | window background |
| `--desk` | `#14171c` | sidebar, panels |
| `--desk-raised` | `#191d23` | cards, menus |
| `--well` | `#0b0d10` | input boxes, diff background |
| `--text` / `-2` / `-3` / `-4` | `#e8e9ec` / `#b4b8c0` / `#7d828c` / `#575c65` | text, from main to faint |
| `--pass` / `--changes` / `--problem` | `#6fbf8e` / `#e2b45c` / `#e5735c` | passed / changes or low / failed |

**Agent colours become a list, not a pair.** Each agent gets one colour from a set of up to six, given out in order:

| Slot | Colour | Today |
|---|---|---|
| 1 | `#d97757` (orange) | Claude (`--claude`) |
| 2 | `#6e9bea` (blue) | Antigravity (`--agy`) |
| 3 | `#b48ce0` (violet) | free |
| 4 | `#5fc2b8` (teal) | free |
| 5 | `#d7c46a` (sand) | free |
| 6 | `#e08aa8` (rose) | free |

Slots 3 to 6 are suggestions. They need a contrast check against `--desk-raised` before they're used. Agent colour only ever marks *who*: a dot, a column header, a thin left edge on cards, the reviewer's verdict chip. It never fills a big area. Each agent also has a "wash" at 10% strength for its column background (the same idea as `--claude-wash`). Status colours (pass, changes, problem) never stand for an agent.

The mark's first piece stays `--claude` orange and the second stays `--text`. It's the logo, so it doesn't change per agent.

### Type

- **UI:** the system font (SF Pro), as today (`styles.css`). Sizes: 13 px body, 12 px labels, 15 px card titles, 22 px screen titles. Weights 400 and 600 only.
- **Greeting:** already New York serif at 38 px (`.greet` in `styles.css`). Keep it as is.
- **Done headline (new):** the same New York serif (`ui-serif`), so no font file is needed.
- **Code, files, checks, diffs:** `ui-monospace` (SF Mono), 12 px, line height 1.5.
- Tabular numbers for timers, % and line counts, so they don't jiggle.

### Spacing and shape

- A 4 px grid. Common steps: 4, 8, 12, 16, 24, 32, 48.
- The main column is at most 760 px wide on Start, Done and Setup. Plan, Run and Review use the full width.
- Radii stay at 9 / 14 / 20 px (`--r-sm/md/lg`): 9 for chips and buttons, 14 for cards, 20 for the goal box and dialogs.
- Cards: `--desk-raised`, a 1 px `--rule` border, a 3 px left edge in the agent's colour. No drop shadows on cards. Only menus and dialogs float, with one soft shadow.
- Status always pairs an icon with its colour (✓ ◐ ‖ ✕ ⚠), so it reads without colour too.

### Motion

- One easing everywhere: today's `--ease` `cubic-bezier(0.23, 1, 0.32, 1)`.
- Times: 120 ms for hover and press, 200 ms for panels and menus, 320 ms for changing screens.
- **The handoff moment:** when a job goes to review, a short arc in the author's colour slides from its card to the reviewer's column dot (320 ms). It's the mark's handover, made literal. In Office the same arc runs between desks.
- The progress line fills smoothly. A finished job gives one soft 200 ms pulse, nothing more.
- Running cards breathe: a faint shimmer on the left edge. No spinners inside cards.
- Only transform and opacity animate. Everything above is turned off under the Mac's reduced-motion setting, as today (`styles.css`).

### Words

- One short label per thing. Verbs on buttons ("Approve and start", "Merge 2 into main", "Retry").
- Always "Claude" and "Antigravity" on screen. Raw ids (t1) and CLI names (`agy`) never appear except in logs.
- No explaining sentences on main screens. One-line help sits behind a quiet ⓘ.

## 5. Every change, ranked

**Must-have** (without these the redesign doesn't fix what audit.md found most broken)

| Change | Why |
|---|---|
| Diff per job on Review, with Changes / Review / Handoff tabs | Today you merge on the reviewer's word alone. |
| Diff and titles inside the wave question | Today it asks you to merge halfway through, blind and by id. |
| Stop for planning and for the run, saying what stays | Today there's no way out once it starts. |
| Runs as pages you can leave; sidebar unlocked during a run | Today you can't look at anything else while a run is going. |
| Status icon on each run in the sidebar | You need to see at a glance what's waiting for you. |
| Waves as rows on Plan and Board, plus a progress line | Today order shows only as "Starts after…" text. |
| Done-check and files visible on plan cards | You're approving real shell commands. |
| Cap banner with refill time, plus Resume and Give to the other agent | Cap handling is a core feature, and today it hides the key fact. |
| Failed and Changes jobs as full rows with Retry / One more fix | Today they're dead-end one-liners. |
| Agent columns, colours and meters driven by a list, not a pair | More agents are planned, and `LANES` is hard-coded today. |
| Plain names everywhere: titles not ids, "Antigravity" not "agy" | Today the screens mix in engine words. |
| Setup shows every agent, shows loading, re-checks on focus | First launch today gives no feedback while it checks. |

**Should-have** (clear wins, but the app works without them)

| Change | Why |
|---|---|
| Enter sends in both boxes | Matches Claude's app, and the two boxes behave the same. |
| Two chips under the goal box instead of four menus | Less to read on the first screen. |
| Folder chip names "New task folder" | Makes "Just a task" visible. |
| No task folder for chat messages | Stops empty tasks piling up. |
| "Make a plan from this" button in chat, and chat saved | Chat that turns into a plan shouldn't depend on guessing. |
| Edit, add or delete a job by hand on the plan | Small fixes shouldn't need the planner again. |
| Live output panel per job | You can see what an agent is actually doing. |
| Mac notifications and Dock badge | Runs take minutes, so you'll leave the window. |
| Exact push command and Open in Terminal on Done | CLAUDE.md asks for exact Terminal lines. |
| Show in Finder for project runs | It only works for tasks today. |
| Task runs use plain words ("Save to your task folder") | Git words confuse task users. |
| First review kept after a fix round | You can see what got fixed. |
| Out-of-scope file warning in the diff | Catches surprises the review missed. |
| "Self-reviewed" badge | You should look harder when there was no cross-review. |
| Meters in the sidebar; "$ at list price" moved to the Agents panel | Always visible, and less worrying on a Pro plan. |
| Cleanup actions (Remove from list, Discard unmerged work, Move task to Trash) | Branches and tasks pile up over weeks. |

**Nice-to-have**

| Change | Why |
|---|---|
| The handoff arc animation | Gives Cadre its own character from the mark. |
| Serif done headline (the greeting already has it) | Warmth, like Claude's app. |
| Example goal chips | Helps the very first goal. |
| Low-quota hint on the plan with "Move jobs" | Prevents a cap before it happens. |
| Foldable sidebar (⌘\\) | More room for diffs. |
| Short dates on runs | Easier to scan. |
| "Unpushed commits" hint next to the branch | A gentle push reminder, and Cadre still never pushes. |
| Hover job titles in Office | You can stay in Office longer. |
| Light theme | Matches the Mac setting. Later. |

## Open questions

Only the owner can decide these. My suggested answer comes after each one.

1. **Is "runs as pages in the sidebar" the right model?** Suggested: yes. It's how Claude's app works, and reopening past runs is already being built.
2. **Can you start a second run while one is going?** Suggested: not in the same project. In a different project, not yet either, because both runs share the same Claude and Antigravity quotas. Browsing stays open.
3. **Should a small goal be allowed a 1-job plan?** Today `validatePlan` needs 2 to 6 (`plan.ts`). Suggested: yes, still reviewed by the other agent.
4. **Can a run use one agent when the other is missing or capped?** Suggested: setup still needs both the first time. After that, allow giving jobs to the agent with quota left, marked "Self-reviewed".
5. **Board or Office by default?** Suggested: Board, with Office one click (⌘2) away and remembered.
6. **How deep should the diff go?** Suggested: a read-only unified diff per file in the app, plus "Show branch in Finder". No commenting on lines for now.
7. **Should the done headline use the greeting's serif (New York)?** Suggested: yes, and nowhere else.
8. **Are agent colour slots 3 to 6 (violet, teal, sand, rose) acceptable?** Suggested: yes as placeholders. Pick each one for real when that agent is added.
9. **Keep "$ at list price" at all?** Suggested: keep it, but only in the Agents panel.
10. **Light theme?** Suggested: dark only for this redesign. The tokens above make light easy to add later.
