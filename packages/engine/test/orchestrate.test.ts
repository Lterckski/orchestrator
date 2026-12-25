import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readGoals } from '../src/projects.js';
import { makePlan, planOrReply, moveJob, runDirOf, runAll, resumeHeld, mergeApproved, loadPlan, type EngineEvent } from '../src/orchestrate.js';
import { jobFiles } from '../src/diff.js';
import { readLedger } from '../src/ledger.js';
import { setup, two } from './agents.js';
import { fakeBin } from './fakes.js';

describe('orchestrate', () => {
  it('plans without starting any job', async () => {
    const { repo, bins, opts } = setup(two);
    const plan = await makePlan(repo, 'my goal', opts);
    expect(plan.goal).toBe('my goal');
    expect(plan.subtasks.map((s) => [s.id, s.owner])).toEqual([['t1', 'claude'], ['t2', 'agy']]);
    expect(readFileSync(join(repo, 'orchestrator/plan.md'), 'utf8')).toContain('| t1 | one | claude |');
    expect(existsSync(join(bins, 'claude.done'))).toBe(false);
    expect(readGoals(repo).map((g) => g.goal)).toEqual(['my goal']);
  });

  it('answers a message that is not a coding goal instead of planning', async () => {
    const { repo, bins, opts } = setup(two);
    writeFileSync(join(bins, 'plan.response'), JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: '```json\n{"reply":"Hi! What should we build?"}\n```' }));
    const r = await planOrReply(repo, 'hey', opts);
    expect(r).toEqual({ reply: 'Hi! What should we build?', by: 'claude' });
    expect(existsSync(join(repo, 'orchestrator/plan.json'))).toBe(false);
    await expect(makePlan(repo, 'hey', opts)).rejects.toThrow(/Hi! What should we build\?/);
  });

  it('says in plain words that a refused command stopped the planner, without passing on advice to skip permissions', async () => {
    const { repo, bins, opts } = setup(two);
    const agyBin = fakeBin(bins, 'agy', `echo '{"status":"SUCCESS","response":""}'; echo 'auto-denied. re-run with --dangerously-skip-permissions' >&2`);
    const failed = await planOrReply(repo, 'g', { ...opts, agyBin, planner: 'agy' }).catch((e: Error) => e.message);
    expect(failed).toBe('Planning failed: Antigravity tried a command it may not run, so it stopped. Try again.');
  });

  it('lets agy write the plan, read-only', async () => {
    const { repo, bins, opts } = setup(two);
    writeFileSync(join(bins, 'plan.response'), JSON.stringify({ status: 'SUCCESS', response: '```json\n' + JSON.stringify({ goal: 'g', subtasks: two }) + '\n```' }));
    const r = await planOrReply(repo, 'g', { ...opts, planner: 'agy' });
    expect('plan' in r && r.plan.subtasks).toHaveLength(2);
    const a = readFileSync(join(bins, 'agy.args'), 'utf8').split('\n');
    expect(a[a.indexOf('--mode') + 1]).toBe('plan');
    expect(existsSync(join(bins, 'claude.args'))).toBe(false);
  });

  it('moves a planned job to the other agent and saves it', async () => {
    const { repo, opts } = setup(two);
    const plan = await makePlan(repo, 'g', opts);
    moveJob(repo, plan, 't1', 'agy');
    expect(plan.subtasks[0].owner).toBe('agy');
    expect(loadPlan(repo).subtasks[0].owner).toBe('agy');
    expect(() => moveJob(repo, plan, 't9', 'claude')).toThrow(/No job t9/);
  });

  it("starts each agent with the model and effort chosen for it, for planning, jobs and reviews", async () => {
    const { repo, bins, opts } = setup(two);
    const agents = { claude: { model: 'opus', effort: 'high' }, agy: { model: 'gemini-3.1-pro', effort: 'low' } };
    const args = (n: string) => readFileSync(join(bins, `${n}.args`), 'utf8').split('\n');
    const plan = await makePlan(repo, 'g', { ...opts, agents });
    expect(args('claude')[args('claude').indexOf('--model') + 1]).toBe('opus');
    await runAll(repo, plan, { ...opts, agents });
    expect(args('claude')[args('claude').indexOf('--effort') + 1]).toBe('high');
    expect(args('agy')[args('agy').indexOf('--model') + 1]).toBe('gemini-3.1-pro');
    expect(args('agy')[args('agy').indexOf('--effort') + 1]).toBe('low');
  });

  it('refuses a broken plan', async () => {
    const { repo, opts } = setup([two[0]]);
    await expect(makePlan(repo, 'g', opts)).rejects.toThrow(/2 to 6/);
  });

  it('runs claude and agy jobs, each reviewed by the other side, and merges only when asked', async () => {
    const { repo, bins, opts } = setup(two);
    writeFileSync(join(bins, 'barrier'), '2');
    const events: EngineEvent[] = [];
    const plan = await runAll(repo, await makePlan(repo, 'g', opts), { ...opts, onEvent: (e) => events.push(e) });
    expect(plan.subtasks.map((s) => s.status)).toEqual(['reviewed', 'reviewed']);
    expect(plan.subtasks[0].note).toMatch(/agy review: PASS; check: pass/);
    expect(plan.subtasks[1].note).toMatch(/claude review: PASS/);
    // Both jobs started before either finished: they ran side by side.
    const order = events.filter((e) => e.type === 'agent-start' || e.type === 'agent-end').map((e) => `${e.type}:${e.kind}:${e.id}`);
    expect(order.slice(0, 2).sort()).toEqual(['agent-start:task:t1', 'agent-start:task:t2']);
    expect(readLedger(join(repo, 'orchestrator')).filter((e) => e.kind !== 'plan')).toHaveLength(5); // two jobs, two reviews, one check of both together
    expect(readFileSync(join(runDirOf(repo, plan), 'handoffs/t2.md'), 'utf8')).toContain('did t2');
    // Nothing is merged yet.
    expect(existsSync(join(repo, 't1.txt'))).toBe(false);
    await mergeApproved(repo, plan, ['t1', 't2']);
    expect(readFileSync(join(repo, 't1.txt'), 'utf8')).toBe('claude\n');
    expect(readFileSync(join(repo, 't2.txt'), 'utf8')).toBe('agy\n');
    expect(loadPlan(repo).subtasks.map((s) => s.status)).toEqual(['merged', 'merged']);
    expect(existsSync(join(bins, 'claude.reviews'))).toBe(true);
  });

  it("reports each job's steps and current action live, and keeps the step list out of the merge", async () => {
    const { repo, bins, opts } = setup(two);
    writeFileSync(join(bins, 'steps'), '0');
    const events: EngineEvent[] = [];
    const plan = await runAll(repo, await makePlan(repo, 'g', opts), { ...opts, onEvent: (e) => events.push(e) });
    const steps = (id: string) => [
      { text: 'Read the code', done: true },
      { text: `Write ${id}.txt`, done: false },
      { text: 'Check it', done: false },
    ];
    expect(events).toContainEqual({ type: 'progress', id: 't1', agent: 'claude', kind: 'task', action: 'Running a command', steps: steps('t1') });
    expect(events).toContainEqual({ type: 'progress', id: 't2', agent: 'agy', kind: 'task', action: 'Editing notes.md', steps: steps('t2') });
    await mergeApproved(repo, plan, ['t1', 't2']);
    expect(existsSync(join(repo, 't1.txt'))).toBe(true);
    expect(existsSync(join(repo, 'JOB_STEPS.md'))).toBe(false);
  });

  it('on the Google cap, holds later agy jobs, keeps Claude going and lets Claude review', async () => {
    const { repo, bins, opts } = setup([
      ...two,
      { id: 't3', title: 'three', owner: 'agy', files: ['t3.txt'], dependsOn: ['t1'], doneCheck: null },
      { id: 't4', title: 'four', owner: 'claude', files: ['t4.txt'], dependsOn: ['t1'], doneCheck: null },
    ]);
    writeFileSync(join(bins, 'agy.cap'), '');
    const events: EngineEvent[] = [];
    const plan = await runAll(repo, await makePlan(repo, 'g', opts), {
      ...opts,
      onEvent: (e) => events.push(e),
    });
    const st = Object.fromEntries(plan.subtasks.map((s) => [s.id, s.status]));
    expect(st).toEqual({ t1: 'reviewed', t2: 'held', t3: 'held', t4: 'reviewed' });
    expect(events.some((e) => e.type === 'held' && e.agent === 'agy')).toBe(true);
    expect(readLedger(join(repo, 'orchestrator')).filter((e) => e.agent === 'agy' && e.kind === 'task').length).toBe(1);
  });

  it('resumes held jobs once the usage limit has passed, leaving finished work alone', async () => {
    const { repo, bins, opts } = setup([
      ...two,
      { id: 't3', title: 'three', owner: 'agy', files: ['t3.txt'], dependsOn: ['t1'], doneCheck: null },
      { id: 't4', title: 'four', owner: 'claude', files: ['t4.txt'], dependsOn: ['t1'], doneCheck: null },
    ]);
    writeFileSync(join(bins, 'agy.cap'), '');
    await runAll(repo, await makePlan(repo, 'g', opts), opts);
    rmSync(join(bins, 'agy.cap'));
    const plan = await resumeHeld(repo, loadPlan(repo), opts);
    const st = Object.fromEntries(plan.subtasks.map((s) => [s.id, s.status]));
    expect(st).toEqual({ t1: 'reviewed', t2: 'reviewed', t3: 'reviewed', t4: 'reviewed' });
    expect(readFileSync(join(bins, 'claude.done'), 'utf8').trim().split('\n').sort()).toEqual(['t1', 't4']);
  });

  it('runs a failed job again on resume, so the jobs waiting on it can run too', async () => {
    const { repo, bins, opts } = setup([...two, { id: 't3', title: 'three', owner: 'claude', files: ['t3.txt'], dependsOn: ['t1', 't2'], doneCheck: null }]);
    writeFileSync(join(bins, 'agy.refused'), '');
    const first = await runAll(repo, await makePlan(repo, 'g', opts), opts);
    expect(first.subtasks.map((s) => s.status)).toEqual(['reviewed', 'failed', 'held']);
    rmSync(join(bins, 'agy.refused'));
    const plan = await resumeHeld(repo, loadPlan(repo), opts);
    expect(plan.subtasks.map((s) => s.status)).toEqual(['reviewed', 'reviewed', 'reviewed']);
    expect(plan.subtasks[1].note).not.toMatch(/refused/);
  });

  it('says so when a review did not finish, instead of asking for a fix with no points in it', async () => {
    const { repo, bins, opts } = setup(two);
    writeFileSync(join(bins, 'agy.refused'), '');
    const events: EngineEvent[] = [];
    const plan = await runAll(repo, await makePlan(repo, 'g', opts), { ...opts, onEvent: (e) => events.push(e) });
    expect(plan.subtasks[0]).toMatchObject({ status: 'reviewed', note: 'agy review did not finish; check: pass' });
    expect(events.some((e) => e.type === 'agent-start' && e.kind === 'fix')).toBe(false);
    expect(events.find((e) => e.type === 'agent-end' && e.kind === 'review')).not.toHaveProperty('verdict', 'CHANGES');
  });

  it('starts a job on top of the reviewed work it needs, and merges nothing before the end', async () => {
    const { repo, opts } = setup([
      two[0],
      { ...two[1], dependsOn: ['t1'], doneCheck: 'test -f t1.txt' },
      { id: 't3', title: 'three', owner: 'claude', files: ['t3.txt'], dependsOn: ['t2'], doneCheck: 'test -f t1.txt && test -f t2.txt' },
    ]);
    const plan = await runAll(repo, await makePlan(repo, 'g', opts), opts);
    expect(plan.subtasks.map((s) => [s.status, s.note])).toEqual([
      ['reviewed', 'agy review: PASS; check: pass'],
      ['reviewed', 'claude review: PASS; check: pass'],
      ['reviewed', 'agy review: PASS; check: pass'],
    ]);
    expect(plan.together?.state).toBe('pass');
    expect(existsSync(join(repo, 't1.txt'))).toBe(false);
    // Each job shows its own changes only, and its brief says what is there already.
    for (const id of ['t1', 't2', 't3']) expect((await jobFiles(repo, plan, id)).files.map((f) => f.path)).toEqual([`${id}.txt`]);
    const brief = readFileSync(join(runDirOf(repo, plan), 'tasks/t3.md'), 'utf8');
    expect(brief).toContain('- t1: one (t1.txt). Done, its files are in this folder.');
    // A job can't be merged without the ones below it, in whatever order they are named.
    await expect(mergeApproved(repo, plan, ['t1', 't3'])).rejects.toThrow('“three” builds on “two”');
    expect(plan.subtasks.every((s) => s.status === 'reviewed')).toBe(true);
    await mergeApproved(repo, plan, ['t3', 't1', 't2']);
    for (const id of ['t1', 't2', 't3']) expect((await jobFiles(repo, plan, id)).files.map((f) => f.path)).toEqual([`${id}.txt`]);
  });

  it('merges a job after the ones it builds on, also when the plan lists it first', async () => {
    const { repo, opts } = setup([{ ...two[0], dependsOn: ['t2'] }, two[1]]);
    const plan = await runAll(repo, await makePlan(repo, 'g', opts), opts);
    await mergeApproved(repo, plan, ['t1', 't2']);
    for (const id of ['t1', 't2']) expect((await jobFiles(repo, plan, id)).files.map((f) => f.path)).toEqual([`${id}.txt`]);
  });

  it('starts a job again from the work it needs after a usage limit', async () => {
    const { repo, bins, opts } = setup([two[0], { ...two[1], dependsOn: ['t1'], doneCheck: 'test -f t1.txt' }]);
    writeFileSync(join(bins, 'agy.cap'), '');
    const plan = await runAll(repo, await makePlan(repo, 'g', opts), opts);
    expect(plan.subtasks[1].status).toBe('held');
    await mergeApproved(repo, plan, ['t1']);
    rmSync(join(bins, 'agy.cap'));
    await resumeHeld(repo, plan, opts);
    expect(plan.subtasks[1]).toMatchObject({ status: 'reviewed', note: 'claude review: PASS; check: pass' });
    expect((await jobFiles(repo, plan, 't2')).files.map((f) => f.path)).toEqual(['t2.txt']);
  });

  it('does exactly one fix round after CHANGES', async () => {
    const { repo, bins, opts } = setup(two);
    writeFileSync(join(bins, 'agy.changes-once'), '');
    const plan = await runAll(repo, await makePlan(repo, 'g', opts), opts);
    expect(readFileSync(join(bins, 'claude.done'), 'utf8').trim().split('\n')).toEqual(['t1', 't1']);
    expect(readFileSync(join(bins, 'agy.reviews'), 'utf8').trim()).toBe('2');
    expect(plan.subtasks[0].note).toMatch(/agy review: PASS/);
  });
});
