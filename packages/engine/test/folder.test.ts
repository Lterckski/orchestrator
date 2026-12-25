import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { isPlainFolder, plainFolderFiles, setUpFolder } from '../src/folder.js';
import { preflight } from '../src/git.js';
import { setup, two } from './agents.js';
import { tempDir } from './fakes.js';

const git = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd }).toString().trim();

describe('setting up a plain folder', () => {
  it('knows a plain folder from a repo, a folder in a repo, a broken repo and no folder at all', async () => {
    const { repo } = setup(two);
    mkdirSync(join(repo, 'sub'));
    const broken = tempDir();
    writeFileSync(join(broken, '.git'), 'gitdir: /nowhere\n');
    expect(await isPlainFolder(tempDir())).toBe(true);
    for (const dir of [repo, join(repo, 'sub'), broken, '/no/such/folder']) expect(await isPlainFolder(dir)).toBe(false);
  });

  it('saves the files that are there and leaves out secrets and installed packages', async () => {
    const dir = tempDir('plain-');
    writeFileSync(join(dir, 'é.txt'), 'mine\n');
    writeFileSync(join(dir, '.env'), 'KEY=secret\n');
    writeFileSync(join(dir, '.env.example'), 'KEY=\n');
    mkdirSync(join(dir, 'node_modules/x'), { recursive: true });
    writeFileSync(join(dir, 'node_modules/x/index.js'), '');
    const before = readdirSync(dir);

    expect((await plainFolderFiles(dir)).sort()).toEqual(['.env.example', 'é.txt']);
    expect(readdirSync(dir)).toEqual(before); // looking changes nothing

    await setUpFolder(dir);
    expect((await preflight(dir)).base).toBe('main');
    expect(git(dir, 'ls-files', '-z').split('\0').filter(Boolean).sort()).toEqual(['.env.example', 'é.txt']);
    expect(readdirSync(dir).filter((f) => f !== '.git')).toEqual(before);
    expect(readFileSync(join(dir, 'é.txt'), 'utf8')).toBe('mine\n');
  });

  it('sets up an empty folder too', async () => {
    const dir = tempDir('plain-');
    await setUpFolder(dir);
    expect((await preflight(dir)).baseSha).toMatch(/^[0-9a-f]{40}$/);
  });

  it('refuses a folder with other projects in it, however deep, and the home folder', async () => {
    const dir = tempDir('projects-');
    mkdirSync(join(dir, 'work/app'), { recursive: true });
    git(join(dir, 'work/app'), 'init', '-q');
    await expect(setUpFolder(dir)).rejects.toThrow(/other projects in it \(work\/app\)/);
    expect(existsSync(join(dir, '.git'))).toBe(false);
    await expect(plainFolderFiles(homedir())).rejects.toThrow(/home folder/);
    await expect(plainFolderFiles(dirname(homedir()))).rejects.toThrow(/home folder/);
  });

  it('never touches a folder that is a repo already', async () => {
    const { repo } = setup(two);
    const head = git(repo, 'rev-parse', 'HEAD');
    await expect(setUpFolder(repo)).rejects.toThrow(/already/);
    expect(git(repo, 'rev-parse', 'HEAD')).toBe(head);
  });

  it('leaves the folder as it was when git fails halfway', async () => {
    const dir = tempDir('plain-');
    writeFileSync(join(dir, 'a.txt'), 'x');
    process.env.GIT_AUTHOR_DATE = 'not a date';
    try {
      await expect(setUpFolder(dir)).rejects.toThrow(/git commit failed/);
    } finally {
      delete process.env.GIT_AUTHOR_DATE;
    }
    expect(readdirSync(dir)).toEqual(['a.txt']);
  });
});
