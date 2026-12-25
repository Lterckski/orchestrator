import { existsSync } from 'node:fs';
import { startOf, type Plan, type Subtask } from './plan.js';
import { diffAgainst, diffOfMerge, fileAt, filesAt, unsavedWork, worktreeOf } from './git.js';
import { jobRef } from './orchestrate.js';
import { TRY_FILE } from './look.js';
import { STEPS_FILE } from './progress.js';

export interface FileDiff {
  path: string;
  state: 'added' | 'changed' | 'deleted';
  add: number;
  del: number;
  binary: boolean;
  /** True when the plan the user approved did not list this file for the job. */
  extra: boolean;
  /** Hunk headers and lines as git writes them: '@@ …', ' same', '+new', '-old'. */
  lines: string[];
}

/** Read git's patch text, made with --no-renames so both sides of a header name the same file. */
export function parseDiff(patch: string): Omit<FileDiff, 'extra'>[] {
  const files: Omit<FileDiff, 'extra'>[] = [];
  let inHunk = false;
  for (const l of patch.split('\n')) {
    if (l.startsWith('diff --git ')) {
      const both = l.slice('diff --git '.length);
      const half = both.slice(0, (both.length - 1) / 2); // a/<path> b/<path>
      files.push({ path: half.replace(/^"?a\//, '').replace(/"$/, ''), state: 'changed', add: 0, del: 0, binary: false, lines: [] });
      inHunk = false;
      continue;
    }
    const f = files.at(-1);
    if (!f) continue;
    if (l.startsWith('@@')) inHunk = true;
    else if (!inHunk) {
      if (l.startsWith('Binary files ')) f.binary = true;
      else if (l.startsWith('new file mode ')) f.state = 'added';
      else if (l.startsWith('deleted file mode ')) f.state = 'deleted';
      continue;
    } else if (l[0] === '+') f.add++;
    else if (l[0] === '-') f.del++;
    else if (l === '') continue;
    f.lines.push(l);
  }
  return files;
}

/** Is a changed file covered by the job's list? The list may hold files, folders and patterns like test/*.ts. An empty list allows any file. */
export function inPlan(path: string, listed: string[]): boolean {
  return (
    !listed.length ||
    listed.some((f) => {
      const p = f.replace(/^\.\//, '').replace(/\/+$/, '');
      if (path === p || path.startsWith(`${p}/`)) return true;
      if (!p.includes('*')) return false;
      const re = p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*\*\/|\*\*|\*/g, (m) => (m === '**/' ? '(?:.*/)?' : m === '**' ? '.*' : '[^/]*'));
      return new RegExp(`^${re}$`).test(path);
    })
  );
}

/** Where a job's finished work is: its merge, or its branch until then. */
const refOf = (plan: Plan, s: Subtask) => (s.status === 'merged' ? s.commit : `orch/${jobRef(plan, s.id)}`);

/**
 * What one job changed, and every file of the project with that work in it. Read from git: from the job's branch, or from
 * its merge once it is merged. While its agent is busy, from the worktree as it is right now. Empty when it has no work yet.
 */
export async function jobFiles(repo: string, plan: Plan, id: string): Promise<{ files: FileDiff[]; tree: string[] }> {
  const s = plan.subtasks.find((x) => x.id === id);
  const ref = s && refOf(plan, s);
  if (!s || !ref) return { files: [], tree: [] };
  const wt = worktreeOf(repo, jobRef(plan, id));
  const work =
    s.status === 'working' && existsSync(wt)
      ? unsavedWork(wt, startOf(plan, s), [STEPS_FILE, TRY_FILE, 'HANDOFF.md'])
      : Promise.all([s.status === 'merged' ? diffOfMerge(repo, ref) : diffAgainst(repo, startOf(plan, s), jobRef(plan, id)), filesAt(repo, ref)]).then(([patch, tree]) => ({ patch, tree }));
  // No branch yet, or a worktree that is just being removed.
  const { patch, tree } = await work.catch(() => ({ patch: '', tree: [] }));
  return { files: parseDiff(patch).map((f) => ({ ...f, extra: !inPlan(f.path, s.files) })), tree };
}

/** The text of a file the job left as it was. Null when there is no such file, or it isn't text, or it is over 1 MB. */
export async function jobFile(repo: string, plan: Plan, id: string, path: string): Promise<string | null> {
  const s = plan.subtasks.find((x) => x.id === id);
  const ref = s && refOf(plan, s);
  return ref ? fileAt(repo, ref, path) : null;
}
