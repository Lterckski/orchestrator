import { test, expect, _electron as electron } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setup, two } from '../../engine/test/agents';
import { fakeBin, tempDir } from '../../engine/test/fakes';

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
  await expect(page.getByTestId('claude-usage')).toContainText('No recent reading');

  await page.getByRole('button', { name: 'Project or folder' }).click();
  await page.getByRole('menuitem', { name: 'Choose project folder' }).click();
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

test('Check now reads Claude limits before any project is picked', async () => {
  const s = setup(two);
  const soon = Math.floor(Date.now() / 1000) + 7200;
  const line = JSON.stringify({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed', unifiedWindows: { five_hour: { utilization: 0.3, resetsAt: soon } } } });
  const claude = fakeBin(tempDir('bins-'), 'claude', `echo '${line}'; echo '{"type":"result","subtype":"success","is_error":false,"result":"ok"}'`);
  const app = await electron.launch({
    args: ['.', '--no-sandbox'],
    env: { ...process.env, ORCH_HOME: tempDir('home-'), CLAUDE_BIN: claude, AGY_BIN: s.opts.agyBin },
  });
  const page = await app.firstWindow();
  await page.getByRole('button', { name: 'Check now' }).click();
  await expect(page.getByRole('meter', { name: 'claude 5-hour quota left' })).toHaveAttribute('aria-valuenow', '70');
  await app.close();
});

test('an old Claude reading says how old it is and can be refreshed', async () => {
  const s = setup(two);
  const home = tempDir('home-');
  const soon = Math.floor(Date.now() / 1000) + 7 * 86400;
  const old = new Date(Date.now() - 18 * 3600_000).toISOString();
  writeFileSync(join(home, 'claude-limits.json'), JSON.stringify({ at: old, windows: { seven_day: { utilization: 0.01, resetsAt: soon, at: old } } }));
  const line = JSON.stringify({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed', unifiedWindows: { seven_day: { utilization: 0.09, resetsAt: soon } } } });
  const claude = fakeBin(tempDir('bins-'), 'claude', `echo '${line}'; echo '{"type":"result","subtype":"success","is_error":false,"result":"ok"}'`);
  const app = await electron.launch({
    args: ['.', '--no-sandbox'],
    env: { ...process.env, ORCH_HOME: home, CLAUDE_BIN: claude, AGY_BIN: s.opts.agyBin },
  });
  const page = await app.firstWindow();
  const weekly = page.getByRole('meter', { name: 'claude weekly quota left' });
  await expect(weekly).toHaveAttribute('aria-valuenow', '99');
  await expect(page.getByTestId('claude-age')).toHaveText('· as of 18h ago');
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(weekly).toHaveAttribute('aria-valuenow', '91');
  await expect(page.getByTestId('claude-age')).toHaveCount(0);
  await app.close();
});
