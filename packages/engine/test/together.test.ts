import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { jobFiles } from '../src/diff.js';
import { makePlan, mergeApproved, openRun, rerunJobs, runAll, runDirOf, savePlan } from '../src/orchestrate.js';
import { setup, two } from './agents.js';

const start = async (s: ReturnType<typeof setup>, more = {}) => runAll(s.repo, await makePlan(s.repo, 'g', s.opts), { ...s.opts, ...more });

const found = 'VERDICT: CHANGES\\\\nJOB: t1\\\\n1. wrong name';
const branches = (s: ReturnType<typeof setup>) => execFileSync('git', ['branch'], { cwd: s.repo, encoding: 'utf8' });

describe('the last fixes', () => {
  it('fixes what the check of the whole found before the user is asked, as a job of its own on top of the others, and checks again', async () => {
    const s = setup(two);
    writeFileSync(join(s.bins, 'together-once'), found);
    const plan = await start(s);
    expect(plan.together).toMatchObject({ state: 'pass', by: 'agy', ids: ['t1', 't2', 't3'] }); // not checked by the agent that made the fixes
    expect(plan.subtasks[2]).toMatchObject({ id: 't3', last: true, owner: 'claude', dependsOn: ['t1', 't2'], status: 'reviewed', note: 'agy review: PASS; check: pass' });
    expect(plan.subtasks.slice(0, 2).map((x) => x.note)).toEqual([expect.stringMatching(/PASS/), expect.stringMatching(/PASS/)]);
    const brief = readFileSync(join(runDirOf(s.repo, plan), 'tasks/t3.md'), 'utf8');
    expect(brief).toContain('wrong name');
    expect(brief).toContain('- t2: two (t2.txt). Done, its files are in this folder.');
    // Its changes are its own, not the ones of the jobs below it.
    expect((await jobFiles(s.repo, plan, 't3')).files.map((f) => f.path)).toEqual(['t3.txt']);
    await expect(mergeApproved(s.repo, plan, ['t1', 't3'])).rejects.toThrow(/two/);
    expect(plan.subtasks[0].status).toBe('reviewed');
    await mergeApproved(s.repo, plan, ['t1', 't2', 't3']);
    expect(['t1.txt', 't2.txt', 't3.txt'].every((f) => existsSync(join(s.repo, f)))).toBe(true);
    expect((await jobFiles(s.repo, plan, 't3')).files.map((f) => f.path)).toEqual(['t3.txt']);
    expect(branches(s)).not.toContain('orch/');
  });

  it('can fix a job that was merged between waves', async () => {
    const s = setup([two[0], { ...two[1], dependsOn: ['t1'] }]);
    writeFileSync(join(s.bins, 'together-once'), found);
    const plan = await start(s, { approveMergeBetweenWaves: async () => true });
    expect(plan.subtasks.map((x) => x.status)).toEqual(['merged', 'reviewed', 'reviewed']);
    expect(plan.subtasks[2].owner).toBe('claude');
  });

  it('makes one round only, and leaves what is still wrong to the user', async () => {
    const s = setup(two);
    writeFileSync(join(s.bins, 'together'), found);
    const plan = await start(s);
    expect(plan.subtasks.map((x) => x.id)).toEqual(['t1', 't2', 't3']);
    expect(plan.together?.state).toBe('changes');
    expect(plan.subtasks[2].note).toMatch(/CHANGES/);
    expect(plan.subtasks[0].note).toMatch(/PASS/);
  });

  it('leaves the jobs as they were when the fixes fail, with the points on the job they are about', async () => {
    const s = setup(two);
    writeFileSync(join(s.bins, 'together'), found);
    writeFileSync(join(s.bins, 'last.fails'), '');
    const plan = await start(s);
    expect(plan.subtasks.map((x) => x.id)).toEqual(['t1', 't2']);
    expect(plan.subtasks[0].note).toMatch(/CHANGES/);
    expect(branches(s)).not.toContain('t3');
  });

  it('are made again when a job below them runs again', async () => {
    const s = setup(two);
    writeFileSync(join(s.bins, 'together'), found);
    const plan = await start(s);
    rmSync(join(s.bins, 'together'));
    await rerunJobs(s.repo, plan, { ids: ['t1'] }, s.opts);
    expect(plan.subtasks.map((x) => x.id)).toEqual(['t1', 't2']);
    expect(plan.together?.state).toBe('pass');
    expect(branches(s)).not.toContain('t3');
  });

  it('can get one more round when the user asks', async () => {
    const s = setup(two);
    writeFileSync(join(s.bins, 'together'), found);
    const plan = await start(s);
    rmSync(join(s.bins, 'together'));
    await rerunJobs(s.repo, plan, { ids: ['t3'] }, s.opts);
    expect(plan.subtasks[2]).toMatchObject({ id: 't3', status: 'reviewed', note: expect.stringMatching(/PASS/) });
    expect(plan.together?.state).toBe('pass');
  });

  it('that the app quit in the middle of are gone when the run is opened again', async () => {
    const s = setup(two);
    writeFileSync(join(s.bins, 'together'), found);
    const plan = await start(s);
    plan.subtasks[2].status = 'working';
    plan.together!.state = 'fixing';
    savePlan(s.repo, plan);
    const again = await openRun(s.repo, plan.run!);
    expect(again.subtasks.map((x) => x.id)).toEqual(['t1', 't2']);
    expect(again.together?.state).toBe('unfinished');
  });
});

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
    writeFileSync(join(s.bins, 'together'), found);
    writeFileSync(join(s.bins, 'last.fails'), '');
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
    writeFileSync(join(s.bins, 'last.fails'), '');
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
