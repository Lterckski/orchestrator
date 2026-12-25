import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseTryIt, type TryIt } from '../src/look.js';
import { makePlan, runAll, runDirOf, type EngineOptions } from '../src/orchestrate.js';
import { setup, two } from './agents.js';

const start = async (s: ReturnType<typeof setup>, more: EngineOptions) => runAll(s.repo, await makePlan(s.repo, 'g', s.opts), { ...s.opts, ...more });
const page = (s: ReturnType<typeof setup>, files: Record<string, string>) => {
  for (const [name, text] of Object.entries(files)) writeFileSync(join(s.repo, name), text);
  execFileSync('git', ['add', '.'], { cwd: s.repo });
  execFileSync('git', ['commit', '-qm', 'page'], { cwd: s.repo });
};
const asked = (s: ReturnType<typeof setup>, plan: { run?: string }) => readFileSync(join(runDirOf(s.repo, plan as never), 'reviews/all.prompt.md'), 'utf8');

describe('parseTryIt', () => {
  it('reads the steps a job wrote down, and drops what it does not know', () => {
    const t = parseTryIt('{"page":"index.html","steps":[{"click":"#seven"},{"press":"+"},{"type":"hello","into":"#name"},{"run":"rm"},{"click":5}]}');
    expect(t).toEqual({ page: 'index.html', steps: [{ click: '#seven' }, { press: '+' }, { type: 'hello', into: '#name' }] });
    expect(parseTryIt(JSON.stringify({ page: 'a.html', steps: Array(50).fill({ press: '1' }) }))!.steps).toHaveLength(12);
    for (const bad of ['', 'nope', '{}', '[]', 'null', '{"page":3}']) expect(parseTryIt(bad)).toBeUndefined();
  });
});

describe('a look at the finished page', () => {
  it('goes through the steps of the job that made it, and gives the checker the pictures and what the page said', async () => {
    const s = setup(two);
    page(s, { 'index.html': 'hi' });
    writeFileSync(join(s.bins, 'try'), '{"page":"index.html","steps":[{"press":"7"},{"press":"+"}]}');
    const got: TryIt[][] = [];
    const plan = await start(s, {
      look: async (dir, tries) => {
        expect(existsSync(join(dir, 't1.txt')) && existsSync(join(dir, 't2.txt'))).toBe(true);
        got.push(tries);
        return [{ page: 'index.html', shots: [{ name: 'after pressing +', png: Buffer.from('png'), text: 'only 7' }], errors: ['x is not defined'] }];
      },
    });
    expect(got).toEqual([[{ page: 'index.html', steps: [{ press: '7' }, { press: '+' }] }]]);
    const p = asked(s, plan);
    expect(p).toContain('.cadre-look/1.png');
    expect(p).toContain('after pressing +');
    expect(p).toContain('only 7');
    expect(p).toContain('x is not defined');
    expect(readFileSync(join(s.bins, 'together.files'), 'utf8')).not.toContain('TRY_IT');
    expect(plan.together?.state).toBe('pass');
  });

  it('opens the page as it is when no job wrote steps', async () => {
    const s = setup(two);
    page(s, { 'index.html': 'hi' });
    let tries: TryIt[] = [];
    await start(s, { look: async (_d, t) => ((tries = t), []) });
    expect(tries).toEqual([{ page: 'index.html', steps: [] }]);
  });

  it('is skipped without a page, or when the project has a server of its own to start', async () => {
    for (const files of [{ 'a.txt': 'x' }, { 'index.html': 'x', 'package.json': '{"scripts":{"dev":"vite"}}' }]) {
      const s = setup(two);
      page(s, files as Record<string, string>);
      const plan = await start(s, { look: async () => { throw new Error('must not be asked'); } });
      expect(plan.together?.state).toBe('pass');
      expect(asked(s, plan)).not.toContain('.cadre-look');
    }
  });

  it('that fails is told to the checker, and is no reason to stop', async () => {
    const s = setup(two);
    page(s, { 'index.html': 'hi' });
    const plan = await start(s, { look: async () => { throw new Error('no screen'); } });
    expect(plan.together?.state).toBe('pass');
    expect(asked(s, plan)).toMatch(/could not open the page \(no screen\)/);
  });
});
