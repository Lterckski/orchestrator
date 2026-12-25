import { test, expect, _electron as electron } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setup, two } from '../../engine/test/agents';
import { tempDir } from '../../engine/test/fakes';

test('the final checker gets pictures of the page in use, and what it finds is fixed before Review asks for a merge', async () => {
  const s = setup([{ ...two[0], good: ['Pressing + shows a + on the display'] }, two[1]]);
  // Shows the number, but not the operator: the fault of the first real calculator.
  writeFileSync(join(s.repo, 'index.html'), `<body style="background:#fff"><output id=d>0</output><button id=seven style="width:80px;height:80px;background:#f00">7</button><input id=name>
    <script>seven.onclick = () => (d.textContent = 'seven'); onkeydown = (e) => { if (e.target === document.body && e.key === '+') { d.textContent = 'plus'; boom(); } if (e.target === document.body && /\\d/.test(e.key)) d.textContent = keys += e.key; };
      let keys = ''; document.body.onclick = (e) => { if (e.target === document.body) keys += 'clicked'; }; alert('hi');</script>`);
  execFileSync('git', ['add', '.'], { cwd: s.repo });
  execFileSync('git', ['commit', '-qm', 'page'], { cwd: s.repo });
  writeFileSync(join(s.bins, 'try'), '{"page":"index.html","steps":[{"press":"+"},{"click":"#seven"},{"type":"Ann","into":"#name"},{"type":"42","into":"body"},{"click":"#gone"}]}');
  writeFileSync(join(s.bins, 'together-once'), 'VERDICT: CHANGES\\\\nJOB: t1\\\\n1. the operator never shows');
  const keep = process.env.KEEP_LOOK ?? tempDir('look-');
  writeFileSync(join(s.bins, 'keep-look'), keep);
  const app = await electron.launch({
    args: ['.', '--no-sandbox'],
    env: { ...process.env, ORCH_HOME: tempDir('home-'), ORCH_TASKS_ROOT: tempDir('tasks-'), ORCH_TEST_REPO: s.repo, CLAUDE_BIN: s.opts.claudeBin, AGY_BIN: s.opts.agyBin },
  });
  const page = await app.firstWindow();
  await page.getByRole('button', { name: 'Project or folder' }).click();
  await page.getByRole('menuitem', { name: 'Choose project folder' }).click();
  await page.getByLabel('Your goal').fill('add two files');
  await page.getByRole('button', { name: 'Plan it' }).click();
  await page.getByText('What good looks like').click();
  await expect(page.getByTestId('job-t1')).toContainText('Pressing + shows a + on the display');
  await page.getByRole('button', { name: 'Approve and start' }).click();
  await expect(page.getByRole('heading', { name: '3 ready to merge' })).toBeVisible({ timeout: 25_000 });
  await expect(page.getByTestId('review-t3')).toContainText('Fix what the final check found');
  await expect(page.getByTestId('together')).toContainText('good to go');

  const run = readdirSync(join(s.repo, 'orchestrator/history'))[0];
  const asked = readFileSync(join(s.repo, 'orchestrator/history', run, 'reviews/all.prompt.md'), 'utf8');
  expect(asked).toMatch(/after pressing \+\. The page said: "plus/);
  expect(asked).toMatch(/after clicking #seven\. The page said: "seven/);
  expect(asked).toContain('[typed: Ann]');
  expect(asked).toMatch(/after typing "42" into body\. The page said: "42/); // as key presses, and without clicking whatever is in the middle
  expect(asked).toContain('nothing visible matches #gone');
  expect(asked).toContain('boom is not defined');
  expect(asked).toContain('phone-sized');
  // Real pictures: the red button is in them.
  const red = await app.evaluate(({ nativeImage }, file) => {
    const img = nativeImage.createFromPath(file);
    const px = img.toBitmap(); // blue, green, red, alpha
    let n = 0;
    for (let i = 0; i < px.length; i += 4) if (px[i + 2] > 200 && px[i + 1] < 60) n++;
    return n > 3000 ? `${img.getSize().width}x${img.getSize().height}` : `only ${n} red`;
  }, join(keep, '1.png'));
  expect(red).toBe('1100x800');

  await page.getByRole('button', { name: /^Merge 3 into main/ }).click();
  await expect(page.getByTestId('done')).toHaveText('Merged 3 jobs into main');
  expect(existsSync(join(s.repo, 't3.txt'))).toBe(true);
  expect(existsSync(join(s.repo, 'TRY_IT.json')) || existsSync(join(s.repo, '.cadre-look'))).toBe(false);
  await app.close();
});
