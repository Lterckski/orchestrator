import { test, expect, _electron as electron } from '@playwright/test';
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ready, setup, two } from '../../engine/test/agents';
import { tempDir } from '../../engine/test/fakes';

// A task without a project: no folder to choose; the app makes one in the tasks folder.
test('just a task: no folder picked, runs in a new task folder, merge approval still asked', async () => {
  const s = setup(two);
  const root = tempDir('tasks-');
  const app = await electron.launch({
    args: ['.', '--no-sandbox'],
    env: { ...process.env, ORCH_HOME: tempDir('home-'), ORCH_TASKS_ROOT: root, CLAUDE_BIN: s.opts.claudeBin, AGY_BIN: s.opts.agyBin },
  });
  const page = await app.firstWindow();
  await page.getByLabel('Your goal').fill('Rename photos by date');
  expect(readdirSync(root)).toHaveLength(0);

  await page.getByRole('button', { name: 'Plan it' }).click();
  await expect(page.getByRole('button', { name: 'Approve and start' })).toBeVisible();
  expect(readdirSync(root)).toHaveLength(0); // nothing made until you approve the plan
  await page.getByRole('button', { name: 'Approve and start' }).click();
  await page.getByRole('button', { name: 'Save 2 to your task folder' }).click({ timeout: 20_000 });

  const dir = join(root, 'rename-photos-by-date');
  await expect(page.getByTestId('done-where')).toContainText(dir);
  expect(existsSync(join(dir, 't1.txt'))).toBe(true);
  await expect(page.getByRole('button', { name: 'Show in Finder' })).toBeVisible();
  await app.close();
});

test('chat with no folder makes none; the plan that follows gets one named after its goal when approved', async () => {
  const s = setup(two);
  const root = tempDir('tasks-');
  const env = { ...process.env, ORCH_HOME: tempDir('home-'), ORCH_TASKS_ROOT: root, CLAUDE_BIN: s.opts.claudeBin, AGY_BIN: s.opts.agyBin };
  const says = (result: string) => writeFileSync(join(s.bins, 'plan.response'), JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result }));
  let app = await electron.launch({ args: ['.', '--no-sandbox'], env });
  let page = await app.firstWindow();
  const send = async (text: string) => {
    await page.getByLabel('Your goal').fill(text);
    await page.getByRole('button', { name: /^(Plan it|Send)$/ }).click();
  };
  says('```json\n{"reply":"Hi! What should we build?"}\n```');
  await send('hey');
  await expect(page.getByTestId('chat-claude')).toContainText('Hi! What should we build?');
  await expect(page.getByTestId('repo-status')).toHaveText('New task folder');
  expect(readdirSync(root)).toHaveLength(0);
  await expect(page.getByRole('navigation', { name: 'Runs' }).getByRole('button', { name: 'hey' })).toHaveCount(0);

  says('```json\n' + JSON.stringify({ goal: 'g', subtasks: two }) + '\n```');
  await send('Rename photos by date');
  await expect(page.getByRole('button', { name: 'Approve and start' })).toBeVisible();
  expect(readdirSync(root)).toHaveLength(0);
  await app.close();

  // The plan is still there after a restart, and gets its folder when it is approved.
  app = await electron.launch({ args: ['.', '--no-sandbox'], env });
  page = await app.firstWindow();
  await page.getByRole('navigation', { name: 'Runs' }).getByRole('button', { name: 'Rename photos by date' }).click();
  await page.getByRole('button', { name: 'Approve and start' }).click();
  await expect(page.getByRole('button', { name: 'Save 2 to your task folder' })).toBeVisible({ timeout: 20_000 });
  expect(readdirSync(root)).toEqual(['rename-photos-by-date']);
  await expect(page.getByRole('navigation', { name: 'Runs' }).getByRole('button', { name: 'Rename photos by date' })).toHaveCount(1);

  // A discarded plan leaves nothing behind.
  await page.getByRole('button', { name: 'New goal' }).click();
  await send('Another idea');
  await page.getByRole('button', { name: 'Discard' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Discard' }).click();
  await expect(page.getByLabel('Your goal')).toBeVisible();
  expect(readdirSync(root)).toEqual(['rename-photos-by-date']);
  expect(readdirSync(join(env.ORCH_HOME, 'drafts'))).toEqual([]);
  await app.close();
});

test('Just a task clears a chosen folder', async () => {
  const s = setup(two);
  const app = await electron.launch({ args: ['.', '--no-sandbox'], env: { ...process.env, ORCH_TEST_REPO: s.repo, ORCH_TASKS_ROOT: tempDir('tasks-'), ...ready() } });
  const page = await app.firstWindow();
  await page.getByRole('button', { name: 'Project or folder' }).click();
  await page.getByRole('menuitem', { name: 'Choose project folder' }).click();
  await expect(page.getByTestId('repo-status')).toBeVisible();
  await page.getByRole('button', { name: 'Project or folder' }).click();
  await expect(page.getByText('New folder in ~/Orchestrator/tasks')).toBeVisible();
  await page.getByRole('menuitem', { name: /Just a task/ }).click();
  await expect(page.getByTestId('repo-status')).toHaveText('New task folder');
  await app.close();
});
