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
