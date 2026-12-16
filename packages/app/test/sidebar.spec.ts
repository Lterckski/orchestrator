import { test, expect, _electron as electron } from '@playwright/test';
import { basename } from 'node:path';
import { setup, two } from '../../engine/test/agents';
import { tempDir } from '../../engine/test/fakes';

// Sidebar: New, search, projects (pinnable) with their past goals, and tasks.
test('sidebar lists the project and its goals, reopens a goal, pins and searches', async () => {
  const s = setup(two);
  const name = basename(s.repo);
  const app = await electron.launch({
    args: ['.', '--no-sandbox'],
    env: { ...process.env, ORCH_HOME: tempDir('home-'), ORCH_TASKS_ROOT: tempDir('tasks-'), ORCH_TEST_REPO: s.repo, CLAUDE_BIN: s.opts.claudeBin, AGY_BIN: s.opts.agyBin },
  });
  const page = await app.firstWindow();
  const side = page.getByRole('navigation', { name: 'Projects and past goals' });
  await expect(side).toContainText('Projects you open show up here.');

  await page.getByRole('button', { name: 'Project or folder' }).click();
  await page.getByRole('menuitem', { name: 'Choose project folder' }).click();
  await expect(side.getByRole('button', { name, exact: true })).toBeVisible();

  await page.getByLabel('What should get done?').fill('add two files');
  await page.getByRole('button', { name: 'Make a plan' }).click();
  await expect(page.getByRole('button', { name: 'Approve and start' })).toBeVisible();
  await expect(side.getByRole('button', { name: 'add two files' })).toBeVisible();

  // New goes back to the start; a past goal reopens its project with the goal filled in.
  await side.getByRole('button', { name: 'New' }).click();
  await expect(page.getByRole('button', { name: 'Project or folder', exact: true })).toBeVisible();
  await side.getByRole('button', { name: 'add two files' }).click();
  await expect(page.getByTestId('repo-status')).toContainText(name);
  await expect(page.getByLabel('What should get done?')).toHaveValue('add two files');

  await side.getByRole('button', { name: `Pin ${name}` }).click();
  await expect(side.getByRole('heading', { name: 'Pinned' })).toBeVisible();
  await expect(side.getByRole('button', { name: `Unpin ${name}` })).toBeVisible();

  await side.getByLabel('Search projects and goals').fill('zzz');
  await expect(side).toContainText('Nothing matches.');
  await side.getByLabel('Search projects and goals').fill('two');
  await expect(side.getByRole('button', { name: 'add two files' })).toBeVisible();
  await app.close();
});

test('tasks show under Tasks, not Projects', async () => {
  const s = setup(two);
  const app = await electron.launch({
    args: ['.', '--no-sandbox'],
    env: { ...process.env, ORCH_HOME: tempDir('home-'), ORCH_TASKS_ROOT: tempDir('tasks-'), CLAUDE_BIN: s.opts.claudeBin, AGY_BIN: s.opts.agyBin },
  });
  const page = await app.firstWindow();
  const side = page.getByRole('navigation', { name: 'Projects and past goals' });
  await page.getByRole('button', { name: 'Project or folder' }).click();
  await page.getByRole('menuitem', { name: /Just a task/ }).click();
  await page.getByLabel('What should get done?').fill('Rename photos by date');
  await page.getByRole('button', { name: 'Make a plan' }).click();
  await expect(side.getByRole('heading', { name: 'Tasks' })).toBeVisible();
  await expect(side.getByRole('button', { name: 'Rename photos by date' })).toBeVisible();
  await expect(side.getByRole('heading', { name: 'Projects' })).toHaveCount(0);
  await app.close();
});
