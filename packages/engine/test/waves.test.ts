import { describe, it, expect } from 'vitest';
import { runStatus, waves, type Plan, type Subtask } from '../src/plan.js';

const job = (id: string, more: Partial<Subtask> = {}): Subtask => ({ id, title: id, owner: 'claude', files: [`${id}.txt`], dependsOn: [], doneCheck: null, status: 'planned', ...more });
const planOf = (...subtasks: Subtask[]): Plan => ({ goal: 'g', base: 'main', baseSha: '', subtasks });

describe('waves and status', () => {
  it('groups jobs by how many merges they wait for', () => {
    const p = planOf(job('t1'), job('t2', { dependsOn: ['t1'] }), job('t3'), job('t4', { dependsOn: ['t2', 't3'] }));
    expect(waves(p.subtasks).map((w) => w.map((s) => s.id))).toEqual([['t1', 't3'], ['t2'], ['t4']]);
  });

  it('does not hang on jobs that wait for each other', () => {
    const p = planOf(job('t1', { dependsOn: ['t2'] }), job('t2', { dependsOn: ['t1'] }));
    expect(waves(p.subtasks).flat()).toHaveLength(2);
  });

  it('sums a run up in one word', () => {
    const st = (...s: Subtask['status'][]) => runStatus(planOf(...s.map((status, i) => job(`t${i + 1}`, { status }))));
    expect(st('planned', 'planned')).toBe('plan');
    expect(st('working', 'reviewed')).toBe('running');
    expect(st('merged', 'planned')).toBe('running');
    expect(st('reviewed', 'held')).toBe('ready');
    expect(st('merged', 'failed')).toBe('hold');
    expect(st('merged', 'merged')).toBe('merged');
  });
});
