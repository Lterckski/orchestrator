import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runAgy } from './agy.js';
import { runClaude } from './claude.js';
import { runShell } from './proc.js';
import { addWorktree, commitAll, diffAgainst, discardWorktree, merge, preflight, removeWorktree, stateDirOf, tracksStateDir, worktreeOf } from './git.js';
import { AGENT_NAMES, newAsks, newId, nextWave, renderPlanMd, runStatus, startOf, validatePlan, waves, type Owner, type Plan, type RunStatus, type Subtask, type Together } from './plan.js';
import { REFUSED_BEFORE, extractJson, fixBrief, lastBrief, parseTogether, parseVerdict, planPrompt, reviewPrompt, taskBrief, togetherPrompt, type ChatTurn } from './prompts.js';
import { TRY_FILE, describeLooks, parseTryIt, type LookAt, type TryIt } from './look.js';
import { whatToOpen } from './preview.js';
import { STEPS_FILE, actionOf, parseSteps, type Step } from './progress.js';
import { addRecord, type JobRecord } from './record.js';
import type { AgentResult, AgentSettings } from './types.js';
import { forgetGoal, noteGoal } from './projects.js';
import { newTaskFolder, tasksRoot } from './tasks.js';

export type EngineEvent =
  | { type: 'status'; id: string; status: Subtask['status']; note?: string }
  | { type: 'agent-start'; id: string; agent: Owner; kind: 'task' | 'review' | 'fix' }
  | { type: 'agent-end'; id: string; agent: Owner; kind: 'task' | 'review' | 'fix'; outcome: AgentResult['outcome']; verdict?: 'PASS' | 'CHANGES' }
  /** What a running agent is doing now, and its step list (empty for reviews, and until the job writes one). */
  | { type: 'progress'; id: string; agent: Owner; kind: 'task' | 'review' | 'fix'; action: string; steps: Step[] }
  /** `plan.together` changed: the check of all jobs combined started or ended. */
  | { type: 'together' }
  | { type: 'held'; agent: Owner; reason: string }
  | { type: 'message'; text: string };

export interface EngineOptions {
  claudeBin?: string;
  agyBin?: string;
  /** Model and effort per agent, as the user picked them. */
  agents?: Partial<Record<Owner, AgentSettings>>;
  onEvent?: (e: EngineEvent) => void;
  /** Opens the finished pages in a browser for the final check. Without it, the checker only reads the code. */
  look?: LookAt;
  /** Aborting it stops planning, or every job of a run. Unfinished jobs go on hold; finished ones stay ready to merge. */
  signal?: AbortSignal;
}

const stateFiles = (repo: string) => {
  const state = stateDirOf(repo);
  for (const d of ['runs', 'worktrees']) mkdirSync(join(state, d), { recursive: true });
  return state;
};

const historyDir = (repo: string, run: string) => join(stateDirOf(repo), 'history', run);

/** Where one run keeps its plan, briefs, handoffs and reviews. */
export const runDirOf = (repo: string, plan: Plan) => (plan.run ? historyDir(repo, plan.run) : stateDirOf(repo));

/** A job's name for its worktree and orch/ branch. It includes the run, so t1 of one run never touches t1 of another. */
export const jobRef = (plan: Plan, id: string) => (plan.run ? `${plan.run}/${id}` : id);

/** A new run's name, from the time (UTC): 20261224-121500. */
function newRun(repo: string): string {
  const at = new Date().toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-');
  let run = at;
  for (let n = 2; existsSync(historyDir(repo, run)); n++) run = `${at}-${n}`;
  return run;
}

/** Save a plan in its run's folder, and as the current plan for the CLI. */
export function savePlan(repo: string, plan: Plan): void {
  const dir = runDirOf(repo, plan);
  for (const d of ['tasks', 'handoffs', 'reviews']) mkdirSync(join(dir, d), { recursive: true });
  for (const to of new Set([dir, stateFiles(repo)])) {
    writeFileSync(join(to, 'plan.json'), JSON.stringify(plan, null, 2));
    writeFileSync(join(to, 'plan.md'), renderPlanMd(plan));
  }
}

export function loadPlan(repo: string): Plan {
  return JSON.parse(readFileSync(join(stateDirOf(repo), 'plan.json'), 'utf8')) as Plan;
}

