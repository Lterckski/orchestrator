import { test, expect, _electron as electron } from '@playwright/test';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setup, two } from '../../engine/test/agents';

test("jobs that pass alone but don't fit together say so, and one click sends the right one back", async () => {
  const s = setup(two);
  writeFileSync(join(s.bins, 'together'), 'VERDICT: CHANGES\\\\nJOB: t1\\\\n1. app.js calls calculate, but calc.js exports Calc.calculate');
  writeFileSync(join(s.bins, 'last.fails'), ''); // so it is the user who sends it back
  const app = await electron.launch({ args: ['.', '--no-sandbox'], env: { ...process.env, ORCH_TEST_REPO: s.repo, CLAUDE_BIN: s.opts.claudeBin, AGY_BIN: s.opts.agyBin } });
  const page = await app.firstWindow();
  await page.getByRole('button', { name: 'Project or folder' }).click();
  await page.getByRole('menuitem', { name: 'Choose project folder' }).click();
  await page.getByLabel('Your goal').fill('add two files');
  await page.getByRole('button', { name: 'Plan it' }).click();
  await page.getByRole('button', { name: 'Approve and start' }).click();

  await expect(page.getByTestId('together')).toContainText("the whole is not right yet", { timeout: 20_000 });
  await page.getByText('What Claude found').click();
  await expect(page.getByTestId('together')).toContainText('app.js calls calculate, but calc.js exports Calc.calculate');
  await expect(page.getByRole('checkbox', { name: 'Merge one' })).not.toBeChecked();
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });

  rmSync(join(s.bins, 'together'));
  await page.getByTestId('review-t1').getByRole('button').click();
  await page.getByRole('button', { name: 'Ask for the fix' }).click();
  await expect(page.getByTestId('together')).toContainText('good to go', { timeout: 20_000 });
  await page.getByRole('button', { name: /^Merge 2 into main/ }).click();
  await expect(page.getByTestId('done')).toHaveText('Merged 2 jobs into main');
  await expect(page.getByTestId('together')).toContainText('good to go');
  await app.close();
});
