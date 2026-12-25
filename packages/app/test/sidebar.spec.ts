import { test, expect, _electron as electron, type Locator } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { setup, two } from '../../engine/test/agents';
import { tempDir } from '../../engine/test/fakes';

// Sidebar: New, search, projects (pinnable) with their past goals, and tasks.
test('sidebar lists the project and its goals, reopens a plan, pins and searches', async () => {
  const s = setup(two);
  const name = basename(s.repo);
  const app = await electron.launch({
    args: ['.', '--no-sandbox'],
    env: { ...process.env, ORCH_HOME: tempDir('home-'), ORCH_TASKS_ROOT: tempDir('tasks-'), ORCH_TEST_REPO: s.repo, CLAUDE_BIN: s.opts.claudeBin, AGY_BIN: s.opts.agyBin },
  });
  const page = await app.firstWindow();
  const side = page.getByRole('navigation', { name: 'Runs' });
  await expect(side).toContainText('Goals without a project show up here.');

  await page.getByRole('button', { name: 'Project or folder' }).click();
  await page.getByRole('menuitem', { name: 'Choose project folder' }).click();
  await expect(side.getByRole('button', { name, exact: true })).toBeVisible();

  await page.getByLabel('Your goal').fill('add two files');
  await page.getByRole('button', { name: 'Plan it' }).click();
  await expect(page.getByRole('button', { name: 'Approve and start' })).toBeVisible();
  await expect(side.getByRole('button', { name: 'add two files' })).toBeVisible();

  // New goes back to the start; a past goal reopens its plan.
  await side.getByRole('button', { name: 'New goal' }).click();
  await expect(page.getByTestId('repo-status')).toContainText(name); // a new goal stays in the project
  await side.getByRole('button', { name: 'add two files' }).click();
  await expect(page.locator('header')).toContainText(name);
  await expect(page.getByRole('button', { name: 'Approve and start' })).toBeVisible();

  await side.getByRole('button', { name: `Pin ${name}` }).click();
  await expect(side.getByRole('button', { name: `Unpin ${name}` })).toBeVisible();

  await side.getByLabel('Search projects and goals').fill('zzz');
  await expect(side).toContainText('Nothing matches.');
  await side.getByLabel('Search projects and goals').fill('two');
  await expect(side.getByRole('button', { name: 'add two files' })).toBeVisible();
  await app.close();
});

/** The Projects or Chats part of the sidebar. */
const part = (side: Locator, name: string) => side.getByRole('region', { name, exact: true });

test('a goal without a folder is a chat, a goal in a folder stays under its project', async () => {
  const s = setup(two);
  const name = basename(s.repo);
  const app = await electron.launch({
    args: ['.', '--no-sandbox'],
    env: { ...process.env, ORCH_HOME: tempDir('home-'), ORCH_TASKS_ROOT: tempDir('tasks-'), ORCH_TEST_REPO: s.repo, CLAUDE_BIN: s.opts.claudeBin, AGY_BIN: s.opts.agyBin },
  });
  const page = await app.firstWindow();
  const side = page.getByRole('navigation', { name: 'Runs' });

  // Add a project from the sidebar and plan a goal in it.
  await side.getByRole('button', { name: 'Add a project' }).click();
  await expect(page.getByTestId('repo-status')).toContainText(name);
  await page.getByLabel('Your goal').fill('add two files');
  await page.getByRole('button', { name: 'Plan it' }).click();
  await expect(page.getByRole('button', { name: 'Approve and start' })).toBeVisible();
  await expect(part(side, 'Projects').getByRole('button', { name: 'add two files' })).toBeVisible();

  // New chat leaves the project; "New goal" alone would stay in it.
  await side.getByRole('button', { name: 'New chat' }).click();
  await expect(page.getByTestId('repo-status')).toContainText('New task folder');
  await page.getByLabel('Your goal').fill('Rename photos by date');
  await page.getByRole('button', { name: 'Plan it' }).click();
  await expect(page.getByRole('button', { name: 'Approve and start' })).toBeVisible();
  await expect(part(side, 'Chats').getByRole('button', { name: 'Rename photos by date' })).toBeVisible();
  await expect(part(side, 'Chats').getByRole('button', { name: 'add two files' })).toHaveCount(0);
  await expect(part(side, 'Projects').getByRole('button', { name: 'Rename photos by date' })).toHaveCount(0);

  // The project folds away and stays folded when the sidebar comes back.
  const folder = side.getByRole('button', { name, exact: true });
  await folder.click();
  await expect(folder).toHaveAttribute('aria-expanded', 'false');
  await expect(side.getByRole('button', { name: 'add two files' })).toHaveCount(0);
  await side.getByRole('button', { name: 'Hide the sidebar' }).click();
  await page.getByRole('button', { name: 'Show the sidebar' }).click();
  await expect(folder).toHaveAttribute('aria-expanded', 'false');

  await folder.hover();
  await side.getByRole('button', { name: `Start a goal in ${name}` }).click();
  await expect(page.getByTestId('repo-status')).toContainText(name);
  await app.close();
});

test('a goal being planned shows in its own project, and a folded project says so', async () => {
  const s = setup(two);
  const name = basename(s.repo);
  writeFileSync(join(s.bins, 'plan.delay'), '4');
  const app = await electron.launch({
    args: ['.', '--no-sandbox'],
    env: { ...process.env, ORCH_HOME: tempDir('home-'), ORCH_TASKS_ROOT: tempDir('tasks-'), ORCH_TEST_REPO: s.repo, CLAUDE_BIN: s.opts.claudeBin, AGY_BIN: s.opts.agyBin },
  });
  const page = await app.firstWindow();
  const side = page.getByRole('navigation', { name: 'Runs' });
  await side.getByRole('button', { name: 'Add a project' }).click();
  await expect(page.getByTestId('repo-status')).toContainText(name);
  await page.getByLabel('Your goal').fill('add two files');
  await page.getByRole('button', { name: 'Plan it' }).click();
  await expect(part(side, 'Projects').getByRole('button', { name: 'add two files' })).toContainText('Planning');

  const folder = side.getByRole('button', { name, exact: true });
  await folder.click();
  await expect(folder).toContainText('Planning');
  await expect(page.getByRole('button', { name: 'Approve and start' })).toBeVisible();
  await expect(folder).not.toContainText('Planning');
  await app.close();
});
