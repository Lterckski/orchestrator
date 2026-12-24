import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { orchHome } from './claude.js';
import { stateDirOf } from './git.js';
import { tasksRoot } from './tasks.js';

export type Project = { path: string; pinned: boolean; lastUsed: number };
export type GoalNote = { at: string; goal: string; /** The saved run, if there is one to reopen. */ run?: string };

const file = (home: string) => join(home, 'projects.json');

function load(home: string): Project[] {
  try {
    return JSON.parse(readFileSync(file(home), 'utf8')) as Project[];
  } catch {
    return [];
  }
}

function save(home: string, list: Project[]): void {
  mkdirSync(home, { recursive: true });
  writeFileSync(file(home), JSON.stringify(list, null, 2));
}

/** Projects the user has opened: pinned first, then most recently used. */
export function listProjects(home = orchHome()): Project[] {
  return load(home).sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.lastUsed - a.lastUsed);
}

export function rememberProject(path: string, home = orchHome(), now = Date.now()): void {
  const list = load(home);
  const p = list.find((x) => x.path === path);
  if (p) p.lastUsed = now;
  else list.push({ path, pinned: false, lastUsed: now });
  save(home, list);
}

export function pinProject(path: string, pinned: boolean, home = orchHome()): void {
  const list = load(home);
  const p = list.find((x) => x.path === path);
  if (!p) return;
  p.pinned = pinned;
  save(home, list);
}

/** Each goal planned in a repo, kept beside its other run files. */
export function noteGoal(repo: string, goal: string, run?: string): void {
  const state = stateDirOf(repo);
  mkdirSync(state, { recursive: true });
  appendFileSync(join(state, 'goals.jsonl'), JSON.stringify({ at: new Date().toISOString(), goal, run }) + '\n');
}

/** Take a run out of the list of goals. */
export function forgetGoal(repo: string, run: string): void {
  const kept = readGoals(repo).filter((g) => g.run !== run).reverse();
  writeFileSync(join(stateDirOf(repo), 'goals.jsonl'), kept.map((g) => JSON.stringify(g) + '\n').join(''));
}

export function readGoals(repo: string): GoalNote[] {
  const f = join(stateDirOf(repo), 'goals.jsonl');
  if (!existsSync(f)) return [];
  return readFileSync(f, 'utf8')
    .split('\n')
    .flatMap((l) => {
      try {
        return [JSON.parse(l) as GoalNote];
      } catch {
        return [];
      }
    })
    .reverse();
}

/** Task folders made for goals without a project, newest first. */
export function listTasks(root = tasksRoot()): { path: string; goals: GoalNote[] }[] {
  if (!existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => join(root, d.name))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)
    .map((path) => ({ path, goals: readGoals(path) }));
}
