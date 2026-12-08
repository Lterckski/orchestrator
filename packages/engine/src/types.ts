import type { Outcome } from './ledger.js';

export type RunKind = 'task' | 'review' | 'plan';

/** What one claude or agy run produced. */
export interface AgentResult {
  outcome: Outcome;
  response: string;
  /** agy's status (SUCCESS, ERROR, EMPTY, ...) or claude's subtype. */
  status: string;
  /** The agent was refused a command it wanted to run. */
  denied: boolean;
  rawOut: string;
  rawErr: string;
}

/** Usage-cap wording from either CLI. */
export const CAP_PATTERN = /quota|rate.?limit|resource.?exhausted|usage limit|429/i;

/** Commands no agent may ever run in a job. */
export const DENIED_COMMANDS = ['git', 'rm', 'sudo', 'curl', 'wget'];

/** Runners whose first word after the program is what matters (npm test, not every npm command). */
const RUNNERS = new Set(['npm', 'npx', 'pnpm', 'yarn', 'bun', 'cargo', 'go', 'uv', 'poetry', 'dotnet', 'swift']);

/**
 * The programs a done-check command line runs, one per pipeline or && / || / ; part,
 * for allow rules. Agents get exactly these, never one of DENIED_COMMANDS.
 */
export function checkPrograms(check: string): string[] {
  const out: string[] = [];
  for (const part of check.split(/\|\|?|&&|;/)) {
    const words = part.trim().split(/\s+/).filter((w) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(w));
    const [prog, sub] = words;
    if (!prog || DENIED_COMMANDS.includes(prog)) continue;
    const rule = RUNNERS.has(prog) && sub && !sub.startsWith('-') ? `${prog} ${sub}` : prog;
    if (!out.includes(rule)) out.push(rule);
  }
  return out;
}
