import type { EngineEvent, Owner, Step } from '@orchestrator/engine';

export type Mood = 'idle' | 'working' | 'reviewing' | 'fixing' | 'held' | 'done';
/** A job as it runs: what the agent is doing now, its step list, and when it started. */
export interface Live {
  action: string;
  steps: Step[];
  since: number;
}
export interface Desk {
  mood: Mood;
  /** Jobs this agent is on right now, e.g. "t1 task". */
  on: string[];
  /** What this agent finished in this run, e.g. "t1 task" or "t2 review". A fix counts with its job. */
  did: string[];
  /** One entry for each job in `on`. */
  live: Record<string, Live>;
  held?: string;
}
export type Desks = Record<Owner, Desk>;

export const emptyDesks = (): Desks => ({
  claude: { mood: 'idle', on: [], did: [], live: {} },
  agy: { mood: 'idle', on: [], did: [], live: {} },
});

const KIND_MOOD = { task: 'working', review: 'reviewing', fix: 'fixing' } as const;
const RANK: Mood[] = ['fixing', 'working', 'reviewing'];

function moodOf(d: Desk): Mood {
  if (d.held) return 'held';
  const moods: Mood[] = d.on.map((j) => KIND_MOOD[j.split(' ')[1] as keyof typeof KIND_MOOD]);
  return RANK.find((m) => moods.includes(m)) ?? (d.did.length ? 'done' : 'idle');
}

/** Fold one engine event into the two desks. */
export function deskReducer(desks: Desks, e: EngineEvent | 'reset'): Desks {
  if (e === 'reset') return emptyDesks();
  if (e.type === 'progress') {
    const d = desks[e.agent];
    const job = `${e.id} ${e.kind}`;
    if (!d.live[job]) return desks;
    return { ...desks, [e.agent]: { ...d, live: { ...d.live, [job]: { ...d.live[job], action: e.action, steps: e.steps } } } };
  }
  if (e.type !== 'agent-start' && e.type !== 'agent-end' && e.type !== 'held') return desks;
  const d = { ...desks[e.agent] };
  if (e.type === 'held') d.held = 'Out of usage'; // the engine only holds a side when it hits its cap
  else {
    const job = `${e.id} ${e.kind}`;
    d.on = d.on.filter((j) => j !== job);
    const { [job]: _ended, ...live } = d.live;
    d.live = live;
    if (e.type === 'agent-start') {
      d.on = [...d.on, job];
      d.live = { ...live, [job]: { action: 'Starting', steps: [], since: Date.now() } };
    } else if (e.outcome === 'cap') d.held = 'Out of usage';
    else d.did = [...new Set([...d.did, job.replace(/ fix$/, ' task')])];
  }
  d.mood = moodOf(d);
  return { ...desks, [e.agent]: d };
}
