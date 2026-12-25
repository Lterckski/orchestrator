import { describe, it, expect } from 'vitest';
import { planPrompt, extractJson, taskBrief, reviewPrompt, fixBrief, parseVerdict } from '../src/prompts.js';
import { READ_ONLY } from '../src/types.js';
import type { Subtask } from '../src/plan.js';

const s: Subtask = { id: 't1', title: 'add page', owner: 'agy', files: ['a.ts', 'b.ts'], dependsOn: [], doneCheck: 'npm test', status: 'planned' };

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
    const b = taskBrief(s, '/w/t1');
    expect(b).toContain('/w/t1');
    expect(b).toContain('a.ts, b.ts');
    expect(b).toContain('npm test');
    expect(b).toMatch(/Any other command, also inside a pipe, is refused/);
    expect(b).toMatch(/don't try git, rm/);
    expect(b).toMatch(/HANDOFF\.md/);
    expect(b).toMatch(/JOB_STEPS\.md/);
  });

  it('review prompt carries the diff, the check result and the exact verdict format', () => {
    const r = reviewPrompt(s, { diff: '+line', checkResult: 'pass', handoff: 'did it' });
    expect(r).toContain('+line');
    expect(r).toContain('did it');
    expect(r).toContain('VERDICT: PASS');
    expect(r).toMatch(/Do not edit/);
  });

  it('fix brief adds the review to the task brief', () => {
    expect(fixBrief(s, '/w/t1', 'VERDICT: CHANGES\n1. bug')).toContain('1. bug');
  });

  it('parses the verdict from the first non-empty line; anything else counts as CHANGES', () => {
    expect(parseVerdict('\nVERDICT: PASS\nfine')).toBe('PASS');
    expect(parseVerdict('**VERDICT: PASS**')).toBe('PASS');
    expect(parseVerdict('VERDICT: CHANGES\n1. x')).toBe('CHANGES');
    expect(parseVerdict('looks good to me')).toBe('CHANGES');
  });
});
