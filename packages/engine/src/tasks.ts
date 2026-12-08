import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { runProcess } from './proc.js';

/** Where tasks without a project live: ~/Orchestrator/tasks. */
export const tasksRoot = () => join(homedir(), 'Orchestrator', 'tasks');

/** Short, safe folder name from a goal. */
export function slug(goal: string): string {
  const s = goal
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 30)
    .replace(/-+$/, '');
  return s || 'task';
}

/**
 * A fresh folder for a task that has no project: its own git repo with one commit,
 * so the usual plan, worktrees, reviews and merge approval all work unchanged.
 */
export async function newTaskFolder(goal: string, root = tasksRoot()): Promise<string> {
  mkdirSync(root, { recursive: true });
  const base = slug(goal);
  let dir = join(root, base);
  for (let n = 2; existsSync(dir); n++) dir = join(root, `${base}-${n}`);
  mkdirSync(dir);
  writeFileSync(join(dir, 'README.md'), `# ${goal.trim()}\n\nMade by orchestrator for a task without a project.\n`);
  const git = async (...args: string[]) => {
    const r = await runProcess('git', args, { cwd: dir });
    if (r.code !== 0) throw new Error(`git ${args[0]} failed: ${r.stderr.trim()}`);
  };
  await git('init', '-q', '-b', 'main');
  await git('add', 'README.md');
  // A fixed identity for this one seed commit, so it works even without a global git config.
  await git('-c', 'user.name=orchestrator', '-c', 'user.email=orchestrator@localhost', 'commit', '-q', '-m', 'Start task');
  return dir;
}
