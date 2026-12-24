import type { Plan } from './plan.js';
import { diffAgainst, diffOfMerge } from './git.js';
import { jobRef } from './orchestrate.js';

export interface FileDiff {
  path: string;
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
      files.push({ path: half.replace(/^"?a\//, '').replace(/"$/, ''), add: 0, del: 0, binary: false, lines: [] });
      inHunk = false;
      continue;
    }
    const f = files.at(-1);
    if (!f) continue;
    if (l.startsWith('@@')) inHunk = true;
    else if (!inHunk) {
      if (l.startsWith('Binary files ')) f.binary = true;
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

/** What one job changed, read from git: from its branch, or from its merge once it is merged. Empty when it has no work yet. */
export async function jobDiff(repo: string, plan: Plan, id: string): Promise<FileDiff[]> {
  const s = plan.subtasks.find((x) => x.id === id);
  if (!s) return [];
  const patch = s.status === 'merged' ? (s.commit ? await diffOfMerge(repo, s.commit) : '') : await diffAgainst(repo, plan.base, jobRef(plan, id)).catch(() => '');
  return parseDiff(patch).map((f) => ({ ...f, extra: !inPlan(f.path, s.files) }));
}
