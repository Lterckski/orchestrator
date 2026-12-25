import type { Owner, QuotaBucket } from '@orchestrator/engine';
import type { Usage } from '../../preload/index';

/** The agents Cadre can start, in the order they are shown. Columns, meters, desks and settings all come from this list. */
export const AGENTS: { id: Owner; name: string }[] = [
  { id: 'claude', name: 'Claude' },
  { id: 'agy', name: 'Antigravity' },
];
export const nameOf = (id: Owner) => AGENTS.find((a) => a.id === id)!.name;
export const otherOf = (id: Owner): Owner => (id === 'claude' ? 'agy' : 'claude');
/** The agents a plan uses. */
export const teamOf = (only?: Owner | null) => AGENTS.filter((a) => !only || a.id === only);

export const bucketsOf = (usage: Usage | null, id: Owner): QuotaBucket[] => (id === 'agy' ? usage?.agy : usage?.claudeQuota) ?? [];

export function clock(iso: string): string {
  const d = new Date(iso);
  const soon = d.getTime() - Date.now() < 20 * 3600_000;
  return d.toLocaleString([], soon ? { hour: 'numeric', minute: '2-digit' } : { weekday: 'short', hour: 'numeric', minute: '2-digit' });
}

/** How much of a window is used, as a whole percent. */
export const usedPct = (b: QuotaBucket) => Math.round((1 - b.left) * 100);

const isOut = (b: QuotaBucket) => b.left < 0.005;

/** When an agent that has run out can work again ("4:10 PM"), if its meter says so. */
export function backAt(usage: Usage | null, id: Owner): string | null {
  const ends = bucketsOf(usage, id)
    .filter((b) => isOut(b) && b.resetsAt && Date.parse(b.resetsAt) > Date.now())
    .map((b) => b.resetsAt!)
    .sort();
  return ends.length ? clock(ends.at(-1)!) : null;
}

/** The window with the least left: that's the one that stops an agent first. */
export const tightest = (usage: Usage | null, id: Owner): QuotaBucket | undefined => [...bucketsOf(usage, id)].sort((a, b) => a.left - b.left)[0];
