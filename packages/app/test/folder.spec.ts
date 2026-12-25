import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ready } from '../../engine/test/agents';
import { tempDir } from '../../engine/test/fakes';

// Picking a folder that isn't a git repo yet: Cadre offers to set it up, and changes nothing before a yes.
async function pick(folder: string, tasks = tempDir('tasks-')) {
  const app = await electron.launch({ args: ['.', '--no-sandbox'], env: { ...process.env, ORCH_HOME: tempDir('home-'), ORCH_TASKS_ROOT: tasks, ORCH_TEST_REPO: folder, ...ready() } });
  return { app, page: await app.firstWindow() };
}
const answer = (app: ElectronApplication, response: number) =>
  app.evaluate(({ dialog }, response) => {
    dialog.showMessageBox = (async (_w: unknown, o: { detail: string }) => (((globalThis as { told?: string }).told = o.detail), { response, checkboxChecked: false })) as unknown as typeof dialog.showMessageBox;
  }, response);
const told = (app: ElectronApplication) => app.evaluate(() => (globalThis as { told?: string }).told);
async function choose(page: Page) {
  await page.getByRole('button', { name: 'Project or folder' }).click();
  await page.getByRole('menuitem', { name: 'Choose project folder' }).click();
}

test('a plain folder is set up after a yes, and left alone after a no', async () => {
  const dir = tempDir('plain-');
  writeFileSync(join(dir, 'notes.txt'), 'mine\n');
  const { app, page } = await pick(dir);
  await page.getByLabel('Your goal').fill('Sort my notes');

  await answer(app, 1);
  await choose(page);
  await expect.poll(() => told(app)).toContain('the 1 file in it');
  await expect(page.getByTestId('repo-status')).toHaveText('New task folder');
  await expect(page.getByTestId('repo-error')).toHaveCount(0);
  expect(existsSync(join(dir, '.git'))).toBe(false);

  await answer(app, 0);
  await choose(page);
  await expect(page.getByTestId('repo-status')).toContainText('main');
  await expect(page.getByLabel('Your goal')).toHaveValue('Sort my notes');
  expect(execFileSync('git', ['ls-files'], { cwd: dir }).toString()).toBe('notes.txt\n');
  await app.close();
});

test("Cadre's own tasks folder is never set up; the note says the goal can still be planned", async () => {
  const tasks = tempDir('tasks-');
  const { app, page } = await pick(tasks, tasks);
  await answer(app, 0);
  await choose(page);
  const note = page.getByTestId('repo-error');
  await expect(note).toContainText('Cadre keeps its task folders');
  await expect(note).toContainText('You can still plan this goal');
  expect(await told(app)).toBeUndefined();
  expect(existsSync(join(tasks, '.git'))).toBe(false);
  await page.getByLabel('Your goal').fill('Build a calculator');
  await expect(page.getByRole('button', { name: 'Plan it' })).toBeEnabled();
  await app.close();
});

test('a folder full of projects is not offered', async () => {
  const dir = tempDir('projects-');
  mkdirSync(join(dir, 'app'));
  execFileSync('git', ['init', '-q'], { cwd: join(dir, 'app') });
  const { app, page } = await pick(dir);
  await answer(app, 0);
  await choose(page);
  await expect(page.getByTestId('repo-error')).toContainText('Pick one of them');
  expect(existsSync(join(dir, '.git'))).toBe(false);
  await app.close();
});
