import { describe, it, expect } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkAgents } from '../src/setup.js';
import { setup, two } from './agents.js';

describe('checkAgents', () => {
  it('reports both agents ready when installed and signed in', async () => {
    const { opts } = setup(two);
    const r = await checkAgents(opts);
    expect(r.map((a) => [a.agent, a.ok])).toEqual([['claude', true], ['agy', true]]);
  });

  it('says how to sign in, using only commands that cost no usage', async () => {
    const { bins, opts } = setup(two);
    writeFileSync(join(bins, 'agy.signed-out'), '');
    const [claude, agy] = await checkAgents(opts);
    expect(claude.ok).toBe(true);
    expect(agy).toMatchObject({ ok: false, problem: 'signed-out' });
    expect(agy.fix).toContain('agy');
    expect(readFileSync(join(bins, 'claude.args'), 'utf8').trim().split('\n')).toEqual(['auth', 'status']);
    expect(readFileSync(join(bins, 'agy.args'), 'utf8').trim().split('\n')).toEqual(['usage', '--json']);
  });

  it('says how to install a missing agent', async () => {
    const { opts } = setup(two);
    const [claude] = await checkAgents({ ...opts, claudeBin: '/nowhere/claude' });
    expect(claude).toMatchObject({ ok: false, problem: 'missing' });
    expect(claude.fix).toContain('https://claude.ai/install.sh');
  });
});
