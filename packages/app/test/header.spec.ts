import { test, expect, _electron as electron } from '@playwright/test';
import { setup, two } from '../../engine/test/agents';
import { tempDir } from '../../engine/test/fakes';

const long = 'Build a simple calculator web app in plain HTML, CSS and JavaScript with no frameworks. It should have number buttons, plus, minus, times and divide, a decimal point, clear, backspace and equals. '.repeat(2) + 'It also works from the keyboard.';

async function launch(goal: string) {
  const s = setup(two);
  const app = await electron.launch({
    args: ['.', '--no-sandbox'],
    env: { ...process.env, ORCH_HOME: tempDir('home-'), ORCH_TASKS_ROOT: tempDir('tasks-'), ORCH_TEST_REPO: s.repo, CLAUDE_BIN: s.opts.claudeBin, AGY_BIN: s.opts.agyBin },
  });
  const page = await app.firstWindow();
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  const size = (width: number, height: number) => app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [width, height]);
  await page.getByRole('button', { name: 'Project or folder' }).click();
  await page.getByRole('menuitem', { name: 'Choose project folder' }).click();
  await page.getByLabel('Your goal').fill(goal);
  await page.getByRole('button', { name: 'Plan it' }).click();
  await expect(page.getByRole('button', { name: 'Approve and start' })).toBeVisible();
  const shot = async (name: string) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
  return { app, page, size, shot };
}

test('a long goal has a button that shows all of it, and nothing in the header is far to the right', async () => {
  const { app, page, size, shot } = await launch(long);
  await size(2200, 1000);
  await expect.poll(() => page.evaluate(() => innerWidth)).toBeGreaterThan(2000);
  const goal = page.getByRole('heading', { level: 1 });
  const cut = () => goal.evaluate((h) => h.scrollHeight > h.clientHeight + 1);
  expect(await cut()).toBe(true);
  expect((await goal.boundingBox())!.width).toBeLessThanOrEqual(680);
  const done = (await page.getByRole('group', { name: 'Stages' }).getByRole('button', { name: 'Done' }).boundingBox())!;
  expect(done.x + done.width).toBeLessThan(1000);
  await shot('wide-plan');

  await page.getByRole('button', { name: 'Show full goal' }).click();
  expect(await cut()).toBe(false);
  await shot('wide-open');
  await page.getByRole('button', { name: 'Show less' }).click();
  expect(await cut()).toBe(true);
  await size(920, 700);
  await shot('narrow-plan');
  await app.close();
});

test('the stages show how far the goal is, and a short goal has no button', async () => {
  const { app, page, shot } = await launch('add two files');
  await expect(page.getByRole('button', { name: 'Show full goal' })).toHaveCount(0);
  const stage = (name: string) => page.getByRole('group', { name: 'Stages' }).getByRole('button', { name });
  await expect(stage('Plan')).toHaveAttribute('aria-current', 'step');
  await expect(stage('Run')).toBeDisabled();
  await page.getByRole('button', { name: 'Approve and start' }).click();
  await expect(stage('Run')).toHaveAttribute('aria-current', 'step');
  await shot('run');
  await expect(stage('Review')).toHaveAttribute('aria-current', 'step', { timeout: 20_000 });
  await expect(stage('Review')).toHaveAttribute('aria-pressed', 'true');
  await expect(stage('Plan')).toContainText('✓');
  await stage('Plan').click(); // looking back doesn't change where the goal is
  await expect(stage('Review')).toHaveAttribute('aria-current', 'step');
  await shot('review-from-plan');
  await app.close();
});
