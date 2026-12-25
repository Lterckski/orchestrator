import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { makePlan, runAll } from '../src/orchestrate.js';
import { setup, two } from './agents.js';

const calls = (bins: string, name: string) => readFileSync(join(bins, `${name}.history`), 'utf8');

describe('how hard Antigravity thinks', () => {
  it('builds with medium effort and reviews with its own default', async () => {
    const { repo, bins, opts } = setup(two);
    await runAll(repo, await makePlan(repo, 'g', opts), opts);
    const mode = (m: string) => calls(bins, 'agy').split('--mode\n').slice(1).filter((c) => c.startsWith(m));
    expect(mode('accept-edits').map((c) => /--effort\nmedium/.test(c))).toEqual([true]);
    expect(mode('plan').some((c) => c.includes('--effort'))).toBe(false);
    expect(calls(bins, 'claude')).not.toContain('--effort');
  });

  it.each([{ effort: 'high' }, { model: 'gemini-4-neon-low' }])('leaves what the user picked alone: %o', async (pick) => {
    const { repo, bins, opts } = setup(two);
    await runAll(repo, await makePlan(repo, 'g', opts), { ...opts, agents: { agy: pick } });
    expect(calls(bins, 'agy')).not.toContain('medium');
  });
});
