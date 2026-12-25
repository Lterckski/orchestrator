import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { preflight, addWorktree, commitAll, diffAgainst, merge, removeWorktree, discardWorktree } from '../src/git.js';
import { tempDir } from './fakes.js';

function repo(): string {
  const dir = tempDir('repo-');
  const g = (...a: string[]) => execFileSync('git', a, { cwd: dir });
  g('init', '-q', '-b', 'main');
  g('config', 'user.email', 't@t');
  g('config', 'user.name', 't');
  writeFileSync(join(dir, 'a.txt'), 'one\n');
  g('add', '.');
  g('commit', '-q', '-m', 'init');
  return dir;
}

describe('git', () => {
  it('preflight refuses a folder that is not a git repo', async () => {
    await expect(preflight(tempDir())).rejects.toThrow(/not a git repo/);
  });

  it('preflight refuses uncommitted changes, and ignores the orchestrator folder', async () => {
    const dir = repo();
    const ok = await preflight(dir);
    expect(ok).toMatchObject({ base: 'main' });
    expect(ok.baseSha).toMatch(/^[0-9a-f]{40}$/);
    expect(readFileSync(join(dir, '.git/info/exclude'), 'utf8')).toContain('orchestrator/');
    writeFileSync(join(dir, 'a.txt'), 'changed\n');
    await expect(preflight(dir)).rejects.toThrow(/uncommitted/);
  });

  it('makes a worktree, commits in it, diffs it and merges it', async () => {
    const dir = repo();
    await preflight(dir);
    const wt = await addWorktree(dir, 't1', 'main');
    expect(wt).toBe(join(dir, 'orchestrator/worktrees/t1'));
    writeFileSync(join(wt, 'b.txt'), 'new\n');
    expect(await commitAll(wt, 't1: add b')).toBe(true);
    expect(await commitAll(wt, 'nothing')).toBe(false);
    expect(await diffAgainst(dir, 'main', 't1')).toContain('+new');
    await merge(dir, 't1', 't1: add b');
    expect(existsSync(join(dir, 'b.txt'))).toBe(true);
    await removeWorktree(dir, 't1');
    expect(existsSync(wt)).toBe(false);
  });

  it('refuses to reuse a branch left over from an earlier run', async () => {
    const dir = repo();
    await preflight(dir);
    await addWorktree(dir, 't1', 'main');
    await expect(addWorktree(dir, 't1', 'main')).rejects.toThrow(/orch\/t1 already exists/);
  });

  it('aborts a merge that conflicts and keeps the branch', async () => {
    const dir = repo();
    await preflight(dir);
    const wt = await addWorktree(dir, 't1', 'main');
    writeFileSync(join(wt, 'a.txt'), 'theirs\n');
    await commitAll(wt, 't1');
    writeFileSync(join(dir, 'a.txt'), 'ours\n');
    execFileSync('git', ['commit', '-qam', 'ours'], { cwd: dir });
    await expect(merge(dir, 't1', 'm')).rejects.toThrow(/conflict/);
    expect(readFileSync(join(dir, 'a.txt'), 'utf8')).toBe('ours\n');
  });

  it('makes and removes worktrees one at a time, since git trips over a half-made one', async () => {
    const dir = repo();
    await addWorktree(dir, 't0', 'main');
    // A git that notes when another `git worktree` command is still going.
    const bin = tempDir();
    const real = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
    writeFileSync(join(bin, 'git'), `#!/bin/sh
[ "$1" = worktree ] || exec "${real}" "$@"
mkdir "${bin}/busy" 2>/dev/null || touch "${bin}/overlap"
sleep 0.1
"${real}" "$@"; code=$?
rmdir "${bin}/busy" 2>/dev/null
exit $code
`, { mode: 0o755 });
    const path = process.env.PATH;
    process.env.PATH = `${bin}:${path}`;
    try {
      const failing = addWorktree(dir, 't0', 'main'); // one that fails must not hold up the rest
      await Promise.all([expect(failing).rejects.toThrow(/already exists/), addWorktree(dir, 't1', 'main'), discardWorktree(dir, 't0'), addWorktree(dir, 't2', 'main')]);
    } finally {
      process.env.PATH = path;
    }
    expect(existsSync(join(bin, 'overlap'))).toBe(false);
    expect(['t0', 't1', 't2'].map((id) => existsSync(join(dir, 'orchestrator/worktrees', id)))).toEqual([false, true, true]);
  });
});
