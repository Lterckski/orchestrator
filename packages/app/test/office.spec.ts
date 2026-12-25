import { test, expect, _electron as electron } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setup, two } from '../../engine/test/agents';

// Office view: each desk shows what its agent is doing, from live engine events.
async function run(s: ReturnType<typeof setup>) {
  const app = await electron.launch({
    args: ['.', '--no-sandbox'],
    env: { ...process.env, ORCH_TEST_REPO: s.repo, CLAUDE_BIN: s.opts.claudeBin, AGY_BIN: s.opts.agyBin },
  });
  const page = await app.firstWindow();
  await page.getByRole('button', { name: 'Project or folder' }).click();
  await page.getByRole('menuitem', { name: 'Choose project folder' }).click();
  await page.getByLabel('Your goal').fill('add two files');
  await page.getByRole('button', { name: 'Plan it' }).click();
  await page.getByRole('button', { name: 'Approve and start' }).click();
  await page.getByRole('button', { name: 'Office' }).click();
  return { app, page };
}

test('both desks show working while jobs run side by side', async () => {
  const s = setup(two);
  writeFileSync(join(s.bins, 'barrier'), '3'); // never reached: both jobs hold for ~5s
  const { app, page } = await run(s);
  await expect(page.getByTestId('desk-claude')).toHaveAttribute('data-mood', 'working');
  await expect(page.getByTestId('desk-agy')).toHaveAttribute('data-mood', 'working');
  await expect(page.getByTestId('desk-claude')).toContainText('one');
  await expect(page.getByTestId('desk-agy')).toContainText('two');
  await expect(page.getByRole('heading', { name: /ready to merge/ })).toBeVisible({ timeout: 20_000 });
  await app.close();
});

test('a capped agent shows on hold while the other keeps working', async () => {
  const s = setup(two);
  writeFileSync(join(s.bins, 'agy.cap'), '');
  writeFileSync(join(s.bins, 'barrier'), '2'); // only claude starts, so it holds for ~5s
  const { app, page } = await run(s);
  await expect(page.getByTestId('desk-agy')).toHaveAttribute('data-mood', 'held');
  await expect(page.getByTestId('mood-agy')).toContainText('On hold');
  await expect(page.getByTestId('desk-claude')).toHaveAttribute('data-mood', 'working');
  await expect(page.getByRole('heading', { name: /ready to merge/ })).toBeVisible({ timeout: 20_000 });
  await app.close();
});

test('under each card, the job shows its steps, its current action and its time while it runs', async () => {
  const s = setup(two);
  writeFileSync(join(s.bins, 'steps'), '4'); // both jobs write a step list, then hold for 4s
  const { app, page } = await run(s);
  const claude = page.getByTestId('live-claude');
  await expect(claude.getByRole('listitem')).toHaveText(['Read the code', 'Write t1.txt', 'Check it']);
  await expect(claude.getByRole('img')).toHaveCount(3);
  for (const [i, state] of ['Done', 'In progress', 'Not started'].entries()) await expect(claude.getByRole('img').nth(i)).toHaveAccessibleName(state);
  await expect(claude).toContainText('Running a command');
  await expect(page.getByTestId('live-agy')).toContainText('Editing notes.md');
  await expect(claude).toContainText(/[2-9]s/);
  // The time keeps counting from the job's start when the view changes.
  await page.getByRole('button', { name: 'Board' }).click();
  await page.getByRole('button', { name: 'Office' }).click();
  await expect(claude).toContainText(/[2-9]s/, { timeout: 500 });
  await expect(page.getByRole('heading', { name: /ready to merge/ })).toBeVisible({ timeout: 20_000 });
  await app.close();
});

test('the cards and the jobs under them line up when one job title is longer', async () => {
  const s = setup([
    { ...two[0], title: 'Build the page' },
    { ...two[1], title: 'Write calculation logic in calc.js (exported pure functions for input, operators, decimal, clear, backspace, equals, divide-by-zero) with node:test unit tests' },
  ]);
  writeFileSync(join(s.bins, 'steps'), '4');
  const { app, page } = await run(s);
  await expect(page.getByTestId('live-claude').getByRole('listitem')).toHaveCount(3);
  await expect(page.getByTestId('live-agy').getByRole('listitem')).toHaveCount(3);
  const box = async (id: string) => (await page.getByTestId(id).boundingBox())!;
  const [claude, agy] = [await box('desk-claude'), await box('desk-agy')];
  expect(claude.height).toBeCloseTo(agy.height, 0);
  expect((await box('live-claude')).y).toBeCloseTo((await box('live-agy')).y, 0);
  await app.close();
});

test('a done agent has a button to see its jobs and open their changes, even before the review is in', async () => {
  const s = setup(two);
  writeFileSync(join(s.bins, 'agy.delay'), '8');
  writeFileSync(join(s.bins, 'agy.review-delay'), '8');
  const { app, page } = await run(s);
  const claude = page.getByTestId('desk-claude');
  await expect(claude).toHaveAttribute('data-mood', 'done');
  await expect(page.getByTestId('desk-agy')).toHaveAttribute('data-mood', 'working');
  await expect(page.getByTestId('desk-agy').getByRole('button')).toHaveCount(0); // only for an agent that is done
  await claude.getByRole('button', { name: 'View its work' }).click();
  const did = page.getByTestId('did-claude');
  await expect(did.getByRole('listitem')).toHaveCount(1);
  await expect(did).toContainText('one');
  await expect(did).toContainText('Antigravity is reviewing');
  await did.getByRole('button', { name: 'View changes' }).click();
  await expect(page.getByTestId('job-detail').locator('.line.add')).toHaveText('+claude');
  await page.getByRole('button', { name: 'Back to the run' }).click();
  await expect(page.getByTestId('desk-agy')).toBeVisible();
  await expect(page.getByRole('heading', { name: /ready to merge/ })).toBeVisible({ timeout: 25_000 });
  await app.close();
});

test('a done agent also lists the reviews it did and its jobs that are merged already', async () => {
  const s = setup([two[0], { ...two[1], dependsOn: ['t1'] }]);
  writeFileSync(join(s.bins, 'agy.delay'), '5');
  const { app, page } = await run(s);
  const gate = page.getByRole('dialog', { name: 'Merge before the next wave' });
  await expect(gate).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('desk-agy').getByRole('button', { name: 'View its work' }).click();
  await expect(page.getByTestId('did-agy')).toContainText('Review: one');
  await page.getByTestId('did-agy').getByRole('button', { name: 'Read review' }).click();
  await expect(page.getByTestId('job-detail').getByRole('button', { name: 'Review' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Back to the run' }).click();
  await gate.getByRole('button', { name: 'Merge and continue' }).click();
  await expect(page.getByTestId('desk-agy')).toHaveAttribute('data-mood', 'working');
  await page.getByTestId('desk-claude').getByRole('button', { name: 'View its work' }).click();
  await expect(page.getByTestId('did-claude')).toContainText('Merged');
  await page.getByTestId('did-claude').getByRole('button', { name: 'View changes' }).click();
  await expect(page.getByTestId('review-t1')).toContainText('Merged');
  await expect(page.getByTestId('job-detail').locator('.line.add')).toHaveText('+claude');
  await app.close();
});
