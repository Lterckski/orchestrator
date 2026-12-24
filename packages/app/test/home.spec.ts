import { test, expect, _electron as electron } from '@playwright/test';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setup, two } from '../../engine/test/agents';
import { tempDir } from '../../engine/test/fakes';

// Start screen: greeting, goal box, and a model and effort picker for each agent that reaches the CLIs.
test('the chosen model and effort reach claude and agy, and are remembered', async () => {
  const s = setup(two);
  writeFileSync(join(s.bins, 'agy.models'), 'Models\n  gemini-4-neon-high\n  gemini-4-neon-low\n  gemini-4-carbon-medium\n  gemini-4-carbon-high\n');
  const env = { ...process.env, ORCH_HOME: tempDir('home-'), ORCH_TEST_REPO: s.repo, CLAUDE_BIN: s.opts.claudeBin, AGY_BIN: s.opts.agyBin };
  const app = await electron.launch({ args: ['.', '--no-sandbox'], env });
  const page = await app.firstWindow();
  await page.evaluate(() => localStorage.removeItem('agents'));
  await page.reload(); // the app reads the saved picks as it opens
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Good (morning|afternoon|evening)$/);
  await expect(page.getByText('Two agents')).toHaveCount(0);

  await page.getByRole('button', { name: 'Claude model and effort' }).click();
  await page.getByRole('menuitemradio', { name: 'Sonnet' }).click();
  await page.getByRole('menuitemradio', { name: 'High', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Claude model and effort' })).toHaveText('Claude');

  await page.getByRole('button', { name: 'Antigravity model and effort' }).click();
  // agy's names carry the effort, so they show once per model, with only that model's efforts beside them.
  await expect(page.getByRole('menuitemradio', { name: 'Gemini 4 Carbon' })).toBeVisible();
  await page.getByRole('menuitemradio', { name: 'Gemini 4 Neon' }).click();
  await expect(page.getByRole('group', { name: 'Effort' }).getByRole('menuitemradio')).toHaveText(['Low', 'High']);
  await page.getByRole('menuitemradio', { name: 'Low', exact: true }).click();
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Project or folder' }).click();
  await page.getByRole('menuitem', { name: 'Choose project folder' }).click();
  await page.getByLabel('What should get done?').fill('add two files');
  await page.getByRole('button', { name: 'Make a plan' }).click();
  // Every claude and agy job, review and plan got the picked model and effort.
  const runs = (n: string) =>
    readdirSync(join(s.bins, `${n}.calls`))
      .map((f) => readFileSync(join(s.bins, `${n}.calls`, f), 'utf8'))
      .join('\n');
  await page.getByRole('button', { name: 'Approve and start' }).click();
  await expect(page.getByRole('heading', { name: 'Review and merge' })).toBeVisible({ timeout: 20_000 });
  const count = (text: string, part: string) => text.split(part).length - 1;
  const claude = runs('claude');
  const agy = runs('agy');
  expect(count(claude, '--model\nsonnet\n--effort\nhigh\n')).toBeGreaterThanOrEqual(3); // plan, job, review
  expect(count(agy, '--model\ngemini-4-neon-low\n')).toBeGreaterThanOrEqual(2); // job, review
  expect(agy).not.toContain('--effort');
  await app.close();

  // Picks are remembered for next time.
  const again = await electron.launch({ args: ['.', '--no-sandbox'], env });
  const page2 = await again.firstWindow();
  await page2.getByRole('button', { name: 'Claude model and effort' }).click();
  await expect(page2.getByRole('menuitemradio', { name: 'Sonnet' })).toHaveAttribute('aria-checked', 'true');
  await expect(page2.getByRole('menuitemradio', { name: 'High', exact: true })).toHaveAttribute('aria-checked', 'true');
  await again.close();
});

test('the mic starts voice typing in the goal box', async () => {
  const app = await electron.launch({ args: ['.', '--no-sandbox'], env: { ...process.env, ORCH_HOME: tempDir('home-') } });
  const page = await app.firstWindow();
  await page.getByRole('button', { name: 'Voice typing', exact: true }).click();
  await expect(page.getByLabel('What should get done?')).toBeFocused();
  // These tests run on Linux, where there is no macOS Dictation to start.
  if (process.platform !== 'darwin') await expect(page.getByText('Voice typing needs macOS Dictation.')).toBeVisible();
  await app.close();
});

test('while listening: the mic lights up, the goal text turns italic and a live waveform runs', async () => {
  const app = await electron.launch({
    // A fake microphone, so the waveform has sound to show.
    args: ['.', '--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
    env: { ...process.env, ORCH_HOME: tempDir('home-'), ORCH_TEST_DICTATION: '1' },
  });
  const page = await app.firstWindow();
  const mic = page.getByRole('button', { name: 'Voice typing', exact: true });
  const goal = page.getByLabel('What should get done?');
  await mic.click();
  await expect(mic).toHaveAttribute('aria-pressed', 'true');
  await expect(goal).toHaveCSS('font-style', 'italic');
  const wave = page.getByTestId('waveform');
  await expect(wave).toBeVisible();
  // The bars move with the sound: some bar grows taller than the resting dots.
  await expect.poll(() => wave.evaluate((w) => Math.max(...[...w.children].map((c) => c.getBoundingClientRect().height))), { timeout: 5000 }).toBeGreaterThan(4);

  await page.getByRole('button', { name: 'Voice typing options' }).click();
  await expect(page.getByRole('menuitem', { name: /Dictation settings/ })).toBeVisible();
  await page.keyboard.press('Escape');

  await mic.click();
  await expect(mic).toHaveAttribute('aria-pressed', 'false');
  await expect(wave).toHaveCount(0);
  await expect(goal).toHaveCSS('font-style', 'normal');

  // Esc stops it too.
  await mic.click();
  await expect(goal).toHaveAttribute('placeholder', 'Listening…');
  await goal.press('Escape');
  await expect(mic).toHaveAttribute('aria-pressed', 'false');
  await app.close();
});