/** Load a past run as it was. Jobs cut off midway (the app quit) come back on hold, so they can be resumed. */
export async function openRun(repo: string, run: string): Promise<Plan> {
  const file = join(historyDir(repo, run), 'plan.json');
  if (!/^\d{8}-\d{6}(-\d+)?$/.test(run) || !existsSync(file)) throw new Error('This run was not saved, so it cannot be reopened.');
  // A saved plan holds shell commands the user approved. One that came with a cloned repo was never approved here.
  if (await tracksStateDir(repo)) throw new Error('The orchestrator/ folder is part of the repo, so its saved runs cannot be trusted.');
  const plan = JSON.parse(readFileSync(file, 'utf8')) as Plan;
  if (plan.run !== run || !plan.subtasks.every((s) => /^t\d+$/.test(s.id))) throw new Error('The saved plan of this run is damaged, so it cannot be reopened.');
  if (plan.subtasks.some((s) => s.status !== 'planned'))
    for (const s of plan.subtasks) {
      if (s.fixing || s.status === 'reviewed') dropNewAsks(s); // cut off with the app: the reviewed work is without them
      if (s.fixing) {
        s.status = 'reviewed'; // only the extra fix was cut off
        s.owner = s.fixing;
        delete s.fixing;
      } else if (s.status === 'working' || s.status === 'planned') {
        s.status = 'held';
        s.note = 'cut off before it finished';
      }
    }
  // Last fixes that were cut off: the jobs below them are whole without them.
  plan.subtasks = plan.subtasks.filter((s) => !s.last || s.status !== 'held');
  if (plan.together?.state === 'checking' || plan.together?.state === 'fixing') plan.together.state = 'unfinished';
  return plan;
}

/** A saved run in one word, for a list of runs. Undefined when it can't be read. */
export function savedStatus(repo: string, run: string): RunStatus | undefined {
  try {
    return runStatus(JSON.parse(readFileSync(join(historyDir(repo, run), 'plan.json'), 'utf8')) as Plan);
  } catch {
    return undefined;
  }
}

/**
 * Antigravity left to itself thinks for minutes about small jobs, so it builds with less thinking. Its reviews keep its own
 * default, because they find real mistakes. What the user picked always wins.
 */
function settingsFor(agent: Owner, job: 'task' | 'review' | 'fix', opts: EngineOptions): AgentSettings | undefined {
  const pick = opts.agents?.[agent];
  return agent === 'agy' && job !== 'review' && !pick?.model && !pick?.effort ? { effort: 'medium' } : pick;
}

export type PlanOrReply = { plan: Plan } | { reply: string; by: Owner };

/**
 * Gate 1 input: ask the chosen planner (read-only) for a plan, or a plain answer when the message isn't a coding goal.
 * With `only`, that agent plans, does and reviews everything. With `current`, the planner changes that plan as asked, and the plan keeps its agents. A plan is checked and saved; nothing starts.
 */
export async function planOrReply(
  dir: string,
  message: string,
  opts: EngineOptions & { planner?: Owner; only?: Owner; history?: ChatTurn[]; current?: Plan } = {},
): Promise<PlanOrReply> {
  const { repo, base, baseSha } = await preflight(dir);
  const state = stateFiles(repo);
  const only = opts.current ? opts.current.only : opts.only;
  const by: Owner = only ?? opts.planner ?? 'claude';
  const prompt = planPrompt(message, { history: opts.history, current: opts.current, only });
  const run = { id: 'plan', worktree: repo, prompt, stateDir: state, kind: 'plan' as const, signal: opts.signal };
  const r =
    by === 'agy'
      ? await runAgy({ ...run, bin: opts.agyBin, settings: opts.agents?.agy })
      : await runClaude({ ...run, bin: opts.claudeBin, settings: opts.agents?.claude });
  const name = AGENT_NAMES[by];
  if (r.outcome === 'stopped') throw new Error('Planning was stopped.');
  if (r.outcome === 'failed' && r.denied && !r.response.trim()) throw new Error(`Planning failed: ${name} tried a command it may not run, so it stopped. Try again.`);
  if (r.outcome !== 'done') throw new Error(r.outcome === 'cap' ? `${name} has hit its usage limit, so it cannot plan right now.` : `Planning failed: ${r.response || r.rawErr.trim() || 'no answer'}`);
  const raw = extractJson(r.response) as { reply?: unknown };
  if (raw && typeof raw.reply === 'string' && raw.reply.trim()) return { reply: raw.reply.trim(), by };
  const { plan, errors } = validatePlan(raw, { base, baseSha, only });
  if (!plan) throw new Error(`The plan has problems:\n- ${errors.join('\n- ')}`);
  plan.goal = opts.current?.goal ?? message;
  plan.run = opts.current ? opts.current.run : newRun(repo);
  savePlan(repo, plan);
  if (!opts.current) noteGoal(repo, message, plan.run);
  return { plan };
}

/** Plan a goal. Throws with the planner's answer if it replied instead of planning. */
export async function makePlan(dir: string, goal: string, opts: EngineOptions & { planner?: Owner; only?: Owner } = {}): Promise<Plan> {
  const r = await planOrReply(dir, goal, opts);
  if ('reply' in r) throw new Error(`No plan made. The planner replied: ${r.reply}`);
  return r.plan;
}

