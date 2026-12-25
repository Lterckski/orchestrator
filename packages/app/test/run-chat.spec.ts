import { test, expect, _electron as electron, type Page } from '@playwright/test';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setup, two } from '../../engine/test/agents';
import { tempDir } from '../../engine/test/fakes';

// The message box on Run and Review: questions on the side, and changes to a job.
async function launch(s: ReturnType<typeof setup>) {
  const app = await electron.launch({
    args: ['.', '--no-sandbox'],
    env: { ...process.env, ORCH_HOME: tempDir('home-'), ORCH_TASKS_ROOT: tempDir('tasks-'), ORCH_TEST_REPO: s.repo, CLAUDE_BIN: s.opts.claudeBin, AGY_BIN: s.opts.agyBin },
  });
  const page = await app.firstWindow();
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.getByRole('button', { name: 'Project or folder' }).click();
  await page.getByRole('menuitem', { name: 'Choose project folder' }).click();
  await page.getByLabel('Your goal').fill('add two files');
  await page.getByRole('button', { name: 'Plan it' }).click();
  await page.getByRole('button', { name: 'Approve and start' }).click();
  return { app, page, chat: page.getByRole('region', { name: 'Chat about this run' }) };
}
const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: join(process.env.SHOTS, `${name}.png`) }) : undefined);
const slow = { timeout: 25_000 };

test('Run: a question is answered while the jobs go on, and is still there in Review', async () => {
  const s = setup(two);
  writeFileSync(join(s.bins, 'claude.delay'), '6');
  writeFileSync(join(s.bins, 'answer.delay'), '1');
  const { app, page, chat } = await launch(s);
  await page.getByTestId('job-t1').click(); // the open job is what the chat is about
  await expect(chat.getByLabel('About')).toHaveValue('t1');
  await chat.getByLabel('Ask a question').fill('what are you writing?');
  await page.keyboard.press('Enter');
  await expect(chat.getByRole('button', { name: 'Stop answering' })).toBeVisible();
  await expect(chat.getByTestId('chat-claude')).toContainText('It is a small file.', slow);
  await expect(page.getByTestId('job-t1')).toContainText('Working'); // nothing stopped for it
  await shot(page, 'chat-on-run');
  await page.getByRole('button', { name: 'Review', exact: true }).click();
  await page.getByTestId('review-t1').getByRole('button').click();
  await expect(chat.getByTestId('chat-you')).toContainText('what are you writing?');
  await page.getByTestId('review-t2').getByRole('button').click();
  await expect(chat.getByTestId('chat-you')).toHaveCount(0); // it was about the other job
  await app.close();
});

test('Run: a change to a job in progress is made when its agent is done', async () => {
  const s = setup(two);
  writeFileSync(join(s.bins, 'claude.delay'), '3');
  const { app, page, chat } = await launch(s);
  await expect(page.getByTestId('job-t1')).toContainText('Working');
  await chat.getByRole('button', { name: 'Change' }).click();
  await chat.getByLabel('Ask for a change').fill('make it blue');
  await expect(chat.getByRole('button', { name: 'Send' })).toBeDisabled(); // no job picked yet
  await chat.getByLabel('About').selectOption('one');
  await chat.getByRole('button', { name: 'Send' }).click();
  await expect(chat.getByTestId('chat-you')).toContainText('Claude gets it after what it is doing now');
  await expect(page.getByTestId('job-t1')).toContainText('Making your change', slow);
  await expect(page.getByRole('heading', { name: '2 ready to merge' })).toBeVisible(slow);
  await page.getByTestId('review-t1').getByRole('button').click();
  await expect(chat.getByTestId('chat-you')).toContainText('Made');
  await expect(page.getByTestId('job-detail').locator('.line.add')).toHaveCount(2);
  await app.close();
});

test('Review: a change goes back to the agent and comes back for another look', async () => {
  const s = setup(two);
  const { app, page, chat } = await launch(s);
  await expect(page.getByRole('heading', { name: '2 ready to merge' })).toBeVisible(slow);
  await page.getByTestId('review-t1').getByRole('button').click();
  writeFileSync(join(s.bins, 'claude.delay'), '2');
  await chat.getByLabel('Ask for a change').fill('make the buttons round');
  await page.keyboard.press('Enter');
  await expect(chat.getByLabel('Ask for a change')).toHaveValue('');
  await expect(chat.getByTestId('chat-you')).toContainText('Claude is making this change');
  await expect(page.getByTestId('review-t1')).toContainText('Making your change');
  await shot(page, 'chat-on-review');
  await expect(page.getByTestId('review-t1')).toContainText('Passed review', slow);
  await expect(page.getByTestId('job-detail').locator('.line.add')).toHaveCount(2);
  await expect(page.getByTestId('together')).toContainText('they fit', slow);

  // /btw asks, whatever is picked.
  await chat.getByLabel('Ask for a change').fill('/btw is it round now?');
  await page.keyboard.press('Enter');
  await expect(chat.getByTestId('chat-claude')).toContainText('It is a small file.', slow);
  await expect(chat.getByTestId('chat-you').last()).toHaveText('is it round now?');
  expect(readFileSync(join(s.bins, 'claude.done'), 'utf8')).toBe('t1\nt1\n');

  // The chat is saved with the run.
  await page.reload();
  await page.getByRole('navigation', { name: 'Runs' }).getByRole('button', { name: /add two files/ }).click();
  await expect(chat.getByTestId('chat-you')).toHaveCount(2);
  await app.close();
});

