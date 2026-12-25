import { test, expect, _electron as electron, type ElectronApplication } from '@playwright/test';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setup, two } from '../../engine/test/agents';
import { tempDir } from '../../engine/test/fakes';

// Runs as pages you can leave, the closer look at each job, and changing a plan or a job by hand.
async function launch(s: ReturnType<typeof setup>, start = true) {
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
  await expect(page.getByRole('button', { name: 'Approve and start' })).toBeVisible();
  if (start) await page.getByRole('button', { name: 'Approve and start' }).click();
  return { app, page, side: page.getByRole('navigation', { name: 'Runs' }) };
}
/** Answer the Mac dialog that confirms a new check: 0 is yes. Counts how often it was asked. */
const answer = (app: ElectronApplication, response: number) =>
  app.evaluate(({ dialog }, response) => {
    (globalThis as { asked?: number }).asked = 0;
    dialog.showMessageBox = (async () => ((globalThis as { asked?: number }).asked!++, { response, checkboxChecked: false })) as typeof dialog.showMessageBox;
  }, response);
const asked = (app: ElectronApplication) => app.evaluate(() => (globalThis as { asked?: number }).asked);
const review = { timeout: 20_000 };

test('a run keeps going while you plan something else, and its page is there when you come back', async () => {
  const s = setup(two);
  writeFileSync(join(s.bins, 'claude.delay'), '4');
  const { app, page, side } = await launch(s);
  await expect(page.getByTestId('job-t1')).toContainText('Working');
  const row = side.getByRole('button', { name: /add two files/ });
  await expect(row).toHaveAttribute('data-status', 'running');

  await side.getByRole('button', { name: 'New goal' }).click();
  await page.getByLabel('Your goal').fill('something else');
  await row.click();
  await expect(page.getByTestId('job-t1')).toContainText('Working'); // still live, with its state

  await side.getByRole('button', { name: 'New goal' }).click();
  await expect(row).toHaveAttribute('data-status', 'ready', review);
  await expect(page.getByLabel('Your goal')).toBeVisible(); // finishing doesn't pull you away
  await row.click();
  await expect(page.getByRole('heading', { name: '2 ready to merge' })).toBeVisible();
  await app.close();
});

test('a running run survives a reload of the window', async () => {
  const s = setup(two);
  writeFileSync(join(s.bins, 'claude.delay'), '4');
  const { app, page, side } = await launch(s);
  await expect(page.getByTestId('job-t1')).toContainText('Working');
  await page.reload();
  await side.getByRole('button', { name: /add two files/ }).click();
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: '2 ready to merge' })).toBeVisible(review);
  await app.close();
});

test('the review screen shows what each job changed, its review and its handoff', async () => {
  const s = setup(two);
  const { app, page } = await launch(s);
  await expect(page.getByRole('heading', { name: '2 ready to merge' })).toBeVisible(review);
  const detail = page.getByTestId('job-detail');
  await expect(detail).toContainText('By Claude, reviewed by Antigravity');
  await expect(detail.locator('.diff')).toHaveCount(1);
  await expect(detail.locator('.diff summary')).toContainText('t1.txt');
  await expect(detail.locator('.line.add')).toHaveText('+claude');
  await detail.getByRole('button', { name: 'Handoff' }).click();
  await expect(detail).toContainText('did t1');
  await page.getByTestId('review-t2').getByRole('button').click();
  await expect(detail.locator('.line.add')).toHaveText('+agy');
  await app.close();
});

test('a file outside the plan is marked', async () => {
  const s = setup([{ ...two[0], files: ['other.txt'] }, two[1]]);
  const { app, page } = await launch(s);
  await expect(page.getByTestId('job-detail')).toContainText("This file wasn't in the plan you approved.", review);
  await app.close();
});

