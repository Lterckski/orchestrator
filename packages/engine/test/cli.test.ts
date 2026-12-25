import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { main, lineAsker, type Io } from '../src/cli.js';
import { PassThrough } from 'node:stream';
import { setup, two } from './agents.js';

function io(answers: string[]) {
  const out: string[] = [];
  const asked: string[] = [];
  const i: Io = { print: (t) => out.push(t), ask: async (q) => (asked.push(q), answers.shift() ?? 'n') };
  return { i, out, asked };
}

describe('cli', () => {
  it('shows usage with no command', async () => {
    const { i, out } = io([]);
    expect(await main([], i)).toBe(0);
    expect(out.join()).toMatch(/orchestrator start/);
  });

  it('warns when started inside a Claude Code session', async () => {
    const { repo, opts } = setup(two);
    const { i, out } = io(['n']);
    process.env.CLAUDECODE = '1';
    try {
      await main(['start', 'g'], i, opts, repo);
    } finally {
      delete process.env.CLAUDECODE;
    }
    expect(out.join('\n')).toMatch(/inside a Claude Code session/);
  });

  it('no at the plan gate starts nothing', async () => {
    const { repo, bins, opts } = setup(two);
    const { i, out } = io(['n']);
    expect(await main(['start', 'my', 'goal'], i, opts, repo)).toBe(0);
    expect(out.join('\n')).toMatch(/Nothing was started/);
    expect(existsSync(join(bins, 'claude.done'))).toBe(false);
  });

  it('yes then yes runs both sides and merges, without pushing', async () => {
    const { repo, opts } = setup(two);
    const { i, out, asked } = io(['y', 'y']);
    expect(await main(['start', 'g'], i, opts, repo)).toBe(0);
    expect(asked).toHaveLength(2);
    expect(out.join('\n')).toMatch(/Runs: claude 4, agy 2/);
    expect(out.join('\n')).toMatch(/Together: the finished jobs fit together/);
    expect(out.join('\n')).toMatch(/Merged t1, t2 into main. Nothing was pushed./);
    expect(readFileSync(join(repo, 't2.txt'), 'utf8')).toBe('agy\n');
  });

  it('resume runs held jobs again after a usage limit, then asks before merging', async () => {
    const { repo, bins, opts } = setup(two);
    writeFileSync(join(bins, 'agy.cap'), '');
    await main(['start', 'g'], io(['y', 'n']).i, opts, repo);
    rmSync(join(bins, 'agy.cap'));
    const { i, out } = io(['y']);
    expect(await main(['resume'], i, opts, repo)).toBe(0);
    expect(out.join('\n')).toMatch(/Resuming t2/);
    expect(out.join('\n')).toMatch(/Merged t1, t2 into main/);
  });

  it('resume says so when nothing is held', async () => {
    const { repo, opts } = setup(two);
    await main(['start', 'g'], io(['y', 'n']).i, opts, repo);
    const { i, out } = io([]);
    expect(await main(['resume'], i, opts, repo)).toBe(0);
    expect(out.join('\n')).toMatch(/Nothing is on hold or failed/);
  });

  it('no at the merge gate merges nothing', async () => {
    const { repo, opts } = setup(two);
    const { i, out } = io(['y', 'n']);
    await main(['start', 'g'], i, opts, repo);
    expect(out.join('\n')).toMatch(/Nothing was merged/);
    expect(existsSync(join(repo, 't1.txt'))).toBe(false);
  });

  it('can merge only some subtasks', async () => {
    const { repo, opts } = setup(two);
    const { i } = io(['y', 't2']);
    await main(['start', 'g'], i, opts, repo);
    expect(existsSync(join(repo, 't2.txt'))).toBe(true);
    expect(existsSync(join(repo, 't1.txt'))).toBe(false);
  });

  it('explains a dirty repo instead of crashing', async () => {
    const { i, out } = io([]);
    expect(await main(['start', 'g'], i, {}, '/')).toBe(1);
    expect(out.join()).toMatch(/Stopped: .*not a git repo/);
  });

  it('reads piped answers in order and says no once input ends', async () => {
    const input = new PassThrough();
    const out = new PassThrough();
    input.end('y\nt2\n');
    const a = lineAsker(input, out);
    expect(await a.ask('1? ')).toBe('y');
    expect(await a.ask('2? ')).toBe('t2');
    expect(await a.ask('3? ')).toBe('n');
  });
});
