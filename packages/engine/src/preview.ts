import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { addCopy, discardWorktree, filesIn } from './git.js';
import { jobRef } from './orchestrate.js';
import type { Plan } from './plan.js';

export interface Preview {
  /** A copy of the project with the jobs in it. */
  dir: string;
  /** Its HTML files, the likeliest one to look at first. */
  pages: string[];
  /** For a project that needs its own dev server: the command, what its script holds, and the folder to run it in. */
  start: { command: string; script: string; cwd: string } | null;
}

/** What there is to look at in a folder: its pages, or the server that shows them. `since` is the commit the run started from. */
export async function whatToOpen(dir: string, since: string): Promise<Omit<Preview, 'dir'>> {
  const files = await filesIn(dir);
  const changed = new Set(await filesIn(dir, since).catch(() => [])); // the first commit may be gone after a rebase
  const rank = (f: string) => [changed.has(f) ? 0 : 1, f.split('/').length, /(^|\/)index\.html$/i.test(f) ? 0 : 1];
  const pages = files.filter((f) => /\.html?$/i.test(f)).sort((a, b) => compare(rank(a), rank(b)) || a.localeCompare(b));
  return { pages, start: startOf(dir, files) };
}

/** Put the project and some reviewed jobs together in a copy to look at. With no jobs it is the project as it is. */
export async function openPreview(repo: string, plan: Plan, ids: string[]): Promise<Preview> {
  const jobs = plan.subtasks.filter((s) => ids.includes(s.id) && s.status === 'reviewed');
  const name = jobRef(plan, 'preview');
  try {
    const dir = await addCopy(repo, name, plan.base, jobs.map((s) => jobRef(plan, s.id)));
    return { dir, ...(await whatToOpen(dir, plan.baseSha)) };
  } catch (e) {
    await discardWorktree(repo, name);
    const clash = jobs.find((s) => (e as Error).message.startsWith(`Merging ${jobRef(plan, s.id)} hit a conflict`));
    if (clash) throw new Error(`“${clash.title}” changes the same lines as another job, so they can't be shown together. Untick one of them.`);
    throw e;
  }
}

export const closePreview = (repo: string, plan: Plan) => discardWorktree(repo, jobRef(plan, 'preview'));

const compare = (a: number[], b: number[]) => a.map((n, i) => n - b[i]).find((d) => d) ?? 0;

/** The dev server of the package.json nearest to the top that has one. */
function startOf(dir: string, files: string[]): Preview['start'] {
  const packages = files.filter((f) => /(^|\/)package\.json$/.test(f)).sort((a, b) => a.split('/').length - b.split('/').length);
  for (const f of packages) {
    let pkg: { scripts?: Record<string, unknown>; dependencies?: object; devDependencies?: object };
    try {
      pkg = JSON.parse(readFileSync(join(dir, f), 'utf8'));
    } catch {
      continue;
    }
    const name = ['dev', 'start'].find((s) => typeof pkg?.scripts?.[s] === 'string');
    if (!name) continue;
    const cwd = dirname(join(dir, f));
    const has = (lock: string) => existsSync(join(cwd, lock)) || existsSync(join(dir, lock));
    const pm = has('pnpm-lock.yaml') ? 'pnpm' : has('yarn.lock') ? 'yarn' : has('bun.lock') || has('bun.lockb') ? 'bun' : 'npm';
    const install = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).length ? `${pm} install && ` : '';
    return { command: `${install}${pm} run ${name}`, script: String(pkg.scripts![name]), cwd };
  }
  return null;
}

/** The address on this machine that a line of dev server output names, if any. */
export function localUrl(line: string): string | null {
  const text = line.replace(/\u001b\[[\d;]*m/g, '');
  const url = text.match(/(https?):\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):(\d+)([^\s"'`,)]*)/i);
  if (url) return `${url[1].toLowerCase()}://localhost:${url[2]}${url[3] || '/'}`;
  const port = /in use|trying/i.test(text) ? null : text.match(/\bport:?\s+(\d{2,5})\b/i);
  return port && `http://localhost:${port[1]}/`;
}
