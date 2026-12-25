import { test, expect, _electron as electron } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setup, two } from '../../engine/test/agents';
import { tempDir } from '../../engine/test/fakes';

// Talking to the planner: plain replies, choosing who plans, changing the plan, moving jobs between agents.
const claudeSays = (bins: string, result: string) =>
  writeFileSync(join(bins, 'plan.response'), JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result }));
const planJson = (subtasks: object[]) => '```json\n' + JSON.stringify({ goal: 'g', subtasks }) + '\n```';

async function open(s: ReturnType<typeof setup>) {
  const app = await electron.launch({
    args: ['.', '--no-sandbox'],
    env: { ...process.env, ORCH_HOME: tempDir('home-'), ORCH_TASKS_ROOT: tempDir('tasks-'), ORCH_TEST_REPO: s.repo, CLAUDE_BIN: s.opts.claudeBin, AGY_BIN: s.opts.agyBin },
  });
  const page = await app.firstWindow();
  await page.evaluate(() => localStorage.clear());
  await page.reload(); // the app reads the last choices (like who plans) as it opens, so clear them and open again
  await page.getByRole('button', { name: 'Project or folder' }).click();
  await page.getByRole('menuitem', { name: 'Choose project folder' }).click();
  return { app, page };
}
const send = async (page: Awaited<ReturnType<typeof open>>['page'], text: string) => {
  await page.getByLabel('Your goal').fill(text);
  await page.getByRole('button', { name: /^(Plan it|Send)$/ }).click();
};

test('a greeting gets a reply, and the next message carries the conversation', async () => {
  const s = setup(two);
  claudeSays(s.bins, '```json\n{"reply":"Hi! What should we build?"}\n```');
  const { app, page } = await open(s);
  await send(page, 'hey');
  await expect(page.getByTestId('chat-claude')).toContainText('Hi! What should we build?');
  await expect(page.getByTestId('chat-you')).toHaveText('hey');
  await expect(page.getByLabel('Your goal')).toHaveValue('');

  claudeSays(s.bins, planJson(two));
  await send(page, 'add two files');
  await expect(page.getByRole('button', { name: 'Approve and start' })).toBeVisible();
  expect(readFileSync(join(s.bins, 'claude.args'), 'utf8')).toContain('You: hey');
  await app.close();
});

test('Antigravity can write the plan', async () => {
  const s = setup(two);
  writeFileSync(join(s.bins, 'plan.response'), JSON.stringify({ status: 'SUCCESS', response: planJson(two) }));
  const { app, page } = await open(s);
  await page.getByRole('button', { name: 'Agent settings' }).click();
  await page.getByRole('group', { name: 'Who plans' }).getByRole('button', { name: 'Antigravity' }).click();
  await send(page, 'add two files');
  await expect(page.getByRole('button', { name: 'Approve and start' })).toBeVisible();
  const a = readFileSync(join(s.bins, 'agy.args'), 'utf8').split('\n');
  expect(a[a.indexOf('--mode') + 1]).toBe('plan');
  await app.close();
});

test('in a small window, Plan it works while the agent settings are open', async () => {
  const s = setup(two);
  claudeSays(s.bins, planJson(two));
  const { app, page } = await open(s);
  // Short enough that the open settings make the page scroll, so closing them moves the button.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1024, 620));
  await page.getByLabel('Your goal').fill('add two files');
  await page.getByRole('button', { name: 'Agent settings' }).click();
  await page.getByRole('group', { name: 'Who plans' }).getByRole('button', { name: 'Claude' }).click();
  await page.getByRole('group', { name: 'Antigravity effort' }).scrollIntoViewIfNeeded();
  await send(page, 'add two files');
  await expect(page.getByRole('button', { name: 'Approve and start' })).toBeVisible();
  await app.close();
});

test('the plan can be changed by asking, and jobs dragged to the other agent', async () => {
  const s = setup(two);
  claudeSays(s.bins, planJson(two));
  const { app, page } = await open(s);
  await send(page, 'add two files');
  await expect(page.getByTestId('lane-claude').getByTestId('job-t1')).toBeVisible();

  // Drag t1 from Claude to Antigravity.
  await page.getByTestId('job-t1').dragTo(page.getByTestId('lane-agy'));
  await expect(page.getByTestId('lane-agy').getByTestId('job-t1')).toBeVisible();
  // And back with its button.
  await page.getByTestId('job-t1').getByRole('button', { name: 'Give to Claude' }).click();
  await expect(page.getByTestId('lane-claude').getByTestId('job-t1')).toBeVisible();

  const three = [...two, { id: 't3', title: 'three', owner: 'claude', files: ['t3.txt'], dependsOn: [], doneCheck: null }];
  claudeSays(s.bins, planJson(three));
  await page.getByLabel('Ask for a change to the plan').fill('add a third file');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByTestId('job-t3')).toBeVisible();
  const prompt = readFileSync(join(s.bins, 'claude.args'), 'utf8');
  expect(prompt).toContain('Change the current plan');
  expect(prompt).toContain('add a third file');

  // The run uses the changed plan.
  await page.getByRole('button', { name: 'Approve and start' }).click();
  await expect(page.getByRole('heading', { name: /ready to merge/ })).toBeVisible({ timeout: 20_000 });
  expect(readFileSync(join(s.bins, 'claude.done'), 'utf8')).toContain('t3');
  await app.close();
});
