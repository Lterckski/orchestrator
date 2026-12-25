import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { clearDrafts, newTaskFolder, slug } from '../src/tasks.js';
import { keepTask, makePlan, openRun, runAll } from '../src/orchestrate.js';
import { listTasks, noteGoal, readGoals } from '../src/projects.js';
import { preflight } from '../src/git.js';
import { setup, two } from './agents.js';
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

  it('moves an approved plan from its draft to a task folder named after the goal, and it runs there', async () => {
    const { opts } = setup(two);
    const [drafts, root] = [tempDir('drafts-'), tempDir('tasks-')];
    const draft = await newTaskFolder('hey', drafts);
    const plan = await makePlan(draft, 'Rename photos by date', opts);

    const dir = await keepTask(draft, plan, root);
    expect(readdirSync(root)).toEqual(['rename-photos-by-date']);
    expect(existsSync(draft)).toBe(false);
    expect(readFileSync(join(dir, 'README.md'), 'utf8')).toContain('Rename photos by date');
    expect(plan.baseSha).toBe((await preflight(dir)).baseSha);
    expect(await openRun(dir, plan.run!)).toEqual(plan);
    expect(readGoals(dir).map((g) => g.goal)).toEqual(['Rename photos by date']);
    expect((await runAll(dir, plan, opts)).subtasks.map((s) => s.status)).toEqual(['reviewed', 'reviewed']);
  });

  it('clears old drafts that never became a plan, and keeps the others', async () => {
    const drafts = tempDir('drafts-');
    const old = new Date(Date.now() - 2 * 24 * 60 * 60_000);
    const [chat, waiting] = [await newTaskFolder('old chat', drafts), await newTaskFolder('old plan', drafts)];
    await newTaskFolder('new chat', drafts);
    noteGoal(waiting, 'old plan', '20261224-120000');
    for (const d of [chat, waiting]) utimesSync(d, old, old);
    clearDrafts(drafts);
    expect(readdirSync(drafts).sort()).toEqual(['new-chat', 'old-plan']);
    expect(listTasks(join(drafts, 'nothing-here'))).toEqual([]);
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