test('a job with a change request is not ticked, and can be sent back for the fix', async () => {
  const s = setup(two);
  writeFileSync(join(s.bins, 'agy.changes'), '');
  const { app, page } = await launch(s);
  await expect(page.getByTestId('review-t1')).toContainText('Antigravity asked for a change', review);
  await expect(page.getByRole('checkbox', { name: 'Merge one' })).not.toBeChecked();
  await expect(page.getByRole('button', { name: 'Merge 1 into main' })).toBeVisible();

  rmSync(join(s.bins, 'agy.changes'));
  await page.getByTestId('review-t1').getByRole('button').click();
  await page.getByRole('button', { name: 'Ask for the fix' }).click();
  await expect(page.getByTestId('review-t1')).toContainText('Passed review', review);
  await expect(page.getByRole('button', { name: 'Merge 2 into main' })).toBeVisible();
  await page.getByTestId('job-detail').getByRole('button', { name: 'Review' }).click();
  await expect(page.getByText('The review before the last fix')).toBeVisible();
  await app.close();
});

test('a job held by a usage limit can be given to the other agent while the run goes on', async () => {
  const s = setup(two);
  writeFileSync(join(s.bins, 'agy.cap'), '');
  writeFileSync(join(s.bins, 'claude.delay'), '3');
  const { app, page } = await launch(s);
  await expect(page.getByTestId('out-agy')).toContainText('“two” is on hold.', review);
  await page.getByRole('button', { name: 'Give it to Claude' }).click();
  await expect(page.getByTestId('lane-claude').getByTestId('job-t2')).toBeVisible();
  await expect(page.getByTestId('review-t2')).toContainText('self-reviewed', { timeout: 25_000 });
  expect(readFileSync(join(s.bins, 'claude.done'), 'utf8')).toContain('t2');
  await app.close();
});

test('the plan shows its waves as steps, says where you decide, and keeps the buttons beside the message box', async () => {
  const s = setup([two[0], { ...two[1], dependsOn: ['t1'] }]);
  const { app, page } = await launch(s, false);
  await expect(page.getByRole('region', { name: 'Wave 1' })).toContainText('1 job');
  await expect(page.getByRole('region', { name: 'Wave 1' }).getByTestId('lane-agy')).toContainText('No job in this wave');
  await expect(page.locator('.checkpoint')).toHaveText(['You check wave 1 and merge it, then wave 2 starts', 'You review the result and choose what to merge']);
  // At the smallest window too: on one line with the message box, inside the window.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(920, 700));
  const ask = (await page.getByLabel('Ask for a change to the plan').boundingBox())!;
  const approve = (await page.getByRole('button', { name: 'Approve and start' }).boundingBox())!;
  expect(Math.abs(approve.y + approve.height / 2 - ask.y - ask.height / 2)).toBeLessThan(4);
  await app.close();
});

test('the question between waves names the jobs and lets you look first', async () => {
  const s = setup([two[0], { ...two[1], dependsOn: ['t1'] }]);
  const { app, page } = await launch(s);
  const gate = page.getByRole('dialog', { name: 'Merge before the next wave' });
  await expect(gate).toContainText('Wave 1 is reviewed. Merge it so wave 2 can start?', review);
  await expect(gate).toContainText('one');
  await expect(gate).toContainText('+1 −0');
  await gate.getByRole('button', { name: 'View changes' }).click();
  await expect(page.getByTestId('job-detail').locator('.line.add')).toHaveText('+claude');
  expect(existsSync(join(s.repo, 't1.txt'))).toBe(false);
  await page.getByRole('button', { name: 'Back to the run' }).click();
  await gate.getByRole('button', { name: 'Merge and continue' }).click();
  await expect(page.getByTestId('review-t2')).toContainText('Passed review', review);
  expect(existsSync(join(s.repo, 't1.txt'))).toBe(true);
  await app.close();
});

