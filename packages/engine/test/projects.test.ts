import { describe, it, expect } from 'vitest';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { listProjects, rememberProject, pinProject, noteGoal, readGoals, listTasks } from '../src/projects.js';
import { tempDir } from './fakes.js';

describe('projects', () => {
  it('remembers projects, newest first, pinned on top, without duplicates', () => {
    const home = tempDir('home-');
    rememberProject('/a', home, 1);
    rememberProject('/b', home, 2);
    rememberProject('/a', home, 3);
    expect(listProjects(home).map((p) => p.path)).toEqual(['/a', '/b']);
    pinProject('/b', true, home);
    expect(listProjects(home).map((p) => [p.path, p.pinned])).toEqual([['/b', true], ['/a', false]]);
  });

  it('pins only projects it already knows', () => {
    const home = tempDir('home-');
    pinProject('/nowhere', true, home);
    expect(listProjects(home)).toEqual([]);
  });

  it('keeps each goal planned in a project, newest first', () => {
    const repo = tempDir('repo-');
    expect(readGoals(repo)).toEqual([]);
    noteGoal(repo, 'first');
    noteGoal(repo, 'second');
    expect(readGoals(repo).map((g) => g.goal)).toEqual(['second', 'first']);
  });

  it('lists task folders, newest first', () => {
    const root = tempDir('tasks-');
    expect(listTasks(join(root, 'missing'))).toEqual([]);
    mkdirSync(join(root, 'rename-photos'));
    noteGoal(join(root, 'rename-photos'), 'Rename my photos');
    expect(listTasks(root)).toEqual([{ path: join(root, 'rename-photos'), goals: [expect.objectContaining({ goal: 'Rename my photos' })] }]);
  });
});
