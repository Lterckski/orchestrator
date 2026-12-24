import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { main } from '../src/cli.js';
import { makePlan, planOrReply, moveJob, runAll, resumeHeld, openRun, type EngineEvent } from '../src/orchestrate.js';
import { setup, two } from './agents.js';

const agyPlans = (bins: string) =>
  writeFileSync(join(bins, 'plan.response'), JSON.stringify({ status: 'SUCCESS', response: '```json\n' + JSON.stringify({ goal: 'g', subtasks: two }) + '\n```' }));
const owners = (p: { subtasks: { owner: string }[] }) => p.subtasks.map((s) => s.owner);

describe('one agent only', () => {
  it('Claude only: plans, works and reviews with claude, and never starts agy', async () => {
    const { repo, bins, opts } = setup(two); // the fake planner still hands t2 to agy
    const plan = await makePlan(repo, 'g', { ...opts, only: 'claude' });
    expect(owners(plan)).toEqual(['claude', 'claude']);
    expect(readFileSync(join(bins, 'claude.args'), 'utf8')).toContain('Every subtask\'s owner is "claude"');
    await runAll(repo, plan, opts);
    expect(plan.subtasks.map((s) => s.note)).toEqual([expect.stringMatching(/^claude review: PASS/), expect.stringMatching(/^claude review: PASS/)]);
    expect(existsSync(join(bins, 'agy.args'))).toBe(false);
  });

  it('Antigravity only: plans, works and reviews with agy, whoever was picked to plan, and never starts claude', async () => {
    const { repo, bins, opts } = setup(two);
    agyPlans(bins);
    const plan = await makePlan(repo, 'g', { ...opts, only: 'agy', planner: 'claude' });
    expect(owners(plan)).toEqual(['agy', 'agy']);
    await runAll(repo, plan, opts);
    expect(plan.subtasks.map((s) => s.status)).toEqual(['reviewed', 'reviewed']);
    expect(existsSync(join(bins, 'claude.args'))).toBe(false);
  });

  it('stays with that agent when the plan is changed, and refuses to move a job to the other one', async () => {
    const { repo, opts } = setup(two);
    const plan = await makePlan(repo, 'g', { ...opts, only: 'claude' });
    const r = await planOrReply(repo, 'change it', { ...opts, planner: 'agy', current: plan });
    expect('plan' in r && [r.plan.only, ...owners(r.plan)]).toEqual(['claude', 'claude', 'claude']);
    expect(() => moveJob(repo, plan, 't1', 'agy')).toThrow(/Claude only/);
  });

  it('on its usage limit, holds the jobs, and a reopened run resumes with the same agent', async () => {
    const { repo, bins, opts } = setup(two);
    agyPlans(bins);
    writeFileSync(join(bins, 'agy.cap'), '');
    const events: EngineEvent[] = [];
    const plan = await runAll(repo, await makePlan(repo, 'g', { ...opts, only: 'agy' }), { ...opts, onEvent: (e) => events.push(e) });
    expect(plan.subtasks.map((s) => s.status)).toEqual(['held', 'held']);
    const held = events.find((e) => e.type === 'held');
    expect(held?.type === 'held' && held.reason).not.toMatch(/other side/);
    rmSync(join(bins, 'agy.cap'));
    const again = await resumeHeld(repo, await openRun(repo, plan.run!), opts);
    expect(again.subtasks.map((s) => s.status)).toEqual(['reviewed', 'reviewed']);
    expect(existsSync(join(bins, 'claude.args'))).toBe(false);
  });

  it('CLI: start --only agy "goal" uses only agy, and an unknown agent shows the usage', async () => {
    const { repo, bins, opts } = setup(two);
    agyPlans(bins);
    const out: string[] = [];
    const io = { print: (t: string) => void out.push(t), ask: async () => 'n' };
    expect(await main(['start', '--only', 'agy', 'my', 'goal'], io, opts, repo)).toBe(0);
    expect(out.join('\n')).toContain('Planning with Antigravity');
    expect(out.join('\n')).toContain('# Plan: my goal');
    expect(existsSync(join(bins, 'claude.args'))).toBe(false);
    expect(await main(['start', '--only', 'gemini', 'goal'], io, opts, repo)).toBe(1);
    expect(out.at(-1)).toMatch(/Usage:/);
  });
});
