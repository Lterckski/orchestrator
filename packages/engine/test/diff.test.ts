import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { jobRef, makePlan, runAll, mergeApproved, openRun } from '../src/orchestrate.js';
import { jobFile, jobFiles, inPlan, parseDiff } from '../src/diff.js';
import { worktreeOf } from '../src/git.js';
import { type Subtask } from '../src/plan.js';
import { setup, two } from './agents.js';

const job = (id: string, more: Partial<Subtask> = {}): Subtask => ({ id, title: id, owner: 'claude', files: [`${id}.txt`], dependsOn: [], doneCheck: null, status: 'planned', ...more });

describe('what a job changed', () => {
  it('shows it per file with counts, before and after the merge', async () => {
    const { repo, opts } = setup(two);
    const plan = await runAll(repo, await makePlan(repo, 'g', opts), opts);
    const want = [{ path: 't1.txt', state: 'added', add: 1, del: 0, extra: false, lines: ['@@ -0,0 +1 @@', '+claude'] }];
    expect((await jobFiles(repo, plan, 't1')).files).toMatchObject(want);
    await mergeApproved(repo, plan, ['t1', 't2']);
    expect((await jobFiles(repo, plan, 't1')).files).toMatchObject(want);
    expect((await jobFiles(repo, await openRun(repo, plan.run!), 't2')).files).toMatchObject([{ path: 't2.txt', add: 1 }]);
  });

  it('marks files the plan did not list, and has nothing for a job that never ran', async () => {
    const { repo, opts } = setup([{ ...two[0], files: ['other.txt'] }, two[1]]);
    const plan = await makePlan(repo, 'g', opts);
    expect((await jobFiles(repo, plan, 't1')).files).toEqual([]);
    await runAll(repo, plan, opts);
    expect((await jobFiles(repo, plan, 't1')).files[0].extra).toBe(true);
  });

  it('shows a job while its agent is still writing, without touching its worktree or index', async () => {
    const { repo, bins, opts } = setup(two);
    writeFileSync(join(bins, 'steps'), '3');
    const plan = await makePlan(repo, 'g', opts);
    let started = () => {};
    const working = new Promise<void>((r) => (started = r));
    const run = runAll(repo, plan, { ...opts, onEvent: (e) => e.type === 'progress' && e.id === 't1' && e.steps.length && started() });
    await working;
    const wt = worktreeOf(repo, jobRef(plan, 't1'));
    mkdirSync(join(wt, 'src'));
    writeFileSync(join(wt, 'src', 'new one.js'), 'a\nb\n');
    writeFileSync(join(wt, 'README.md'), 'hello\n');
    const git = (...a: string[]) => execFileSync('git', a, { cwd: wt }).toString().trim();
    const index = git('rev-parse', '--git-path', 'index');
    const before = readFileSync(index);

    const { files, tree } = await jobFiles(repo, plan, 't1');
    expect(files).toMatchObject([
      { path: 'README.md', state: 'changed', add: 1, del: 1 },
      { path: 'src/new one.js', state: 'added', add: 2, del: 0, extra: true },
    ]);
    expect(tree).toEqual(['README.md', 'src/new one.js']); // not the step list the job keeps for itself
    expect(readFileSync(index).equals(before)).toBe(true);

    rmSync(join(wt, 'README.md'));
    expect((await jobFiles(repo, plan, 't1')).files[0]).toMatchObject({ path: 'README.md', state: 'deleted' });
    await run;
  });

  it("lists the project's files with the job's work in them, before and after the merge, and reads the ones it left alone", async () => {
    const { repo, opts } = setup(two);
    const plan = await runAll(repo, await makePlan(repo, 'g', opts), opts);
    expect((await jobFiles(repo, plan, 't1')).tree).toEqual(['README.md', 't1.txt']);
    expect(await jobFile(repo, plan, 't1', 'README.md')).toBe('hi\n');
    expect(await jobFile(repo, plan, 't1', '../../etc/passwd')).toBeNull();
    expect(await jobFile(repo, plan, 't1', 'nope')).toBeNull();
    await mergeApproved(repo, plan, ['t1']);
    expect((await jobFiles(repo, plan, 't1')).tree).toEqual(['README.md', 't1.txt']);
    expect(await jobFile(repo, plan, 't1', 'README.md')).toBe('hi\n');
  });

  it('reads deleted lines that look like headers, binary files and odd names', () => {
    const files = parseDiff(
      ['diff --git a/a b.md b/a b.md', '--- a/a b.md', '+++ b/a b.md', '@@ -1,2 +1 @@', '--- a/old', ' keep', 'diff --git a/x.png b/x.png', 'new file mode 100644', 'Binary files /dev/null and b/x.png differ', ''].join('\n'),
    );
    expect(files).toMatchObject([{ path: 'a b.md', add: 0, del: 1 }, { path: 'x.png', binary: true }]);
  });

  it('knows folders and patterns in a planned file list', () => {
    expect(inPlan('src/a.ts', ['src/a.ts'])).toBe(true);
    expect(inPlan('docs/x/y.md', ['docs/'])).toBe(true);
    expect(inPlan('docs/x/y.md', ['docs'])).toBe(true);
    expect(inPlan('test/a.test.ts', ['test/*.ts'])).toBe(true);
    expect(inPlan('test/deep/a.ts', ['test/*.ts'])).toBe(false);
    expect(inPlan('test/deep/a.ts', ['test/**/*.ts'])).toBe(true);
    expect(inPlan('src/ab.ts', ['src/a'])).toBe(false);
    expect(inPlan('any', [])).toBe(true); // the job was free to pick its files
  });
});
