import { test, expect, _electron as electron } from '@playwright/test';
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { setup, two } from '../../engine/test/agents';
import { tempDir } from '../../engine/test/fakes';

// Projects Claude Code and Antigravity already know show up in the folder menu, and open with one click.
test('opens a project from Claude Code or Antigravity, keeping the typed goal', async () => {
  const fromClaude = realpathSync(setup(two).repo);
  const fromAgy = realpathSync(setup(two).repo);
  const claudeStore = tempDir('claude-projects-');
  mkdirSync(join(claudeStore, fromClaude.replace(/[^A-Za-z0-9]/g, '-')));
  const agyStore = tempDir('agy-projects-');
  writeFileSync(
    join(agyStore, 'p.json'),
    JSON.stringify({ id: 'p', name: 'Agy project', projectResources: { resources: [{ gitFolder: { folderUri: 'file://' + fromAgy } }] } }),
  );
  const app = await electron.launch({
    args: ['.', '--no-sandbox'],
    env: { ...process.env, ORCH_HOME: tempDir('home-'), ORCH_CLAUDE_PROJECTS: claudeStore, ORCH_AGY_PROJECTS: agyStore },
  });
  const page = await app.firstWindow();
  await page.getByLabel('What should get done?').fill('add two files');

  await page.getByRole('button', { name: 'Project or folder' }).click();
  await page.getByRole('group', { name: 'From Claude Code' }).getByRole('menuitem', { name: basename(fromClaude) }).click();
  await expect(page.getByTestId('repo-status')).toContainText(basename(fromClaude));
  await expect(page.getByLabel('What should get done?')).toHaveValue('add two files');

  await page.getByRole('button', { name: 'Project or folder' }).click();
  await page.getByRole('group', { name: 'From Antigravity' }).getByRole('menuitem', { name: 'Agy project' }).click();
  await expect(page.getByTestId('repo-status')).toContainText(basename(fromAgy));
  await app.close();
});
