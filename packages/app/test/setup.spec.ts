import { test, expect, _electron as electron } from '@playwright/test';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setup, two } from '../../engine/test/agents';
import { tempDir } from '../../engine/test/fakes';

// First launch: both CLIs must be installed and signed in before anything can be planned.
test('shows how to fix a missing or signed-out agent, and blocks planning until fixed', async () => {
  const s = setup(two);
  writeFileSync(join(s.bins, 'agy.signed-out'), '');
  const app = await electron.launch({
    args: ['.', '--no-sandbox'],
    env: { ...process.env, ORCH_HOME: tempDir('home-'), ORCH_TEST_REPO: s.repo, CLAUDE_BIN: '/nowhere/claude', AGY_BIN: s.opts.agyBin },
  });
  const page = await app.firstWindow();
  const card = page.getByTestId('setup');
  await expect(card).toContainText('Claude Code is not installed');
  await expect(card).toContainText('https://claude.ai/install.sh');
  await expect(card).toContainText('Antigravity CLI is not signed in');

  await page.getByRole('button', { name: 'Project or folder' }).click();
  await page.getByRole('menuitem', { name: 'Choose project folder' }).click();
  await page.getByLabel('What should get done?').fill('add two files');
  await expect(page.getByRole('button', { name: 'Make a plan' })).toBeDisabled();
  await app.close();
});

test('the setup card stays away when both agents are ready, and "Check again" clears it', async () => {
  const s = setup(two);
  writeFileSync(join(s.bins, 'agy.signed-out'), '');
  const app = await electron.launch({
    args: ['.', '--no-sandbox'],
    env: { ...process.env, ORCH_HOME: tempDir('home-'), ORCH_TEST_REPO: s.repo, CLAUDE_BIN: s.opts.claudeBin, AGY_BIN: s.opts.agyBin },
  });
  const page = await app.firstWindow();
  await expect(page.getByTestId('setup')).toContainText('Antigravity CLI is not signed in');
  rmSync(join(s.bins, 'agy.signed-out'));
  await page.getByRole('button', { name: 'Check again' }).click();
  await expect(page.getByTestId('setup')).toHaveCount(0);
  await page.getByRole('button', { name: 'Project or folder' }).click();
  await page.getByRole('menuitem', { name: 'Choose project folder' }).click();
  await page.getByLabel('What should get done?').fill('add two files');
  await expect(page.getByRole('button', { name: 'Make a plan' })).toBeEnabled();
  await app.close();
});
