import { appendFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { orchHome } from './claude.js';
import { stateDirOf } from './git.js';
import { runProcess } from './proc.js';

/** Where tasks without a project live: ~/Orchestrator/tasks. */
export const tasksRoot = () => join(homedir(), 'Orchestrator', 'tasks');

/** Where a goal without a project is talked over and planned. It gets a task folder only when its plan is approved (keepTask). */
export const draftsRoot = () => join(orchHome(), 'drafts');

/** Remove drafts from chats that never became a plan. Only ones older than a day: a newer one may still be in use. */
export function clearDrafts(root = draftsRoot()): void {
  if (!existsSync(root)) return;
  for (const name of readdirSync(root)) {
    const dir = join(root, name);
    if (Date.now() - statSync(dir).mtimeMs > 24 * 60 * 60_000 && !existsSync(join(stateDirOf(dir), 'goals.jsonl'))) rmSync(dir, { recursive: true, force: true });
  }
}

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

/** Make a folder its own git repo, with one commit of what is in it. `leaveOut` are ignore patterns, kept in .git instead of in the user's files. */
export async function startRepo(dir: string, message: string, leaveOut: string[] = []): Promise<void> {
  const git = async (...args: string[]) => {
    const r = await runProcess('git', args, { cwd: dir });
    if (r.code !== 0) throw new Error(`git ${args[0]} failed: ${r.stderr.trim()}`);
  };
  await git('init', '-q', '-b', 'main');
  mkdirSync(join(dir, '.git', 'info'), { recursive: true });
  appendFileSync(join(dir, '.git', 'info', 'exclude'), leaveOut.map((p) => p + '\n').join(''));
  // Jobs commit here, so git needs a name and email. Use the user's own if they have one.
  const email = await runProcess('git', ['config', 'user.email'], { cwd: dir });
  if (email.code !== 0 || !email.stdout.trim()) {
    await git('config', 'user.name', 'orchestrator');
    await git('config', 'user.email', 'orchestrator@localhost');
  }
  await git('add', '-A');
  await git('commit', '-q', '--allow-empty', '-m', message);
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
  await startRepo(dir, 'Start task');
  return dir;
}
