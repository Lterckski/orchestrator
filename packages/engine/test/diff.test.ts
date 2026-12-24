import { describe, it, expect } from 'vitest';
import { join } from 'node:path';
import { makePlan, runAll, mergeApproved, openRun } from '../src/orchestrate.js';
import { jobDiff, inPlan, parseDiff } from '../src/diff.js';
import { type Subtask } from '../src/plan.js';
import { setup, two } from './agents.js';

const job = (id: string, more: Partial<Subtask> = {}): Subtask => ({ id, title: id, owner: 'claude', files: [`${id}.txt`], dependsOn: [], doneCheck: null, status: 'planned', ...more });

describe('what a job changed', () => {
  it('shows it per file with counts, before and after the merge', async () => {
    const { repo, opts } = setup(two);
    const plan = await runAll(repo, await makePlan(repo, 'g', opts), opts);
    const want = [{ path: 't1.txt', add: 1, del: 0, extra: false, lines: ['@@ -0,0 +1 @@', '+claude'] }];
    expect(await jobDiff(repo, plan, 't1')).toMatchObject(want);
    await mergeApproved(repo, plan, ['t1', 't2']);
    expect(await jobDiff(repo, plan, 't1')).toMatchObject(want);
    expect(await jobDiff(repo, await openRun(repo, plan.run!), 't2')).toMatchObject([{ path: 't2.txt', add: 1 }]);
  });

  it('marks files the plan did not list, and has nothing for a job that never ran', async () => {
    const { repo, opts } = setup([{ ...two[0], files: ['other.txt'] }, two[1]]);
    const plan = await makePlan(repo, 'g', opts);
    expect(await jobDiff(repo, plan, 't1')).toEqual([]);
    await runAll(repo, plan, opts);
    expect((await jobDiff(repo, plan, 't1'))[0].extra).toBe(true);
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
