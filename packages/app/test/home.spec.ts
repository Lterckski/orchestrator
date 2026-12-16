import { test, expect, _electron as electron } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setup, two } from '../../engine/test/agents';
import { tempDir } from '../../engine/test/fakes';

// Start screen: greeting, goal box, and a model and effort picker for each agent that reaches the CLIs.
test('the chosen model and effort reach claude and agy, and are remembered', async () => {
  const s = setup(two);
  writeFileSync(join(s.bins, 'agy.models'), 'Models\n  gemini-3.1-pro (default)\n  gemini-3.5-flash\n');
  const env = { ...process.env, ORCH_HOME: tempDir('home-'), ORCH_TEST_REPO: s.repo, CLAUDE_BIN: s.opts.claudeBin, AGY_BIN: s.opts.agyBin };
  const app = await electron.launch({ args: ['.', '--no-sandbox'], env });
  const page = await app.firstWindow();
  await page.evaluate(() => localStorage.removeItem('agents'));
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Good (morning|afternoon|evening)$/);
  await expect(page.getByText('Two agents')).toHaveCount(0);

  await page.getByRole('button', { name: 'Claude model and effort' }).click();
  await page.getByRole('menuitemradio', { name: 'Sonnet' }).click();
  await page.getByRole('menuitemradio', { name: 'High', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Claude model and effort' })).toHaveText('Claude');

  await page.getByRole('button', { name: 'Antigravity model and effort' }).click();
  await page.getByRole('menuitemradio', { name: 'gemini-3.5-flash' }).click();
  await page.getByRole('menuitemradio', { name: 'Low', exact: true }).click();
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Project or folder' }).click();
  await page.getByRole('menuitem', { name: 'Choose project folder' }).click();
  await page.getByLabel('What should get done?').fill('add two files');
  await page.getByRole('button', { name: 'Make a plan' }).click();
  // Every claude and agy job, review and plan got the picked model and effort.
  const runs = (n: string) => readFileSync(join(s.bins, `${n}.history`), 'utf8');
  await page.getByRole('button', { name: 'Approve and start' }).click();
  await expect(page.getByRole('heading', { name: 'Review and merge' })).toBeVisible({ timeout: 20_000 });
  const count = (text: string, part: string) => text.split(part).length - 1;
  const claude = runs('claude');
  const agy = runs('agy');
  expect(count(claude, '--model\nsonnet\n--effort\nhigh\n')).toBeGreaterThanOrEqual(3); // plan, job, review
  expect(count(agy, '--model\ngemini-3.5-flash\n--effort\nlow\n')).toBeGreaterThanOrEqual(2); // job, review
  await app.close();

  // Picks are remembered for next time.
  const again = await electron.launch({ args: ['.', '--no-sandbox'], env });
  const page2 = await again.firstWindow();
  await page2.getByRole('button', { name: 'Claude model and effort' }).click();
  await expect(page2.getByRole('menuitemradio', { name: 'Sonnet' })).toHaveAttribute('aria-checked', 'true');
  await expect(page2.getByRole('menuitemradio', { name: 'High', exact: true })).toHaveAttribute('aria-checked', 'true');
  await again.close();
});
