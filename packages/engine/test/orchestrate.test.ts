import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makePlan, runAll, mergeApproved, loadPlan, type EngineEvent } from '../src/orchestrate.js';
import { readLedger } from '../src/ledger.js';
import { fakeBin, tempDir } from './fakes.js';

// Fake agents. Plan mode = review (or planning, for claude). Otherwise do the task:
// create "<id>.txt" written by the agent, and HANDOFF.md. Behaviour knobs are files in the bin folder.
const common = (name: string, planFlag: string, wrap: (text: string) => string) => `
bins=$(dirname "$0")
prompt="$2"
id=$(printf '%s' "$prompt" | sed -n 's/^Task \\(t[0-9]*\\):.*/\\1/p' | head -1)
case "$*" in
  *"${planFlag}"*)
    if printf '%s' "$prompt" | grep -q 'You are planning'; then cat "$bins/plan.response"; exit 0; fi
    n=$(cat "$bins/${name}.reviews" 2>/dev/null || echo 0); n=$((n+1)); echo $n > "$bins/${name}.reviews"
    v=PASS; [ -f "$bins/${name}.changes-once" ] && [ $n = 1 ] && v=CHANGES
    printf '%s' '${wrap('VERDICT: VV')}' | sed "s/VV/$v/"; exit 0;;
esac
[ -f "$bins/${name}.cap" ] && { echo "RESOURCE_EXHAUSTED: quota" >&2; exit 1; }
echo ${name} >> "$id.txt"
echo "did $id" > HANDOFF.md
echo $id >> "$bins/${name}.done"
printf '%s' '${wrap('done')}'
`;
const claudeBody = common('claude', '--permission-mode plan', (t) => `{"type":"result","subtype":"success","is_error":false,"result":"${t}"}`);
const agyBody = common('agy', '--mode plan', (t) => `{"status":"SUCCESS","response":"${t}"}`);

function setup(subtasks: object[]) {
  const repo = tempDir('repo-');
  const g = (...a: string[]) => execFileSync('git', a, { cwd: repo });
  g('init', '-q', '-b', 'main');
  g('config', 'user.email', 't@t');
  g('config', 'user.name', 't');
  writeFileSync(join(repo, 'README.md'), 'hi\n');
  g('add', '.');
  g('commit', '-q', '-m', 'init');
  const bins = tempDir('bins-');
  const planText = '```json\n' + JSON.stringify({ goal: 'g', subtasks }) + '\n```';
  writeFileSync(join(bins, 'plan.response'), JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: planText }));
  const opts = { claudeBin: fakeBin(bins, 'claude', claudeBody), agyBin: fakeBin(bins, 'agy', agyBody) };
  return { repo, bins, opts };
}

const two = [
  { id: 't1', title: 'one', owner: 'claude', files: ['t1.txt'], dependsOn: [], doneCheck: 'test -f t1.txt' },
  { id: 't2', title: 'two', owner: 'agy', files: ['t2.txt'], dependsOn: [], doneCheck: null },
];

describe('orchestrate', () => {
  it('plans without starting any job', async () => {
    const { repo, bins, opts } = setup(two);
    const plan = await makePlan(repo, 'my goal', opts);
    expect(plan.goal).toBe('my goal');
    expect(plan.subtasks.map((s) => [s.id, s.owner])).toEqual([['t1', 'claude'], ['t2', 'agy']]);
    expect(readFileSync(join(repo, 'orchestrator/plan.md'), 'utf8')).toContain('| t1 | one | claude |');
    expect(existsSync(join(bins, 'claude.done'))).toBe(false);
  });

  it('refuses a broken plan', async () => {
    const { repo, opts } = setup([two[0]]);
    await expect(makePlan(repo, 'g', opts)).rejects.toThrow(/2 to 6/);
  });

  it('runs claude and agy jobs, each reviewed by the other side, and merges only when asked', async () => {
    const { repo, bins, opts } = setup(two);
    const events: EngineEvent[] = [];
    const plan = await runAll(repo, await makePlan(repo, 'g', opts), { ...opts, onEvent: (e) => events.push(e) });
    expect(plan.subtasks.map((s) => s.status)).toEqual(['reviewed', 'reviewed']);
    expect(plan.subtasks[0].note).toMatch(/agy review: PASS; check: pass/);
    expect(plan.subtasks[1].note).toMatch(/claude review: PASS/);
    // Both jobs started before either finished: they ran side by side.
    const order = events.filter((e) => e.type === 'agent-start' || e.type === 'agent-end').map((e) => `${e.type}:${e.kind}:${e.id}`);
    expect(order.slice(0, 2).sort()).toEqual(['agent-start:task:t1', 'agent-start:task:t2']);
    expect(readLedger(join(repo, 'orchestrator')).filter((e) => e.kind !== 'plan')).toHaveLength(4);
    expect(readFileSync(join(repo, 'orchestrator/handoffs/t2.md'), 'utf8')).toContain('did t2');
    // Nothing is merged yet.
    expect(existsSync(join(repo, 't1.txt'))).toBe(false);
    await mergeApproved(repo, plan, ['t1', 't2']);
    expect(readFileSync(join(repo, 't1.txt'), 'utf8')).toBe('claude\n');
    expect(readFileSync(join(repo, 't2.txt'), 'utf8')).toBe('agy\n');
    expect(loadPlan(repo).subtasks.map((s) => s.status)).toEqual(['merged', 'merged']);
    expect(existsSync(join(bins, 'claude.reviews'))).toBe(true);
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
      approveMergeBetweenWaves: async () => true,
    });
    const st = Object.fromEntries(plan.subtasks.map((s) => [s.id, s.status]));
    expect(st).toEqual({ t1: 'merged', t2: 'held', t3: 'held', t4: 'reviewed' });
    expect(events.some((e) => e.type === 'held' && e.agent === 'agy')).toBe(true);
    expect(readLedger(join(repo, 'orchestrator')).filter((e) => e.agent === 'agy' && e.kind === 'task').length).toBe(1);
  });

  it('stops between waves when the user says no to the merge', async () => {
    const { repo, opts } = setup([two[0], { id: 't2', title: 'two', owner: 'agy', files: ['t2.txt'], dependsOn: ['t1'], doneCheck: null }]);
    const plan = await runAll(repo, await makePlan(repo, 'g', opts), { ...opts, approveMergeBetweenWaves: async () => false });
    expect(plan.subtasks.map((s) => s.status)).toEqual(['reviewed', 'held']);
    expect(existsSync(join(repo, 't1.txt'))).toBe(false);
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
