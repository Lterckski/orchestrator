import { describe, it, expect, beforeEach } from 'vitest';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makePlan, runAll } from '../src/orchestrate.js';
import { readRecords } from '../src/record.js';
import { validatePlan } from '../src/plan.js';
import { tempDir } from './fakes.js';
import { setup, two } from './agents.js';

describe('the record of how jobs went', () => {
  beforeEach(() => void (process.env.ORCH_HOME = tempDir('home-')));

  it('keeps the kind, agent, times and review results of every finished job, and nothing about the project', async () => {
    const { repo, bins, opts } = setup([{ ...two[0], title: 'secret plans', kind: 'logic' }, { ...two[1], kind: 'nonsense' }]);
    writeFileSync(join(bins, 'agy.changes-once'), '');
    const plan = await runAll(repo, await makePlan(repo, 'g', opts), { ...opts, agents: { claude: { model: 'opus' } } });
    expect(plan.subtasks.map((s) => s.kind)).toEqual(['logic', undefined]);
    const [one, other] = readRecords().sort((a, b) => a.agent.localeCompare(b.agent)).reverse();
    expect(one).toMatchObject({ kind: 'logic', agent: 'claude', model: 'opus', result: 'reviewed', reviewer: 'agy', firstReview: 'CHANGES', lastReview: 'PASS', check: 'pass', lines: 2 });
    expect(one.buildMs).toBeGreaterThan(0);
    expect(one.reviewMs).toBeGreaterThan(0);
    expect(one.fixMs).toBeGreaterThan(0);
    expect(other).toMatchObject({ kind: 'other', agent: 'agy', effort: 'medium', firstReview: 'PASS', fixMs: 0 });
    expect(JSON.stringify([one, other])).not.toMatch(/secret|repo-/);
  });

  it('counts a job that failed, but not one that was stopped by a usage limit', async () => {
    const { repo, bins, opts } = setup(two);
    writeFileSync(join(bins, 'agy.refused'), '');
    writeFileSync(join(bins, 'claude.cap'), '');
    await runAll(repo, await makePlan(repo, 'g', opts), opts);
    expect(readRecords()).toMatchObject([{ agent: 'agy', result: 'failed' }]);
  });

  it('skips lines it cannot read', () => {
    writeFileSync(join(process.env.ORCH_HOME!, 'jobs.jsonl'), 'oops\n{"kind":"docs","agent":"agy"}\n');
    expect(readRecords()).toEqual([{ kind: 'docs', agent: 'agy' }]);
  });
});

it('takes the kind of a job from the plan only when it is a known one', () => {
  const plan = validatePlan({ goal: 'g', subtasks: [{ ...two[0], kind: 'docs' }, { ...two[1], kind: 'rm -rf' }] }, { base: 'm', baseSha: 'a' }).plan!;
  expect(plan.subtasks.map((s) => s.kind)).toEqual(['docs', undefined]);
});
