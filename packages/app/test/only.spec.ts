import { test, expect, _electron as electron } from '@playwright/test';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setup, two } from '../../engine/test/agents';
import { tempDir } from '../../engine/test/fakes';

const env = (s: ReturnType<typeof setup>) => ({ ...process.env, ORCH_HOME: tempDir('home-'), ORCH_TEST_REPO: s.repo, CLAUDE_BIN: s.opts.claudeBin, AGY_BIN: s.opts.agyBin });

test('Claude only: works without agy set up, plans, runs and reviews with Claude, and is remembered', async () => {
  const s = setup(two);
  writeFileSync(join(s.bins, 'agy.signed-out'), '');
  const app = await electron.launch({ args: ['.', '--no-sandbox'], env: env(s) });
  const page = await app.firstWindow();
  await page.evaluate(() => (localStorage.clear(), localStorage.setItem('planner', 'agy')));
  await page.reload();
  await expect(page.getByTestId('setup')).toContainText('Antigravity CLI is not signed in');

  await page.getByRole('button', { name: 'Works with both agents' }).click();
  await page.getByRole('menuitemradio', { name: 'Claude only' }).click();
  // Only Claude matters now: no setup card for agy, no pickers for it, and nothing to choose about who plans.
  await expect(page.getByTestId('setup')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Antigravity model and effort' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Plans with/ })).toHaveCount(0);

  await page.reload();
  await expect(page.getByRole('button', { name: 'Works with Claude only' })).toBeVisible();
  await page.getByRole('button', { name: 'Project or folder' }).click();
  await page.getByRole('menuitem', { name: 'Choose project folder' }).click();
  await page.getByLabel('What should get done?').fill('add two files');
  await page.getByRole('button', { name: 'Make a plan' }).click();

  await expect(page.getByText('2 jobs for Claude. It also reviews them, each in a fresh read-only run.')).toBeVisible();
  await expect(page.getByTestId('lane-claude').getByTestId('job-t2')).toBeVisible();
  await expect(page.getByTestId('lane-agy')).toHaveCount(0);
  await page.getByTestId('job-t2').getByText('Details').click();
  await expect(page.getByRole('button', { name: 'Give to Antigravity' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Approve and start' }).click();
  await expect(page.getByRole('heading', { name: 'Review and merge' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('review-t2')).toContainText('claude review: PASS');
  expect(existsSync(join(s.bins, 'agy.done'))).toBe(false);
  expect(existsSync(join(s.bins, 'agy.reviews'))).toBe(false);
  await page.evaluate(() => localStorage.clear());
  await app.close();
});

test('Antigravity only: the office has one desk, and Claude is never started', async () => {
  const s = setup(two);
  writeFileSync(join(s.bins, 'plan.response'), JSON.stringify({ status: 'SUCCESS', response: '```json\n' + JSON.stringify({ goal: 'g', subtasks: two }) + '\n```' }));
  const app = await electron.launch({ args: ['.', '--no-sandbox'], env: env(s) });
  const page = await app.firstWindow();
  await page.evaluate(() => (localStorage.clear(), localStorage.setItem('only', 'agy'), localStorage.setItem('view', 'office')));
  await page.reload();
  await page.getByRole('button', { name: 'Project or folder' }).click();
  await page.getByRole('menuitem', { name: 'Choose project folder' }).click();
  await page.getByLabel('What should get done?').fill('add two files');
  await page.getByRole('button', { name: 'Make a plan' }).click();
  writeFileSync(join(s.bins, 'barrier'), '9'); // hold the jobs long enough to look at the office
  await page.getByRole('button', { name: 'Approve and start' }).click();
  await expect(page.getByTestId('desk-agy')).toBeVisible();
  await expect(page.getByTestId('desk-claude')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Review and merge' })).toBeVisible({ timeout: 25_000 });
  await expect(page.getByTestId('review-t1')).toContainText('agy review: PASS');
  expect(existsSync(join(s.bins, 'claude.done'))).toBe(false);
  await page.evaluate(() => localStorage.clear());
  await app.close();
});
