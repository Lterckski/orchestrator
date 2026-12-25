import type { Owner, Plan, Subtask } from '@orchestrator/engine';
import { newAsks, waves } from '@orchestrator/engine/dist/plan.js';
import type { Usage } from '../../preload/index';
import { backAt, nameOf } from './agents';
import type { Desks } from './desks';

export { newAsks, waves };

/** How the last review of a job went, read from its note ("agy review: PASS; check: pass"). */
export function reviewOf(s: Subtask): { by: Owner; verdict?: 'PASS' | 'CHANGES'; checkFailed: boolean; self: boolean } | null {
  const m = s.note?.match(/^(claude|agy) review(?:: (PASS|CHANGES)| did not finish); check: (.*)/);
  if (!m) return null;
  return { by: m[1] as Owner, verdict: m[2] as 'PASS' | 'CHANGES' | undefined, checkFailed: m[3].startsWith('FAIL'), self: m[1] === s.owner };
}

/** Good to merge without a closer look: these are ticked at the start. */
export const passed = (s: Subtask) => {
  const r = reviewOf(s);
  return s.status === 'reviewed' && r?.verdict === 'PASS' && !r.checkFailed;
};
export const finished = (s: Subtask) => s.status === 'reviewed' || s.status === 'merged';
export const outOfUsage = (s: Subtask) => s.status === 'held' && /usage limit/.test(s.note ?? '');

/** The job is built and its review is still going: there are changes to look at, but no result yet. */
export const early = (s: Subtask, desks: Desks) => s.status === 'working' && desks[s.owner].did.includes(`${s.id} task`);

/** The agent that is on this job right now, and what for. */
export function onNow(desks: Desks, id: string): { by: Owner; kind: 'task' | 'review' | 'fix' } | null {
  for (const by of ['claude', 'agy'] as const)
    for (const j of desks[by].on) {
      const [job, kind] = j.split(' ');
      if (job === id) return { by, kind: kind as 'task' | 'review' | 'fix' };
    }
  return null;
}

export type Tone = 'pass' | 'warn' | 'bad' | 'run' | 'wait';
export type Say = { icon: string; text: string; tone: Tone };

/** One job's state in plain words. Every state has its own icon, so colour is never the only sign. */
export function sayJob(s: Subtask, plan: Plan, desks: Desks, usage: Usage | null): Say {
  const r = reviewOf(s);
  switch (s.status) {
    case 'planned': {
      const wave = waves(plan.subtasks).findIndex((w) => w.includes(s));
      return { icon: '', tone: 'wait', text: wave > 0 ? `Waiting for wave ${wave}` : 'Starting' };
    }
    case 'working': {
      const now = onNow(desks, s.id);
      if (now?.kind === 'review') return { icon: '', tone: 'run', text: now.by === s.owner ? `${nameOf(now.by)} is reviewing its own work` : `${nameOf(now.by)} is reviewing` };
      return { icon: '', tone: 'run', text: now?.kind === 'fix' ? (newAsks(s).length ? 'Making your change' : 'Fixing the review points') : 'Working' };
    }
    case 'reviewed':
      if (!r?.verdict) return { icon: '⚠', tone: 'warn', text: "The review didn't finish" };
      if (r.verdict === 'CHANGES') return { icon: '⚠', tone: 'warn', text: `${nameOf(r.by)} asked for a change` };
      if (r.checkFailed) return { icon: '⚠', tone: 'warn', text: 'Passed review, but its check failed' };
      return { icon: '✓', tone: 'pass', text: r.self ? 'Passed, self-reviewed' : 'Passed review' };
    case 'merged':
      return { icon: '✓', tone: 'pass', text: 'Merged' };
    case 'held': {
      if (outOfUsage(s)) {
        const at = backAt(usage, s.owner);
        return { icon: '‖', tone: 'warn', text: at ? `On hold until ${at}` : `On hold, ${nameOf(s.owner)} is out` };
      }
      if (s.note?.startsWith('waiting')) return { icon: '‖', tone: 'wait', text: 'Waiting for another job' };
      return { icon: '‖', tone: 'warn', text: 'Stopped' };
    }
    case 'failed':
      return { icon: '✕', tone: 'bad', text: 'Failed' };
  }
}

/** Why a job has nothing to show, and what can happen next. */
export function whyNot(s: Subtask, plan: Plan, usage: Usage | null): string {
  const who = nameOf(s.owner);
  if (outOfUsage(s)) {
    const at = backAt(usage, s.owner);
    return `${who} ran out before it finished this job. ${at ? `It can start over at ${at}` : 'It can start over when its usage refills'}${plan.only ? '.' : ', or the other agent can do it now.'}`;
  }
  if (s.status === 'failed') {
    if (s.note === 'no changes') return `${who} finished without changing any file.`;
    if (s.note?.startsWith('it was refused')) return `${who} was refused a command it needed, so it stopped.`;
    return `${who} couldn't finish this job. ${s.note ?? ''}`;
  }
  if (s.note?.startsWith('waiting')) return `This job never started, because a job it builds on isn't finished: ${s.dependsOn.map((d) => plan.subtasks.find((x) => x.id === d)?.title ?? d).join(', ')}.`;
  if (s.status === 'held') return s.note?.includes('before it started') ? 'This job never started, because the run was stopped.' : 'The run was stopped before this job finished. Starting it again begins from scratch.';
  if (s.status === 'planned') return "This job hasn't started yet.";
  return `${who} is on it. Review shows its changes as it makes them.`;
}

export const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
export const minutes = (ms: number) => (ms < 60_000 ? 'under a minute' : plural(Math.round(ms / 60_000), 'minute'));
export const timer = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
