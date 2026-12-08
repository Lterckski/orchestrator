import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runClaude } from '../src/claude.js';
import { readLedger } from '../src/ledger.js';
import { fakeBin, tempDir } from './fakes.js';

function setup(body: string) {
  const dir = tempDir();
  const bin = fakeBin(dir, 'claude', body);
  const state = join(dir, 'state');
  const args = () => readFileSync(join(dir, 'claude.args'), 'utf8').split('\n');
  return { dir, bin, state, args };
}
const ok = `echo '{"type":"result","subtype":"success","is_error":false,"result":"all done"}'`;

describe('runClaude', () => {
  it('runs a task with edits allowed, the done-check allowed and git and deletes denied', async () => {
    const { dir, bin, state, args } = setup(ok);
    const r = await runClaude({ id: 't1', worktree: dir, prompt: 'do it', stateDir: state, kind: 'task', bin, allowCommand: 'npm test' });
    expect(r.outcome).toBe('done');
    expect(r.response).toBe('all done');
    const a = args();
    expect(a.slice(0, 2)).toEqual(['-p', 'do it']);
    expect(a[a.indexOf('--permission-mode') + 1]).toBe('acceptEdits');
    expect(a[a.indexOf('--allowedTools') + 1]).toBe('Bash(npm test *)');
    expect(a[a.indexOf('--disallowedTools') + 1]).toBe('Bash(git *),Bash(rm *),Bash(sudo *),Bash(curl *),Bash(wget *)');
  });

  it('allows each program of a piped done-check', async () => {
    const { dir, bin, state, args } = setup(ok);
    await runClaude({ id: 't1', worktree: dir, prompt: 'x', stateDir: state, kind: 'task', bin, allowCommand: 'python3 hello.py | grep -qi hello' });
    expect(args()[args().indexOf('--allowedTools') + 1]).toBe('Bash(python3 *),Bash(grep *)');
  });

  it('runs reviews and planning read-only in plan mode', async () => {
    const { dir, bin, state, args } = setup(ok);
    await runClaude({ id: 't1', worktree: dir, prompt: 'r', stateDir: state, kind: 'review', bin, allowCommand: 'npm test' });
    expect(args()[args().indexOf('--permission-mode') + 1]).toBe('plan');
    expect(args()).not.toContain('--allowedTools');
  });

  it('reports is_error and an empty result as failed', async () => {
    const err = setup(`echo '{"type":"result","subtype":"error_during_execution","is_error":true,"result":"bad"}'; exit 1`);
    expect((await runClaude({ id: 'a', worktree: err.dir, prompt: 'x', stateDir: err.state, kind: 'task', bin: err.bin })).outcome).toBe('failed');
    const empty = setup(`echo '{"type":"result","subtype":"success","is_error":false,"result":"  "}'`);
    expect((await runClaude({ id: 'b', worktree: empty.dir, prompt: 'x', stateDir: empty.state, kind: 'task', bin: empty.bin })).outcome).toBe('failed');
  });

  it('reports the Claude usage limit as cap', async () => {
    const { dir, bin, state } = setup(`echo '{"type":"result","subtype":"success","is_error":true,"result":"Claude AI usage limit reached|1765000000"}'; exit 1`);
    const r = await runClaude({ id: 't2', worktree: dir, prompt: 'x', stateDir: state, kind: 'task', bin });
    expect(r.outcome).toBe('cap');
  });

  it('notes refused commands and logs one ledger line', async () => {
    const { dir, bin, state } = setup(`echo '{"type":"result","subtype":"success","is_error":false,"result":"ok","permission_denials":[{"tool_name":"Bash"}]}'`);
    const r = await runClaude({ id: 't3', worktree: dir, prompt: 'x', stateDir: state, kind: 'task', bin });
    expect(r.denied).toBe(true);
    expect(readLedger(state)[0]).toMatchObject({ id: 't3', agent: 'claude', kind: 'task', outcome: 'done' });
  });
});
