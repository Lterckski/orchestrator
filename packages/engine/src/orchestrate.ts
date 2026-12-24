import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runAgy } from './agy.js';
import { runClaude } from './claude.js';
import { runShell } from './proc.js';
import { addWorktree, commitAll, diffAgainst, discardWorktree, merge, preflight, removeWorktree, stateDirOf, tracksStateDir } from './git.js';
import { AGENT_NAMES, nextWave, renderPlanMd, validatePlan, type Owner, type Plan, type Subtask } from './plan.js';
import { extractJson, fixBrief, parseVerdict, planPrompt, reviewPrompt, taskBrief, type ChatTurn } from './prompts.js';
import { STEPS_FILE, actionOf, parseSteps, type Step } from './progress.js';
import type { AgentResult, AgentSettings } from './types.js';
import { noteGoal } from './projects.js';

export type EngineEvent =
  | { type: 'status'; id: string; status: Subtask['status']; note?: string }
  | { type: 'agent-start'; id: string; agent: Owner; kind: 'task' | 'review' | 'fix' }
  | { type: 'agent-end'; id: string; agent: Owner; kind: 'task' | 'review' | 'fix'; outcome: AgentResult['outcome']; verdict?: 'PASS' | 'CHANGES' }
  /** What a running agent is doing now, and its step list (empty for reviews, and until the job writes one). */
  | { type: 'progress'; id: string; agent: Owner; kind: 'task' | 'review' | 'fix'; action: string; steps: Step[] }
  | { type: 'held'; agent: Owner; reason: string }
  | { type: 'message'; text: string };

export interface EngineOptions {
  claudeBin?: string;
  agyBin?: string;
  /** Model and effort per agent, as the user picked them. */
  agents?: Partial<Record<Owner, AgentSettings>>;
  onEvent?: (e: EngineEvent) => void;
  /** Asked before merging finished subtasks that a later wave needs. Return false to stop there. */
  approveMergeBetweenWaves?: (ids: string[]) => Promise<boolean>;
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
const jobRef = (plan: Plan, id: string) => (plan.run ? `${plan.run}/${id}` : id);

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
    for (const s of plan.subtasks)
      if (s.status === 'working' || s.status === 'planned') {
        s.status = 'held';
        s.note = 'cut off before it finished';
      }
  return plan;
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
  if (plan.only && owner !== plan.only) throw new Error(`This plan uses ${AGENT_NAMES[plan.only]} only.`);
  job.owner = owner;
  savePlan(repo, plan);
  return plan;
}

/** A job's step list as it stands. Empty when the job hasn't written one. */
function readSteps(worktree: string): Step[] {
  try {
    return parseSteps(readFileSync(join(worktree, STEPS_FILE), 'utf8'));
  } catch {
    return [];
  }
}

