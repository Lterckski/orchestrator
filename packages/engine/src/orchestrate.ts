import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runAgy } from './agy.js';
import { runClaude } from './claude.js';
import { runShell } from './proc.js';
import { addWorktree, commitAll, diffAgainst, discardWorktree, merge, preflight, removeWorktree, stateDirOf } from './git.js';
import { nextWave, renderPlanMd, validatePlan, type Owner, type Plan, type Subtask } from './plan.js';
import { extractJson, fixBrief, parseVerdict, planPrompt, reviewPrompt, taskBrief } from './prompts.js';
import type { AgentResult, AgentSettings } from './types.js';
import { noteGoal } from './projects.js';

export type EngineEvent =
  | { type: 'status'; id: string; status: Subtask['status']; note?: string }
  | { type: 'agent-start'; id: string; agent: Owner; kind: 'task' | 'review' | 'fix' }
  | { type: 'agent-end'; id: string; agent: Owner; kind: 'task' | 'review' | 'fix'; outcome: AgentResult['outcome']; verdict?: 'PASS' | 'CHANGES' }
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
}

const stateFiles = (repo: string) => {
  const state = stateDirOf(repo);
  for (const d of ['tasks', 'handoffs', 'reviews', 'runs', 'worktrees']) mkdirSync(join(state, d), { recursive: true });
  return state;
};

export function savePlan(repo: string, plan: Plan): void {
  const state = stateFiles(repo);
  writeFileSync(join(state, 'plan.json'), JSON.stringify(plan, null, 2));
  writeFileSync(join(state, 'plan.md'), renderPlanMd(plan));
}

export function loadPlan(repo: string): Plan {
  return JSON.parse(readFileSync(join(stateDirOf(repo), 'plan.json'), 'utf8')) as Plan;
}

/** Gate 1 input: ask Claude (read-only) for a plan, check it, save it. Starts nothing. */
export async function makePlan(dir: string, goal: string, opts: EngineOptions = {}): Promise<Plan> {
  const { repo, base, baseSha } = await preflight(dir);
  const state = stateFiles(repo);
  const r = await runClaude({ id: 'plan', worktree: repo, prompt: planPrompt(goal), stateDir: state, kind: 'plan', bin: opts.claudeBin, settings: opts.agents?.claude });
  if (r.outcome !== 'done') throw new Error(r.outcome === 'cap' ? 'Claude has hit its usage limit, so it cannot plan right now.' : `Planning failed: ${r.response || r.rawErr.trim() || 'no answer'}`);
  const { plan, errors } = validatePlan(extractJson(r.response), { base, baseSha });
  if (!plan) throw new Error(`The plan has problems:\n- ${errors.join('\n- ')}`);
  plan.goal = goal;
  savePlan(repo, plan);
  noteGoal(repo, goal);
  return plan;
}