/** Hand a planned job to the other agent. Only before the run starts. */
export function moveJob(repo: string, plan: Plan, id: string, owner: Owner): Plan {
  const job = plan.subtasks.find((s) => s.id === id);
  if (!job) throw new Error(`No job ${id} in this plan.`);
  if (job.status !== 'planned') throw new Error(`Job ${id} has already started.`);
  checkOwner(plan, owner);
  job.owner = owner;
  savePlan(repo, plan);
  return plan;
}

function checkOwner(plan: Plan, owner: Owner): void {
  if (plan.only && owner !== plan.only) throw new Error(`This plan uses ${AGENT_NAMES[plan.only]} only.`);
}

/** Remove a plan that never started, with its saved files. */
export function discardPlan(repo: string, plan: Plan): void {
  if (!plan.run || plan.subtasks.some((s) => s.status !== 'planned')) throw new Error('This run has already started, so it cannot be discarded.');
  forgetGoal(repo, plan.run);
  rmSync(historyDir(repo, plan.run), { recursive: true, force: true });
}

/** Give an approved plan its own task folder, named after its goal, and remove the draft it was planned in. Returns the folder. */
export async function keepTask(draft: string, plan: Plan, root = tasksRoot()): Promise<string> {
  const dir = await newTaskFolder(plan.goal, root);
  cpSync(stateDirOf(draft), stateDirOf(dir), { recursive: true });
  const { repo, base, baseSha } = await preflight(dir);
  Object.assign(plan, { base, baseSha });
  savePlan(repo, plan);
  rmSync(draft, { recursive: true, force: true });
  return repo;
}

/** Give a job that is on hold or failed to the other agent while the run is going. The run starts it by itself. */
export async function handOver(dir: string, plan: Plan, id: string, owner: Owner): Promise<Plan> {
  const job = plan.subtasks.find((s) => s.id === id);
  if (!job || (job.status !== 'held' && job.status !== 'failed')) throw new Error('Only a job that is on hold or failed can be given to the other agent.');
  checkOwner(plan, owner);
  await startOver(dir, plan, job);
  job.owner = owner;
  savePlan(dir, plan);
  return plan;
}

/** Changes the user asked for that won't be made: the job stays as it is. Says if there were any. */
function dropNewAsks(s: Subtask): boolean {
  const had = newAsks(s).length > 0;
  if (had) s.asks = s.asks!.filter((a) => a.done);
  return had;
}

/**
 * The user asks for a change to a job while the run is going. The run picks it up by itself: before the job starts, or as
 * one more round when the agent on it is done. A finished run takes it through rerunJobs. Merged work gets a new job on
 * top of it. Returns the job that makes the change.
 */
export function askChange(repo: string, plan: Plan, id: string, text: string): Subtask {
  const asked = plan.subtasks.find((s) => s.id === id);
  if (!asked) throw new Error(`No job ${id} in this run.`);
  if (!text.trim()) throw new Error('Say what should change.');
  const job = asked.status === 'merged' ? (plan.subtasks.find((s) => s.after === id && s.status !== 'merged') ?? followUp(plan, asked, text.trim())) : asked;
  (job.asks ??= []).push({ text: text.trim() });
  savePlan(repo, plan);
  return job;
}

/** Add a job that changes merged work further. It waits for unfinished jobs that change the same files, so the two can be merged. */
function followUp(plan: Plan, on: Subtask, text: string): Subtask {
  const busy = plan.subtasks.filter((s) => ['planned', 'working', 'reviewed'].includes(s.status) && !s.last && s.files.some((f) => on.files.includes(f)));
  const [line] = text.split('\n');
  const s: Subtask = {
    id: newId(plan.subtasks),
    title: line.length > 80 ? `${line.slice(0, 79).trimEnd()}…` : line,
    ...(on.kind && { kind: on.kind }),
    owner: on.owner,
    files: on.files,
    dependsOn: [on.id, ...busy.map((b) => b.id)],
    doneCheck: on.doneCheck,
    ...(on.good && { good: on.good }),
    after: on.id,
    status: 'planned',
  };
  plan.subtasks.push(s);
  return s;
}

/** Put a job back to the start: its half-done work and old reviews go. */
async function startOver(repo: string, plan: Plan, s: Subtask): Promise<void> {
  await discardWorktree(repo, jobRef(plan, s.id));
  for (const f of [`reviews/${s.id}.md`, `reviews/${s.id}.before.md`, `handoffs/${s.id}.md`, `handoffs/${s.id}.try.json`]) rmSync(join(runDirOf(repo, plan), f), { force: true });
  delete s.note;
  delete s.from;
  s.status = 'planned';
}

/** A job's step list as it stands. Empty when the job hasn't written one. */
function readSteps(worktree: string): Step[] {
  try {
    return parseSteps(readFileSync(join(worktree, STEPS_FILE), 'utf8'));
  } catch {
    return [];
  }
}

