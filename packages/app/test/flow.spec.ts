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
  await page.getByLabel('Your goal').fill('add two files');
  await page.getByRole('button', { name: 'Plan it' }).click();
  return { app, page };
}

test('goal → plan → run side by side → review → merge', async () => {
  const s = setup(two);
  const { app, page } = await launch(s);

  await expect(page.getByTestId('lane-claude').getByTestId('job-t1')).toBeVisible();
  await expect(page.getByTestId('lane-agy').getByTestId('job-t2')).toBeVisible();
  expect(existsSync(join(s.bins, 'claude.done'))).toBe(false); // nothing ran before approval

  await page.getByRole('button', { name: 'Approve and start' }).click();
  await expect(page.getByRole('heading', { name: /ready to merge/ })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('review-t1')).toContainText('Passed review');
  await expect(page.getByTestId('review-t2')).toContainText('Passed review');
  expect(existsSync(join(s.repo, 't1.txt'))).toBe(false); // nothing merged before approval

  await page.getByRole('button', { name: /^Merge 2 into main/ }).click();
  await expect(page.getByTestId('done')).toHaveText('Merged 2 jobs into main');
  expect(existsSync(join(s.repo, 't1.txt'))).toBe(true);
  expect(existsSync(join(s.repo, 't2.txt'))).toBe(true);
  await app.close();
});

test('discarding the plan starts nothing; "Not now" merges nothing', async () => {
  const s = setup(two);
  const { app, page } = await launch(s);
  await page.getByRole('button', { name: 'Discard' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Discard' }).click();
  await expect(page.getByLabel('Your goal')).toBeVisible();
  expect(existsSync(join(s.bins, 'claude.done'))).toBe(false);

  await page.getByLabel('Your goal').fill('again');
  await page.getByRole('button', { name: 'Plan it' }).click();
  await page.getByRole('button', { name: 'Approve and start' }).click();
  await page.getByRole('button', { name: 'Not now' }).click({ timeout: 20_000 });
  await expect(page.getByLabel('Your goal')).toBeVisible();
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
  await expect(page.getByRole('heading', { name: /ready to merge/ })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('review-t2')).toContainText('On hold, Antigravity is out');

  rmSync(join(s.bins, 'agy.cap'));
  await page.getByRole('button', { name: 'Run unfinished jobs again' }).click();
  await expect(page.getByTestId('review-t2')).toContainText('Passed review', { timeout: 20_000 });
  await expect(page.getByRole('button', { name: 'Run unfinished jobs again' })).toHaveCount(0);
  await app.close();
});

test('a failed job can be run again from the review screen, with the job that waits for it', async () => {
  const s = setup([two[1], { id: 't3', title: 'three', owner: 'claude', files: ['t3.txt'], dependsOn: ['t2'], doneCheck: null }]);
  writeFileSync(join(s.bins, 'agy.refused'), '');
  const { app, page } = await launch(s);
  await page.getByRole('button', { name: 'Approve and start' }).click();
  await expect(page.getByTestId('review-t2')).toContainText('Failed', { timeout: 20_000 });
  await page.getByTestId('review-t2').getByRole('button').click();
  await expect(page.getByText('Antigravity was refused a command it needed, so it stopped.')).toBeVisible();

  rmSync(join(s.bins, 'agy.refused'));
  await page.getByRole('button', { name: 'Run unfinished jobs again' }).click();
  await page.getByRole('button', { name: 'Merge and continue' }).click({ timeout: 20_000 });
  await expect(page.getByTestId('review-t3')).toContainText('Passed review', { timeout: 20_000 });
  await app.close();
});