/** Run every wave of an approved plan: jobs in parallel, then cross-review, one fix round. Never merges into the base without asking. */
export async function runAll(dir: string, plan: Plan, opts: EngineOptions = {}): Promise<Plan> {
  const { repo } = await preflight(dir);
  const state = stateFiles(repo);
  const emit = opts.onEvent ?? (() => {});
  const capped: Record<Owner, boolean> = { claude: false, agy: false };

  const setStatus = (s: Subtask, status: Subtask['status'], note?: string) => {
    s.status = status;
    if (note) s.note = note;
    savePlan(repo, plan);
    emit({ type: 'status', id: s.id, status, note });
  };

  const run = async (agent: Owner, id: string, worktree: string, prompt: string, kind: 'task' | 'review', allowCommand?: string) => {
    const r =
      agent === 'agy'
        ? await runAgy({ id, worktree, prompt, stateDir: state, kind, allowCommand, bin: opts.agyBin, settings: opts.agents?.agy })
        : await runClaude({ id, worktree, prompt, stateDir: state, kind, allowCommand, bin: opts.claudeBin, settings: opts.agents?.claude });
    if (r.outcome === 'cap' && !capped[agent]) {
      capped[agent] = true;
      emit({ type: 'held', agent, reason: `${agent} hit its usage limit. Its jobs that haven't started are on hold; the other side keeps going.` });
    }
    return r;
  };

  const doneCheck = async (s: Subtask, wt: string) => {
    if (!s.doneCheck) return 'review only';
    const r = await runShell(s.doneCheck, { cwd: wt, timeoutMs: 15 * 60_000 });
    const tail = (r.stdout + r.stderr).trim().split('\n').slice(-15).join('\n');
    return r.code === 0 ? `pass\n${tail}` : `FAIL (exit ${r.code})\n${tail}`;
  };

  const collectHandoff = (s: Subtask, wt: string) => {
    const from = join(wt, 'HANDOFF.md');
    const to = join(state, 'handoffs', `${s.id}.md`);
    if (existsSync(from)) renameSync(from, to);
    return existsSync(to) ? readFileSync(to, 'utf8') : '';
  };

  const review = async (s: Subtask, wt: string, check: string, handoff: string) => {
    const other: Owner = s.owner === 'claude' ? 'agy' : 'claude';
    const reviewer: Owner = capped[other] ? s.owner : other;
    const prompt = reviewPrompt(s, { diff: await diffAgainst(repo, plan.base, s.id), checkResult: check, handoff });
    writeFileSync(join(state, 'reviews', `${s.id}.prompt.md`), prompt);
    emit({ type: 'agent-start', id: s.id, agent: reviewer, kind: 'review' });
    const r = await run(reviewer, s.id, wt, prompt, 'review');
    const verdict = r.outcome === 'done' ? parseVerdict(r.response) : 'CHANGES';
    writeFileSync(join(state, 'reviews', `${s.id}.md`), r.outcome === 'done' ? r.response : `(review did not finish: ${r.outcome})`);
    emit({ type: 'agent-end', id: s.id, agent: reviewer, kind: 'review', outcome: r.outcome, verdict });
    return { verdict, reviewer, text: r.response };
  };

  const runOne = async (s: Subtask) => {
    if (capped[s.owner]) return setStatus(s, 'held', `${s.owner} usage limit`);
    const wt = await addWorktree(repo, s.id, plan.base);
    const brief = taskBrief(s, wt);
    writeFileSync(join(state, 'tasks', `${s.id}.md`), brief);
    setStatus(s, 'working');
    emit({ type: 'agent-start', id: s.id, agent: s.owner, kind: 'task' });
    const r = await run(s.owner, s.id, wt, brief, 'task', s.doneCheck ?? undefined);
    emit({ type: 'agent-end', id: s.id, agent: s.owner, kind: 'task', outcome: r.outcome });
    if (r.outcome === 'cap') return setStatus(s, 'held', `${s.owner} usage limit`);
    if (r.outcome === 'failed') return setStatus(s, 'failed', r.denied ? 'it was refused a command it needed' : 'the agent failed; see orchestrator/runs');

    let handoff = collectHandoff(s, wt);
    let check = await doneCheck(s, wt);
    if (!(await commitAll(wt, `${s.id}: ${s.title}`))) return setStatus(s, 'failed', 'no changes');
    let rv = await review(s, wt, check, handoff);

    if (rv.verdict === 'CHANGES' && !capped[s.owner]) {
      const fix = fixBrief(s, wt, rv.text);
      writeFileSync(join(state, 'tasks', `${s.id}.fix.md`), fix);
      emit({ type: 'agent-start', id: s.id, agent: s.owner, kind: 'fix' });
      const f = await run(s.owner, `${s.id}-fix`, wt, fix, 'task', s.doneCheck ?? undefined);
      emit({ type: 'agent-end', id: s.id, agent: s.owner, kind: 'fix', outcome: f.outcome });
      handoff = collectHandoff(s, wt) || handoff;
      check = await doneCheck(s, wt);
      if (await commitAll(wt, `${s.id}: fixes from review`)) rv = await review(s, wt, check, handoff);
    }
    setStatus(s, 'reviewed', `${rv.reviewer} review: ${rv.verdict}; check: ${check.split('\n')[0]}`);
  };

  for (;;) {
    const wave = nextWave(plan);
    if (wave.length) {
      await Promise.all(wave.map((s) => runOne(s).catch((e: Error) => setStatus(s, 'failed', e.message))));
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
  for (const s of plan.subtasks) if (s.status === 'planned') setStatus(s, 'held', 'waiting on an earlier subtask');
  return plan;
}

/** Run the held subtasks again, from scratch, once usage has refilled. Finished work is left alone. */
export async function resumeHeld(dir: string, plan: Plan, opts: EngineOptions = {}): Promise<Plan> {
  const { repo } = await preflight(dir);
  for (const s of plan.subtasks) {
    if (s.status !== 'held') continue;
    await discardWorktree(repo, s.id);
    s.status = 'planned';
    delete s.note;
  }
  savePlan(repo, plan);
  return runAll(repo, plan, opts);
}

/** Gate 2: merge the subtasks the user approved, in plan order. Stops at the first conflict. Never pushes. */
export async function mergeApproved(dir: string, plan: Plan, ids: string[]): Promise<void> {
  const { repo } = await preflight(dir);
  for (const s of plan.subtasks) {
    if (!ids.includes(s.id) || s.status !== 'reviewed') continue;
    await merge(repo, s.id, `Merge ${s.id}: ${s.title}`);
    await removeWorktree(repo, s.id);
    s.status = 'merged';
    savePlan(repo, plan);
  }
}
