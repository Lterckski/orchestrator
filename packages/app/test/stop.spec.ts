import { test, expect, _electron as electron } from '@playwright/test';
import { existsSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setup, two } from '../../engine/test/agents';
import { tempDir } from '../../engine/test/fakes';

// The Stop button: while planning, while changing a plan, and while jobs run.
async function launch(s: ReturnType<typeof setup>) {
  const app = await electron.launch({
    args: ['.', '--no-sandbox'],
    env: { ...process.env, ORCH_HOME: tempDir('home-'), ORCH_TEST_REPO: s.repo, CLAUDE_BIN: s.opts.claudeBin, AGY_BIN: s.opts.agyBin },
  });
  const page = await app.firstWindow();
  await page.getByRole('button', { name: 'Project or folder' }).click();
  await page.getByRole('menuitem', { name: 'Choose project folder' }).click();
  await page.getByLabel('What should get done?').fill('add two files');
  await page.getByRole('button', { name: 'Make a plan' }).click();
  return { app, page };
}

test('stopping while it plans brings the goal back, ready to send again', async () => {
  const s = setup(two);
  writeFileSync(join(s.bins, 'plan.delay'), '30');
  const { app, page } = await launch(s);
  await expect(page.getByRole('button', { name: 'Make a plan' })).toBeHidden();
  await page.getByRole('button', { name: 'Stop planning' }).click();

  await expect(page.getByLabel('What should get done?')).toBeEnabled();
  await expect(page.getByLabel('What should get done?')).toHaveValue('add two files');
  await expect(page.getByTestId('error')).toHaveCount(0);

  rmSync(join(s.bins, 'plan.delay'));
  await page.getByRole('button', { name: 'Make a plan' }).click();
  await expect(page.getByRole('button', { name: 'Approve and start' })).toBeVisible();
  await app.close();
});

test('stopping a plan change keeps the plan as it was', async () => {
  const s = setup(two);
  const { app, page } = await launch(s);
  await page.getByLabel('Change the plan').fill('merge them');
  writeFileSync(join(s.bins, 'plan.delay'), '30');
  await page.getByRole('button', { name: 'Change plan' }).click();
  await expect(page.getByRole('button', { name: 'Approve and start' })).toBeDisabled();
  await page.getByRole('button', { name: 'Stop planning' }).click();
  await expect(page.getByRole('button', { name: 'Change plan' })).toBeVisible();
  await expect(page.getByLabel('Change the plan')).toHaveValue('merge them');
  await expect(page.getByTestId('job-t1')).toBeVisible();
  await expect(page.getByTestId('error')).toHaveCount(0);
  await app.close();
});

test('stopping a run keeps finished work and puts the rest on hold, to resume later', async () => {
  const s = setup(two);
  writeFileSync(join(s.bins, 'claude.delay'), '30');
  const { app, page } = await launch(s);
  await page.getByRole('button', { name: 'Approve and start' }).click();
  await page.getByRole('button', { name: 'Board' }).click(); // another test may have left the office view on
  await expect(page.getByTestId('job-t2')).toContainText('Reviewed');
  await page.getByRole('button', { name: 'Stop', exact: true }).click();

  await expect(page.getByRole('heading', { name: 'Review and merge' })).toBeVisible();
  await expect(page.getByTestId('review-t2')).toBeVisible();
  await expect(page.getByText('stopped before it finished')).toBeVisible();
  expect(existsSync(join(s.bins, 'claude.done'))).toBe(false);

  rmSync(join(s.bins, 'claude.delay'));
  await page.getByRole('button', { name: 'Run unfinished jobs again' }).click();
  await expect(page.getByTestId('review-t1')).toBeVisible({ timeout: 20_000 });
  await app.close();
});

test('stopping at the merge question between waves merges nothing', async () => {
  const s = setup([two[0], { ...two[1], dependsOn: ['t1'] }]);
  const { app, page } = await launch(s);
  await page.getByRole('button', { name: 'Approve and start' }).click();
  await expect(page.getByRole('dialog', { name: 'Merge before the next wave' })).toBeVisible();
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await expect(page.getByText('stopped before it started')).toBeVisible();
  expect(existsSync(join(s.repo, 't1.txt'))).toBe(false);
  await app.close();
});

test('quitting the app stops the agents too', async () => {
  const s = setup(two);
  writeFileSync(join(s.bins, 'claude.delay'), '3');
  const { app, page } = await launch(s);
  await page.getByRole('button', { name: 'Approve and start' }).click();
  await expect.poll(() => readdirSync(s.bins)).toContain('started.t1');
  await app.close();
  await new Promise((r) => setTimeout(r, 4000));
  expect(existsSync(join(s.bins, 'claude.done'))).toBe(false);
});
