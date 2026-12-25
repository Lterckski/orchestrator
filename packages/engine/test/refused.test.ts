import { describe, it, expect } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makePlan, mergeApproved, runAll } from '../src/orchestrate.js';
import { setup, two } from './agents.js';

const start = async (s: ReturnType<typeof setup>) => runAll(s.repo, await makePlan(s.repo, 'g', s.opts), s.opts);

describe('a refused command', () => {
  it('gives the agent one more go on top of its work, instead of throwing the work away', async () => {
    const s = setup(two);
    writeFileSync(join(s.bins, 'agy.refused-once'), '');
    const plan = await start(s);
    expect(plan.subtasks[1].status).toBe('reviewed');
    await mergeApproved(s.repo, plan, ['t2']);
    expect(readFileSync(join(s.repo, 't2.txt'), 'utf8')).toBe('agy\nagy\n'); // both goes, in the same folder
  });

  it('still fails when it is refused again', async () => {
    const s = setup(two);
    writeFileSync(join(s.bins, 'agy.refused'), '');
    expect((await start(s)).subtasks[1]).toMatchObject({ status: 'failed', note: 'it was refused a command it needed' });
  });
});
