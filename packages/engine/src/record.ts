import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { orchHome } from './claude.js';
import type { JobKind, Owner } from './plan.js';
import type { AgentSettings } from './types.js';

type Verdict = 'PASS' | 'CHANGES';

/**
 * How one job went, to learn later which agent does which kind of job well. It stays on this computer,
 * and names no project, goal or file.
 */
export interface JobRecord extends AgentSettings {
  at: string;
  kind: JobKind | 'other';
  agent: Owner;
  result: 'reviewed' | 'failed';
  buildMs: number;
  fixMs: number;
  reviewMs: number;
  /** Lines the job added. */
  lines?: number;
  reviewer?: Owner;
  /** Missing when that review didn't finish. */
  firstReview?: Verdict;
  lastReview?: Verdict;
  check?: 'pass' | 'fail';
}

const file = () => join(orchHome(), 'jobs.jsonl');

/** Never throws: a record that can't be written must not cost the job. */
export function addRecord(r: JobRecord): void {
  try {
    mkdirSync(orchHome(), { recursive: true });
    appendFileSync(file(), JSON.stringify(r) + '\n');
  } catch {
    /* no room, or no rights */
  }
}

export function readRecords(): JobRecord[] {
  let text = '';
  try {
    text = readFileSync(file(), 'utf8');
  } catch {
    return [];
  }
  return text.split('\n').flatMap((l) => {
    try {
      return l ? [JSON.parse(l) as JobRecord] : [];
    } catch {
      return [];
    }
  });
}
