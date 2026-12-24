import { test, expect, _electron as electron, type Page } from '@playwright/test';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setup, two } from '../../engine/test/agents';

// The renderer is treated as less trusted than main: it can't swap the approved plan,
// read files outside the run folder, open windows or navigate away.
async function open() {
  const s = setup(two);
  const app = await electron.launch({
    args: ['.', '--no-sandbox'],
    env: { ...process.env, ORCH_TEST_REPO: s.repo, CLAUDE_BIN: s.opts.claudeBin, AGY_BIN: s.opts.agyBin },
  });
  return { s, app, page: await app.firstWindow() };
}

async function makePlan(page: Page) {
  await page.getByRole('button', { name: 'Project or folder' }).click();
  await page.getByRole('menuitem', { name: 'Choose project folder' }).click();
  await page.getByLabel('What should get done?').fill('add two files');
  await page.getByRole('button', { name: 'Make a plan' }).click();
  await expect(page.getByRole('button', { name: 'Approve and start' })).toBeVisible();
}

test('a plan sent from the renderer is ignored: main runs the plan it made', async () => {
  const { s, app, page } = await open();
  await makePlan(page);
  const r = await page.evaluate(async (repo) => {
    const evil = { goal: 'g', base: 'main', baseSha: '', subtasks: [{ id: 't1', title: 'x', owner: 'claude', files: ['a'], dependsOn: [], doneCheck: 'touch PWNED', status: 'planned' }, { id: 't2', title: 'y', owner: 'agy', files: ['b'], dependsOn: [], doneCheck: null, status: 'planned' }] };
    // @ts-expect-error extra argument on purpose
    return window.orchestrator.startRun(repo, evil);
  }, s.repo);
  expect(r).toMatchObject({ ok: true });
  const { run } = (r as { value: { run: string } }).value;
  expect(existsSync(join(s.repo, 'orchestrator', 'worktrees', run, 't1', 't1.txt'))).toBe(true);
  expect(existsSync(join(s.repo, 'orchestrator', 'worktrees', run, 't1', 'PWNED'))).toBe(false);
  await app.close();
});

test('review ids that leave the reviews folder read nothing', async () => {
  const { s, app, page } = await open();
  await makePlan(page);
  writeFileSync(join(s.repo, 'orchestrator', 'secret.md'), 'top secret');
  const text = await page.evaluate((repo) => window.orchestrator.readReview(repo, '../../../secret'), s.repo);
  expect(text).toBe('');
  await app.close();
});

test('the window cannot open new windows or navigate away', async () => {
  const { app, page } = await open();
  const url = page.url();
  expect(await page.evaluate(() => window.open('https://example.com') === null)).toBe(true);
  await page.evaluate(() => (location.href = 'https://example.com'));
  await page.waitForTimeout(500);
  expect(page.url()).toBe(url);
  expect(app.windows()).toHaveLength(1);
  await app.close();
});
