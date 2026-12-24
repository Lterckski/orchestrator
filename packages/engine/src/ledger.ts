import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export type Agent = 'claude' | 'agy';
export type Outcome = 'done' | 'cap' | 'failed' | 'stopped';

export interface LedgerEntry {
  id: string;
  agent: Agent;
  kind: 'task' | 'review' | 'plan';
  start: string;
  end: string;
  outcome: Outcome;
  cap_hit: boolean;
  [extra: string]: unknown;
}

/** One line per agent run, in <state>/ledger.jsonl. */
export function appendLedger(stateDir: string, entry: LedgerEntry): void {
  mkdirSync(stateDir, { recursive: true });
  appendFileSync(join(stateDir, 'ledger.jsonl'), JSON.stringify(entry) + '\n');
}

export function readLedger(stateDir: string): LedgerEntry[] {
  const file = join(stateDir, 'ledger.jsonl');
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as LedgerEntry);
}
