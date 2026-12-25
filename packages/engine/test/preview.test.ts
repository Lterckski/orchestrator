import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { addWorktree, commitAll } from '../src/git.js';
import type { Plan, Subtask } from '../src/plan.js';
import { closePreview, localUrl, openPreview } from '../src/preview.js';
import { setup } from './agents.js';

type Files = Record<string, string>;
const put = (dir: string, files: Files) => {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
};
const git = (repo: string, ...args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();

/** A project with some files, and a run whose reviewed jobs each wrote some more. */
async function run(jobs: Files[], before: Files = {}) {
  const { repo } = setup([]);
  put(repo, { '.gitignore': 'orchestrator/\n', ...before });
  await commitAll(repo, 'before');
  const subtasks: Subtask[] = [];
  for (const [i, files] of jobs.entries()) {
    const id = `t${i + 1}`;
    const wt = await addWorktree(repo, `r/${id}`, 'main');
    put(wt, files);
    await commitAll(wt, id);
    subtasks.push({ id, title: `job ${id}`, owner: 'claude', files: [], dependsOn: [], doneCheck: null, status: 'reviewed' });
  }
  const plan: Plan = { run: 'r', goal: 'g', base: 'main', baseSha: git(repo, 'rev-parse', 'main'), subtasks };
  return { repo, plan };
}

describe('preview', () => {
  it('puts the asked jobs together in a copy and leaves the project alone', async () => {
    const { repo, plan } = await run([{ 'index.html': 'hi' }, { 'app.js': '1' }, { 'no.js': '1' }]);
    const head = git(repo, 'rev-parse', 'main');
    const p = await openPreview(repo, plan, ['t1', 't2']);
    expect(readFileSync(join(p.dir, 'index.html'), 'utf8')).toBe('hi');
    expect([existsSync(join(p.dir, 'app.js')), existsSync(join(p.dir, 'no.js')), existsSync(join(repo, 'index.html'))]).toEqual([true, false, false]);
    expect(git(repo, 'rev-parse', 'main')).toBe(head);
    expect(git(repo, 'status', '--porcelain')).toBe('');
    await closePreview(repo, plan);
    expect(existsSync(p.dir)).toBe(false);
    expect(git(repo, 'branch', '--list', 'orch/*').split('\n')).toHaveLength(3);
  });

  it('can be opened again after it was left behind', async () => {
    const { repo, plan } = await run([{ 'index.html': 'hi' }]);
    await openPreview(repo, plan, ['t1']);
    const again = await openPreview(repo, plan, []);
    expect(again.pages).toEqual([]);
  });

  it('lists the pages this run changed first, then the nearest index page', async () => {
    const { repo, plan } = await run([{ 'tools/calc.html': '' }], { 'docs/index.html': '', 'index.html': '', 'about.html': '' });
    expect((await openPreview(repo, plan, ['t1'])).pages).toEqual(['tools/calc.html', 'index.html', 'about.html', 'docs/index.html']);
  });

  it('says so when two jobs do not fit together, and cleans up', async () => {
    const { repo, plan } = await run([{ 'a.html': 'one' }, { 'a.html': 'two' }]);
    await expect(openPreview(repo, plan, ['t1', 't2'])).rejects.toThrow('“job t2” changes the same lines');
    expect(git(repo, 'worktree', 'list')).not.toContain('preview');
  });

  it('finds the command that starts a project with a dev server', async () => {
    const pkg = (o: object) => JSON.stringify(o);
    const start = async (files: Files) => {
      const { repo, plan } = await run([files]);
      const p = await openPreview(repo, plan, ['t1']);
      return p.start && { command: p.start.command, script: p.start.script, in: p.start.cwd.slice(p.dir.length) };
    };
    expect(await start({ 'package.json': pkg({ scripts: { dev: 'vite', start: 'x' }, devDependencies: { vite: '1' } }) })).toEqual({ command: 'npm install && npm run dev', script: 'vite', in: '' });
    expect(await start({ 'web/package.json': pkg({ scripts: { start: 'node s.js' } }), 'web/yarn.lock': '' })).toEqual({ command: 'yarn run start', script: 'node s.js', in: '/web' });
    expect(await start({ 'package.json': pkg({ scripts: { test: 'x' } }), 'index.html': '' })).toBeNull();
    expect(await start({ 'package.json': '{broken', 'index.html': '' })).toBeNull();
  });

  it('reads the address a dev server prints', () => {
    expect(localUrl('  ➜  Local:   http://localhost:\u001b[1m5173\u001b[22m/')).toBe('http://localhost:5173/');
    expect(localUrl('ready on http://0.0.0.0:3000/app')).toBe('http://localhost:3000/app');
    expect(localUrl('Server listening on port 8080')).toBe('http://localhost:8080/');
    expect(localUrl('Port 5173 is in use, trying another one...')).toBeNull();
    expect(localUrl('see https://vite.dev/config')).toBeNull();
  });
});
