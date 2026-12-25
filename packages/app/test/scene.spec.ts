import { test, expect, _electron as electron } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setup, two } from '../../engine/test/agents';
import { drawDesk, H, STILL, W } from '../src/renderer/src/critters';
import type { Mood } from '../src/renderer/src/desks';

// The pixel desks in the Office view: what they draw, and that they move only for people who want motion.
const MOODS: Mood[] = ['idle', 'working', 'reviewing', 'fixing', 'held', 'done'];

/** Every rectangle drawn for one frame, as text. */
function frame(owner: 'claude' | 'agy', mood: Mood, t: number) {
  const rects: string[] = [];
  const ctx = {
    fillStyle: '',
    clearRect() {},
    fillRect(...box: number[]) {
      if (box.some((n) => !Number.isFinite(n))) throw new Error(`bad box ${box} in ${owner} ${mood} ${t}`);
      rects.push(`${box} ${this.fillStyle}`);
    },
  };
  drawDesk(ctx, owner, mood, t);
  return rects.join('\n');
}

test('each agent has its own picture for every mood', () => {
  const all = (['claude', 'agy'] as const).flatMap((o) => MOODS.map((m) => frame(o, m, STILL)));
  expect(new Set(all).size).toBe(12);
});

test('confetti falls once when an agent finishes, not over and over', () => {
  const pieces = (t: number) => frame('claude', 'done', t).split('\n').length;
  const calm = pieces(STILL);
  expect(pieces(20)).toBeGreaterThan(calm + 10);
  for (let t = 40; t < 600; t++) expect(pieces(t)).toBeLessThan(calm + 10);
});

/** Open the Office view while both agents hold on their jobs for about 5 seconds. */
async function office(reducedMotion: 'reduce' | 'no-preference') {
  const s = setup(two);
  writeFileSync(join(s.bins, 'barrier'), '3');
  const app = await electron.launch({
    args: ['.', '--no-sandbox'],
    env: { ...process.env, ORCH_TEST_REPO: s.repo, CLAUDE_BIN: s.opts.claudeBin, AGY_BIN: s.opts.agyBin },
  });
  const page = await app.firstWindow();
  await page.emulateMedia({ reducedMotion });
  await page.getByRole('button', { name: 'Project or folder' }).click();
  await page.getByRole('menuitem', { name: 'Choose project folder' }).click();
  await page.getByLabel('Your goal').fill('add two files');
  await page.getByRole('button', { name: 'Plan it' }).click();
  await page.getByRole('button', { name: 'Approve and start' }).click();
  await page.getByRole('button', { name: 'Office' }).click();
  await expect(page.getByTestId('desk-claude')).toHaveAttribute('data-mood', 'working');
  const canvas = page.getByTestId('desk-claude').locator('canvas');
  const picture = () => canvas.evaluate((c: HTMLCanvasElement) => c.toDataURL());
  return { app, canvas, picture };
}

test('the desk scene moves while an agent works', async () => {
  const { app, canvas, picture } = await office('no-preference');
  await expect(canvas).toHaveJSProperty('width', W);
  await expect(canvas).toHaveJSProperty('height', H);
  const first = await picture();
  await expect.poll(picture).not.toBe(first);
  await app.close();
});

test('the desk scene is drawn but stays still with reduced motion', async () => {
  const { app, canvas, picture } = await office('reduce');
  const first = await picture();
  const blank = await canvas.evaluate((c: HTMLCanvasElement) => {
    const empty = document.createElement('canvas');
    [empty.width, empty.height] = [c.width, c.height];
    return empty.toDataURL();
  });
  expect(first).not.toBe(blank);
  await canvas.page().waitForTimeout(700);
  expect(await picture()).toBe(first);
  await app.close();
});
