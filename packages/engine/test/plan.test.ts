import { describe, it, expect } from 'vitest';
import { validatePlan, nextWave, renderPlanMd, type Plan } from '../src/plan.js';

const raw = {
  goal: 'add settings',
  subtasks: [
    { id: 't1', title: 'settings page', owner: 'claude', files: ['src/settings.tsx'], dependsOn: [], doneCheck: 'npm test' },
    { id: 't2', title: 'docs', owner: 'agy', files: ['README.md'], dependsOn: [], doneCheck: null },
    { id: 't3', title: 'tests', owner: 'agy', files: ['test/settings.test.ts'], dependsOn: ['t1'], doneCheck: 'npm test' },
  ],
};

describe('validatePlan', () => {
  it('accepts a good plan and sets every subtask to planned', () => {
    const r = validatePlan(raw, { base: 'main', baseSha: 'abc' });
    expect(r.errors).toEqual([]);
    expect(r.plan!.subtasks.map((s) => s.status)).toEqual(['planned', 'planned', 'planned']);
    expect(r.plan!.base).toBe('main');
  });

  it('keeps what good looks like for each job, and shows it in plan.md', () => {
    const { plan } = validatePlan({ ...raw, subtasks: [{ ...raw.subtasks[0], good: ['Every press shows'] }, { ...raw.subtasks[1], good: 'nonsense' }] }, { base: 'main', baseSha: 'a' });
    expect(plan!.subtasks.map((s) => s.good)).toEqual([['Every press shows'], undefined]);
    expect(renderPlanMd(plan!)).toContain('- Every press shows');
  });

  it('rejects fewer than 2 or more than 6 subtasks', () => {
    expect(validatePlan({ ...raw, subtasks: raw.subtasks.slice(0, 1) }, { base: 'm', baseSha: 'a' }).errors[0]).toMatch(/2 to 6/);
  });

  it('rejects bad owners, bad or duplicate ids and unknown dependencies', () => {
    const bad = {
      goal: 'x',
      subtasks: [
        { ...raw.subtasks[0], owner: 'gemini' },
        { ...raw.subtasks[1], id: 't1' },
        { ...raw.subtasks[2], dependsOn: ['t9'] },
      ],
    };
    const errs = validatePlan(bad, { base: 'm', baseSha: 'a' }).errors.join('\n');
    expect(errs).toMatch(/owner/);
    expect(errs).toMatch(/duplicate id t1/);
    expect(errs).toMatch(/unknown dependency t9/);
  });

  it('rejects subtasks that could run at the same time and touch the same file', () => {
    const clash = { goal: 'x', subtasks: [raw.subtasks[0], { ...raw.subtasks[1], files: ['src/settings.tsx'] }] };
    expect(validatePlan(clash, { base: 'm', baseSha: 'a' }).errors.join()).toMatch(/t1 and t2 both change src\/settings.tsx/);
  });

  it("makes a job wait for the job whose file its title names, so it never guesses at that file's code", () => {
    const job = (id: string, title: string, files: string[]) => ({ id, title, owner: 'claude', files, dependsOn: [], doneCheck: null });
    const deps = (...subtasks: object[]) => validatePlan({ goal: 'x', subtasks }, { base: 'm', baseSha: 'a' }).plan!.subtasks.map((s) => s.dependsOn);
    // The real plan of the calculator whose two halves didn't fit together.
    expect(deps(job('t1', 'Write calculation logic in calc.js with unit tests', ['calc.js', 'calc.test.js']), job('t2', 'Build index.html and app.js, wired to calc.js', ['index.html', 'app.js']), job('t3', 'Write README.md: how to open index.html', ['README.md']))).toEqual([[], ['t1'], ['t2']]);
    expect(deps(job('t1', 'Write src/a.js for b.js', ['src/a.js']), job('t2', 'Write b.js using a.js', ['b.js']))).toEqual([[], []]); // each names the other: no telling who goes first
    expect(deps(job('t1', 'Write a.js', ['a.js']), job('t2', 'Write data.js and a.json', ['data.js', 'a.json']))).toEqual([[], []]);
  });

  it('rejects input that is not a plan at all', () => {
    expect(validatePlan('nope', { base: 'm', baseSha: 'a' }).errors.length).toBeGreaterThan(0);
  });
});

describe('nextWave', () => {
  it('returns planned subtasks whose dependencies are all finished', () => {
    const plan = validatePlan(raw, { base: 'main', baseSha: 'abc' }).plan as Plan;
    expect(nextWave(plan).map((s) => s.id)).toEqual(['t1', 't2']);
    plan.subtasks[0].status = 'working';
    plan.subtasks[1].status = 'reviewed';
    expect(nextWave(plan)).toEqual([]);
    plan.subtasks[0].status = 'reviewed';
    expect(nextWave(plan).map((s) => s.id)).toEqual(['t3']);
    plan.subtasks[0].status = 'merged';
    expect(nextWave(plan).map((s) => s.id)).toEqual(['t3']);
  });
});

describe('renderPlanMd', () => {
  it('renders a readable table', () => {
    const md = renderPlanMd(validatePlan(raw, { base: 'main', baseSha: 'abc' }).plan!);
    expect(md).toContain('# Plan: add settings');
    expect(md).toContain('| t3 | tests | agy | test/settings.test.ts | t1 | npm test | planned |');
    expect(md).toContain('| t2 | docs | agy | README.md | - | review only | planned |');
  });

  it('escapes pipes inside cells so the table keeps its columns', () => {
    const piped = { ...raw, subtasks: [{ ...raw.subtasks[0], doneCheck: 'python3 a.py | grep -q hi' }, raw.subtasks[1]] };
    expect(renderPlanMd(validatePlan(piped, { base: 'main', baseSha: 'abc' }).plan!)).toContain('python3 a.py \\| grep -q hi');
  });
});
