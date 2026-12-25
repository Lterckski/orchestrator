import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { askChange, makePlan, mergeApproved, openRun, rerunJobs, runAll, runDirOf, savePlan, type EngineEvent } from '../src/orchestrate.js';
import { askAbout, readChat } from '../src/chat.js';
import { worktreeOf } from '../src/git.js';
import { setup, two } from './agents.js';

const count = (file: string, word: string) => readFileSync(file, 'utf8').split('\n').filter((l) => l === word).length;
const file = (repo: string, run: string, id: string) => join(worktreeOf(repo, `${run}/${id}`), `${id}.txt`);
const starts = (events: EngineEvent[], id: string) => events.flatMap((e) => (e.type === 'agent-start' && e.id === id ? [e.kind] : []));

describe('asking for a change', () => {
  it('changes finished work on top of what is there, and tells the reviewer what was asked', async () => {
    const { repo, bins, opts } = setup(two);
    const plan = await runAll(repo, await makePlan(repo, 'g', opts), opts);
    const events: EngineEvent[] = [];
    await rerunJobs(repo, plan, { ids: ['t1'], message: 'make it blue' }, { ...opts, onEvent: (e) => events.push(e) });
    expect(starts(events, 't1')).toEqual(['fix', 'review']);
    expect(plan.subtasks[0]).toMatchObject({ status: 'reviewed', asks: [{ text: 'make it blue', done: true }] });
    expect(count(file(repo, plan.run!, 't1'), 'claude')).toBe(2);
    const brief = readFileSync(join(runDirOf(repo, plan), 'tasks/t1.fix.md'), 'utf8');
    expect(brief).toContain('Make these changes the user just asked for:\n- make it blue');
    expect(brief).not.toContain('<review>'); // it had passed, so there is nothing of the review to fix
    expect(readFileSync(join(runDirOf(repo, plan), 'reviews/t1.prompt.md'), 'utf8')).toContain('- make it blue');
    expect(readFileSync(join(bins, 'claude.done'), 'utf8')).toBe('t1\nt1\n');
  });

  it('waits for the agent that is on the job, and is in the brief of one that has not started', async () => {
    const { repo, bins, opts } = setup([two[0], two[1], { ...two[1], id: 't3', files: ['t3.txt'], dependsOn: ['t1'] }]);
    writeFileSync(join(bins, 'claude.delay'), '1');
    const plan = await makePlan(repo, 'g', opts);
    const events: EngineEvent[] = [];
    await runAll(repo, plan, {
      ...opts,
      approveMergeBetweenWaves: async () => true,
      onEvent: (e) => {
        events.push(e);
        if (e.type === 'agent-start' && e.id === 't1' && e.kind === 'task') {
          askChange(repo, plan, 't1', 'use tabs');
          askChange(repo, plan, 't3', 'in French');
        }
      },
    });
    expect(starts(events, 't1')).toEqual(['task', 'fix', 'review']); // changed before its review, so it is reviewed once
    expect(starts(events, 't3')).toEqual(['task', 'review']);
    expect(readFileSync(join(runDirOf(repo, plan), 'tasks/t3.md'), 'utf8')).toContain('- in French');
    expect(plan.subtasks.flatMap((s) => s.asks ?? []).every((a) => a.done)).toBe(true);
  }, 20_000);

  it('takes back the question between waves, and asks it again with the change in it', async () => {
    const { repo, opts } = setup([two[0], { ...two[1], dependsOn: ['t1'] }]);
    const plan = await makePlan(repo, 'g', opts);
    let asked = 0;
    let withdrawn = false;
    await runAll(repo, plan, {
      ...opts,
      approveMergeBetweenWaves: (_ids, gone) => {
        if (++asked > 1) return Promise.resolve(true);
        gone.addEventListener('abort', () => (withdrawn = true));
        askChange(repo, plan, 't1', 'one more line');
        return new Promise(() => {}); // the user hasn't answered
      },
    });
    expect([asked, withdrawn]).toEqual([2, true]);
    expect(count(join(repo, 't1.txt'), 'claude')).toBe(2); // merged with the change
    expect(plan.subtasks.map((s) => s.status)).toEqual(['merged', 'reviewed']);
  }, 20_000);

  it('is made when it comes in during the check of all jobs together', async () => {
    const { repo, opts } = setup(two);
    const plan = await makePlan(repo, 'g', opts);
    let once = false;
    await runAll(repo, plan, { ...opts, onEvent: (e) => e.type === 'together' && !once && ((once = true), askChange(repo, plan, 't2', 'late')) });
    expect(plan.subtasks[1]).toMatchObject({ status: 'reviewed', asks: [{ text: 'late', done: true }] });
    expect(plan.together?.state).toBe('pass');
  }, 20_000);

  it('says so when it could not be made, and leaves the work as it was', async () => {
    const { repo, bins, opts } = setup(two);
    const plan = await runAll(repo, await makePlan(repo, 'g', opts), opts);
    const note = plan.subtasks[0].note;
    writeFileSync(join(bins, 'claude.cap'), '');
    const events: EngineEvent[] = [];
    await rerunJobs(repo, plan, { ids: ['t1'], message: 'make it blue' }, { ...opts, onEvent: (e) => events.push(e) });
    expect(plan.subtasks[0]).toMatchObject({ status: 'reviewed', note, asks: [] });
    expect(events.filter((e) => e.type === 'message')).toEqual([{ type: 'message', text: 'The change you asked for on “one” did not finish.' }]);
    expect(count(file(repo, plan.run!, 't1'), 'claude')).toBe(1);

    // Stopped before it began, and cut off by the app quitting.
    const stop = new AbortController();
    rmSync(join(bins, 'claude.cap'));
    writeFileSync(join(bins, 'claude.delay'), '20');
    setTimeout(() => stop.abort(), 700);
    await rerunJobs(repo, plan, { ids: ['t1'], message: 'again' }, { ...opts, signal: stop.signal, onEvent: (e) => events.push(e) });
    expect(events.filter((e) => e.type === 'message')).toHaveLength(2);
    expect(plan.subtasks[0]).toMatchObject({ status: 'reviewed', note, asks: [] });
    plan.subtasks[0].asks = [{ text: 'lost' }];
    savePlan(repo, plan);
    expect((await openRun(repo, plan.run!)).subtasks[0].asks).toEqual([]);
  }, 20_000);

  it('makes a new job on top of merged work, reviewed and merged like any other', async () => {
    const { repo, opts } = setup(two);
    const plan = await runAll(repo, await makePlan(repo, 'g', opts), opts);
    await mergeApproved(repo, plan, ['t1', 't2']);
    const events: EngineEvent[] = [];
    await rerunJobs(repo, plan, { ids: ['t1'], message: 'make it blue\nand round' }, { ...opts, onEvent: (e) => events.push(e) });
    expect(plan.subtasks[0]).toMatchObject({ status: 'merged' });
    expect(plan.subtasks[0].asks).toBeUndefined();
    expect(plan.subtasks[2]).toMatchObject({
      id: 't3', after: 't1', title: 'make it blue', owner: 'claude', files: ['t1.txt'], status: 'reviewed', asks: [{ text: 'make it blue\nand round', done: true }],
    });
    expect(starts(events, 't3')).toEqual(['task', 'review']);
    expect(plan.together).toMatchObject({ state: 'pass', ids: ['t1', 't2', 't3'] });
    expect(existsSync(join(worktreeOf(repo, `${plan.run}/t3`), 't1.txt'))).toBe(true); // it has the merged work

    // Another change to the same job, before the first one is merged, goes on top of that one.
    await rerunJobs(repo, plan, { ids: ['t1'], message: 'darker' }, opts);
    expect(plan.subtasks).toHaveLength(3);
    expect(plan.subtasks[2]).toMatchObject({ status: 'reviewed', asks: [{ done: true }, { text: 'darker', done: true }] });
    await mergeApproved(repo, plan, ['t3']);
    expect(plan.subtasks[2].status).toBe('merged');
    expect(askChange(repo, plan, 't1', 'and now green').id).toBe('t4');
  }, 20_000);

  it('starts on merged work while the run goes on, also when the run waits for a merge or checks the whole', async () => {
    const { repo, opts } = setup([two[0], { ...two[1], dependsOn: ['t1'] }, { ...two[1], id: 't3', files: ['t3.txt'], dependsOn: ['t2'] }]);
    const plan = await makePlan(repo, 'g', opts);
    let gates = 0;
    let late = false;
    await runAll(repo, plan, {
      ...opts,
      onEvent: (e) => e.type === 'together' && !late && ((late = true), askChange(repo, plan, 't2', 'late')),
      approveMergeBetweenWaves: () => {
        if (++gates !== 2) return Promise.resolve(true);
        askChange(repo, plan, 't1', 'blue'); // t1 is merged, and the run asks about t2
        return new Promise(() => {});
      },
    });
    expect(plan.subtasks.map((s) => [s.id, s.after, s.status])).toEqual([
      ['t1', undefined, 'merged'],
      ['t2', undefined, 'merged'],
      ['t3', undefined, 'reviewed'],
      ['t4', 't1', 'reviewed'],
      ['t5', 't2', 'reviewed'],
    ]);
    expect(plan.together).toMatchObject({ state: 'pass', ids: ['t1', 't2', 't3', 't4', 't5'] });
  }, 30_000);

  it('waits for unfinished jobs that change the same files', async () => {
    const { repo, opts } = setup([two[0], { ...two[1], files: ['t2.txt', 't1.txt'], dependsOn: ['t1'] }]);
    const plan = await makePlan(repo, 'g', opts);
    plan.subtasks[0].status = 'merged';
    plan.subtasks[1].status = 'working';
    expect(askChange(repo, plan, 't1', 'x').dependsOn).toEqual(['t1', 't2']);
  });

  it('refuses an unknown job and an empty message', async () => {
    const { repo, opts } = setup(two);
    const plan = await makePlan(repo, 'g', opts);
    plan.subtasks[0].status = 'merged';
    expect(() => askChange(repo, plan, 't9', 'x')).toThrow(/No job t9/);
    expect(() => askChange(repo, plan, 't1', '  ')).toThrow(/Say what/);
    expect(plan.subtasks).toHaveLength(2);
  });
});

