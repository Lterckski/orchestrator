import { describe, it, expect } from 'vitest';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makePlan, runAll, rerunJobs, handOver, openRun, runDirOf, savePlan, type EngineEvent } from '../src/orchestrate.js';
import { jobFiles } from '../src/diff.js';
import { type Plan, type Subtask } from '../src/plan.js';
import { setup, two } from './agents.js';

const job = (id: string, more: Partial<Subtask> = {}): Subtask => ({ id, title: id, owner: 'claude', files: [`${id}.txt`], dependsOn: [], doneCheck: null, status: 'planned', ...more });
const planOf = (...subtasks: Subtask[]): Plan => ({ goal: 'g', base: 'main', baseSha: '', subtasks });

describe('fixing and handing over', () => {
  it('runs only the asked job again, with the other agent', async () => {
    const { repo, bins, opts } = setup([...two, { ...two[1], id: 't3', files: ['t3.txt'] }]);
    writeFileSync(join(bins, 'agy.cap'), '');
    const plan = await runAll(repo, await makePlan(repo, 'g', opts), opts);
    expect(plan.subtasks.map((s) => s.status)).toEqual(['reviewed', 'held', 'held']);
    rmSync(join(bins, 'agy.cap'));
    await rerunJobs(repo, plan, { ids: ['t2'], owner: 'claude' }, opts);
    expect(plan.subtasks.map((s) => [s.owner, s.status])).toEqual([['claude', 'reviewed'], ['claude', 'reviewed'], ['agy', 'held']]);
    expect(plan.subtasks[2].note).toMatch(/usage limit/);
  });

  it('asks for one more fix on top of the reviewed work, and keeps the review before it', async () => {
    const { repo, bins, opts } = setup(two);
    writeFileSync(join(bins, 'agy.changes'), ''); // never happy
    const plan = await runAll(repo, await makePlan(repo, 'g', opts), opts);
    expect(plan.subtasks[0].note).toMatch(/agy review: CHANGES/);
    rmSync(join(bins, 'agy.changes'));
    await rerunJobs(repo, plan, { ids: ['t1'] }, opts);
    expect(plan.subtasks[0]).toMatchObject({ status: 'reviewed', note: expect.stringMatching(/agy review: PASS/) });
    expect(plan.subtasks[0]).not.toHaveProperty('fixing');
    expect((await jobFiles(repo, plan, 't1')).files[0].add).toBe(3); // first try, automatic fix, this fix
    expect(readFileSync(join(runDirOf(repo, plan), 'reviews/t1.before.md'), 'utf8')).toContain('CHANGES');
  });

  it('leaves reviewed work as it was when the fix cannot finish, is stopped, or the app quits', async () => {
    const { repo, bins, opts } = setup(two);
    writeFileSync(join(bins, 'agy.changes'), '');
    const plan = await runAll(repo, await makePlan(repo, 'g', opts), opts);
    const before = { ...plan.subtasks[0] };
    writeFileSync(join(bins, 'claude.cap'), '');
    const events: EngineEvent[] = [];
    await rerunJobs(repo, plan, { ids: ['t1'] }, { ...opts, onEvent: (e) => events.push(e) });
    expect(plan.subtasks[0]).toEqual(before);
    expect(events).toContainEqual({ type: 'message', text: 'The fix for “one” did not finish. The work is as it was.' });
    rmSync(join(bins, 'claude.cap'));

    writeFileSync(join(bins, 'agy.delay'), '20');
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 700);
    await rerunJobs(repo, plan, { ids: ['t1'], owner: 'agy' }, { ...opts, signal: stop.signal });
    expect(plan.subtasks[0]).toEqual(before);

    plan.subtasks[0] = { ...before, status: 'working', fixing: 'claude', owner: 'agy' };
    savePlan(repo, plan);
    expect((await openRun(repo, plan.run!)).subtasks[0]).toEqual(before);
  }, 15_000);

  it('reviews again, without a fix, when the last review did not finish', async () => {
    const { repo, bins, opts } = setup(two);
    writeFileSync(join(bins, 'agy.refused'), '');
    const plan = await runAll(repo, await makePlan(repo, 'g', opts), opts);
    rmSync(join(bins, 'agy.refused'));
    await rerunJobs(repo, plan, { ids: ['t1'] }, opts);
    expect(plan.subtasks[0].note).toMatch(/agy review: PASS/);
    expect(readFileSync(join(bins, 'claude.done'), 'utf8').trim()).toBe('t1');
  });

  it('hands a held job over while the run is still going', async () => {
    const { repo, bins, opts } = setup(two);
    writeFileSync(join(bins, 'agy.cap'), '');
    writeFileSync(join(bins, 'claude.delay'), '2');
    const plan = await makePlan(repo, 'g', opts);
    const order: string[] = [];
    await runAll(repo, plan, {
      ...opts,
      onEvent: (e) => {
        if (e.type === 'agent-start' || e.type === 'agent-end') order.push(`${e.type} ${e.id} ${e.agent} ${e.kind}`);
        if (e.type === 'status' && e.id === 't2' && e.status === 'held') void handOver(repo, plan, 't2', 'claude');
      },
    });
    expect(plan.subtasks.map((s) => [s.owner, s.status])).toEqual([['claude', 'reviewed'], ['claude', 'reviewed']]);
    expect(order.indexOf('agent-start t2 claude task')).toBeLessThan(order.indexOf('agent-end t1 claude task')); // it didn't wait for t1
  }, 15_000);

  it('refuses to hand over a job that is running, or in a one-agent plan', async () => {
    const { repo } = setup(two);
    await expect(handOver(repo, planOf(job('t1', { status: 'working' })), 't1', 'agy')).rejects.toThrow(/on hold/);
    await expect(handOver(repo, { ...planOf(job('t1', { status: 'held' })), only: 'claude' }, 't1', 'agy')).rejects.toThrow(/Claude only/);
  });

  it('keeps how long the agents worked', async () => {
    const { repo, opts } = setup(two);
    const plan = await runAll(repo, await makePlan(repo, 'g', opts), opts);
    expect(plan.tookMs).toBeGreaterThan(0);
    expect((await openRun(repo, plan.run!)).tookMs).toBe(plan.tookMs);
  });
});
