import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { newTaskFolder, slug } from '../src/tasks.js';
import { preflight } from '../src/git.js';
import { tempDir } from './fakes.js';

describe('tasks without a project', () => {
  it('slugs a goal into a short folder name', () => {
    expect(slug('Write a script that renames my photos by date!')).toBe('write-a-script-that-renames-my');
    expect(slug('   ')).toBe('task');
    expect(slug('Résumé ✨ ideas')).toBe('resume-ideas');
  });

  it('makes a fresh git folder that passes preflight, with the goal in its README', async () => {
    const root = tempDir('tasks-');
    const dir = await newTaskFolder('Rename photos by date', root);
    expect(dirname(dir)).toBe(root);
    expect(dir).toMatch(/rename-photos-by-date$/);
    expect(readFileSync(join(dir, 'README.md'), 'utf8')).toContain('Rename photos by date');
    const p = await preflight(dir);
    expect(p.base).toBe('main');
    expect(execFileSync('git', ['log', '--oneline'], { cwd: dir }).toString()).toMatch(/Start task/);
  });

  it('never reuses a folder: a second task with the same goal gets its own', async () => {
    const root = tempDir('tasks-');
    const a = await newTaskFolder('same', root);
    const b = await newTaskFolder('same', root);
    expect(a).not.toBe(b);
    expect(existsSync(join(b, '.git'))).toBe(true);
  });

  it('can commit in the task folder even when git has no global name or email', async () => {
    const root = tempDir('tasks-');
    const old = { g: process.env.GIT_CONFIG_GLOBAL, s: process.env.GIT_CONFIG_NOSYSTEM };
    process.env.GIT_CONFIG_GLOBAL = '/dev/null';
    process.env.GIT_CONFIG_NOSYSTEM = '1';
    try {
      const dir = await newTaskFolder('no identity', root);
      writeFileSync(join(dir, 'x.txt'), 'x');
      execFileSync('git', ['add', '.'], { cwd: dir });
      execFileSync('git', ['commit', '-q', '-m', 'x'], { cwd: dir }); // throws without an identity
    } finally {
      if (old.g === undefined) delete process.env.GIT_CONFIG_GLOBAL;
      else process.env.GIT_CONFIG_GLOBAL = old.g;
      if (old.s === undefined) delete process.env.GIT_CONFIG_NOSYSTEM;
      else process.env.GIT_CONFIG_NOSYSTEM = old.s;
    }
  });
});
