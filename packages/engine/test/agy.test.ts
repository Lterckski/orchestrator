import { describe, it, expect } from 'vitest';
import { readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { runAgy, agySettings, agyModels, groupModels } from '../src/agy.js';
import { readLedger } from '../src/ledger.js';
import { fakeBin, tempDir } from './fakes.js';

const ok = `echo '{"status":"SUCCESS","response":"hi"}'`;

function setup(body: string) {
  const dir = tempDir();
  const bin = fakeBin(dir, 'agy', body);
  const state = join(dir, 'state');
  const args = () => readFileSync(join(dir, 'agy.args'), 'utf8').split('\n');
  return { dir, bin, state, args };
}

describe('runAgy', () => {
  it('runs a task in the worktree in accept-edits mode and reports done', async () => {
    const { dir, bin, state, args } = setup(ok);
    const r = await runAgy({ id: 't1', worktree: dir, prompt: 'do it', stateDir: state, kind: 'task', bin });
    expect(r.outcome).toBe('done');
    expect(r.response).toBe('hi');
    expect(readFileSync(join(dir, 'agy.cwd'), 'utf8').trim()).toBe(realpathSync(dir));
    const a = args();
    expect(a.slice(0, 6)).toEqual(['-p', 'do it', '--output-format', 'stream-json', '--mode', 'accept-edits']);
  });

  it('passes the chosen model and effort', async () => {
    const { dir, bin, state, args } = setup(ok);
    await runAgy({ id: 't1', worktree: dir, prompt: 'x', stateDir: state, kind: 'task', bin, settings: { model: 'gemini-3.1-pro', effort: 'high' } });
    expect(args()[args().indexOf('--model') + 1]).toBe('gemini-3.1-pro');
    expect(args()[args().indexOf('--effort') + 1]).toBe('high');
  });

  it('runs reviews read-only in plan mode', async () => {
    const { dir, bin, state, args } = setup(ok);
    await runAgy({ id: 't1', worktree: dir, prompt: 'review', stateDir: state, kind: 'review', bin });
    expect(args()[args().indexOf('--mode') + 1]).toBe('plan');
  });

  it('always denies git, rm, sudo, curl and wget, and allows the done-check only for tasks', async () => {
    const { dir, bin, state, args } = setup(ok);
    await runAgy({ id: 't1', worktree: dir, prompt: 'x', stateDir: state, kind: 'task', bin, allowCommand: 'npm test' });
    const settings = JSON.parse(args()[args().indexOf('--settings') + 1]);
    expect(settings.permissions.deny).toEqual(
      expect.arrayContaining(['git', 'rm', 'sudo', 'curl', 'wget'].map((c) => `command(${c})`)),
    );
    expect(settings.permissions.allow).toContain('command(npm test)');
    await runAgy({ id: 't1', worktree: dir, prompt: 'x', stateDir: state, kind: 'review', bin, allowCommand: 'npm test' });
    const review = JSON.parse(args()[args().indexOf('--settings') + 1]);
    expect(review.permissions.allow).not.toContain('command(npm test)');
    await runAgy({ id: 't1', worktree: dir, prompt: 'x', stateDir: state, kind: 'task', bin, allowCommand: 'python3 hello.py | grep -qi hello' });
    const piped = JSON.parse(args()[args().indexOf('--settings') + 1]);
    expect(piped.permissions.allow).toEqual(expect.arrayContaining(['command(python3)', 'command(grep)']));
  });

  it('allows sort and the other read-only filters agy pipes listings into', () => {
    expect(JSON.parse(agySettings('review')).permissions.allow).toEqual(expect.arrayContaining(['command(find)', 'command(sort)', 'command(uniq)']));
  });

  it('allows checking which tools are installed, as agy does when it plans in a new folder', () => {
    // The line agy 1.6.4 ran: ls -la && which node python3 || true
    expect(JSON.parse(agySettings('plan')).permissions.allow).toEqual(expect.arrayContaining(['command(ls)', 'command(which)', 'command(true)']));
  });

  it('denies the forms of find that delete files or start other programs', () => {
    const { deny } = JSON.parse(agySettings('task')).permissions;
    expect(deny).toContain('command(regex:find .* -delete)');
    expect(deny.find((d: string) => d.includes('exec'))).toMatch(/^command\(regex:find /);
  });

  it('reports the Google usage cap as cap', async () => {
    const { dir, bin, state } = setup(`echo '{"status":"ERROR","error":"RESOURCE_EXHAUSTED: quota"}'; exit 1`);
    const r = await runAgy({ id: 't2', worktree: dir, prompt: 'x', stateDir: state, kind: 'task', bin });
    expect(r.outcome).toBe('cap');
  });

  it('does not mistake a failed job that talks about rate limits for the usage cap', async () => {
    const { dir, bin, state } = setup(`echo '{"status":"ERROR","response":"I added a 429 rate limit and quota check but the tests fail"}'; exit 1`);
    const r = await runAgy({ id: 't5', worktree: dir, prompt: 'x', stateDir: state, kind: 'task', bin });
    expect(r.outcome).toBe('failed');
  });

  it('reads the streamed result, hands each line on as it arrives and saves only the result', async () => {
    const text = `echo '{"event":"step_update","step_update":{"step_type":"agent_response","state":"DONE","text_delta":"quota 429"}}'`;
    const { dir, bin, state } = setup(`${text}\necho '{"event":"result","result":{"status":"SUCCESS","response":"streamed"}}'`);
    const lines: string[] = [];
    const r = await runAgy({ id: 't1', worktree: dir, prompt: 'x', stateDir: state, kind: 'task', bin, onLine: (l) => lines.push(l) });
    expect(r).toMatchObject({ outcome: 'done', status: 'SUCCESS', response: 'streamed' });
    expect(lines).toHaveLength(2);
    expect(JSON.parse(readFileSync(join(state, 'runs', 't1.task.json'), 'utf8'))).toEqual({ status: 'SUCCESS', response: 'streamed' });
  });

  it('spots the cap in a streamed result, but not in the streamed work of a job that broke off', async () => {
    const run = async (body: string) => {
      const { dir, bin, state } = setup(body);
      return (await runAgy({ id: 't2', worktree: dir, prompt: 'x', stateDir: state, kind: 'task', bin })).outcome;
    };
    expect(await run(`echo '{"event":"result","result":{"status":"ERROR","error":"RESOURCE_EXHAUSTED: quota"}}'; exit 1`)).toBe('cap');
    expect(await run(`echo '{"event":"result","result":{"status":"ERROR","error":{"code":429}}}'; exit 1`)).toBe('cap');
    expect(await run(`echo '{"event":"step_update","step_update":{"text_delta":"add a 429 rate limit"}}'; exit 1`)).toBe('failed');
  });

  it('notes a command agy was refused, from the streamed result', async () => {
    const { dir, bin, state } = setup(`echo '{"event":"result","result":{"status":"SUCCESS","response":"","denied_actions":[{"action":"command"}]}}'`);
    const r = await runAgy({ id: 't4', worktree: dir, prompt: 'x', stateDir: state, kind: 'task', bin });
    expect(r).toMatchObject({ outcome: 'failed', status: 'EMPTY', denied: true });
  });

  it('treats SUCCESS with an empty answer as a failure, and notes a refused command', async () => {
    const { dir, bin, state } = setup(`echo '{"status":"SUCCESS","response":""}'; echo "tool auto-denied" >&2`);
    const r = await runAgy({ id: 't4', worktree: dir, prompt: 'x', stateDir: state, kind: 'task', bin });
    expect(r.outcome).toBe('failed');
    expect(r.status).toBe('EMPTY');
    expect(r.denied).toBe(true);
  });

  it('reports other errors, and a missing agy, as failed', async () => {
    const { dir, bin, state } = setup(`echo boom >&2; exit 1`);
    expect((await runAgy({ id: 't3', worktree: dir, prompt: 'x', stateDir: state, kind: 'task', bin })).outcome).toBe('failed');
    const missing = await runAgy({ id: 't5', worktree: dir, prompt: 'x', stateDir: state, kind: 'task', bin: join(dir, 'nope') });
    expect(missing.outcome).toBe('failed');
  });

  it('saves the raw output and logs one ledger line per run', async () => {
    const { dir, bin, state } = setup(ok);
    await runAgy({ id: 't1', worktree: dir, prompt: 'x', stateDir: state, kind: 'task', bin });
    expect(readFileSync(join(state, 'runs', 't1.task.json'), 'utf8')).toContain('SUCCESS');
    const [entry] = readLedger(state);
    expect(entry).toMatchObject({ id: 't1', agent: 'agy', kind: 'task', outcome: 'done', cap_hit: false, agy_status: 'SUCCESS' });
  });
});

describe('agyModels', () => {
  it('lists the model names agy prints, skipping headings and blank lines', async () => {
    const dir = tempDir();
    const bin = fakeBin(dir, 'agy', `printf 'Available models:\\n\\n  gemini-3.1-pro (default)\\n* gemini-3.5-flash   Fast\\n  claude-opus\\n'`);
    expect(await agyModels(bin)).toEqual(['gemini-3.1-pro', 'gemini-3.5-flash', 'claude-opus']);
    expect(readFileSync(join(dir, 'agy.args'), 'utf8').trim()).toBe('models');
  });

  it('gives an empty list when agy fails', async () => {
    const dir = tempDir();
    expect(await agyModels(fakeBin(dir, 'agy', 'echo nope; exit 1'))).toEqual([]);
  });
});

describe('groupModels', () => {
  it('folds model names that end in an effort level into one model with those efforts', () => {
    expect(
      groupModels(['gemini-4-neon-high', 'gemini-4-neon-xhigh', 'gemini-4-neon-medium', 'gemini-4-neon-low', 'gemini-4-carbon-medium', 'gemini-4-carbon-high', 'claude-opus']),
    ).toEqual([
      { model: 'gemini-4-neon', efforts: ['low', 'medium', 'high', 'xhigh'] },
      { model: 'gemini-4-carbon', efforts: ['medium', 'high'] },
      { model: 'claude-opus', efforts: [] },
    ]);
  });
});
