import { describe, it, expect } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseAgyUsage, agyUsage, claudeRunUsage, claudeQuota } from '../src/usage.js';
import { fakeBin, tempDir } from './fakes.js';

// Shape copied from a real `agy usage --json` (agy 1.5.25), trimmed.
const real = {
  status: 'SUCCESS',
  command: {
    name: 'usage',
    data: {
      groups: [
        {
          name: 'Gemini Models',
          buckets: [
            { id: 'gemini-weekly', name: 'Weekly Limit Remaining', window: 'weekly', remaining_fraction: 0.8625, reset_time: '2026-12-13T12:31:43Z' },
            { id: 'gemini-5h', name: 'Five Hour Limit Remaining', window: '5h', remaining_fraction: 0.9742, reset_time: '2026-12-08T17:24:39Z' },
          ],
        },
        {
          name: 'Claude and GPT models',
          buckets: [{ id: '3p-5h', name: 'Five Hour Limit Remaining', window: '5h', remaining_fraction: 1, reset_time: '1970-01-01T00:00:00Z' }],
        },
      ],
    },
  },
};

describe('agy usage', () => {
  it('reads the Gemini limits as fractions left with reset times', () => {
    expect(parseAgyUsage(JSON.stringify(real))).toEqual([
      { window: 'weekly', label: 'Weekly', left: 0.8625, resetsAt: '2026-12-13T12:31:43Z' },
      { window: '5h', label: '5-hour', left: 0.9742, resetsAt: '2026-12-08T17:24:39Z' },
    ]);
  });

  it('treats an unused bucket (reset time 1970) as full with no reset time', () => {
    const fresh = JSON.parse(JSON.stringify(real));
    fresh.command.data.groups[0].buckets[1] = { window: '5h', remaining_fraction: 1, reset_time: '1970-01-01T00:00:00Z' };
    expect(parseAgyUsage(JSON.stringify(fresh))[1]).toEqual({ window: '5h', label: '5-hour', left: 1, resetsAt: null });
  });

  it('returns nothing for output it does not understand', () => {
    expect(parseAgyUsage('not json')).toEqual([]);
    expect(parseAgyUsage('{"status":"ERROR"}')).toEqual([]);
  });

  it('runs `agy usage --json`, which uses no quota', async () => {
    const dir = tempDir();
    const bin = fakeBin(dir, 'agy', `echo '${JSON.stringify(real)}'`);
    const r = await agyUsage(bin);
    expect(r.map((b) => b.window)).toEqual(['weekly', '5h']);
    const { readFileSync } = await import('node:fs');
    expect(readFileSync(join(dir, 'agy.args'), 'utf8').trim().split('\n')).toEqual(['usage', '--json']);
  });
});

describe('claude run usage', () => {
  it('adds up tokens and list-price cost from this repo\'s claude runs only', () => {
    const state = tempDir();
    mkdirSync(join(state, 'runs'));
    const run = (cost: number, out: number) =>
      JSON.stringify({ total_cost_usd: cost, credential_expires_at: 'x', usage: { input_tokens: 5, output_tokens: out, cache_read_input_tokens: 100, cache_creation_input_tokens: 10 } });
    writeFileSync(join(state, 'runs', 't1.task.claude.json'), run(0.25, 600));
    writeFileSync(join(state, 'runs', 't2.review.claude.json'), run(0.05, 40));
    writeFileSync(join(state, 'runs', 't2.task.json'), '{"total_cost_usd": 99}'); // agy run: ignored
    writeFileSync(join(state, 'runs', 'bad.task.claude.json'), 'oops');
    expect(claudeRunUsage(state)).toEqual({ runs: 2, costUsd: 0.3, inputTokens: 230, outputTokens: 640 });
  });

  it('is zero before any run', () => {
    expect(claudeRunUsage(tempDir())).toEqual({ runs: 0, costUsd: 0, inputTokens: 0, outputTokens: 0 });
  });
});

describe('claude quota', () => {
  it('turns the last reported windows into "left" buckets, dropping ones that already reset', () => {
    const home = tempDir();
    const future = Math.floor(Date.now() / 1000) + 3600;
    writeFileSync(join(home, 'claude-limits.json'), JSON.stringify({ at: 'x', windows: { five_hour: { utilization: 0.44, resetsAt: future }, seven_day: { utilization: 0.51, resetsAt: 1000 } } }));
    expect(claudeQuota(home)).toEqual([{ window: '5h', label: '5-hour', left: 0.56, resetsAt: new Date(future * 1000).toISOString(), asOf: 'x' }]);
  });

  it('says when each window was read', () => {
    const home = tempDir();
    const future = Math.floor(Date.now() / 1000) + 3600;
    writeFileSync(join(home, 'claude-limits.json'), JSON.stringify({ at: 'old', windows: { seven_day: { utilization: 0.01, resetsAt: future, at: '2026-12-15T08:00:00Z' } } }));
    expect(claudeQuota(home)[0].asOf).toBe('2026-12-15T08:00:00Z');
  });

  it('is empty when no claude run has reported limits yet', () => {
    expect(claudeQuota(tempDir())).toEqual([]);
  });
});
