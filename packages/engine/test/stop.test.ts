import { describe, it, expect } from 'vitest';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makePlan, planOrReply, resumeHeld, runAll } from '../src/orchestrate.js';
import { readLedger } from '../src/ledger.js';
import { setup, two } from './agents.js';

const three = [...two, { id: 't3', title: 'three', owner: 'agy', files: ['t3.txt'], dependsOn: ['t1'], doneCheck: null }];

describe('stopping', () => {
  it.each(['claude', 'agy'] as const)('stops planning with %s and saves no plan', async (planner) => {
    const { repo, bins, opts } = setup(two);
    writeFileSync(join(bins, 'plan.delay'), '20');
    const stop = new AbortController();
    const start = Date.now();
    const planning = planOrReply(repo, 'g', { ...opts, planner, signal: stop.signal });
    setTimeout(() => stop.abort(), 500);
    await expect(planning).rejects.toThrow();
    expect(Date.now() - start).toBeLessThan(8000);
    expect(existsSync(join(repo, 'orchestrator/plan.json'))).toBe(false);
    expect(readLedger(join(repo, 'orchestrator')).map((l) => l.outcome)).toEqual(['stopped']);
  }, 15_000);

  it('stops a run: finished work stays ready, the rest goes on hold and can be resumed', async () => {
    const { repo, bins, opts } = setup(three);
    writeFileSync(join(bins, 'claude.delay'), '20');
    const plan = await makePlan(repo, 'g', opts);
    const stop = new AbortController();
    await runAll(repo, plan, { ...opts, signal: stop.signal, onEvent: (e) => e.type === 'status' && e.status === 'reviewed' && stop.abort() });
    expect(plan.subtasks.map((s) => [s.id, s.status])).toEqual([['t1', 'held'], ['t2', 'reviewed'], ['t3', 'held']]);
    expect(plan.subtasks[0].note).toBe('stopped before it finished');
    expect(plan.subtasks[2].note).toBe('stopped before it started');
    expect(existsSync(join(bins, 'claude.done'))).toBe(false);

    rmSync(join(bins, 'claude.delay'));
    await resumeHeld(repo, plan, { ...opts, approveMergeBetweenWaves: async () => true });
    expect(plan.subtasks.map((s) => s.status)).toEqual(['merged', 'reviewed', 'reviewed']);
  }, 15_000);

  it('stops a done-check that is running', async () => {
    const { repo, opts } = setup([{ ...two[0], doneCheck: 'touch checking && sleep 20' }, two[1]]);
    const plan = await makePlan(repo, 'g', opts);
    const stop = new AbortController();
    const start = Date.now();
    const run = runAll(repo, plan, { ...opts, signal: stop.signal });
    const checking = join(repo, 'orchestrator/worktrees', plan.run!, 't1/checking');
    const t = setInterval(() => existsSync(checking) && (clearInterval(t), stop.abort()), 50);
    await run;
    expect(plan.subtasks[0]).toMatchObject({ status: 'held', note: 'stopped before it finished' });
    expect(Date.now() - start).toBeLessThan(12_000);
  }, 25_000);
});
