import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { runProcess } from './proc.js';
import { appendLedger } from './ledger.js';
import { CAP_PATTERN, DENIED_COMMANDS, READ_ONLY, agentFlags, checkPrograms, type AgentResult, type AgentSettings } from './types.js';

export interface AgyRun {
  id: string;
  worktree: string;
  prompt: string;
  stateDir: string;
  kind: 'task' | 'review' | 'plan';
  /** The done-check command agy may run (tasks only), e.g. "npm test". */
  allowCommand?: string;
  bin?: string;
  timeoutMs?: number;
  /** Model and effort the user picked for agy. */
  settings?: AgentSettings;
}

export function agyBin(): string {
  return process.env.AGY_BIN || 'agy';
}

/** find is allowed for listing files, but these forms delete, write or start other programs. Deny rules win over allow rules. */
const FIND_DENIED = ['find .* -delete', 'find .* -(exec|execdir|ok|okdir|fprint|fprintf|fls) .*'];

/** Per-run permissions. Passed with --settings, never saved to the user's agy settings. */
export function agySettings(kind: 'task' | 'review' | 'plan', allowCommand?: string): string {
  const allow = READ_ONLY.map((c) => `command(${c})`);
  if (kind === 'task' && allowCommand) for (const p of checkPrograms(allowCommand)) allow.push(`command(${p})`);
  const deny = [...DENIED_COMMANDS.map((c) => `command(${c})`), ...FIND_DENIED.map((c) => `command(regex:${c})`)];
  return JSON.stringify({ permissions: { allow, deny } });
}

/** Run one agy job headless in its worktree. Tasks may edit files there; reviews and plans are read-only. */
export async function runAgy(run: AgyRun): Promise<AgentResult> {
  const bin = run.bin ?? agyBin();
  // Only tasks may edit. Reviews and planning are read-only.
  const mode = run.kind === 'task' ? 'accept-edits' : 'plan';
  const args = [
    '-p', run.prompt,
    '--output-format', 'json',
    '--mode', mode,
    '--settings', agySettings(run.kind, run.allowCommand),
    '--print-timeout', '20m',
    ...agentFlags(run.settings),
  ];
  const start = new Date().toISOString();
  let r = await runProcess(bin, args, { cwd: run.worktree, timeoutMs: run.timeoutMs ?? 25 * 60_000 });
  // Fall back to the installer's default location when agy isn't on PATH.
  if (r.code === 127 && !run.bin && !process.env.AGY_BIN) {
    r = await runProcess(join(homedir(), '.local/bin/agy'), args, { cwd: run.worktree, timeoutMs: run.timeoutMs ?? 25 * 60_000 });
  }

  let parsed: { status?: string; response?: string; error?: string } = {};
  try {
    parsed = JSON.parse(r.stdout);
  } catch {
    /* not JSON: handled below */
  }
  let status = parsed.status ?? 'UNKNOWN';
  const response = parsed.response ?? '';
  // agy reports SUCCESS even when a refused command made it stop with no answer.
  if (status === 'SUCCESS' && !response.trim()) status = 'EMPTY';
  const denied = r.stderr.includes('auto-denied');

  let outcome: AgentResult['outcome'];
  if (r.code === 0 && status === 'SUCCESS') outcome = 'done';
  // Look for limit wording only in agy's own error text, never in the job's answer.
  else if (CAP_PATTERN.test(`${parsed.status ? parsed.error ?? '' : r.stdout}\n${r.stderr}`)) outcome = 'cap';
  else outcome = 'failed';

  const runs = join(run.stateDir, 'runs');
  mkdirSync(runs, { recursive: true });
  writeFileSync(join(runs, `${run.id}.${run.kind}.json`), r.stdout);
  writeFileSync(join(runs, `${run.id}.${run.kind}.err`), r.stderr);
  appendLedger(run.stateDir, {
    id: run.id, agent: 'agy', kind: run.kind, start, end: new Date().toISOString(),
    outcome, cap_hit: outcome === 'cap', agy_status: status, denied,
  });
  return { outcome, response, status, denied, rawOut: r.stdout, rawErr: r.stderr };
}

/** The models `agy models` lists for this account (one name per line; headings and notes skipped). Empty if agy fails. */
export async function agyModels(bin = agyBin()): Promise<string[]> {
  let r = await runProcess(bin, ['models'], { cwd: homedir(), timeoutMs: 30_000 });
  if (r.code === 127 && bin === 'agy') r = await runProcess(join(homedir(), '.local/bin/agy'), ['models'], { cwd: homedir(), timeoutMs: 30_000 });
  if (r.code !== 0) return [];
  const names: string[] = [];
  for (const line of r.stdout.split('\n')) {
    const word = line.replace(/^[\s*>•-]+/, '').split(/\s/)[0];
    if (/^[a-z0-9][a-z0-9._-]*-[a-z0-9._-]+$/i.test(word) && !names.includes(word)) names.push(word);
  }
  return names;
}

const EFFORT_ORDER = ['low', 'medium', 'high', 'xhigh', 'max'];

/**
 * agy lists one name per model and effort (gemini-4-neon-low, gemini-4-neon-high, ...).
 * Fold those into one model with the efforts it offers, in low-to-max order. Names without an effort suffix keep efforts [].
 */
export function groupModels(names: string[]): { model: string; efforts: string[] }[] {
  const groups = new Map<string, Set<string>>();
  for (const name of names) {
    const i = name.lastIndexOf('-');
    const suffix = name.slice(i + 1);
    const model = i > 0 && EFFORT_ORDER.includes(suffix) ? name.slice(0, i) : name;
    if (!groups.has(model)) groups.set(model, new Set());
    if (model !== name) groups.get(model)!.add(suffix);
  }
  return [...groups].map(([model, efforts]) => ({ model, efforts: EFFORT_ORDER.filter((e) => efforts.has(e)) }));
}
