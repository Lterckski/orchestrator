import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** A folder another agent app already knows about, offered as a project to open. */
export type ImportedProject = { path: string; name: string };

const isDir = (p: string) => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};
const isRepo = (p: string) => existsSync(join(p, '.git'));

/**
 * Claude Code names each project's folder after its path, with every character that isn't a letter or digit turned into "-".
 * Undo that by trying "/", "-", ".", "_" and " " at each dash and keeping only paths that exist on disk.
 * Returns null when no existing folder matches.
 */
export function decodeClaudeFolder(name: string): string | null {
  if (!name.startsWith('-')) return null;
  const parts = name.slice(1).split('-');
  let budget = 5000; // a name with many dashes can't run away
  const walk = (i: number, path: string): string | null => {
    if (--budget < 0) return null;
    if (i === parts.length) return isDir(path) ? path : null;
    for (const sep of ['/', '-', '.', '_', ' ']) {
      // Only cross into a sub-folder when the folder so far exists.
      if (sep === '/' && !isDir(path)) continue;
      const found = walk(i + 1, path + sep + parts[i]);
      if (found) return found;
    }
    return null;
  };
  return walk(1, '/' + parts[0]);
}

/**
 * Git folders Claude Code has been used in, newest first. Reads only the folder names in ~/.claude/projects,
 * never the conversation files inside them.
 */
export function claudeProjects(store = join(homedir(), '.claude', 'projects')): ImportedProject[] {
  let names: string[];
  try {
    names = readdirSync(store);
  } catch {
    return [];
  }
  return names
    .map((n) => ({ path: decodeClaudeFolder(n), when: statSync(join(store, n)).mtimeMs }))
    .filter((p): p is { path: string; when: number } => !!p.path && isRepo(p.path))
    .sort((a, b) => b.when - a.when)
    .map(({ path }) => ({ path, name: basename(path) }));
}

type AgyProjectFile = { name?: string; projectResources?: { resources?: { gitFolder?: { folderUri?: string } }[] } };

/** Git folders in Antigravity's projects (~/.gemini/config/projects/*.json), named by their Antigravity project. */
export function agyProjects(dir = join(homedir(), '.gemini', 'config', 'projects')): ImportedProject[] {
  let files: string[];
  try {
    files = readdirSync(dir).filter((f) => f.endsWith('.json'));
  } catch {
    return [];
  }
  const out: ImportedProject[] = [];
  for (const f of files) {
    let p: AgyProjectFile;
    try {
      p = JSON.parse(readFileSync(join(dir, f), 'utf8')) as AgyProjectFile;
    } catch {
      continue;
    }
    for (const r of p.projectResources?.resources ?? []) {
      const uri = r.gitFolder?.folderUri;
      if (!uri?.startsWith('file://')) continue;
      const path = fileURLToPath(uri);
      if (isRepo(path) && !out.some((o) => o.path === path)) out.push({ path, name: p.name || basename(path) });
    }
  }
  return out;
}
