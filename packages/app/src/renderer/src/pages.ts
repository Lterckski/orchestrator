import type { ChatTurn, EngineEvent, Owner, Plan } from '@orchestrator/engine';
import type { Gate, OpenedRun, RepoInfo } from '../../preload/index';
import { deskReducer, emptyDesks, type Desks } from './desks';

/** What is in the start screen: a goal that isn't a run yet. */
export interface Draft {
  goal: string;
  repo: RepoInfo | null;
  isTask: boolean;
  chat: ChatTurn[];
  error: string;
}
export const emptyDraft: Draft = { goal: '', repo: null, isTask: false, chat: [], error: '' };

export type View = 'plan' | 'run' | 'review' | 'done';

/** One goal from planning to merge. It keeps going while another page is on screen. */
export interface Page {
  key: string;
  /** Null until there is a folder to plan in. */
  repo: string | null;
  /** A goal without a project whose plan isn't approved: `repo` is Cadre's own draft, not a folder to show. */
  unsaved?: boolean;
  base: string;
  isTask: boolean;
  goal: string;
  stage: 'planning' | 'plan' | 'running' | 'finished';
  view: View;
  planner: Owner;
  plan: Plan | null;
  desks: Desks;
  gate: Gate | null;
  notes: string[];
  /** When planning or the current run started. */
  since: number;
  stopping: boolean;
  error: string;
  /** Planning ended without a plan while the user was elsewhere: what to put back in the start screen. */
  draft?: Draft;
}

const viewOf = (plan: Plan): View => (plan.subtasks.every((s) => s.status === 'planned') ? 'plan' : plan.subtasks.every((s) => s.status === 'merged') ? 'done' : 'review');

export const newPage = (p: Pick<Page, 'key' | 'repo' | 'base' | 'unsaved' | 'isTask' | 'goal' | 'planner'>): Page => ({
  ...p,
  stage: 'planning',
  view: 'plan',
  plan: null,
  desks: emptyDesks(),
  gate: null,
  notes: [],
  since: Date.now(),
  stopping: false,
  error: '',
});

/** A run opened from the sidebar, at the stage it is in. */
export function pageFrom(r: OpenedRun, isTask: boolean): Page {
  const view = r.live ? 'run' : viewOf(r.plan);
  return {
    ...newPage({ key: r.key, repo: r.repo, base: r.plan.base, isTask, goal: r.plan.goal, planner: r.plan.only ?? 'claude' }),
    unsaved: r.unsaved,
    plan: r.plan,
    gate: r.gate,
    view,
    stage: r.live ? 'running' : view === 'plan' ? 'plan' : 'finished',
  };
}

export type Pages = Record<string, Page>;
export type PagesAction =
  | { type: 'put'; page: Page }
  | { type: 'set'; key: string; to: Partial<Page> }
  | { type: 'drop'; key: string }
  | { type: 'start'; key: string }
  | { type: 'end'; key: string; plan?: Plan; error?: string }
  | { type: 'event'; key: string; event: EngineEvent };

export function pagesReducer(pages: Pages, a: PagesAction): Pages {
  if (a.type === 'put') return { ...pages, [a.page.key]: a.page };
  const p = pages[a.key];
  if (!p) return pages;
  const to = (next: Partial<Page>): Pages => ({ ...pages, [a.key]: { ...p, ...next } });
  switch (a.type) {
    case 'drop': {
      const { [a.key]: _gone, ...rest } = pages;
      return rest;
    }
    case 'set':
      return to(a.to);
    case 'start':
      return to({ stage: 'running', stopping: false, error: '', notes: [], gate: null, since: Date.now(), desks: emptyDesks() });
    case 'end': {
      const plan = a.plan ?? p.plan;
      const fresh = plan ? viewOf(plan) === 'plan' : true;
      // Someone reading the review stays where they are; someone watching the run is taken to its result.
      return to({ plan, error: a.error ?? '', gate: null, stopping: false, stage: fresh ? 'plan' : 'finished', view: fresh ? 'plan' : p.view === 'run' ? 'review' : p.view });
    }
    case 'event':
      return to({ desks: deskReducer(p.desks, a.event), ...(a.event.type === 'message' && { notes: [...p.notes, a.event.text] }) });
  }
}
