#!/usr/bin/env node
import { createInterface } from 'node:readline';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { makePlan, runDirOf, runAll, resumeHeld, mergeApproved, loadPlan, type EngineEvent, type EngineOptions } from './orchestrate.js';
import { AGENT_NAMES, renderPlanMd, type Plan } from './plan.js';
import { readLedger } from './ledger.js';
import { stateDirOf } from './git.js';

export interface Io {
  print: (text: string) => void;
  ask: (question: string) => Promise<string>;
}

const USAGE = `Usage:
  orchestrator start "<goal>"   plan the goal, ask you, run Claude and agy side by side, ask before merging
    --only claude|agy           use one agent for everything: start --only claude "<goal>"
  orchestrator status           show the current plan and run totals
  orchestrator resume           run the jobs that failed or are on hold again (after a usage limit, wait until it refills)

Run it from inside a git repo with everything committed.
Set CLAUDE_BIN or AGY_BIN if those commands aren't on your PATH.`;

const yes = (a: string) => /^y(es)?$/i.test(a.trim());

function describe(e: Exclude<EngineEvent, { type: 'progress' }>): string {
  switch (e.type) {
    case 'agent-start': return `▶ ${e.id}: ${e.agent} ${e.kind === 'task' ? 'started' : e.kind === 'fix' ? 'is fixing review points' : 'is reviewing'}`;
    case 'agent-end': return `■ ${e.id}: ${e.agent} ${e.kind} ${e.outcome}${e.verdict ? ` (${e.verdict})` : ''}`;
    case 'status': return `  ${e.id} → ${e.status}${e.note ? ` (${e.note})` : ''}`;
    case 'held': return `⚠ ${e.reason}`;
    case 'together': return '';
    case 'message': return e.text;
  }
}

const TOGETHER = {
  checking: 'being checked',
  pass: 'the finished jobs fit together',
  fixing: 'fixing what the check of the whole found',
  changes: "the finished jobs don't work together yet (see reviews/all.md)",
  unfinished: 'the check of all jobs together did not finish',
};

export function report(repo: string, plan: Plan): string {
  const ledger = readLedger(stateDirOf(repo));
  const runs = (a: string) => ledger.filter((l) => l.agent === a).length;
  const caps = ledger.filter((l) => l.cap_hit).map((l) => l.agent);
  return [
    renderPlanMd(plan),
    ...plan.subtasks.filter((s) => s.note).map((s) => `${s.id}: ${s.note}`),
    ...(plan.together ? [`Together: ${TOGETHER[plan.together.state]}`] : []),
    '',
    `Runs: claude ${runs('claude')}, agy ${runs('agy')}${caps.length ? `. Usage limit hit by: ${[...new Set(caps)].join(', ')}` : ''}`,
    `Reviews are in ${join(runDirOf(repo, plan), 'reviews')}`,
  ].join('\n');
}

function runOptions(io: Io, plan: Plan, opts: EngineOptions): EngineOptions {
  return {
    ...opts,
    onEvent: (e) => e.type !== 'progress' && e.type !== 'together' && io.print(describe(e)), // live steps are for a UI
    approveMergeBetweenWaves: async (ids) =>
      yes(await io.ask(`Later jobs need ${ids.join(', ')} first. Merge ${ids.length > 1 ? 'them' : 'it'} into ${plan.base} now? (y/n) `)),
  };
}

/** Report, then ask before merging what's ready (gate 2). */
async function finish(io: Io, cwd: string, plan: Plan): Promise<number> {
  io.print('\n' + report(cwd, plan));
  const ready = plan.subtasks.filter((s) => s.status === 'reviewed').map((s) => s.id);
  if (!ready.length) {
    io.print('Nothing is ready to merge.');
    return 0;
  }
  const a = await io.ask(`Merge ${ready.join(', ')} into ${plan.base}? (y = all, n = none, or list ids like "t1 t3") `);
  const pick = yes(a) ? ready : a.split(/[\s,]+/).filter((id) => ready.includes(id));
  if (!pick.length) {
    io.print('Nothing was merged. The work stays on its orch/ branches.');
    return 0;
  }
  await mergeApproved(cwd, plan, pick);
  io.print(`Merged ${pick.join(', ')} into ${plan.base}. Nothing was pushed.`);
  return 0;
}

export async function main(argv: string[], io: Io, opts: EngineOptions = {}, cwd = process.cwd()): Promise<number> {
  const [cmd, ...rest] = argv;
  try {
    if (cmd === 'status') {
      io.print(report(cwd, loadPlan(cwd)));
      return 0;
    }
    if (cmd === 'resume') {
      const plan = loadPlan(cwd);
      const held = plan.subtasks.filter((s) => s.status === 'held' || s.status === 'failed').map((s) => s.id);
      if (!held.length) {
        io.print('Nothing is on hold or failed.');
        return 0;
      }
      io.print(`Resuming ${held.join(', ')}...`);
      return await finish(io, cwd, await resumeHeld(cwd, plan, runOptions(io, plan, opts)));
    }
    const only = cmd === 'start' && rest[0] === '--only' ? (rest.splice(0, 2)[1] ?? '') : undefined;
    if (cmd !== 'start' || !rest.join(' ').trim() || (only !== undefined && only !== 'claude' && only !== 'agy')) {
      io.print(USAGE);
      return cmd ? 1 : 0;
    }
    const goal = rest.join(' ').trim();
    if (process.env.CLAUDECODE)
      io.print('Note: this is running inside a Claude Code session. Claude jobs started from here may be refused file edits. For real runs, start orchestrator from your own Terminal.');
    io.print(`Planning with ${AGENT_NAMES[only ?? 'claude']} (read-only)...`);
    const plan = await makePlan(cwd, goal, { ...opts, only });
    io.print(renderPlanMd(plan));
    if (!yes(await io.ask('Start these jobs? (y/n) '))) {
      io.print('Nothing was started. The plan is saved in orchestrator/plan.md.');
      return 0;
    }
    return await finish(io, cwd, await runAll(cwd, plan, runOptions(io, plan, opts)));
  } catch (e) {
    io.print(`Stopped: ${(e as Error).message}`);
    return 1;
  }
}

/**
 * Answers from a stream, one line per question. Works for a person typing and for piped input.
 * When input ends, every remaining question is answered "n", so nothing runs or merges by accident.
 */
export function lineAsker(input: NodeJS.ReadableStream, output: NodeJS.WritableStream): { ask: Io['ask']; close: () => void } {
  const rl = createInterface({ input, terminal: false });
  const lines: string[] = [];
  const waiting: ((l: string) => void)[] = [];
  let closed = false;
  rl.on('line', (l) => (waiting.length ? waiting.shift()!(l) : lines.push(l)));
  rl.on('close', () => {
    closed = true;
    while (waiting.length) waiting.shift()!('n');
  });
  return {
    ask: (q) => {
      output.write(q);
      if (lines.length) return Promise.resolve(lines.shift()!);
      if (closed) return Promise.resolve('n');
      return new Promise((resolve) => waiting.push(resolve));
    },
    close: () => rl.close(),
  };
}

/* c8 ignore start */
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const asker = lineAsker(process.stdin, process.stdout);
  const io: Io = { print: (t) => console.log(t), ask: asker.ask };
  main(process.argv.slice(2), io).then((code) => {
    asker.close();
    process.exit(code);
  });
}
/* c8 ignore stop */
