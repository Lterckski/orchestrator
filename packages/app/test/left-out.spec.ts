import { test, expect, _electron as electron } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setup, two } from '../../engine/test/agents';
import { tempDir } from '../../engine/test/fakes';

test('a finished job that is not ticked is named before the merge, on Done and in an empty preview', async () => {
  const s = setup(two);
  writeFileSync(join(s.bins, 'agy.changes'), ''); // Antigravity keeps asking for a change, so Claude's job is not ticked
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

  await expect(page.getByTestId('left-out')).toHaveText('⚠ Not ticked, so not merged: one', { timeout: 20_000 });
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-review.png` });
  await page.getByRole('button', { name: 'Merge 1 into main' }).click();

  await expect(page.getByTestId('done')).toHaveText('Merged 1 of 2 jobs into main');
  await expect(page.getByTestId('left')).toContainText('one (Antigravity asked for a change)');
  await expect(page.getByTestId('together')).toHaveCount(0); // its "good to go" was about both jobs
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-done.png` });
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  const pane = page.getByRole('dialog', { name: 'Preview' });
  await expect(pane.getByRole('alert')).toContainText('Finished but not added yet: “one”. Go to Review');
  await pane.getByRole('button', { name: 'Close preview' }).click();

  await page.getByRole('button', { name: 'Look at the other job' }).click();
  await page.getByRole('checkbox', { name: 'Merge one' }).check();
  await expect(page.getByTestId('left-out')).toHaveCount(0);
  await page.getByRole('button', { name: 'Merge 1 into main' }).click();
  await expect(page.getByTestId('done')).toHaveText('Merged 2 jobs into main');
  await expect(page.getByTestId('left')).toHaveCount(0);
  await expect(page.getByTestId('together')).toContainText('good to go');
  await app.close();
});