test('Review between waves: a change takes the merge question back until it is made', async () => {
  const s = setup([two[0], { ...two[1], dependsOn: ['t1'] }]);
  const { app, page, chat } = await launch(s);
  const gate = page.getByRole('dialog', { name: 'Merge before the next wave' });
  await expect(gate).toBeVisible(slow);
  await shot(page, 'chat-under-gate');
  writeFileSync(join(s.bins, 'claude.delay'), '2');
  await gate.getByRole('button', { name: 'View changes' }).click();
  await chat.getByLabel('Ask for a change').fill('one more line');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Back to the run' }).click();
  await expect(gate).toHaveCount(0);
  await expect(gate).toBeVisible(slow);
  await expect(gate).toContainText('+2 −0');
  expect(existsSync(join(s.repo, 't1.txt'))).toBe(false);
  await gate.getByRole('button', { name: 'Merge and continue' }).click();
  await expect(page.getByTestId('review-t2')).toContainText('Passed review', slow);
  await app.close();
});

test('merged work can still be changed: by a new job on top of it', async () => {
  const s = setup(two);
  const { app, page, chat } = await launch(s);
  await page.getByRole('button', { name: /^Merge 2 into/ }).click(slow);
  await page.getByRole('button', { name: 'Ask for a change' }).click();
  // Both can be picked, here and on Run.
  await chat.getByRole('button', { name: 'Question' }).click();
  await chat.getByRole('button', { name: 'Change' }).click();
  await expect(chat.getByLabel('Ask for a change')).toHaveAttribute('placeholder', /new job on top/);
  await shot(page, 'change-merged-before');
  writeFileSync(join(s.bins, 'claude.delay'), '3');
  await page.getByTestId('review-t1').getByRole('button').click();
  await chat.getByLabel('Ask for a change').fill('make the buttons round');
  await page.keyboard.press('Enter');
  await expect(chat.getByTestId('chat-you')).toContainText('Claude is making this change as a new job', slow);
  await expect(page.getByTestId('review-t3')).toContainText('make the buttons round');
  await shot(page, 'change-merged-working');
  await expect(chat.getByTestId('chat-you')).toContainText('ready for you to look at', slow);
  await page.getByRole('button', { name: /^Merge 1 into/ }).click(slow);
  await expect(page.getByTestId('done')).toContainText('Merged 3 jobs');

  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await chat.getByRole('button', { name: 'Change' }).click();
  await chat.getByLabel('About').selectOption('two');
  await chat.getByLabel('Ask for a change').fill('in French');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('job-t4')).toContainText('in French', slow);
  await expect(page.getByRole('heading', { name: '1 ready to merge' })).toBeVisible(slow);
  await shot(page, 'change-merged-ready');
  await app.close();
});

test('a question nobody can answer goes back in the box, and so does one you stop', async () => {
  const s = setup(two);
  const { app, page, chat } = await launch(s);
  await expect(page.getByRole('heading', { name: '2 ready to merge' })).toBeVisible(slow);
  await chat.getByRole('button', { name: 'Question' }).click();
  for (const a of ['claude', 'agy']) writeFileSync(join(s.bins, `${a}.cap`), '');
  await chat.getByLabel('Ask a question').fill('why?');
  await page.keyboard.press('Enter');
  await expect(chat.getByRole('alert')).toContainText('out of usage', slow);
  await expect(chat.getByLabel('Ask a question')).toHaveValue('why?');
  for (const a of ['claude', 'agy']) rmSync(join(s.bins, `${a}.cap`));
  writeFileSync(join(s.bins, 'answer.delay'), '20');
  await page.keyboard.press('Enter');
  await chat.getByRole('button', { name: 'Stop answering' }).click();
  await expect(chat.getByLabel('Ask a question')).toHaveValue('why?', slow);
  await expect(chat.getByRole('alert')).toHaveCount(0);
  await app.close();
});
