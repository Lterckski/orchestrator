import { test, expect, _electron as electron } from '@playwright/test';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { setup, two } from '../../engine/test/agents';
import { tempDir } from '../../engine/test/fakes';

// A task without a project: no folder to choose; the app makes one in the tasks folder.
test('just a task: no folder picked, runs in a new task folder, merge approval still asked', async () => {
  const s = setup(two);
  const root = tempDir('tasks-');
  const app = await electron.launch({
    args: ['.', '--no-sandbox'],
    env: { ...process.env, ORCH_TASKS_ROOT: root, CLAUDE_BIN: s.opts.claudeBin, AGY_BIN: s.opts.agyBin },
  });
  const page = await app.firstWindow();
  await page.getByLabel('What should get done?').fill('Rename photos by date');
  expect(readdirSync(root)).toHaveLength(0); // nothing made until you ask for a plan

  await page.getByRole('button', { name: 'Make a plan' }).click();
  await page.getByRole('button', { name: 'Approve and start' }).click();
  await page.getByRole('button', { name: /^Merge 2 into main/ }).click({ timeout: 20_000 });

  const dir = join(root, 'rename-photos-by-date');
  await expect(page.getByTestId('done-where')).toContainText(dir);
  expect(existsSync(join(dir, 't1.txt'))).toBe(true);
  await expect(page.getByRole('button', { name: 'Show in Finder' })).toBeVisible();
  await app.close();
});

test('Just a task clears a chosen folder', async () => {
  const s = setup(two);
  const app = await electron.launch({ args: ['.', '--no-sandbox'], env: { ...process.env, ORCH_TEST_REPO: s.repo, ORCH_TASKS_ROOT: tempDir('tasks-') } });
  const page = await app.firstWindow();
  await page.getByRole('button', { name: 'Project or folder' }).click();
  await page.getByRole('menuitem', { name: 'Choose project folder' }).click();
  await expect(page.getByTestId('repo-status')).toBeVisible();
  await page.getByRole('button', { name: 'Project or folder' }).click();
  await expect(page.getByText('New folder in ~/Orchestrator/tasks')).toBeVisible();
  await page.getByRole('menuitem', { name: /Just a task/ }).click();
  await expect(page.getByTestId('repo-status')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Project or folder', exact: true })).toBeVisible();
  await app.close();
});
