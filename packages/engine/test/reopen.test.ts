import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makePlan, planOrReply, runAll, resumeHeld, mergeApproved, savePlan, openRun, runDirOf } from '../src/orchestrate.js';
import { readGoals } from '../src/projects.js';
import { setup, two } from './agents.js';

const statuses = (p: { subtasks: { status: string }[] }) => p.subtasks.map((s) => s.status);

describe('reopening a past run', () => {
  it('keeps each run apart, so the older one can still be read and merged after a newer one ran', async () => {
    const { repo, opts } = setup(two);
    const first = await runAll(repo, await makePlan(repo, 'first', opts), opts);
    const second = await runAll(repo, await makePlan(repo, 'second', opts), opts);
    expect(statuses(second)).toEqual(['reviewed', 'reviewed']); // the first run's branches don't get in the way
    expect(readGoals(repo).map((g) => [g.goal, g.run])).toEqual([['second', second.run], ['first', first.run]]);

    writeFileSync(join(runDirOf(repo, second), 'reviews/t1.md'), 'second review');
    const old = await openRun(repo, first.run!);
    expect(old).toEqual(first);
    expect(readFileSync(join(runDirOf(repo, old), 'reviews/t1.md'), 'utf8')).toContain('VERDICT: PASS');

    await mergeApproved(repo, old, ['t1']);
    expect(existsSync(join(repo, 't1.txt'))).toBe(true);
    expect(statuses(await openRun(repo, first.run!))).toEqual(['merged', 'reviewed']);
    expect(statuses(await openRun(repo, second.run!))).toEqual(['reviewed', 'reviewed']);
  });

  it('keeps the same run when the planner changes the plan', async () => {
    const { repo, opts } = setup(two);
    const plan = await makePlan(repo, 'g', opts);
    const r = await planOrReply(repo, 'change it', { ...opts, current: plan });
    expect('plan' in r && r.plan.run).toBe(plan.run);
    expect(readGoals(repo)).toHaveLength(1);
  });

  it('puts jobs that were cut off on hold, so they can be resumed', async () => {
    const { repo, opts } = setup(two);
    const plan = await makePlan(repo, 'g', opts);
    expect(statuses(await openRun(repo, plan.run!))).toEqual(['planned', 'planned']); // never started: still a plan to approve
    plan.subtasks[0].status = 'working';
    savePlan(repo, plan);
    const old = await openRun(repo, plan.run!);
    expect(statuses(old)).toEqual(['held', 'held']);
    expect(statuses(await resumeHeld(repo, old, opts))).toEqual(['reviewed', 'reviewed']);
  });

  it('refuses names that are not runs, and runs that were not saved', async () => {
    const { repo } = setup(two);
    await expect(openRun(repo, '../../x')).rejects.toThrow(/saved/);
    await expect(openRun(repo, '20260101-000000')).rejects.toThrow(/saved/);
  });

  it('refuses run files that came with the repo instead of from this app', async () => {
    const { repo, opts } = setup(two);
    const plan = await makePlan(repo, 'g', opts);
    execFileSync('git', ['add', '-f', 'orchestrator/history'], { cwd: repo });
    await expect(openRun(repo, plan.run!)).rejects.toThrow(/part of the repo/);
  });

  it('refuses a saved plan whose job ids could leave the run folder', async () => {
    const { repo, opts } = setup(two);
    const plan = await makePlan(repo, 'g', opts);
    plan.subtasks[0].id = '../../x';
    savePlan(repo, plan);
    await expect(openRun(repo, plan.run!)).rejects.toThrow(/damaged/);
  });

  it('merges only into the branch the run started from', async () => {
    const { repo, opts } = setup(two);
    const plan = await runAll(repo, await makePlan(repo, 'g', opts), opts);
    execFileSync('git', ['checkout', '-q', '-b', 'other'], { cwd: repo });
    await expect(mergeApproved(repo, plan, ['t1'])).rejects.toThrow(/Switch to main/);
    expect(existsSync(join(repo, 't1.txt'))).toBe(false);
  });

  it('says so when the branch of an old job is gone, and copes with a missing worktree folder', async () => {
    const { repo, opts } = setup(two);
    const plan = await runAll(repo, await makePlan(repo, 'g', opts), opts);
    const wt = (id: string) => join(repo, 'orchestrator/worktrees', plan.run!, id);
    rmSync(wt('t1'), { recursive: true });
    await mergeApproved(repo, plan, ['t1']);
    expect(plan.subtasks[0].status).toBe('merged');
    execFileSync('git', ['worktree', 'remove', '--force', wt('t2')], { cwd: repo });
    execFileSync('git', ['branch', '-D', `orch/${plan.run}/t2`], { cwd: repo });
    await expect(mergeApproved(repo, plan, ['t2'])).rejects.toThrow(/no longer exists/);
  });

  it('still finishes a plan saved before runs had their own folder', async () => {
    const { repo, opts } = setup(two);
    const plan = await makePlan(repo, 'g', opts);
    delete plan.run;
    await runAll(repo, plan, opts);
    expect(existsSync(join(repo, 'orchestrator/reviews/t1.md'))).toBe(true);
    await mergeApproved(repo, plan, ['t1', 't2']);
    expect(existsSync(join(repo, 't2.txt'))).toBe(true);
  });
});
