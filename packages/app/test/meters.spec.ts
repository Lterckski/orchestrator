import { test, expect, _electron as electron } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setup, two } from '../../engine/test/agents';
import { tempDir } from '../../engine/test/fakes';

// Usage meters: agy quota left (from `agy usage --json`) and what this project's claude runs used.
const usage = {
  status: 'SUCCESS',
  command: {
    name: 'usage',
    data: {
      groups: [
        {
          name: 'Gemini Models',
          buckets: [
            { window: '5h', remaining_fraction: 0.15, reset_time: '2026-12-08T17:24:39Z' },
            { window: 'weekly', remaining_fraction: 0.8625, reset_time: '1970-01-01T00:00:00Z' },
          ],
        },
      ],
    },
  },
};

test('meters show agy quota left and claude usage, and update after a run', async () => {
  const s = setup(two);
  writeFileSync(join(s.bins, 'agy.usage'), JSON.stringify(usage));
  const app = await electron.launch({
    args: ['.', '--no-sandbox'],
    env: { ...process.env, ORCH_HOME: tempDir('home-'), ORCH_TEST_REPO: s.repo, CLAUDE_BIN: s.opts.claudeBin, AGY_BIN: s.opts.agyBin },
  });
  const page = await app.firstWindow();

  const fiveHour = page.getByRole('meter', { name: 'agy 5-hour quota left' });
  await expect(fiveHour).toHaveAttribute('aria-valuenow', '15');
  await expect(fiveHour).toHaveClass(/low/);
  await expect(page.getByRole('meter', { name: 'agy weekly quota left' })).toHaveAttribute('aria-valuenow', '86');
  await expect(page.getByTestId('claude-usage')).toContainText('Pick a project');

  await page.getByRole('button', { name: 'Choose project folder' }).click();
  await expect(page.getByTestId('claude-usage')).toContainText('No Claude runs');
  await page.getByLabel('What should get done?').fill('add two files');
  await page.getByRole('button', { name: 'Make a plan' }).click();
  await page.getByRole('button', { name: 'Approve and start' }).click();
  await expect(page.getByRole('heading', { name: 'Review and merge' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('claude-usage')).toContainText('3 runs');
  await expect(page.getByTestId('claude-usage')).toContainText('$0.50');
  await app.close();
});

test('meters stay quiet when agy usage is unavailable', async () => {
  const s = setup(two);
  const app = await electron.launch({
    args: ['.', '--no-sandbox'],
    env: { ...process.env, ORCH_HOME: tempDir('home-'), ORCH_TEST_REPO: s.repo, CLAUDE_BIN: s.opts.claudeBin, AGY_BIN: s.opts.agyBin },
  });
  const page = await app.firstWindow();
  await expect(page.getByTestId('agy-usage')).toContainText('Quota unknown');
  await expect(page.getByRole('meter')).toHaveCount(0);
  await app.close();
});

test('Claude bars show what is left from the last claude report', async () => {
  const s = setup(two);
  const home = tempDir('home-');
  const soon = Math.floor(Date.now() / 1000) + 7200;
  writeFileSync(join(home, 'claude-limits.json'), JSON.stringify({ at: 'x', windows: { five_hour: { utilization: 0.44, resetsAt: soon }, seven_day: { utilization: 0.51, resetsAt: soon + 86400 } } }));
  const app = await electron.launch({
    args: ['.', '--no-sandbox'],
    env: { ...process.env, ORCH_HOME: home, ORCH_TEST_REPO: s.repo, CLAUDE_BIN: s.opts.claudeBin, AGY_BIN: s.opts.agyBin },
  });
  const page = await app.firstWindow();
  await expect(page.getByRole('meter', { name: 'claude 5-hour quota left' })).toHaveAttribute('aria-valuenow', '56');
  await expect(page.getByRole('meter', { name: 'claude weekly quota left' })).toHaveAttribute('aria-valuenow', '49');
  await app.close();
});
