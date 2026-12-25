import { test, expect, _electron as electron } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setup, two } from '../../engine/test/agents';
import { tempDir } from '../../engine/test/fakes';

// The Review screen while a job is still being built, and the project's files beside its changes.
async function launch(s: ReturnType<typeof setup>) {
  const app = await electron.launch({
    args: ['.', '--no-sandbox'],
    env: { ...process.env, ORCH_HOME: tempDir('home-'), ORCH_TASKS_ROOT: tempDir('tasks-'), ORCH_TEST_REPO: s.repo, CLAUDE_BIN: s.opts.claudeBin, AGY_BIN: s.opts.agyBin },
  });
  const page = await app.firstWindow();
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.getByRole('button', { name: 'Project or folder' }).click();
  await page.getByRole('menuitem', { name: 'Choose project folder' }).click();
  await page.getByLabel('Your goal').fill('add two files');
  await page.getByRole('button', { name: 'Plan it' }).click();
  await page.getByRole('button', { name: 'Approve and start' }).click();
  return { app, page, detail: page.getByTestId('job-detail'), tree: page.getByRole('navigation', { name: 'Files' }) };
}
const worktree = (repo: string, id: string) => {
  const root = join(repo, 'orchestrator', 'worktrees');
  return join(root, readdirSync(root)[0], id);
};
const ready = { timeout: 25_000 };

test('a job shows its steps and its changes while its agent is still working', async () => {
  const s = setup(two);
  writeFileSync(join(s.bins, 'steps'), '9');
  const { app, page, detail } = await launch(s);
  await page.getByRole('button', { name: 'Review', exact: true }).click(); // before anything is finished
  await expect(detail.getByRole('listitem').filter({ hasText: 'Write t1.txt' })).toBeVisible();
  await expect(detail).toContainText('Running a command');
  await expect(detail).toContainText('No files changed yet');

  const wt = worktree(s.repo, 't1');
  writeFileSync(join(wt, 'draft.js'), 'one\n');
  await expect(detail.locator('.line.add')).toHaveText(['+one']);
  writeFileSync(join(wt, 'draft.js'), 'one\ntwo\n');
  await expect(detail.locator('.line.add')).toHaveText(['+one', '+two']);
  await expect(detail).not.toContainText('JOB_STEPS.md');

  await expect(page.getByRole('heading', { name: '2 ready to merge' })).toBeVisible(ready);
  await expect(detail.locator('.diff')).toHaveCount(2);
  await expect(detail).toContainText('reviewed by Antigravity');
  await app.close();
});

test('the files of the project are beside the changes, and each one opens', async () => {
  const s = setup(two);
  mkdirSync(join(s.repo, 'src', 'deep'), { recursive: true });
  writeFileSync(join(s.repo, 'src', 'deep', 'old.js'), 'untouched\n');
  execFileSync('git', ['add', '.'], { cwd: s.repo });
  execFileSync('git', ['commit', '-qm', 'more'], { cwd: s.repo });
  const { app, page, detail, tree } = await launch(s);
  await expect(page.getByRole('heading', { name: '2 ready to merge' })).toBeVisible(ready);

  await expect(tree.getByRole('button', { name: 't1.txt, added' })).toBeVisible();
  await expect(tree.getByRole('button', { name: 'old.js' })).toHaveCount(0); // folders without changes start closed
  await tree.getByRole('button', { name: 'src' }).click();
  await tree.getByRole('button', { name: 'deep' }).click();
  await tree.getByRole('button', { name: 'old.js' }).click();
  await expect(detail).toContainText('untouched');
  await expect(detail).toContainText("This job didn't change this file");
  await expect(detail.locator('.diff .line.add')).toHaveCount(0);

  await tree.getByRole('button', { name: 't1.txt, added' }).click();
  await expect(detail.locator('.line.add')).toHaveText('+claude');
  await app.close();
});
