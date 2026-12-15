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
  await page.getByLabel('What should get done?').fill('add two files');
  await page.getByRole('button', { name: 'Make a plan' }).click();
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
  await expect(page.getByTestId('desk-claude')).toContainText('t1 task');
  await expect(page.getByTestId('desk-agy')).toContainText('t2 task');
  await expect(page.getByRole('heading', { name: 'Review and merge' })).toBeVisible({ timeout: 20_000 });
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
  await expect(page.getByRole('heading', { name: 'Review and merge' })).toBeVisible({ timeout: 20_000 });
  await app.close();
});
