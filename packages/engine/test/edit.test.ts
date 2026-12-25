import { describe, it, expect } from 'vitest';
import { existsSync } from 'node:fs';
import { makePlan, runAll, openRun, runDirOf, discardPlan } from '../src/orchestrate.js';
import { addJob, editJob, removeJob } from '../src/edit.js';
import { type Plan, type Subtask } from '../src/plan.js';
import { readGoals } from '../src/projects.js';
import { taskBrief } from '../src/prompts.js';
import { setup, two } from './agents.js';

const job = (id: string, more: Partial<Subtask> = {}): Subtask => ({ id, title: id, owner: 'claude', files: [`${id}.txt`], dependsOn: [], doneCheck: null, status: 'planned', ...more });
const planOf = (...subtasks: Subtask[]): Plan => ({ goal: 'g', base: 'main', baseSha: '', subtasks });
const chain = [two[0], { ...two[1], dependsOn: ['t1'] }];

describe('changing a plan by hand', () => {
  it('edits, adds and removes jobs, and saves the plan', async () => {
    const { repo, opts } = setup(chain);
    const plan = await makePlan(repo, 'g', opts);
    editJob(repo, plan, 't1', { title: ' New title ', files: ['x.ts', ''], doneCheck: ' ' });
    expect(plan.subtasks[0]).toMatchObject({ title: 'New title', files: ['x.ts'], doneCheck: null });
    addJob(repo, plan, 2, { title: 'More', owner: 'agy', files: [], doneCheck: 'npm test' });
    expect(plan.subtasks[2]).toMatchObject({ id: 't3', dependsOn: ['t1'], owner: 'agy', status: 'planned' });
    removeJob(repo, plan, 't1');
    expect(plan.subtasks.map((s) => [s.id, s.dependsOn])).toEqual([['t2', []], ['t3', []]]);
    expect((await openRun(repo, plan.run!)).subtasks).toEqual(plan.subtasks);
  });

  it('keeps the order around a removed job', () => {
    const { repo } = setup(two);
    const plan = planOf(job('t1'), job('t2', { dependsOn: ['t1'] }), job('t3', { dependsOn: ['t2'] }));
    removeJob(repo, plan, 't2');
    expect(plan.subtasks[1]).toMatchObject({ id: 't3', dependsOn: ['t1'] });
  });

  it('refuses an empty title, a clash over a file, the last job, a seventh job and a started plan', () => {
    const { repo } = setup(two);
    const plan = planOf(job('t1'), job('t2'));
    expect(() => editJob(repo, plan, 't1', { title: ' ', files: [], doneCheck: null })).toThrow(/title/);
    expect(() => editJob(repo, plan, 't1', { title: 'a', files: ['t2.txt'], doneCheck: null })).toThrow(/both change t2.txt/);
    expect(plan.subtasks[0].files).toEqual(['t1.txt']);
    removeJob(repo, plan, 't2');
    expect(() => removeJob(repo, plan, 't1')).toThrow(/only job/);
    for (let i = 0; i < 5; i++) addJob(repo, plan, 1, { title: 'x', owner: 'claude', files: [], doneCheck: null });
    expect(() => addJob(repo, plan, 1, { title: 'x', owner: 'claude', files: [], doneCheck: null })).toThrow(/6 jobs/);
    plan.subtasks[0].status = 'reviewed';
    expect(() => editJob(repo, plan, 't2', { title: 'a', files: [], doneCheck: null })).toThrow(/started/);
  });

  it('tells an agent to pick its own files when none are listed', () => {
    expect(taskBrief(job('t1', { files: [] }), '/w', planOf())).toContain('Files you may change: only the ones this task needs');
  });

  it('throws away a plan that never started, and only that', async () => {
    const { repo, opts } = setup(two);
    const keep = await runAll(repo, await makePlan(repo, 'keep', opts), opts);
    const plan = await makePlan(repo, 'drop', opts);
    discardPlan(repo, plan);
    expect(readGoals(repo).map((g) => g.goal)).toEqual(['keep']);
    expect(existsSync(runDirOf(repo, plan))).toBe(false);
    expect(() => discardPlan(repo, keep)).toThrow(/started/);
  });
});
