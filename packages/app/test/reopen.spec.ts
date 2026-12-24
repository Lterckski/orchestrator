import { test, expect, _electron as electron, type Page } from '@playwright/test';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setup, two } from '../../engine/test/agents';
import { tempDir } from '../../engine/test/fakes';

// Reopening a past run from the sidebar: its plan, board, reviews, and a merge that is still possible.
const launch = async (s: ReturnType<typeof setup>, home: string, tasks = tempDir('tasks-')) => {
  const app = await electron.launch({
    args: ['.', '--no-sandbox'],
    env: { ...process.env, ORCH_HOME: home, ORCH_TASKS_ROOT: tasks, ORCH_TEST_REPO: s.repo, CLAUDE_BIN: s.opts.claudeBin, AGY_BIN: s.opts.agyBin },
  });
  const page = await app.firstWindow();
  return { app, page, side: page.getByRole('navigation', { name: 'Projects and past goals' }) };
};
const plan = async (page: Page, goal: string) => {
  await page.getByLabel('What should get done?').fill(goal);
  await page.getByRole('button', { name: 'Make a plan' }).click();
  await expect(page.getByRole('button', { name: 'Approve and start' })).toBeVisible();
};
const run = async (page: Page, goal: string) => {
  await plan(page, goal);
  await page.getByRole('button', { name: 'Approve and start' }).click();
  await expect(page.getByRole('heading', { name: 'Review and merge' })).toBeVisible({ timeout: 20_000 });
};
const choose = async (page: Page) => {
  await page.getByRole('button', { name: 'Project or folder' }).click();
  await page.getByRole('menuitem', { name: 'Choose project folder' }).click();
};

test('an older run reopens after a restart and a newer run, and can still be merged', async () => {
  const s = setup(two);
  const home = tempDir('home-');
  const first = await launch(s, home);
  await choose(first.page);
  await run(first.page, 'first goal');
  await first.page.getByRole('button', { name: 'Not now' }).click();
  await first.page.getByRole('button', { name: 'New goal' }).click();
  await run(first.page, 'second goal');
  await first.app.close();

  const { app, page, side } = await launch(s, home);
  writeFileSync(join(s.repo, 'dirty.txt'), 'x'); // looking at a run doesn't need a clean project
  await side.getByRole('button', { name: 'first goal' }).click();
  await expect(page.getByRole('heading', { name: 'first goal' })).toBeVisible();
  await expect(page.getByTestId('lane-claude').getByTestId('job-t1')).toContainText('Reviewed');
  await expect(page.getByTestId('lane-agy').getByTestId('job-t2')).toContainText('Reviewed');
  await expect(page.getByTestId('review-t1')).toContainText('VERDICT: PASS');

  // A merge that is refused says why, and can be tried again.
  await page.getByRole('checkbox', { name: 'Merge t2' }).uncheck();
  await page.getByRole('button', { name: 'Merge 1 into main' }).click();
  await expect(page.getByTestId('error')).toContainText('uncommitted changes');
  rmSync(join(s.repo, 'dirty.txt'));
  await page.getByRole('button', { name: 'Merge 1 into main' }).click();
  await expect(page.getByTestId('done')).toHaveText('Merged t1 into main.');
  expect(existsSync(join(s.repo, 't1.txt'))).toBe(true);

  // Reopened again: the merged job keeps its review but can't be merged twice.
  await side.getByRole('button', { name: 'first goal' }).click();
  await expect(page.getByTestId('job-t1')).toContainText('Merged');
  await expect(page.getByTestId('review-t1')).toContainText('VERDICT: PASS');
  await expect(page.getByRole('checkbox', { name: 'Merge t1' })).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: 'Merge t2' })).toBeVisible();
  await app.close();
});

test('a past plan that never started reopens for approval; any run can be planned again', async () => {
  const s = setup(two);
  const { app, page, side } = await launch(s, tempDir('home-'));
  await choose(page);
  await plan(page, 'add two files');
  await side.getByRole('button', { name: 'New' }).click();
  await side.getByRole('button', { name: 'add two files' }).click();
  await page.getByRole('button', { name: 'Approve and start' }).click();
  await expect(page.getByRole('heading', { name: 'Review and merge' })).toBeVisible({ timeout: 20_000 });

  await side.getByRole('button', { name: 'add two files' }).click();
  await page.getByRole('button', { name: 'Plan again' }).click();
  await expect(page.getByLabel('What should get done?')).toHaveValue('add two files');
  await expect(page.getByTestId('repo-status')).toBeVisible();
  await app.close();
});

test('a goal saved before runs were kept fills in the goal box', async () => {
  const s = setup(two);
  const { app, page, side } = await launch(s, tempDir('home-'));
  mkdirSync(join(s.repo, 'orchestrator'));
  writeFileSync(join(s.repo, 'orchestrator/goals.jsonl'), JSON.stringify({ at: '2026-12-10T10:00:00Z', goal: 'old goal' }) + '\n');
  writeFileSync(join(s.repo, '.git/info/exclude'), 'orchestrator/\n');
  await choose(page);
  await side.getByRole('button', { name: 'old goal' }).click();
  await expect(page.getByLabel('What should get done?')).toHaveValue('old goal');
  await app.close();
});

test('clicking a task reopens its run', async () => {
  const s = setup(two);
  const { app, page, side } = await launch(s, tempDir('home-'));
  await page.getByRole('button', { name: 'Project or folder' }).click();
  await page.getByRole('menuitem', { name: /Just a task/ }).click();
  await run(page, 'Rename photos');
  await side.getByRole('button', { name: 'New' }).click();
  await side.getByRole('button', { name: 'Rename photos' }).click();
  await expect(page.getByTestId('review-t2')).toContainText('VERDICT: PASS');
  await page.getByRole('button', { name: /^Merge 2 into main/ }).click();
  await expect(page.getByTestId('done-where')).toContainText('rename-photos');
  await app.close();
});
