import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { runProcess } from './proc.js';
import { appendLedger } from './ledger.js';
import { CAP_PATTERN, DENIED_COMMANDS, agentFlags, checkPrograms, type AgentResult, type AgentSettings, type RunKind } from './types.js';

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
  /** Model and effort the user picked for Claude. */
  settings?: AgentSettings;
  /** Aborting it stops the run. */
  signal?: AbortSignal;
  /** Each line of claude's output, as it arrives. */
  onLine?: (line: string) => void;
}

export function claudeBin(): string {
  return process.env.CLAUDE_BIN || 'claude';
}

const CLAUDE_CAP = /limit reached|hit your limit/i;

/** Run the official claude CLI headless, signed in by the user. Tasks may edit; reviews and plans are read-only. */
export async function runClaude(run: ClaudeRun): Promise<AgentResult> {
  // stream-json also carries the plan's usage limits (rate_limit_event), which feed the Claude meter.
  const args = ['-p', run.prompt, '--output-format', 'stream-json', '--verbose', ...agentFlags(run.settings)];
  if (run.kind === 'task') {
    args.push('--permission-mode', 'acceptEdits');
    const allowed = run.allowCommand ? checkPrograms(run.allowCommand) : [];
    if (allowed.length) args.push('--allowedTools', allowed.map((p) => `Bash(${p} *)`).join(','));
  } else {
    args.push('--permission-mode', 'plan');
  }
  args.push('--disallowedTools', DENIED_COMMANDS.map((c) => `Bash(${c} *)`).join(','));

  const start = new Date().toISOString();
  const r = await runProcess(run.bin ?? claudeBin(), args, { cwd: run.worktree, timeoutMs: run.timeoutMs ?? 30 * 60_000, onLine: run.onLine, signal: run.signal });

  const { result: parsed, limits, other } = parseStream(r.stdout);
  if (limits) saveLimits(limits);
  const response = parsed.result ?? '';
  const status = parsed.subtype ?? 'UNKNOWN';
  const denied = (parsed.permission_denials?.length ?? 0) > 0;
  // Look for limit wording only in claude's own error text, never in the job's transcript:
  // a job that writes rate-limit code (or prints "429") must not count as a usage limit.
  const errorText = Object.keys(parsed).length ? (parsed.is_error ? String(parsed.result ?? '') : '') : other;
  const text = errorText + '\n' + r.stderr;
  const rejected = limits?.status === 'rejected';

  let outcome: AgentResult['outcome'];
  if (r.code === 0 && parsed.is_error === false && response.trim()) outcome = 'done';
  else if (run.signal?.aborted) outcome = 'stopped';
  else if (rejected || CAP_PATTERN.test(text) || CLAUDE_CAP.test(text)) outcome = 'cap';
  else outcome = 'failed';

  const runs = join(run.stateDir, 'runs');
  mkdirSync(runs, { recursive: true });
  writeFileSync(join(runs, `${run.id}.${run.kind}.claude.json`), Object.keys(parsed).length ? JSON.stringify(parsed) : r.stdout);
  writeFileSync(join(runs, `${run.id}.${run.kind}.claude.err`), r.stderr);
  appendLedger(run.stateDir, {
    id: run.id, agent: 'claude', kind: run.kind, start, end: new Date().toISOString(),
    outcome, cap_hit: outcome === 'cap', denied,
  });
  return { outcome, response, status, denied, rawOut: r.stdout, rawErr: r.stderr };
}

/**
 * Read the plan's usage limits now, by sending claude one tiny read-only message from ~/.orchestrator.
 * Claude Code has no free way to ask for them, so this costs a sliver of the 5-hour allowance: only run it when the user asks.
 */
export async function checkClaudeLimits(bin = claudeBin()): Promise<boolean> {
  mkdirSync(orchHome(), { recursive: true });
  const args = ['-p', 'Reply with just: ok', '--output-format', 'stream-json', '--verbose', '--permission-mode', 'plan', '--max-turns', '1',
    '--disallowedTools', DENIED_COMMANDS.map((c) => `Bash(${c} *)`).join(',')];
  const r = await runProcess(bin, args, { cwd: orchHome(), timeoutMs: 2 * 60_000 });
  const { limits } = parseStream(r.stdout);
  if (limits) saveLimits(limits);
  return !!limits;
}

type ClaudeResult = { subtype?: string; is_error?: boolean; result?: string; permission_denials?: unknown[]; [k: string]: unknown };
type LimitInfo = { status?: string; rateLimitType?: string; utilization?: number; resetsAt?: number; unifiedWindows?: Record<string, { utilization?: number; resetsAt?: number }> };

/** Split claude's stream-json output into the final result, the last usage-limit report, and everything else. Also accepts plain json. */
function parseStream(stdout: string): { result: ClaudeResult; limits: LimitInfo | null; other: string } {
  let result: ClaudeResult = {};
  let limits: LimitInfo | null = null;
  const other: string[] = [];
  for (const line of stdout.split('\n')) {
    let msg: { type?: string; rate_limit_info?: LimitInfo } | null = null;
    try {
      msg = JSON.parse(line);
    } catch {
      /* not a JSON line */
    }
    if (msg?.type === 'rate_limit_event' && msg.rate_limit_info) limits = msg.rate_limit_info;
    else {
      if (msg?.type === 'result') result = msg as ClaudeResult;
      other.push(line);
    }
  }
  if (!Object.keys(result).length) {
    try {
      result = JSON.parse(stdout);
    } catch {
      /* not JSON: handled by the caller */
    }
  }
  return { result, limits, other: other.join('\n') };
}

/** Where account-wide notes live (the Claude meter's last reading): ~/.orchestrator, or ORCH_HOME. */
export const orchHome = () => process.env.ORCH_HOME || join(homedir(), '.orchestrator');

/** Keep only the usage numbers from the report, never anything about the account. */
function saveLimits(info: LimitInfo): void {
  const file = join(orchHome(), 'claude-limits.json');
  const at = new Date().toISOString();
  // A report may carry only one window, so keep the others from earlier reports.
  let windows: Record<string, { utilization: number; resetsAt: number; at?: string }> = {};
  try {
    windows = JSON.parse(readFileSync(file, 'utf8')).windows ?? {};
  } catch {
    /* no earlier reading */
  }
  let changed = false;
  const add = (name: string | undefined, w: { utilization?: number; resetsAt?: number } | undefined) => {
    if (name && w && typeof w.utilization === 'number' && typeof w.resetsAt === 'number') {
      windows[name] = { utilization: w.utilization, resetsAt: w.resetsAt, at };
      changed = true;
    }
  };
  add(info.rateLimitType, info);
  for (const [name, w] of Object.entries(info.unifiedWindows ?? {})) add(name, w);
  if (!changed) return;
  mkdirSync(orchHome(), { recursive: true });
  writeFileSync(file, JSON.stringify({ at, windows }));
}
