import { test, expect, _electron as electron } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ready } from '../../engine/test/agents';

function repo(dirty = false): string {
  const dir = mkdtempSync(join(tmpdir(), 'app-repo-'));
  const g = (...a: string[]) => execFileSync('git', a, { cwd: dir });
  g('init', '-q', '-b', 'main');
  g('config', 'user.email', 't@t');
  g('config', 'user.name', 't');
  writeFileSync(join(dir, 'a.txt'), 'a\n');
  g('add', '.');
  g('commit', '-q', '-m', 'init');
  if (dirty) writeFileSync(join(dir, 'a.txt'), 'changed\n');
  return dir;
}

async function launch(testRepo: string) {
  const app = await electron.launch({ args: ['.', '--no-sandbox'], env: { ...process.env, ORCH_TEST_REPO: testRepo, ...ready() } });
  return { app, page: await app.firstWindow() };
}

test('opens the window and checks a clean repo through the engine', async () => {
  const { app, page } = await launch(repo());
  await expect(page).toHaveTitle('Cadre');
  await page.getByRole('button', { name: 'Project or folder' }).click();
  await page.getByRole('menuitem', { name: 'Choose project folder' }).click();
  await expect(page.getByTestId('repo-status')).toContainText('main');
  await app.close();
});

test('explains a repo with uncommitted changes', async () => {
  const { app, page } = await launch(repo(true));
  await page.getByRole('button', { name: 'Project or folder' }).click();
  await page.getByRole('menuitem', { name: 'Choose project folder' }).click();
  await expect(page.getByTestId('repo-error')).toContainText('uncommitted changes');
  await app.close();
});

test('shows the Cadre mark in the sidebar and the greeting', async () => {
  const { app, page } = await launch(repo());
  await expect(page.locator('.side-top svg.mark')).toBeVisible();
  await expect(page.locator('.greet svg.mark')).toBeVisible();
  await app.close();
});
