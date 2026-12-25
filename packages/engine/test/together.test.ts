import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makePlan, mergeApproved, openRun, rerunJobs, runAll, runDirOf } from '../src/orchestrate.js';
import { setup, two } from './agents.js';

const start = async (s: ReturnType<typeof setup>, more = {}) => runAll(s.repo, await makePlan(s.repo, 'g', s.opts), { ...s.opts, ...more });

describe('all jobs together', () => {
  it('checks the finished jobs combined, before any merge, and leaves nothing behind', async () => {
    const s = setup(two);
    const plan = await start(s);
    expect(plan.together).toMatchObject({ state: 'pass', by: 'claude', ids: ['t1', 't2'] });
    const seen = readFileSync(join(s.bins, 'together.files'), 'utf8');
    expect(seen).toContain('t1.txt');
    expect(seen).toContain('t2.txt');
    expect(existsSync(join(s.repo, 't1.txt'))).toBe(false);
    expect(execFileSync('git', ['branch'], { cwd: s.repo, encoding: 'utf8' })).not.toContain('/all');
    await mergeApproved(s.repo, plan, ['t1', 't2']);
    expect((await openRun(s.repo, plan.run!)).together?.state).toBe('pass');
  });

  it('puts what does not fit on the job that has to change, and checks again after its fix', async () => {
    const s = setup(two);
    writeFileSync(join(s.bins, 'together'), 'VERDICT: CHANGES\\\\nJOB: t1\\\\n1. wrong name');
    const plan = await start(s);
    expect(plan.together).toMatchObject({ state: 'changes', review: expect.stringContaining('wrong name') });
    expect(plan.subtasks.map((x) => x.note)).toEqual([expect.stringMatching(/^claude review: CHANGES; check: pass/), expect.stringMatching(/PASS/)]);
    expect(readFileSync(join(runDirOf(s.repo, plan), 'reviews/t1.md'), 'utf8')).toContain('wrong name');
    rmSync(join(s.bins, 'together'));
    await rerunJobs(s.repo, plan, { ids: ['t1'] }, s.opts);
    expect(readFileSync(join(runDirOf(s.repo, plan), 'tasks/t1.fix.md'), 'utf8')).toContain('wrong name');
    expect(plan.together?.state).toBe('pass');
    expect(plan.subtasks[0].note).toMatch(/PASS/);
  });

  it("fails when a job's check no longer passes on the combined work, whatever the reviewer says", async () => {
    const s = setup([two[0], { ...two[1], doneCheck: '! test -f t1.txt' }]); // passes alone, not beside t1
    const plan = await start(s);
    expect(plan.together).toMatchObject({ state: 'changes', review: expect.stringContaining('! test -f t1.txt') });
    expect(plan.subtasks[1].note).toMatch(/CHANGES/);
  });

  it('includes jobs merged between waves', async () => {
    const s = setup([two[0], { ...two[1], dependsOn: ['t1'] }]);
    expect((await start(s, { approveMergeBetweenWaves: async () => true })).together).toMatchObject({ state: 'pass', ids: ['t1', 't2'] });
  });

  it('is done by Antigravity when Claude is out', async () => {
    const s = setup([{ ...two[0], owner: 'agy' }, two[1], { ...two[0], id: 't3', files: ['t3.txt'] }]);
    writeFileSync(join(s.bins, 'claude.cap'), '');
    expect((await start(s)).together).toMatchObject({ state: 'pass', by: 'agy', ids: ['t1', 't2'] });
  });

  it('never calls an unfinished check a pass', async () => {
    const s = setup([{ ...two[0], owner: 'agy' }, two[1]]);
    writeFileSync(join(s.bins, 'claude.refused'), '');
    expect((await start(s)).together?.state).toBe('unfinished');
  });

  it('is skipped when fewer than two jobs are done', async () => {
    const s = setup(two);
    writeFileSync(join(s.bins, 'agy.cap'), '');
    expect((await start(s)).together).toBeUndefined();
  });
});