describe('asking a question', () => {
  it('is answered read-only by the agent of the job, in its folder, and kept with the run', async () => {
    const { repo, bins, opts } = setup(two);
    const plan = await runAll(repo, await makePlan(repo, 'g', opts), opts);
    const before = JSON.stringify(plan);
    expect(await askAbout(repo, plan, { text: 'why this way?', job: 't2' }, opts)).toEqual({ who: 'agy', text: 'It is a small file.', job: 't2' });
    expect(JSON.stringify(plan)).toBe(before);
    expect(readFileSync(join(bins, 'agy.args'), 'utf8')).toMatch(/--mode\nplan/);
    expect(realpathSync(readFileSync(join(bins, 'agy.cwd'), 'utf8').trim())).toBe(realpathSync(worktreeOf(repo, `${plan.run}/t2`)));
    await askAbout(repo, plan, { text: 'and the rest?' }, opts);
    const prompt = readFileSync(join(bins, 'claude.args'), 'utf8');
    expect(prompt).toContain('User (about t2): why this way?');
    expect(realpathSync(readFileSync(join(bins, 'claude.cwd'), 'utf8').trim())).toBe(realpathSync(repo));
    expect(readChat(repo, plan).map((t) => t.who)).toEqual(['you', 'agy', 'you', 'claude']);
  });

  it('goes to the other agent when the first is out of usage, but not in a one-agent run', async () => {
    const { repo, bins, opts } = setup(two);
    const plan = await makePlan(repo, 'g', opts);
    writeFileSync(join(bins, 'agy.cap'), '');
    expect((await askAbout(repo, plan, { text: 'q', job: 't2' }, opts)).who).toBe('claude');
    plan.only = 'agy';
    await expect(askAbout(repo, plan, { text: 'q' }, opts)).rejects.toThrow('Antigravity is out of usage');
  });

  it('fails without a trace in the chat when the agent gives no answer', async () => {
    const { repo, bins, opts } = setup(two);
    const plan = await makePlan(repo, 'g', opts);
    writeFileSync(join(bins, 'claude.refused'), '');
    await expect(askAbout(repo, plan, { text: 'q' }, opts)).rejects.toThrow('Claude did not answer');
    expect(existsSync(join(runDirOf(repo, plan), 'chat.json'))).toBe(false);
  });
});