/** Run every wave of an approved plan: jobs in parallel, then cross-review, one fix round. Never merges into the base without asking. */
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

  const run = async (agent: Owner, s: Subtask, worktree: string, prompt: string, job: 'task' | 'review' | 'fix') => {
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
    const r =
      agent === 'agy'
        ? await runAgy({ id, worktree, prompt, stateDir: state, kind, allowCommand, onLine, bin: opts.agyBin, settings: opts.agents?.agy, signal: opts.signal })
        : await runClaude({ id, worktree, prompt, stateDir: state, kind, allowCommand, onLine, bin: opts.claudeBin, settings: opts.agents?.claude, signal: opts.signal });
    if (r.outcome === 'stopped') opts.signal?.throwIfAborted();
    if (r.outcome === 'cap' && !capped[agent]) {
      capped[agent] = true;
      emit({ type: 'held', agent, reason: `${agent} hit its usage limit. Its jobs that haven't started are on hold${plan.only ? '' : '; the other side keeps going'}.` });
    }
    return r;
  };

  const doneCheck = async (s: Subtask, wt: string) => {
    if (!s.doneCheck) return 'review only';
    const r = await runShell(s.doneCheck, { cwd: wt, timeoutMs: 15 * 60_000, signal: opts.signal });
    opts.signal?.throwIfAborted();
    const tail = (r.stdout + r.stderr).trim().split('\n').slice(-15).join('\n');
    return r.code === 0 ? `pass\n${tail}` : `FAIL (exit ${r.code})\n${tail}`;
  };

  const collectHandoff = (s: Subtask, wt: string) => {
    rmSync(join(wt, STEPS_FILE), { recursive: true, force: true }); // only for watching: never part of the change
    const from = join(wt, 'HANDOFF.md');
    const to = join(files, 'handoffs', `${s.id}.md`);
    if (existsSync(from)) renameSync(from, to);
    return existsSync(to) ? readFileSync(to, 'utf8') : '';
  };

  const review = async (s: Subtask, wt: string, check: string, handoff: string) => {
    const other: Owner = s.owner === 'claude' ? 'agy' : 'claude';
    const reviewer: Owner = plan.only ?? (capped[other] ? s.owner : other);
    const prompt = reviewPrompt(s, { diff: await diffAgainst(repo, plan.base, jobRef(plan, s.id)), checkResult: check, handoff });
    writeFileSync(join(files, 'reviews', `${s.id}.prompt.md`), prompt);
    emit({ type: 'agent-start', id: s.id, agent: reviewer, kind: 'review' });
    const r = await run(reviewer, s, wt, prompt, 'review');
    // No answer is no verdict: there is nothing to fix, and it must not look like a pass.
    const verdict = r.outcome === 'done' ? parseVerdict(r.response) : undefined;
    writeFileSync(join(files, 'reviews', `${s.id}.md`), r.outcome === 'done' ? r.response : `(review did not finish: ${r.outcome})`);
    emit({ type: 'agent-end', id: s.id, agent: reviewer, kind: 'review', outcome: r.outcome, verdict });
    return { verdict, reviewer, text: r.response };
  };

  const runOne = async (s: Subtask) => {
    if (capped[s.owner]) return setStatus(s, 'held', `${s.owner} usage limit`);
    const wt = await addWorktree(repo, jobRef(plan, s.id), plan.base);
    const brief = taskBrief(s, wt);
    writeFileSync(join(files, 'tasks', `${s.id}.md`), brief);
    setStatus(s, 'working');
    emit({ type: 'agent-start', id: s.id, agent: s.owner, kind: 'task' });
    const r = await run(s.owner, s, wt, brief, 'task');
    emit({ type: 'agent-end', id: s.id, agent: s.owner, kind: 'task', outcome: r.outcome });
    if (r.outcome === 'cap') return setStatus(s, 'held', `${s.owner} usage limit`);
    if (r.outcome === 'failed') return setStatus(s, 'failed', r.denied ? 'it was refused a command it needed' : 'the agent failed; see orchestrator/runs');

    let handoff = collectHandoff(s, wt);
    let check = await doneCheck(s, wt);
    if (!(await commitAll(wt, `${s.id}: ${s.title}`))) return setStatus(s, 'failed', 'no changes');
    let rv = await review(s, wt, check, handoff);

    if (rv.verdict === 'CHANGES' && !capped[s.owner]) {
      const fix = fixBrief(s, wt, rv.text);
      writeFileSync(join(files, 'tasks', `${s.id}.fix.md`), fix);
      emit({ type: 'agent-start', id: s.id, agent: s.owner, kind: 'fix' });
      const f = await run(s.owner, s, wt, fix, 'fix');
      emit({ type: 'agent-end', id: s.id, agent: s.owner, kind: 'fix', outcome: f.outcome });
      handoff = collectHandoff(s, wt) || handoff;
      check = await doneCheck(s, wt);
      if (await commitAll(wt, `${s.id}: fixes from review`)) rv = await review(s, wt, check, handoff);
    }
    setStatus(s, 'reviewed', `${rv.reviewer} review${rv.verdict ? `: ${rv.verdict}` : ' did not finish'}; check: ${check.split('\n')[0]}`);
  };

  while (!opts.signal?.aborted) {
    const wave = nextWave(plan);
    if (wave.length) {
      await Promise.all(wave.map((s) => runOne(s).catch((e: Error) => (opts.signal?.aborted ? setStatus(s, 'held', 'stopped before it finished') : setStatus(s, 'failed', e.message)))));
      continue;
    }
    // Later subtasks wait for reviewed work they depend on. That work must be merged first, with the user's yes.
    const needed = plan.subtasks.filter(
      (s) => s.status === 'reviewed' && plan.subtasks.some((t) => t.status === 'planned' && t.dependsOn.includes(s.id)),
    );
    if (!needed.length || !opts.approveMergeBetweenWaves || !(await opts.approveMergeBetweenWaves(needed.map((s) => s.id)))) break;
    await mergeApproved(repo, plan, needed.map((s) => s.id));
  }
  // Anything still planned can't start (its dependency failed, was held or wasn't merged).
  for (const s of plan.subtasks) if (s.status === 'planned') setStatus(s, 'held', opts.signal?.aborted ? 'stopped before it started' : 'waiting on an earlier subtask');
  return plan;
}

/** Run the held and failed subtasks again, from scratch. Jobs waiting on a failed one can't start without it. Finished work is left alone. */
export async function resumeHeld(dir: string, plan: Plan, opts: EngineOptions = {}): Promise<Plan> {
  const { repo } = await preflight(dir);
  for (const s of plan.subtasks) {
    if (s.status !== 'held' && s.status !== 'failed') continue;
    await discardWorktree(repo, jobRef(plan, s.id));
    s.status = 'planned';
    delete s.note;
  }
  savePlan(repo, plan);
  return runAll(repo, plan, opts);
}

/** Gate 2: merge the subtasks the user approved, in plan order. Stops at the first conflict. Never pushes. */
export async function mergeApproved(dir: string, plan: Plan, ids: string[]): Promise<void> {
  const { repo, base } = await preflight(dir);
  if (base !== plan.base) throw new Error(`This run started from ${plan.base}, but the project is on ${base} now. Switch to ${plan.base} to merge it.`);
  for (const s of plan.subtasks) {
    if (!ids.includes(s.id) || s.status !== 'reviewed') continue;
    await merge(repo, jobRef(plan, s.id), `Merge ${s.id}: ${s.title}`);
    await removeWorktree(repo, jobRef(plan, s.id));
    s.status = 'merged';
    savePlan(repo, plan);
  }
}
