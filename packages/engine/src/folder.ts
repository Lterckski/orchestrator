import { existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { runProcess } from './proc.js';
import { startRepo } from './tasks.js';

/** What the first commit leaves out: secrets, and what is installed or made again. */
const LEAVE_OUT = ['.env', '.env.*', '!.env.example', '*.pem', '*.key', 'node_modules/', '.venv/', 'venv/', '__pycache__/', '.DS_Store'];

/** Whether this is a folder git knows nothing about. False for a repo that is broken, or that git refuses for another reason. */
export async function isPlainFolder(dir: string): Promise<boolean> {
  if (existsSync(join(dir, '.git'))) return false;
  const r = await runProcess('git', ['rev-parse', '--show-toplevel'], { cwd: dir, env: { ...process.env, LC_ALL: 'C' } });
  return r.code !== 0 && r.stderr.includes('not a git repository (or any');
}

/** The files setUpFolder would save. Throws when the folder shouldn't be one project. Changes nothing in it. */
export async function plainFolderFiles(dir: string): Promise<string[]> {
  if (`${realpathSync(homedir())}/`.startsWith(`${realpathSync(dir)}/`.replace('//', '/')))
    throw new Error(`${dir} holds your whole home folder, so it can't be one project. Pick a folder inside it.`);
  const look = mkdtempSync(join(tmpdir(), 'cadre-look-'));
  try {
    const git = async (...args: string[]) => {
      const r = await runProcess('git', args, { cwd: dir });
      if (r.code !== 0) throw new Error(`Cadre couldn't read ${dir}: ${r.stderr.trim()}`);
      return r.stdout;
    };
    await git('init', '-q', '--bare', look);
    const out = await git(`--git-dir=${look}`, '--work-tree=.', 'ls-files', '-o', '-z', '--exclude-standard', ...LEAVE_OUT.map((p) => `--exclude=${p}`));
    const files = out.split('\0').filter(Boolean);
    // git lists a repo inside the folder as one entry that ends in a slash. Committing it would save an empty link, not its files.
    const inner = files.find((f) => f.endsWith('/'));
    if (inner) throw new Error(`${dir} has other projects in it (${inner.slice(0, -1)}). Pick one of them instead.`);
    return files;
  } finally {
    rmSync(look, { recursive: true, force: true });
  }
}

/** Make a plain folder a git repo with its files in one commit. When that fails, the folder is as it was. */
export async function setUpFolder(dir: string): Promise<void> {
  if (!(await isPlainFolder(dir))) throw new Error(`${dir} is already set up, or can't be.`);
  await plainFolderFiles(dir);
  try {
    await startRepo(dir, 'Start project', LEAVE_OUT);
  } catch (e) {
    rmSync(join(dir, '.git'), { recursive: true, force: true }); // ours: there was none before
    throw e;
  }
}
