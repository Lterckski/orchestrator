# Redesign goal

Work out a redesign of Cadre, the desktop app in `packages/app`: the user's whole journey, and how it looks. The owner doesn't know yet what they want, only that today's app isn't it. So start from what the app is for, then what it can do, can't do, should do, and what would be nice to have.

This round is research and design only. Write documents. Change no app code, engine code or tests.

## The three jobs

One job per document. Each agent sees only its own job title and this file, so every job title must name its document and start with "Follow docs/redesign/goal.md:".

| Document | Agent | Starts after | Done-check |
|---|---|---|---|
| `docs/redesign/audit.md` | claude | nothing | `test -s docs/redesign/audit.md` |
| `docs/redesign/journeys.md` | agy | nothing | `test -s docs/redesign/journeys.md` |
| `docs/redesign/proposal.md` | claude | both of the others | `test -s docs/redesign/proposal.md` |

## Rules for every job

- Write only the document in your job title (plus the handoff note you were asked for).
- The owner has already approved this work. Nobody can answer questions while you run, so don't stop to ask or brainstorm with the user. Make a sensible choice, and put what only the owner can decide under "Open questions".
- Before writing, read `CLAUDE.md`, `README.md`, `packages/engine/README.md`, `findings.md`, the app source in `packages/app/src` (including `styles.css`) and the tests in `packages/app/test`.
- Say only what the code shows. Name the file behind each claim about today's app. If you can't confirm something, write "not confirmed". You can't see the app running, so don't claim you did.
- Plain language, short sentences. The owner is new to Terminal and doesn't read code for fun.
- The document stands on its own: a reader who opens only this one can follow it.
- End with "Open questions": the choices only the owner can make, each with your suggested answer.

## What the app has today (check it in the code)

Start screen with a goal box, a folder menu (including "Just a task" and projects from Claude Code and Antigravity), model and effort pickers, "Plans with", and voice typing. A chat reply when the message isn't a coding goal. A sidebar with projects, tasks and past goals. A setup card when `claude` or `agy` is missing or signed out. Plan approval, with a box to change the plan and cards that drag between agents. The run, as Board or Office. A merge question between waves. Review and merge, with "Resume held jobs". A done screen. Usage meters.

Being built separately right now: opening a past run from the sidebar. Treat it as coming soon, not as missing.

## 1. audit.md

- What the app is for, and who it's for.
- Every screen and step of today's journey, in order: first launch, start screen, chat, plan approval, the run (Board, Office, meters), the merge question between waves, review and merge, done, and the sidebar. For each: what works, what's confusing, what's missing.
- Four lists: what it can do today, what it can't, what it should do, what would be nice to have.

## 2. journeys.md

The journeys the app should support. Write each as numbered steps, and for each step say what the user sees and what they decide. Mark any step the app can't do today.

1. First launch: checking that `claude` and `agy` are installed and signed in
2. A task in a project
3. A quick task with no folder
4. A question or chat that turns into a plan
5. A job that fails, or gets CHANGES in review
6. One side hitting its usage cap
7. Leaving and coming back to a run
8. Reading the diff before merging
9. Running several goals over time

## 3. proposal.md

Read `docs/redesign/audit.md` and `docs/redesign/journeys.md` first and build on them.

- The structure: screens and how you move between them.
- Each screen: its layout (a simple text sketch), and its states: empty, loading, error, cap hit.
- The key interactions.
- A visual direction: colour, type, spacing, shape and motion, specific enough to build from. It should feel familiar to people who use Claude's app, with Cadre's own character. Keep words on screen to a minimum. Leave room for more than two agents, since more are planned. The logo is settled: the Handoff mark, a round C in two pieces, already in the header and greeting. Design around it.
- Every change ranked must-have, should-have or nice-to-have, with a one-line reason.

These rules stay in any design: plan approval comes first, merge approval comes last, the app never pushes, and it only runs the official `claude` and `agy` commands.