test('jobs can be edited, added and removed before the start; a new check needs a yes', async () => {
  const s = setup(two);
  const { app, page } = await launch(s, false);
  await answer(app, 1);
  const edit = async (check: string) => {
    await page.getByTestId('job-t1').getByRole('button', { name: 'Edit' }).click();
    const form = page.getByRole('form', { name: 'Edit one' });
    await form.getByLabel('Job', { exact: true }).fill('one, but better');
    await form.getByLabel('Done when').fill(check);
    await form.getByRole('button', { name: 'Save' }).click();
    return form;
  };
  // No: the plan stays as it was.
  const form = await edit('touch NEW');
  await expect(form.getByRole('alert')).toHaveText('The job was not changed.');
  await form.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByTestId('job-t1')).toContainText('test -f t1.txt');
  // Only the title: nothing to confirm.
  await answer(app, 0);
  await edit('test -f t1.txt');
  await expect(page.getByTestId('job-t1')).toContainText('one, but better');
  expect(await asked(app)).toBe(0);

  await page.getByRole('button', { name: 'Add a job' }).click();
  const add = page.getByRole('form', { name: 'New job' });
  await add.getByLabel('Job', { exact: true }).fill('a third job');
  await add.getByLabel('Files').fill('t3.txt');
  await add.getByLabel('Done when').fill('test -f t3.txt');
  await add.getByRole('button', { name: 'Add job' }).click();
  await expect(page.getByRole('heading', { name: '3 jobs' })).toBeVisible();
  expect(await asked(app)).toBe(1);

  await page.getByTestId('job-t2').getByRole('button', { name: 'Edit' }).click();
  await page.getByRole('button', { name: 'Remove job' }).click();
  await expect(page.getByTestId('job-t2')).toHaveCount(0);
  await page.getByRole('button', { name: 'Approve and start' }).click();
  await expect(page.getByRole('heading', { name: '2 ready to merge' })).toBeVisible(review);
  expect(readFileSync(join(s.bins, 'claude.done'), 'utf8')).toContain('t3');
  await app.close();
});

test('discarding a plan takes it out of the sidebar', async () => {
  const s = setup(two);
  const { app, page, side } = await launch(s, false);
  await expect(side.getByRole('button', { name: /add two files/ })).toBeVisible();
  await page.getByRole('button', { name: 'Discard' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Discard' }).click();
  await expect(side.getByRole('button', { name: /add two files/ })).toHaveCount(0);
  await app.close();
});

test('after the merge: what changed, and a push command to copy when there is somewhere to push', async () => {
  const s = setup(two);
  const { app, page } = await launch(s);
  await page.getByRole('button', { name: 'Merge 2 into main' }).click(review);
  await expect(page.getByTestId('done')).toHaveText('Merged 2 jobs into main');
  await expect(page.locator('.sum')).toContainText('2 files, +2 −0 lines');
  await expect(page.getByTestId('done-where')).toContainText(s.repo); // no remote: nothing to push to

  await app.evaluate(({ clipboard }) => clipboard.clear());
  writeFileSync(join(s.repo, '.git/config'), readFileSync(join(s.repo, '.git/config'), 'utf8') + '[remote "origin"]\n\turl = /nowhere\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n');
  await page.getByRole('navigation', { name: 'Runs' }).getByRole('button', { name: 'New goal' }).click();
  await page.getByRole('navigation', { name: 'Runs' }).getByRole('button', { name: /add two files/ }).click();
  await expect(page.getByText('Nothing was pushed.')).toBeVisible();
  await page.getByRole('button', { name: 'Copy' }).click();
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
  expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toContain('git push');
  await app.close();
});

test('the sidebar hides and comes back', async () => {
  const s = setup(two);
  const { app, page, side } = await launch(s, false);
  await page.getByRole('button', { name: 'Hide the sidebar' }).click();
  await expect(side).toHaveCount(0);
  await page.getByRole('button', { name: 'Show the sidebar' }).click();
  await expect(side).toBeVisible();
  await app.close();
});
