import { describe, it, expect } from 'vitest';
import { mkdirSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { claudeProjects, agyProjects, decodeClaudeFolder } from '../src/imports.js';
import { tempDir } from './fakes.js';

// Claude Code names each project folder after its path with every non-letter/digit turned into "-".
const encode = (p: string) => p.replace(/[^A-Za-z0-9]/g, '-');
const repo = (p: string) => (mkdirSync(join(p, '.git'), { recursive: true }), p);

describe('decodeClaudeFolder', () => {
  it('finds the real folder even when its name has dashes, dots or underscores', () => {
    const root = tempDir();
    const paths = [join(root, 'my-app', 'web'), join(root, '.hidden'), join(root, 'snake_case.v2')];
    for (const p of paths) mkdirSync(p, { recursive: true });
    for (const p of paths) expect(decodeClaudeFolder(encode(p))).toBe(p);
  });

  it('gives null for a folder that no longer exists', () => {
    expect(decodeClaudeFolder(encode(join(tempDir(), 'gone', 'away')))).toBeNull();
  });
});

describe('claudeProjects', () => {
  it('lists git folders Claude Code was used in, newest first, without opening any conversation file', () => {
    const home = tempDir();
    const store = join(home, 'claude-projects');
    const a = repo(join(home, 'code', 'alpha'));
    const b = repo(join(home, 'code', 'beta-app'));
    const notGit = join(home, 'code', 'notes');
    mkdirSync(notGit, { recursive: true });
    for (const [p, t] of [[a, 1000], [b, 2000], [notGit, 3000]] as const) {
      const d = join(store, encode(p));
      mkdirSync(d, { recursive: true });
      writeFileSync(join(d, 'x.jsonl'), 'not read');
      utimesSync(d, t, t);
    }
    mkdirSync(join(store, encode(join(home, 'deleted'))), { recursive: true });
    expect(claudeProjects(store)).toEqual([
      { path: b, name: 'beta-app' },
      { path: a, name: 'alpha' },
    ]);
  });

  it('is empty when Claude Code has no project folder', () => {
    expect(claudeProjects(join(tempDir(), 'none'))).toEqual([]);
  });
});

describe('agyProjects', () => {
  it("lists the git folders in Antigravity's projects, named by project", () => {
    const home = tempDir();
    const dir = join(home, 'projects');
    mkdirSync(dir);
    const a = repo(join(home, 'Memoria'));
    const b = repo(join(home, 'Wildcats Den'));
    const folder = (p: string) => ({ gitFolder: { folderUri: 'file://' + encodeURI(p), defaultBranch: 'main' } });
    writeFileSync(join(dir, '1.json'), JSON.stringify({ id: '1', name: 'Memoria', projectResources: { resources: [folder(a)] }, permissionGrants: {} }));
    writeFileSync(join(dir, '2.json'), JSON.stringify({ id: '2', name: 'Den', projectResources: { resources: [folder(b), folder(join(home, 'missing'))] } }));
    writeFileSync(join(dir, 'broken.json'), '{');
    expect(agyProjects(dir).sort((x, y) => x.name.localeCompare(y.name))).toEqual([
      { path: b, name: 'Den' },
      { path: a, name: 'Memoria' },
    ]);
  });
});
