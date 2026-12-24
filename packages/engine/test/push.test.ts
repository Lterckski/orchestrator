import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pushCommand } from '../src/git.js';
import { setup, two } from './agents.js';

describe('the push command', () => {
  it('fits the project: none without a remote, -u the first time, plain after that', async () => {
    const { repo } = setup(two);
    const git = (...a: string[]) => execFileSync('git', a, { cwd: repo });
    expect(await pushCommand(repo, 'main')).toBeNull();
    const remote = join(repo, '..', `remote-${Date.now()}.git`);
    mkdirSync(remote);
    execFileSync('git', ['init', '-q', '--bare', remote]);
    git('remote', 'add', 'origin', remote);
    expect(await pushCommand(repo, 'main')).toBe(`cd ${repo} && git push -u origin main`);
    git('push', '-q', '-u', 'origin', 'main');
    expect(await pushCommand(repo, 'main')).toBe(`cd ${repo} && git push`);
  });
});