/** Run every wave of an approved plan: jobs in parallel, then cross-review, one fix round. A later job starts on top of the reviewed work it needs. Merges nothing: that is mergeApproved, after the user's yes. */
export async function runAll(dir: string, plan: Plan, opts: EngineOptions = {}): Promise<Plan> {
  const { repo } = await preflight(dir);
  const state = stateFiles(repo);
  const files = runDirOf(repo, plan);
  savePlan(repo, plan);
  const emit = opts.onEvent ?? (() => {});
  const capped: Record<Owner, boolean> = { claude: false, agy: false };

  const setStatus = (s: Subtask, status: Subtask['status'], note?: string) => {
    s.status = status;
    if (note) s.note = note;
    savePlan(repo, plan);
    emit({ type: 'status', id: s.id, status, note });
  };

  /** Time the agents spent on each job, for its record. */
  const spent = new Map<string, { task: number; review: number; fix: number }>();

  const run = async (agent: Owner, s: Pick<Subtask, 'id' | 'doneCheck'>, worktree: string, prompt: string, job: 'task' | 'review' | 'fix') => {
    opts.signal?.throwIfAborted();
    const id = job === 'fix' ? `${s.id}-fix` : s.id;
    const kind = job === 'review' ? 'review' : 'task';
    const allowCommand = kind === 'task' ? s.doneCheck ?? undefined : undefined;
    let action = 'Starting';
    let last = '';
    const onLine = (line: string) => {
      action = actionOf(line) ?? action;
      const e: EngineEvent = { type: 'progress', id: s.id, agent, kind: job, action, steps: job === 'review' ? [] : readSteps(worktree) };
      const now = JSON.stringify(e);
      if (now !== last) emit(e);
      last = now;
    };
    const settings = settingsFor(agent, job, opts);
    const from = Date.now();
    const r =
      agent === 'agy'
        ? await runAgy({ id, worktree, prompt, stateDir: state, kind, allowCommand, onLine, bin: opts.agyBin, settings, signal: opts.signal })
        : await runClaude({ id, worktree, prompt, stateDir: state, kind, allowCommand, onLine, bin: opts.claudeBin, settings, signal: opts.signal });
    const time = spent.get(s.id) ?? { task: 0, review: 0, fix: 0 };
    time[job] += Date.now() - from;
    spent.set(s.id, time);
    if (r.outcome === 'stopped') opts.signal?.throwIfAborted();
    if (r.outcome === 'cap' && !capped[agent]) {
      capped[agent] = true;
      emit({ type: 'held', agent, reason: `${AGENT_NAMES[agent]} hit its usage limit. Its jobs that haven't started are on hold${plan.only ? '' : '; the other side keeps going'}.` });
    }
    return r;
  };

  const doneCheck = async (s: Pick<Subtask, 'doneCheck'>, wt: string) => {
    if (!s.doneCheck) return 'review only';
    const r = await runShell(s.doneCheck, { cwd: wt, timeoutMs: 15 * 60_000, signal: opts.signal });
    opts.signal?.throwIfAborted();
    const tail = (r.stdout + r.stderr).trim().split('\n').slice(-15).join('\n');
    return r.code === 0 ? `pass\n${tail}` : `FAIL (exit ${r.code})\n${tail}`;
  };

  const collectHandoff = (s: Subtask, wt: string) => {
    rmSync(join(wt, STEPS_FILE), { recursive: true, force: true }); // only for watching: never part of the change
    if (existsSync(join(wt, TRY_FILE))) renameSync(join(wt, TRY_FILE), join(files, 'handoffs', `${s.id}.try.json`));
    const from = join(wt, 'HANDOFF.md');
    const to = join(files, 'handoffs', `${s.id}.md`);
    if (existsSync(from)) renameSync(from, to);
    return existsSync(to) ? readFileSync(to, 'utf8') : '';
  };

  const review = async (s: Subtask, wt: string, check: string, handoff: string) => {
    const other: Owner = s.owner === 'claude' ? 'agy' : 'claude';
    const reviewer: Owner = plan.only ?? (capped[other] ? s.owner : other);
    const prompt = reviewPrompt(s, plan, { diff: await diffAgainst(repo, startOf(plan, s), jobRef(plan, s.id)), checkResult: check, handoff });
    writeFileSync(join(files, 'reviews', `${s.id}.prompt.md`), prompt);
    emit({ type: 'agent-start', id: s.id, agent: reviewer, kind: 'review' });
    const r = await run(reviewer, s, wt, prompt, 'review');
    // No answer is no verdict: there is nothing to fix, and it must not look like a pass.
    const verdict = r.outcome === 'done' ? parseVerdict(r.response) : undefined;
    writeFileSync(join(files, 'reviews', `${s.id}.md`), r.outcome === 'done' ? r.response : `(review did not finish: ${r.outcome})`);
    emit({ type: 'agent-end', id: s.id, agent: reviewer, kind: 'review', outcome: r.outcome, verdict });
    return { verdict, reviewer, text: r.response };
  };

  /** Have a job's agent do the work of a brief, and commit it. Undefined when it didn't get done: the job's status says why. */
  const build = async (s: Subtask, wt: string, brief: string) => {
    writeFileSync(join(files, 'tasks', `${s.id}.md`), brief);
    setStatus(s, 'working');
    emit({ type: 'agent-start', id: s.id, agent: s.owner, kind: 'task' });
    let r = await run(s.owner, s, wt, brief, 'task');
    // One refused command ends an agy run without an answer, often when the work is nearly done. One more go, on top of it.
    if (r.outcome === 'failed' && r.denied) r = await run(s.owner, s, wt, `${brief}\n\n${REFUSED_BEFORE}`, 'task');
    emit({ type: 'agent-end', id: s.id, agent: s.owner, kind: 'task', outcome: r.outcome });
    if (r.outcome === 'cap') return void setStatus(s, 'held', `${AGENT_NAMES[s.owner]} usage limit`);
    if (r.outcome === 'failed') return void setStatus(s, 'failed', r.denied ? 'it was refused a command it needed' : 'the agent failed; see orchestrator/runs');

    const handoff = collectHandoff(s, wt);
    const check = await doneCheck(s, wt);
    if (!(await commitAll(wt, `${s.id}: ${s.title}`))) return void setStatus(s, 'failed', 'no changes');
    return { handoff, check };
  };

  const runOne = async (s: Subtask) => {
    if (s.fixing) return fixAgain(s);
    if (capped[s.owner]) return setStatus(s, 'held', `${AGENT_NAMES[s.owner]} usage limit`);
    const wt = await addWorktree(repo, jobRef(plan, s.id), plan.base);
    for (const d of plan.subtasks) if (d.status !== 'merged' && s.dependsOn.includes(d.id)) s.from = await merge(wt, jobRef(plan, d.id), `Start from ${d.id}`);
    const asks = newAsks(s); // the ones in the brief: more can come in while the agent works
    const built = await build(s, wt, taskBrief(s, wt, plan));
    if (!built) return void (s.status === 'failed' && record(s, { result: 'failed' }));
    let { handoff, check } = built;
    asks.forEach((a) => (a.done = true));
    if (newAsks(s).length) ({ check, handoff } = await fix(s, wt, '', handoff));
    let rv = await review(s, wt, check, handoff);
    const firstReview = rv.verdict;

    if (rv.verdict === 'CHANGES' && !capped[s.owner]) {
      const f = await fix(s, wt, rv.text, handoff);
      ({ check, handoff } = f);
      if (f.changed) rv = await review(s, wt, check, handoff);
    }
    setReviewed(s, rv, check); // changes asked for since then start one more round: see the loop below
    const lines = (await diffAgainst(repo, startOf(plan, s), jobRef(plan, s.id))).split('\n').filter((l) => /^\+(?!\+\+ )/.test(l)).length;
    record(s, { result: 'reviewed', lines, reviewer: rv.reviewer, firstReview, lastReview: rv.verdict, ...(s.doneCheck && { check: check.startsWith('pass') ? 'pass' : 'fail' }) });
  };

  const record = (s: Subtask, how: Pick<JobRecord, 'result'> & Partial<JobRecord>) => {
    const t = spent.get(s.id) ?? { task: 0, review: 0, fix: 0 };
    addRecord({ at: new Date().toISOString(), kind: s.kind ?? 'other', agent: s.owner, ...settingsFor(s.owner, 'task', opts), buildMs: t.task, fixMs: t.fix, reviewMs: t.review, ...how });
  };

  const setReviewed = (s: Subtask, rv: { reviewer: Owner; verdict?: string }, check: string) =>
    setStatus(s, 'reviewed', `${rv.reviewer} review${rv.verdict ? `: ${rv.verdict}` : ' did not finish'}; check: ${check.split('\n')[0]}`);

  /** One round of fixes for the points of a review and what the user asked for since. The last review is kept beside the next one. */
  const fix = async (s: Subtask, wt: string, points: string, before: string) => {
    const asks = newAsks(s);
    const reviewed = join(files, 'reviews', `${s.id}.md`);
    const last = existsSync(reviewed) ? readFileSync(reviewed, 'utf8') : '';
    const brief = fixBrief(s, wt, plan, points, asks.map((a) => a.text));
    writeFileSync(join(files, 'tasks', `${s.id}.fix.md`), brief);
    emit({ type: 'agent-start', id: s.id, agent: s.owner, kind: 'fix' });
    const f = await run(s.owner, s, wt, brief, 'fix');
    emit({ type: 'agent-end', id: s.id, agent: s.owner, kind: 'fix', outcome: f.outcome });
    const handoff = collectHandoff(s, wt) || before;
    const check = await doneCheck(s, wt);
    const changed = await commitAll(wt, `${s.id}: fixes from review`);
    if (changed && last) writeFileSync(join(files, 'reviews', `${s.id}.before.md`), last);
    if (f.outcome === 'done' && changed) asks.forEach((a) => (a.done = true));
    else if (asks.length) {
      s.asks = s.asks!.filter((a) => !asks.includes(a));
      emit({ type: 'message', text: f.outcome === 'done' ? `${AGENT_NAMES[s.owner]} changed nothing for what you asked on “${s.title}”.` : `The change you asked for on “${s.title}” did not finish.` });
    }
    return { changed, handoff, check };
  };

  /** The user asked for one more round on reviewed work. If it can't finish, the job is as it was. */
  const fixAgain = async (s: Subtask) => {
    const note = s.note;
    const asked = newAsks(s).length > 0;
    let done = false;
    try {
      const wt = worktreeOf(repo, jobRef(plan, s.id));
      setStatus(s, 'working');
      const again = !asked && / did not finish/.test(note ?? ''); // nothing to fix yet: only the review is missing
      // With only the user's change to make, a review that passed has no points to fix.
      const points = asked && !/review: CHANGES|check: FAIL/.test(note ?? '') ? '' : readFileSync(join(files, 'reviews', `${s.id}.md`), 'utf8');
      const saved = join(files, 'handoffs', `${s.id}.md`);
      const handoff = existsSync(saved) ? readFileSync(saved, 'utf8') : '';
      const f = again ? { changed: true, handoff, check: await doneCheck(s, wt) } : await fix(s, wt, points, handoff);
      if (f.changed) {
        const rv = await review(s, wt, f.check, f.handoff);
        delete s.fixing;
        setReviewed(s, rv, f.check);
        done = true;
      }
    } finally {
      if (!done) {
        s.owner = s.fixing ?? s.owner;
        delete s.fixing;
        const lost = dropNewAsks(s);
        setStatus(s, 'reviewed', note);
        if (lost) emit({ type: 'message', text: `The change you asked for on “${s.title}” did not finish.` });
        else if (!asked) emit({ type: 'message', text: `The fix for “${s.title}” did not finish. The work is as it was.` });
      }
    }
  };

  /** Take the last fixes out of the plan. The jobs below them stay as they are. */
  const dropLast = async (s: Subtask) => {
    await discardWorktree(repo, jobRef(plan, s.id));
    for (const f of [`tasks/${s.id}.md`, `reviews/${s.id}.md`, `reviews/${s.id}.before.md`, `handoffs/${s.id}.md`, `handoffs/${s.id}.try.json`]) rmSync(join(files, f), { force: true });
    plan.subtasks = plan.subtasks.filter((x) => x !== s);
    savePlan(repo, plan);
  };

  /** Fix what the check of the whole found, as a job on top of all the others. Undefined when that didn't work out. */
  const makeLastFixes = async (done: Subtask[], named: string, points: string, from: string) => {
    const by = done.find((s) => s.id === named)!.owner;
    const owner = capped[by] && !plan.only ? (by === 'claude' ? 'agy' : 'claude') : by;
    if (capped[owner]) return;
    const s: Subtask = {
      id: newId(plan.subtasks),
      title: 'Fix what the final check found',
      owner,
      files: [...new Set(done.flatMap((x) => x.files))],
      dependsOn: done.map((x) => x.id),
      doneCheck: [...new Set(done.flatMap((x) => x.doneCheck ?? []))].join(' && ') || null,
      last: true,
      from,
      status: 'planned',
    };
    await discardWorktree(repo, jobRef(plan, s.id)); // left over when the app quit during the last fixes
    const wt = await addWorktree(repo, jobRef(plan, s.id), from);
    plan.subtasks.push(s);
    try {
      if (await build(s, wt, lastBrief(s, wt, plan, points))) return s;
    } catch {
      // stopped, or git failed
    }
    await dropLast(s);
  };

  /** Open what the jobs made in a browser and use it as they wrote down. Empty when there is no page, or no browser. */
  const seeIt = async (wt: string, done: Subtask[]) => {
    if (!opts.look) return '';
    const { pages, start } = await whatToOpen(wt, plan.baseSha);
    // shortcut: a project with its own dev server isn't opened, because starting it needs the user's yes (see the Preview button).
    if (start || !pages.length) return '';
    try {
      const tries = new Map<string, TryIt>(); // one per page: a later job knows the page best
      for (const s of done) {
        const f = join(files, 'handoffs', `${s.id}.try.json`);
        const t = existsSync(f) ? parseTryIt(readFileSync(f, 'utf8')) : undefined;
        if (t && pages.includes(t.page)) tries.set(t.page, t);
      }
      return describeLooks(wt, await opts.look(wt, tries.size ? [...tries.values()].slice(0, 3) : [{ page: pages[0], steps: [] }], opts.signal));
    } catch (e) {
      opts.signal?.throwIfAborted();
      return `Cadre could not open the page (${(e as Error).message}), so there are no pictures.`;
    }
  };

  /**
   * Combine every finished job in a worktree of its own, run their checks there, and have one agent see if the whole works and is good enough.
   * What it finds is fixed once, and then checked again with those last fixes in (`fresh`), before the user is asked anything.
   */
  const checkTogether = async (fresh?: Subtask, before?: string) => {
    const done = plan.subtasks.filter((s) => s.status === 'reviewed' || s.status === 'merged' || s === fresh);
    const fixable = done.filter((s) => s.status !== 'merged');
    const last = fixable.find((s) => s.last);
    if (opts.signal?.aborted || done.length < 2 || !fixable.length) return;
    const team = (plan.only ? [plan.only] : (['claude', 'agy'] as const)).filter((a) => !capped[a]).sort((a, b) => Number(a === last?.owner) - Number(b === last?.owner));
    const t: Together = { state: 'checking', by: team[0] ?? plan.only ?? 'claude', ids: done.map((s) => s.id), review: '' };
    const say = (state: Together['state'], review = '') => {
      Object.assign(t, { state, review });
      if (review) writeFileSync(join(files, 'reviews', 'all.md'), review);
      plan.together = t;
      const s = state === 'pass' ? last : state === 'unfinished' ? fresh : undefined;
      if (s) {
        writeFileSync(join(files, 'reviews', `${s.id}.md`), review || '(review did not finish)');
        setReviewed(s, { reviewer: t.by, verdict: state === 'pass' ? 'PASS' : undefined }, s.doneCheck ? 'pass' : 'review only');
      }
      savePlan(repo, plan);
      emit({ type: 'together' });
    };
    /** Something isn't right, and it stays that way for now: the job that has to change gets the points as its review, so it can be sent back like any other. */
    const blame = (id: string, review: string) => {
      const s = last ?? fixable.find((x) => x.id === id) ?? fixable[fixable.length - 1];
      writeFileSync(join(files, 'reviews', `${id}.md`), review);
      setStatus(s, 'reviewed', `${t.by} review: CHANGES; check: ${/; check: (.*)/.exec(s.note ?? '')?.[1] ?? 'pass'}`);
      say('changes', review);
    };
    say('checking');
    const ref = jobRef(plan, 'all');
    try {
      await discardWorktree(repo, ref); // left over when the app quit during a check
      const wt = await addWorktree(repo, ref, plan.base);
      let from = plan.baseSha;
      for (const s of fixable) {
        try {
          from = await merge(wt, jobRef(plan, s.id), `Combine ${s.id}`);
        } catch {
          return blame(s.id, `VERDICT: CHANGES\n1. This job changes the same lines as another job, so the two can't be merged.`);
        }
      }
      const diff = await diffAgainst(repo, plan.baseSha, ref);
      const checks: string[] = [];
      for (const c of new Set(done.flatMap((s) => s.doneCheck ?? []))) checks.push(`\`${c}\`: ${await doneCheck({ doneCheck: c }, wt)}`);
      const notes = done.flatMap((s) => {
        const f = join(files, 'handoffs', `${s.id}.md`);
        return existsSync(f) ? [`${s.id}:\n${readFileSync(f, 'utf8')}`] : [];
      });
      const ids = last ? [last.id] : done.map((s) => s.id);
      const prompt = togetherPrompt(plan, { done, fixable: ids, diff, checks: checks.join('\n'), notes: notes.join('\n\n'), before, seen: await seeIt(wt, done) });
      writeFileSync(join(files, 'reviews', 'all.prompt.md'), prompt);
      for (const by of team) {
        t.by = by;
        if (fresh) emit({ type: 'agent-start', id: fresh.id, agent: by, kind: 'review' });
        const r = await run(by, { id: fresh?.id ?? 'all', doneCheck: null }, wt, prompt, 'review');
        if (fresh) emit({ type: 'agent-end', id: fresh.id, agent: by, kind: 'review', outcome: r.outcome });
        if (r.outcome === 'cap') continue;
        if (r.outcome !== 'done') break;
        const { verdict, job } = parseTogether(r.response, ids);
        const failed = checks.filter((c) => /^`.*`: FAIL/s.test(c));
        if (verdict === 'PASS' && !failed.length) return say('pass', r.response);
        const points = failed.length ? `\n\nThese checks fail on the combined work:\n${failed.join('\n')}` : '';
        const review = `${r.response.replace(/VERDICT:\s*PASS/i, 'VERDICT: CHANGES')}${points}`;
        if (!last) {
          say('fixing', review);
          const fixed = await makeLastFixes(done, job, review, from);
          if (fixed) return await checkTogether(fixed, review);
        }
        return blame(job, review);
      }
      say('unfinished');
    } catch {
      say('unfinished'); // stopped, or git failed: the jobs themselves are fine
    } finally {
      await discardWorktree(repo, ref);
    }
  };

  delete plan.together;
  const started = Date.now();
  const going = new Map<string, Promise<void>>();
  const start = (s: Subtask) =>
    runOne(s)
      .catch((e: Error) => {
        if (s.status === 'reviewed') return; // an extra fix that didn't finish: the job is back as it was
        if (opts.signal?.aborted) setStatus(s, 'held', 'stopped before it finished');
        else setStatus(s, 'failed', e.message);
      })
      .finally(() => going.delete(s.id));
  /** Finished jobs the user asked a change for since: they get one more round. */
  const wanted = () => plan.subtasks.filter((s) => s.status === 'reviewed' && newAsks(s).length);
  /** Something the user asked for since can start now. */
  const due = () => wanted().length > 0 || nextWave(plan).some((s) => !going.has(s.id));
  const holdRest = () => {
    for (const s of plan.subtasks) if (s.status === 'planned') setStatus(s, 'held', opts.signal?.aborted ? 'stopped before it started' : 'waiting on an earlier subtask');
  };
  const goOn = async () => {
    while (!opts.signal?.aborted) {
      for (const s of wanted()) {
        s.fixing = s.owner;
        setStatus(s, 'planned');
      }
      // The last fixes were made on top of the other jobs as they were. If one of those runs again, they no longer fit.
      const last = plan.subtasks.find((s) => s.last && s.status !== 'merged' && !going.has(s.id));
      if (last && plan.subtasks.some((s) => !s.last && s.status === 'planned')) await dropLast(last);
      for (const s of nextWave(plan)) if (!going.has(s.id)) going.set(s.id, start(s));
      if (!going.size) break;
      // Look again twice a second: the user may have handed a held job over (handOver) or asked for a change (askChange).
      await Promise.race([...going.values(), new Promise((r) => setTimeout(r, 500))]);
    }
    await Promise.all(going.values());
    // Anything still planned can't start (its dependency failed or was held).
    holdRest();
    await checkTogether();
  };
  do await goOn();
  while (due() && !opts.signal?.aborted); // asked for during the check of all jobs together
  holdRest();
  for (const s of wanted()) if (dropNewAsks(s)) emit({ type: 'message', text: `The change you asked for on “${s.title}” was not made, because the run was stopped.` });
  plan.tookMs = (plan.tookMs ?? 0) + Date.now() - started;
  savePlan(repo, plan);
  return plan;
}

