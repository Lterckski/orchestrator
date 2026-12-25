import { test, expect } from '@playwright/test';
import { drawDesk, STILL } from '../src/renderer/src/critters';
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
