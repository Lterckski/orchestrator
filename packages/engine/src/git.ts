import { appendFileSync, copyFileSync, existsSync, mkdtempSync, readFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { runProcess } from './proc.js';

async function git(cwd: string, ...args: string[]) {
  return runProcess('git', args, { cwd });
}
async function gitOk(cwd: string, ...args: string[]): Promise<string> {
  const r = await git(cwd, ...args);
  if (r.code !== 0) throw new Error(`git ${args[0]} failed: ${r.stderr.trim()}`);
  return r.stdout.trim();
}

export const stateDirOf = (repo: string) => join(repo, 'orchestrator');
export const worktreeOf = (repo: string, id: string) => join(stateDirOf(repo), 'worktrees', id);

/** Check the repo is safe to start from and note the base branch and commit. */
export async function preflight(dir: string): Promise<{ repo: string; base: string; baseSha: string }> {
  const top = await git(dir, 'rev-parse', '--show-toplevel');
  if (top.code !== 0) throw new Error(`${dir} is not a git repo.`);
  const repo = top.stdout.trim();

  // Keep the orchestrator's own files out of the user's commits.
  const exclude = join(repo, '.git', 'info', 'exclude');
  mkdirSync(join(repo, '.git', 'info'), { recursive: true });
  const current = existsSync(exclude) ? readFileSync(exclude, 'utf8') : '';
  if (!current.split('\n').includes('orchestrator/')) appendFileSync(exclude, `${current && !current.endsWith('\n') ? '\n' : ''}orchestrator/\n`);

  const status = await gitOk(repo, 'status', '--porcelain');
  if (status) throw new Error('This repo has uncommitted changes. Commit or stash them first, so every job starts from the same point.');
  const base = await gitOk(repo, 'rev-parse', '--abbrev-ref', 'HEAD');
  const baseSha = await gitOk(repo, 'rev-parse', 'HEAD');
  return { repo, base, baseSha };
}

const worktreeQueue = new Map<string, Promise<unknown>>();

/** Change a repo's worktrees one at a time: `git worktree add` can fail when it reads another one that is half made. */
function inTurn<T>(repo: string, change: () => Promise<T>): Promise<T> {
  const turn = (worktreeQueue.get(repo) ?? Promise.resolve()).then(change);
  worktreeQueue.set(repo, turn.catch(() => {}));
  return turn;
}

/** New worktree on branch orch/<id>, starting from base. */
export function addWorktree(repo: string, id: string, base: string): Promise<string> {
  return inTurn(repo, async () => {
    const branch = `orch/${id}`;
    if ((await git(repo, 'rev-parse', '--verify', '--quiet', `refs/heads/${branch}`)).code === 0)
      throw new Error(`Branch ${branch} already exists from an earlier run. Merge or delete it first.`);
    const wt = worktreeOf(repo, id);
    await gitOk(repo, 'worktree', 'add', '-q', wt, '-b', branch, base);
    return wt;
  });
}

/** A throwaway worktree without a branch: `base` with these orch/ branches merged into it. Replaces the last one of this name. */
export async function addCopy(repo: string, name: string, base: string, ids: string[]): Promise<string> {
  await discardWorktree(repo, name);
  const wt = worktreeOf(repo, name);
  await inTurn(repo, () => gitOk(repo, 'worktree', 'add', '-q', '--detach', wt, base));
  for (const id of ids) await merge(wt, id, `Preview ${id}`);
  return wt;
}

/** The files git knows in a folder, or only those that changed since a commit. */
export async function filesIn(dir: string, since?: string): Promise<string[]> {
  const out = await (since ? gitOk(dir, 'diff', '--name-only', '-z', '--diff-filter=d', since, 'HEAD') : gitOk(dir, 'ls-files', '-z'));
  return out.split('\0').filter(Boolean);
}

/** Whether the repo itself has files where the orchestrator keeps its own. */
export async function tracksStateDir(repo: string): Promise<boolean> {
  return (await gitOk(repo, 'ls-files', '--', 'orchestrator')) !== '';
}

/** Commit everything in a worktree. Returns false when nothing changed. */
export async function commitAll(worktree: string, message: string): Promise<boolean> {
  await gitOk(worktree, 'add', '-A');
  if ((await git(worktree, 'diff', '--cached', '--quiet')).code === 0) return false;
  await gitOk(worktree, 'commit', '-q', '-m', message);
  return true;
}

export async function diffAgainst(repo: string, base: string, id: string): Promise<string> {
  return gitOk(repo, ...DIFF, `${base}...orch/${id}`);
}

/** Always the same plain format, whatever the user's git settings are. */
const DIFF = ['-c', 'core.quotePath=false', 'diff', '--no-color', '--no-ext-diff', '--no-renames', '--src-prefix=a/', '--dst-prefix=b/'];

/** What a merge brought in. */
export async function diffOfMerge(repo: string, commit: string): Promise<string> {
  return gitOk(repo, ...DIFF, `${commit}^1`, commit);
}

/** Every file in a commit or branch. */
export async function filesAt(repo: string, ref: string): Promise<string[]> {
  return (await gitOk(repo, 'ls-tree', '-r', '--name-only', '-z', ref)).split('\0').filter(Boolean);
}

/** One file's text in a commit or branch. Null when it isn't there, isn't text, or is over 1 MB. Reads git only, never the disk. */
export async function fileAt(repo: string, ref: string, path: string): Promise<string | null> {
  const at = `${ref}:${path}`;
  const size = await git(repo, 'cat-file', '-s', at);
  if (size.code !== 0 || Number(size.stdout) > 1_000_000) return null;
  const r = await git(repo, 'cat-file', 'blob', at);
  return r.code !== 0 || r.stdout.includes('\0') ? null : r.stdout;
}

/**
 * The changes in a worktree that an agent is still working in, new files too, and all its files. `skip` is left out of both.
 * Works on a copy of git's index, so the agent never meets a lock or a staged file it didn't make.
 */
export async function unsavedWork(worktree: string, base: string, skip: string[]): Promise<{ patch: string; tree: string[] }> {
  const tmp = mkdtempSync(join(tmpdir(), 'cadre-index-'));
  try {
    const index = join(tmp, 'index');
    copyFileSync(resolve(worktree, await gitOk(worktree, 'rev-parse', '--git-path', 'index')), index);
    const own = async (...args: string[]) => {
      const r = await runProcess('git', args, { cwd: worktree, env: { ...process.env, GIT_INDEX_FILE: index } });
      if (r.code !== 0) throw new Error(`git ${args[0]} failed: ${r.stderr.trim()}`);
      return r.stdout;
    };
    await own('add', '--intent-to-add', '.'); // so new files show in the diff
    const but = ['--', '.', ...skip.map((f) => `:(exclude)${f}`)];
    const from = await gitOk(worktree, 'merge-base', base, 'HEAD');
    return { patch: await own(...DIFF, from, ...but), tree: (await own('ls-files', '-z', ...but)).split('\0').filter(Boolean) };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/** The Terminal line that pushes a branch, or null when the project has nowhere to push to. Cadre only shows it. */
export async function pushCommand(repo: string, branch: string): Promise<string | null> {
  const dir = /^[\w./-]+$/.test(repo) ? repo : `'${repo.replace(/'/g, `'\\''`)}'`;
  if ((await git(repo, 'rev-parse', '--verify', '--quiet', `${branch}@{upstream}`)).code === 0) return `cd ${dir} && git push`;
  const remotes = (await gitOk(repo, 'remote')).split('\n');
  return remotes.includes('origin') ? `cd ${dir} && git push -u origin ${branch}` : null;
}

/** Merge orch/<id> into the current branch and return the merge commit. On a conflict, abort and throw. Never pushes. */
export async function merge(repo: string, id: string, message: string): Promise<string> {
  if ((await git(repo, 'rev-parse', '--verify', '--quiet', `refs/heads/orch/${id}`)).code !== 0)
    throw new Error(`The branch orch/${id} no longer exists, so there is nothing to merge.`);
  const r = await git(repo, 'merge', '--no-ff', `orch/${id}`, '-m', message);
  if (r.code !== 0) {
    await git(repo, 'merge', '--abort');
    throw new Error(`Merging ${id} hit a conflict. Nothing was merged; the branch orch/${id} is kept.`);
  }
  return gitOk(repo, 'rev-parse', 'HEAD');
}

/** Remove a merged worktree and its branch. The folder may already be gone if the run is an old one. */
export function removeWorktree(repo: string, id: string): Promise<void> {
  return inTurn(repo, async () => {
    await git(repo, 'worktree', 'remove', '--force', worktreeOf(repo, id));
    await git(repo, 'worktree', 'prune');
    await git(repo, 'branch', '-d', `orch/${id}`);
  });
}

/** Throw away an unfinished worktree and its branch, if they exist (a job stopped by a usage limit). */
export function discardWorktree(repo: string, id: string): Promise<void> {
  return inTurn(repo, async () => {
    await git(repo, 'worktree', 'remove', '--force', worktreeOf(repo, id));
    await git(repo, 'worktree', 'prune');
    await git(repo, 'branch', '-D', `orch/${id}`);
  });
}