/** Run the held and failed subtasks again, from scratch. Jobs waiting on a failed one can't start without it. Finished work is left alone. */
export async function resumeHeld(dir: string, plan: Plan, opts: EngineOptions = {}): Promise<Plan> {
  return rerunJobs(dir, plan, { ids: plan.subtasks.filter((s) => s.status === 'held' || s.status === 'failed').map((s) => s.id) }, opts);
}

/**
 * Run some jobs of a finished run again, with the other agent if `owner` says so. A job that was reviewed gets one more
 * fix round on top of its work; any other job starts from scratch. Merged jobs are left alone. With a message, the jobs
 * are changed as it says, and merged ones by a new job on top.
 */
export async function rerunJobs(dir: string, plan: Plan, which: { ids: string[]; owner?: Owner; message?: string }, opts: EngineOptions = {}): Promise<Plan> {
  const { repo } = await preflight(dir);
  if (which.owner) checkOwner(plan, which.owner);
  const { message } = which;
  const ids = message === undefined ? which.ids : which.ids.map((id) => askChange(repo, plan, id, message).id);
  for (const s of plan.subtasks) {
    if (!ids.includes(s.id) || s.status === 'merged') continue;
    if (s.status === 'reviewed') {
      s.fixing = s.owner;
      s.status = 'planned';
    } else await startOver(repo, plan, s);
    s.owner = which.owner ?? s.owner;
  }
  return runAll(repo, plan, opts);
}

/** Gate 2: merge the subtasks the user approved, each after the ones it builds on. Stops at the first conflict. Never pushes. */
export async function mergeApproved(dir: string, plan: Plan, ids: string[]): Promise<void> {
  const { repo, base } = await preflight(dir);
  if (base !== plan.base) throw new Error(`This run started from ${plan.base}, but the project is on ${base} now. Switch to ${plan.base} to merge it.`);
  const chosen = plan.subtasks.filter((s) => s.status === 'reviewed' && ids.includes(s.id));
  for (const s of chosen) {
    // Its branch holds the work it started from, so merging it would bring that in unasked.
    const under = plan.subtasks.find((d) => s.dependsOn.includes(d.id) && d.status !== 'merged' && !chosen.includes(d));
    if (under) throw new Error(`“${s.title}” builds on “${under.title}”, so it can't be merged without it. Tick that job too, or untick this one.`);
  }
  for (const s of waves(plan.subtasks).flat()) {
    if (!chosen.includes(s)) continue;
    s.commit = await merge(repo, jobRef(plan, s.id), `Merge ${s.id}: ${s.title}`);
    await removeWorktree(repo, jobRef(plan, s.id));
    s.status = 'merged';
    savePlan(repo, plan);
  }
}
