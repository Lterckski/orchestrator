import { test, expect, _electron as electron } from '@playwright/test';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setup, two } from '../../engine/test/agents';

// Full flow with fake claude and agy: goal, plan approval, parallel run, cross-review, merge approval.
async function launch(s: ReturnType<typeof setup>) {
  const app = await electron.launch({
    args: ['.', '--no-sandbox'],
    env: { ...process.env, ORCH_TEST_REPO: s.repo, CLAUDE_BIN: s.opts.claudeBin, AGY_BIN: s.opts.agyBin },
  });
  const page = await app.firstWindow();
  await page.getByRole('button', { name: 'Project or folder' }).click();
  await page.getByRole('menuitem', { name: 'Choose project folder' }).click();
  await page.getByLabel('What should get done?').fill('add two files');
  await page.getByRole('button', { name: 'Make a plan' }).click();
  return { app, page };
}

test('goal → plan → run side by side → review → merge', async () => {
  const s = setup(two);
  const { app, page } = await launch(s);

  await expect(page.getByTestId('lane-claude').getByTestId('job-t1')).toBeVisible();
  await expect(page.getByTestId('lane-agy').getByTestId('job-t2')).toBeVisible();
  expect(existsSync(join(s.bins, 'claude.done'))).toBe(false); // nothing ran before approval

  await page.getByRole('button', { name: 'Approve and start' }).click();
  await expect(page.getByRole('heading', { name: 'Review and merge' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('review-t1')).toContainText('agy review: PASS');
  await expect(page.getByTestId('review-t2')).toContainText('claude review: PASS');
  expect(existsSync(join(s.repo, 't1.txt'))).toBe(false); // nothing merged before approval

  await page.getByRole('button', { name: /^Merge 2 into main/ }).click();
  await expect(page.getByTestId('done')).toHaveText('Merged t1, t2 into main.');
  expect(existsSync(join(s.repo, 't1.txt'))).toBe(true);
  expect(existsSync(join(s.repo, 't2.txt'))).toBe(true);
  await app.close();
});

test('cancel at the plan starts nothing; "Not now" merges nothing', async () => {
  const s = setup(two);
  const { app, page } = await launch(s);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByLabel('What should get done?')).toBeVisible();
  expect(existsSync(join(s.bins, 'claude.done'))).toBe(false);

  await page.getByLabel('What should get done?').fill('again');
  await page.getByRole('button', { name: 'Make a plan' }).click();
  await page.getByRole('button', { name: 'Approve and start' }).click();
  await page.getByRole('button', { name: 'Not now' }).click({ timeout: 20_000 });
  await expect(page.getByTestId('done')).toHaveText('Nothing was merged.');
  expect(existsSync(join(s.repo, 't1.txt'))).toBe(false);
  await app.close();
});

test('a broken plan shows why and starts nothing', async () => {
  const s = setup([two[0]]);
  const { app, page } = await launch(s);
  await expect(page.getByTestId('error')).toContainText('2 to 6');
  await app.close();
});

test('jobs held by a usage limit can be resumed from the review screen', async () => {
  const s = setup(two);
  writeFileSync(join(s.bins, 'agy.cap'), '');
  const { app, page } = await launch(s);
  await page.getByRole('button', { name: 'Approve and start' }).click();
  await expect(page.getByRole('heading', { name: 'Review and merge' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('review-t2')).toHaveCount(0);

  rmSync(join(s.bins, 'agy.cap'));
  await page.getByRole('button', { name: 'Run unfinished jobs again' }).click();
  await expect(page.getByTestId('review-t2')).toContainText('claude review: PASS', { timeout: 20_000 });
  await expect(page.getByRole('button', { name: 'Run unfinished jobs again' })).toHaveCount(0);
  await app.close();
});

test('a failed job can be run again from the review screen, with the job that waits for it', async () => {
  const s = setup([two[1], { id: 't3', title: 'three', owner: 'claude', files: ['t3.txt'], dependsOn: ['t2'], doneCheck: null }]);
  writeFileSync(join(s.bins, 'agy.refused'), '');
  const { app, page } = await launch(s);
  await page.getByRole('button', { name: 'Approve and start' }).click();
  await expect(page.getByText('t2 two: failed (it was refused a command it needed)')).toBeVisible({ timeout: 20_000 });

  rmSync(join(s.bins, 'agy.refused'));
  await page.getByRole('button', { name: 'Run unfinished jobs again' }).click();
  await page.getByRole('button', { name: 'Merge and continue' }).click({ timeout: 20_000 });
  await expect(page.getByTestId('review-t3')).toContainText('agy review: PASS', { timeout: 20_000 });
  await app.close();
});
