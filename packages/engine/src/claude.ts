import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runProcess } from './proc.js';
import { appendLedger } from './ledger.js';
import { CAP_PATTERN, DENIED_COMMANDS, checkPrograms, type AgentResult, type RunKind } from './types.js';

export interface ClaudeRun {
  id: string;
  worktree: string;
  prompt: string;
  stateDir: string;
  kind: RunKind;
  /** The done-check command Claude may run (tasks only), e.g. "npm test". */
  allowCommand?: string;
  bin?: string;
  timeoutMs?: number;
}

export function claudeBin(): string {
  return process.env.CLAUDE_BIN || 'claude';
}

const CLAUDE_CAP = /limit reached|hit your limit/i;

/** Run the official claude CLI headless, signed in by the user. Tasks may edit; reviews and plans are read-only. */
export async function runClaude(run: ClaudeRun): Promise<AgentResult> {
  const args = ['-p', run.prompt, '--output-format', 'json'];
  if (run.kind === 'task') {
    args.push('--permission-mode', 'acceptEdits');
    const allowed = run.allowCommand ? checkPrograms(run.allowCommand) : [];
    if (allowed.length) args.push('--allowedTools', allowed.map((p) => `Bash(${p} *)`).join(','));
  } else {
    args.push('--permission-mode', 'plan');
  }
  args.push('--disallowedTools', DENIED_COMMANDS.map((c) => `Bash(${c} *)`).join(','));

  const start = new Date().toISOString();
  const r = await runProcess(run.bin ?? claudeBin(), args, { cwd: run.worktree, timeoutMs: run.timeoutMs ?? 30 * 60_000 });

  let parsed: { subtype?: string; is_error?: boolean; result?: string; permission_denials?: unknown[] } = {};
  try {
    parsed = JSON.parse(r.stdout);
  } catch {
    /* not JSON: handled below */
  }
  const response = parsed.result ?? '';
  const status = parsed.subtype ?? 'UNKNOWN';
  const denied = (parsed.permission_denials?.length ?? 0) > 0;
  const text = r.stdout + r.stderr;

  let outcome: AgentResult['outcome'];
  if (r.code === 0 && parsed.is_error === false && response.trim()) outcome = 'done';
  else if (CAP_PATTERN.test(text) || CLAUDE_CAP.test(text)) outcome = 'cap';
  else outcome = 'failed';

  const runs = join(run.stateDir, 'runs');
  mkdirSync(runs, { recursive: true });
  writeFileSync(join(runs, `${run.id}.${run.kind}.claude.json`), r.stdout);
  writeFileSync(join(runs, `${run.id}.${run.kind}.claude.err`), r.stderr);
  appendLedger(run.stateDir, {
    id: run.id, agent: 'claude', kind: run.kind, start, end: new Date().toISOString(),
    outcome, cap_hit: outcome === 'cap', denied,
  });
  return { outcome, response, status, denied, rawOut: r.stdout, rawErr: r.stderr };
}
