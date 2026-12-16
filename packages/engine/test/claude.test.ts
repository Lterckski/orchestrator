import { describe, it, expect } from 'vitest';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runClaude, checkClaudeLimits } from '../src/claude.js';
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

  it('passes the chosen model and effort', async () => {
    const { dir, bin, state, args } = setup(ok);
    await runClaude({ id: 't1', worktree: dir, prompt: 'x', stateDir: state, kind: 'task', bin, settings: { model: 'sonnet', effort: 'low' } });
    expect(args()[args().indexOf('--model') + 1]).toBe('sonnet');
    expect(args()[args().indexOf('--effort') + 1]).toBe('low');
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

  it('does not mistake a failed job that talks about rate limits for the usage limit', async () => {
    const { dir, bin, state } = setup(
      `echo '{"type":"assistant","message":{"content":[{"type":"text","text":"Adding a 429 rate limit and quota check"}]}}'; echo '{"type":"result","subtype":"error_during_execution","is_error":true,"result":"tests failed"}'; exit 1`,
    );
    const r = await runClaude({ id: 't5', worktree: dir, prompt: 'x', stateDir: state, kind: 'task', bin });
    expect(r.outcome).toBe('failed');
  });

  it('notes refused commands and logs one ledger line', async () => {
    const { dir, bin, state } = setup(`echo '{"type":"result","subtype":"success","is_error":false,"result":"ok","permission_denials":[{"tool_name":"Bash"}]}'`);
    const r = await runClaude({ id: 't3', worktree: dir, prompt: 'x', stateDir: state, kind: 'task', bin });
    expect(r.denied).toBe(true);
    expect(readLedger(state)[0]).toMatchObject({ id: 't3', agent: 'claude', kind: 'task', outcome: 'done' });
  });

  it('reads the streamed result and saves the plan limits it reports', async () => {
    const stream = [
      '{"type":"system","subtype":"init"}',
      '{"type":"rate_limit_event","rate_limit_info":{"status":"allowed","rateLimitType":"five_hour","unifiedWindows":{"five_hour":{"utilization":0.44,"resetsAt":1797185400,"status":"allowed"},"seven_day":{"utilization":0.51,"resetsAt":1797321600,"status":"allowed"}}}}',
      '{"type":"result","subtype":"success","is_error":false,"result":"streamed","total_cost_usd":0.01}',
    ];
    const { dir, bin, state, args } = setup(stream.map((l) => `echo '${l}'`).join('\n'));
    const home = join(dir, 'home');
    process.env.ORCH_HOME = home;
    try {
      const r = await runClaude({ id: 't1', worktree: dir, prompt: 'x', stateDir: state, kind: 'task', bin });
      expect(r.outcome).toBe('done');
      expect(r.response).toBe('streamed');
      expect(args()[args().indexOf('--output-format') + 1]).toBe('stream-json');
      expect(args()).toContain('--verbose');
      // The saved run file is the result itself, so usage totals keep working.
      expect(JSON.parse(readFileSync(join(state, 'runs', 't1.task.claude.json'), 'utf8')).total_cost_usd).toBe(0.01);
      const limits = JSON.parse(readFileSync(join(home, 'claude-limits.json'), 'utf8'));
      expect(limits.windows.five_hour).toMatchObject({ utilization: 0.44, resetsAt: 1797185400 });
      expect(limits.windows.seven_day.utilization).toBe(0.51);
    } finally {
      delete process.env.ORCH_HOME;
    }
  });

  it('keeps a window the newest report leaves out, and updates the ones it has', async () => {
    const soon = Math.floor(Date.now() / 1000) + 7200;
    const { dir, bin, state } = setup(`echo '{"type":"rate_limit_event","rate_limit_info":{"status":"allowed","rateLimitType":"seven_day","utilization":0.09,"resetsAt":${soon + 86400}}}'; ${ok}`);
    const home = join(dir, 'home');
    mkdirSync(home);
    writeFileSync(join(home, 'claude-limits.json'), JSON.stringify({ at: 'a', windows: { five_hour: { utilization: 0.17, resetsAt: soon }, seven_day: { utilization: 0.01, resetsAt: soon } } }));
    process.env.ORCH_HOME = home;
    try {
      await runClaude({ id: 't1', worktree: dir, prompt: 'x', stateDir: state, kind: 'task', bin });
      const { windows } = JSON.parse(readFileSync(join(home, 'claude-limits.json'), 'utf8'));
      expect(windows.five_hour.utilization).toBe(0.17);
      expect(windows.seven_day.utilization).toBe(0.09);
      expect(typeof windows.seven_day.at).toBe('string');
    } finally {
      delete process.env.ORCH_HOME;
    }
  });

  it('writes no limits file when the run reports none', async () => {
    const { dir, bin, state } = setup(ok);
    process.env.ORCH_HOME = join(dir, 'home');
    try {
      await runClaude({ id: 't1', worktree: dir, prompt: 'x', stateDir: state, kind: 'task', bin });
      expect(existsSync(join(dir, 'home', 'claude-limits.json'))).toBe(false);
    } finally {
      delete process.env.ORCH_HOME;
    }
  });
});

describe('checkClaudeLimits', () => {
  it('sends one tiny read-only message from the orchestrator folder and saves the limits', async () => {
    const line = '{"type":"rate_limit_event","rate_limit_info":{"status":"allowed","unifiedWindows":{"five_hour":{"utilization":0.2,"resetsAt":1797185400}}}}';
    const { dir, bin, args } = setup(`pwd > "$(dirname "$0")/cwd"; echo '${line}'; ${ok}`);
    const home = join(dir, 'home');
    process.env.ORCH_HOME = home;
    try {
      expect(await checkClaudeLimits(bin)).toBe(true);
      const a = args();
      expect(a[a.indexOf('--permission-mode') + 1]).toBe('plan');
      expect(a[a.indexOf('--max-turns') + 1]).toBe('1');
      expect(readFileSync(join(dir, 'cwd'), 'utf8').trim()).toMatch(/home$/);
      expect(JSON.parse(readFileSync(join(home, 'claude-limits.json'), 'utf8')).windows.five_hour.utilization).toBe(0.2);
    } finally {
      delete process.env.ORCH_HOME;
    }
  });

  it('says so when claude reports no limits', async () => {
    const { dir, bin } = setup(ok);
    process.env.ORCH_HOME = join(dir, 'home');
    try {
      expect(await checkClaudeLimits(bin)).toBe(false);
    } finally {
      delete process.env.ORCH_HOME;
    }
  });
});
