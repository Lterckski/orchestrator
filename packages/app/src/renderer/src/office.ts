import type { EngineEvent, Owner } from '@orchestrator/engine';

export type Mood = 'idle' | 'working' | 'reviewing' | 'fixing' | 'held' | 'done';
export interface Desk {
  mood: Mood;
  /** Jobs this agent is on right now, e.g. "t1 task". */
  on: string[];
  finished: number;
  held?: string;
}
export type Desks = Record<Owner, Desk>;

export const emptyDesks = (): Desks => ({
  claude: { mood: 'idle', on: [], finished: 0 },
  agy: { mood: 'idle', on: [], finished: 0 },
});

const KIND_MOOD = { task: 'working', review: 'reviewing', fix: 'fixing' } as const;
const RANK: Mood[] = ['fixing', 'working', 'reviewing'];

function moodOf(d: Desk): Mood {
  if (d.held) return 'held';
  const moods: Mood[] = d.on.map((j) => KIND_MOOD[j.split(' ')[1] as keyof typeof KIND_MOOD]);
  return RANK.find((m) => moods.includes(m)) ?? (d.finished ? 'done' : 'idle');
}

/** Fold one engine event into the two desks. */
export function deskReducer(desks: Desks, e: EngineEvent | 'reset'): Desks {
  if (e === 'reset') return emptyDesks();
  if (e.type !== 'agent-start' && e.type !== 'agent-end' && e.type !== 'held') return desks;
  const d = { ...desks[e.agent] };
  if (e.type === 'held') d.held = 'Out of quota'; // the engine only holds a side when it hits its cap
  else {
    const job = `${e.id} ${e.kind}`;
    d.on = d.on.filter((j) => j !== job);
    if (e.type === 'agent-start') d.on = [...d.on, job];
    else if (e.outcome === 'cap') d.held = 'Out of quota';
    else d.finished++;
  }
  d.mood = moodOf(d);
  return { ...desks, [e.agent]: d };
}
