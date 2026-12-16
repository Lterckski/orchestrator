import { test, expect, _electron as electron } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setup, two } from '../../engine/test/agents';

test('while planning, a live indicator counts seconds; the plan keeps details folded away', async () => {
  const s = setup(two);
  writeFileSync(join(s.bins, 'plan.delay'), '2');
  const app = await electron.launch({
    args: ['.', '--no-sandbox'],
    env: { ...process.env, ORCH_TEST_REPO: s.repo, CLAUDE_BIN: s.opts.claudeBin, AGY_BIN: s.opts.agyBin },
  });
  const page = await app.firstWindow();
  await page.getByRole('button', { name: 'Project or folder' }).click();
  await page.getByRole('menuitem', { name: 'Choose project folder' }).click();
  await page.getByLabel('What should get done?').fill('add two files');
  await page.getByRole('button', { name: 'Make a plan' }).click();

  const working = page.getByTestId('working');
  await expect(working).toBeVisible();
  await expect(working).toContainText(/1s|2s/);

  await expect(page.getByRole('button', { name: 'Approve and start' })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('working')).toHaveCount(0);
  // The done-check is still there to read, one click away.
  const t1 = page.getByTestId('job-t1');
  await expect(t1.getByText('test -f t1.txt')).toBeHidden();
  await t1.getByText('Details').click();
  await expect(t1.getByText('test -f t1.txt')).toBeVisible();
  await app.close();
});
