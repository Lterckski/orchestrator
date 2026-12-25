import { describe, it, expect } from 'vitest';
import { planPrompt, extractJson, togetherPrompt, parseTogether, taskBrief, reviewPrompt, fixBrief, parseVerdict } from '../src/prompts.js';
import { READ_ONLY } from '../src/types.js';
import type { Plan, Subtask } from '../src/plan.js';

const s: Subtask = { id: 't1', title: 'add page', owner: 'agy', files: ['a.ts', 'b.ts'], dependsOn: [], doneCheck: 'npm test', status: 'planned' };
const later: Subtask = { ...s, id: 't2', title: 'wire the page', files: ['app.ts'] };
const plan: Plan = { goal: 'a settings app', base: 'main', baseSha: 'x', subtasks: [s, later, { ...later, id: 't3', title: 'the store', files: ['store.ts'], status: 'merged' }] };

describe('prompts', () => {
  it('plan prompt states the goal, the limits and the JSON shape, and forbids edits', () => {
    const p = planPrompt('add a settings page');
    expect(p).toContain('add a settings page');
    expect(p).toMatch(/2 to 6 subtasks/);
    expect(p).toMatch(/Do not edit/);
    expect(p).toContain('"owner": "claude" | "agy"');
  });

  it('plan prompt lets the planner just reply, and carries the chat and the plan being changed', () => {
    const p = planPrompt('make t2 smaller', {
      history: [{ who: 'you', text: 'hey' }, { who: 'claude', text: 'Hi! What should I build?' }],
      current: { goal: 'g', base: 'main', baseSha: 'x', subtasks: [s] },
    });
    expect(p).toContain('"reply"');
    expect(p).toContain('You: hey');
    expect(p).toContain('Claude: Hi! What should I build?');
    expect(p).toContain('"title": "add page"');
    expect(p).toMatch(/Change the current plan/);
  });

  it('tells the planner which commands it may run, since any other ends its run with no answer', () => {
    const p = planPrompt('add a settings page');
    expect(p).toContain(READ_ONLY.join(', '));
    expect(p).toMatch(/Any other command, also inside a pipe, is refused/);
  });

  it('extracts the JSON from a fenced block, or the whole reply', () => {
    expect(extractJson('blah\n```json\n{"a":1}\n```\nmore')).toEqual({ a: 1 });
    expect(extractJson('{"a":2}')).toEqual({ a: 2 });
    expect(() => extractJson('no json here')).toThrow(/JSON/);
  });

  it('task brief pins the folder, the files, the done-check, no git and the HANDOFF.md step', () => {
    const b = taskBrief(s, '/w/t1', plan);
    expect(b).toContain('/w/t1');
    expect(b).toContain('a.ts, b.ts');
    expect(b).toContain('npm test');
    expect(b).toMatch(/Any other command, also inside a pipe, is refused/);
    expect(b).toMatch(/don't try git, rm/);
    expect(b).toMatch(/HANDOFF\.md/);
    expect(b).toMatch(/JOB_STEPS\.md/);
  });

  it('review prompt carries the diff, the check result and the exact verdict format', () => {
    const r = reviewPrompt(s, plan, { diff: '+line', checkResult: 'pass', handoff: 'did it' });
    expect(r).toContain('+line');
    expect(r).toContain('did it');
    expect(r).toContain('VERDICT: PASS');
    expect(r).toMatch(/Do not edit/);
  });

  it('fix brief adds the review to the task brief', () => {
    expect(fixBrief(s, '/w/t1', plan, 'VERDICT: CHANGES\n1. bug')).toContain('1. bug');
  });

  it('tells the planner to make a job wait for code it uses', () => {
    expect(planPrompt('g')).toMatch(/uses code another subtask writes.*dependsOn/);
  });

  it('gives workers and reviewers the goal and the other jobs, and has guesses about unseen code written down', () => {
    for (const p of [taskBrief(s, '/w/t1', plan), reviewPrompt(s, plan, { diff: '', checkResult: 'pass', handoff: '' })]) {
      expect(p).toContain('a settings app');
      expect(p).toContain('- t2: wire the page (app.ts). Not in this folder.');
      expect(p).toContain('- t3: the store (store.ts). Done, its files are in this folder.');
      expect(p).not.toContain('- t1:');
      expect(p).toMatch(/"Assumes"/);
    }
  });

  it('asks whether the finished jobs work together, and reads which job has to change', () => {
    const p = togetherPrompt(plan, { done: [s, later], fixable: ['t2'], diff: '+x', checks: 'npm test: pass', notes: 'n' });
    expect(p).toContain('a settings app');
    expect(p).toContain('+x');
    expect(p).toContain('npm test: pass');
    expect(togetherPrompt(plan, { done: [s], fixable: ['t1'], diff: 'x'.repeat(500_000), checks: '', notes: '' }).length).toBeLessThan(70_000);
    expect(p).toMatch(/not finished.*\n- t3: the store/);
    expect(parseTogether('VERDICT: CHANGES\nJOB: t2\n1. x', ['t1', 't2'])).toEqual({ verdict: 'CHANGES', job: 't2' });
    expect(parseTogether('VERDICT: CHANGES\n1. x', ['t1', 't2']).job).toBe('t2'); // none named: the last one, which builds on the others
    expect(parseTogether('VERDICT: CHANGES\nJOB: t9', ['t1'])).toEqual({ verdict: 'CHANGES', job: 't1' });
    expect(parseTogether('VERDICT: PASS', ['t1']).verdict).toBe('PASS');
  });

  it('asks the planner what good looks like for the user, and to keep a screen and its behaviour together', () => {
    const p = planPrompt('g');
    expect(p).toContain('"good": [');
    expect(p).toMatch(/One job owns everything a person sees and does on a screen/);
  });

  it('holds workers and reviewers to the points of the plan and to finished work, not the least that passes', () => {
    const job = { ...s, good: ['Pressing + shows a + on the display'] };
    for (const p of [taskBrief(job, '/w/t1', plan), reviewPrompt(job, plan, { diff: '', checkResult: 'pass', handoff: '' })]) expect(p).toContain('- Pressing + shows a + on the display');
    expect(taskBrief(job, '/w/t1', plan)).toMatch(/least you can get away with/);
    expect(taskBrief(job, '/w/t1', plan)).not.toMatch(/Do not add features/);
    expect(reviewPrompt(job, plan, { diff: '', checkResult: 'pass', handoff: '' })).toMatch(/Say CHANGES when/);
    const all = togetherPrompt({ ...plan, subtasks: [job, later] }, { done: [job, later], fixable: ['t1'], diff: '', checks: '', notes: '' });
    expect(all).toContain('Pressing + shows a + on the display');
    expect(all).not.toMatch(/not for style/);
  });

  it('does not let the final check pass a step it saw do nothing', () => {
    const r = { done: [s], fixable: ['t1'], diff: '', checks: '', notes: '' };
    expect(togetherPrompt(plan, { ...r, seen: '- .cadre-look/1.png' })).toMatch(/real mouse and key events.*never pass it by blaming the browser.*TRY_IT\.json/);
    expect(togetherPrompt(plan, r)).not.toContain('TRY_IT.json');
  });

  it('parses the verdict from the first non-empty line; anything else counts as CHANGES', () => {
    expect(parseVerdict('\nVERDICT: PASS\nfine')).toBe('PASS');
    expect(parseVerdict('**VERDICT: PASS**')).toBe('PASS');
    expect(parseVerdict('VERDICT: CHANGES\n1. x')).toBe('CHANGES');
    expect(parseVerdict('looks good to me')).toBe('CHANGES');
  });
});
