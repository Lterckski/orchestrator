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
  await expect(card).toContainText('Not installed');
  await expect(card).toContainText('https://claude.ai/install.sh');
  await expect(card).toContainText('Not signed in');

  await expect(page.getByLabel('Your goal')).toHaveCount(0);
  await app.close();
});

test('"Check again" clears the setup screen once both agents are ready', async () => {
  const s = setup(two);
  writeFileSync(join(s.bins, 'agy.signed-out'), '');
  const app = await electron.launch({
    args: ['.', '--no-sandbox'],
    env: { ...process.env, ORCH_HOME: tempDir('home-'), ORCH_TEST_REPO: s.repo, CLAUDE_BIN: s.opts.claudeBin, AGY_BIN: s.opts.agyBin },
  });
  const page = await app.firstWindow();
  await expect(page.getByTestId('setup')).toContainText('Not signed in');
  rmSync(join(s.bins, 'agy.signed-out'));
  await page.getByRole('button', { name: 'Check again' }).click();
  await expect(page.getByTestId('setup')).toHaveCount(0);
  await page.getByRole('button', { name: 'Project or folder' }).click();
  await page.getByRole('menuitem', { name: 'Choose project folder' }).click();
  await page.getByLabel('Your goal').fill('add two files');
  await expect(page.getByRole('button', { name: 'Plan it' })).toBeEnabled();
  await app.close();
});
