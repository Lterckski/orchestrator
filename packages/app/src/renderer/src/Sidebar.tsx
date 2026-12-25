import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import type { SideGoal, SidebarData } from '../../preload/index';
import { FolderIcon } from './Home';
import { Mark } from './Mark';
import type { Page } from './pages';

const SHOWN = 5;
const folderName = (path: string) => path.split('/').pop() || path;
const day = (iso: string) => {
  const d = new Date(iso);
  return d.toDateString() === new Date().toDateString() ? 'Today' : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
};

type Status = NonNullable<SideGoal['status']>;
/** Each status has its own shape, so it reads without colour. Words only where something is going on or waits for you. */
const STATUS: Record<Status, { icon: string; word: string; tone: string }> = {
  plan: { icon: '○', word: 'Plan', tone: 'run' },
  running: { icon: '●', word: 'Running', tone: 'run' },
  asking: { icon: '●', word: 'Your turn', tone: 'warn' },
  ready: { icon: '◆', word: 'Review', tone: 'pass' },
  hold: { icon: '‖', word: 'On hold', tone: 'warn' },
  merged: { icon: '✓', word: '', tone: 'wait' },
};

type Props = {
  /** The run on screen, or the folder of the start screen. */
  current: { run?: string; path?: string };
  /** Goals that are being planned right now, or came back without a plan. */
  planning: Page[];
  currentKey: string | null;
  /** Changes whenever the lists may have changed (a goal planned, a run moved on). */
  refresh: number;
  onNew: () => void;
  /** Start a goal without a project. */
  onNewChat: () => void;
  onAddProject: () => void;
  onOpenPage: (key: string) => void;
  onOpenRun: (path: string, isTask: boolean, goal: SideGoal) => void;
  /** Start a goal in this project. */
  onOpenProject: (path: string) => void;
  onHide: () => void;
  children?: ReactNode;
};

const loadClosed = (): Record<string, boolean> => {
  try {
    return JSON.parse(localStorage.getItem('closed projects') ?? '{}');
  } catch {
    return {};
  }
};

/** Left rail: projects with their goals, chats (goals without a project), and the usage meters below. */
export function Sidebar({ current, planning, currentKey, refresh, onNew, onNewChat, onAddProject, onOpenPage, onOpenRun, onOpenProject, onHide, children }: Props) {
  const api = window.orchestrator;
  const [data, setData] = useState<SidebarData | null>(null);
  const [query, setQuery] = useState('');
  const [closed, setClosedState] = useState(loadClosed);
  const setClosed = (c: Record<string, boolean>) => (setClosedState(c), localStorage.setItem('closed projects', JSON.stringify(c)));
  const [all, setAll] = useState<Record<string, boolean>>({});

  const load = () => api.listSidebar().then(setData);
  useEffect(() => {
    load();
  }, [api, refresh]);

  const q = query.trim().toLowerCase();
  const hit = (s: string) => s.toLowerCase().includes(q);

  const row = (path: string, isTask: boolean, g: SideGoal) => {
    const s = g.status && STATUS[g.status];
    return (
      <button
        key={g.at + g.goal}
        className={`side-run${g.run && g.run === current.run ? ' on' : ''}`}
        title={`${g.goal}\n${new Date(g.at).toLocaleString()}`}
        data-status={g.status}
        onClick={() => onOpenRun(path, isTask, g)}
      >
        <span className={`icon ${s?.tone ?? 'wait'}`} aria-hidden>
          {s?.icon ?? '·'}
        </span>
        <span className="side-name">{g.goal}</span>
        <span className={`note ${s?.word ? s.tone : 'wait'}`}>{s?.word || day(g.at)}</span>
      </button>
    );
  };

  const planRow = (p: Page) => (
    <button key={p.key} className={`side-run${p.key === currentKey ? ' on' : ''}`} title={p.goal} onClick={() => onOpenPage(p.key)}>
      <span className="icon run" aria-hidden>
        {p.draft ? '◆' : '●'}
      </span>
      <span className="side-name">{p.goal}</span>
      <span className={`note ${p.draft ? 'warn' : 'run'}`}>{p.draft ? 'Your turn' : 'Planning'}</span>
    </button>
  );

  /** What a folded project still has to say: something waits for you, or something is going on. */
  const news = (goals: SideGoal[], plans: Page[]) => {
    if (goals.some((g) => g.status === 'asking') || plans.some((p) => p.draft)) return { word: 'Your turn', tone: 'warn' };
    if (goals.some((g) => g.status === 'running')) return { word: 'Running', tone: 'run' };
    if (plans.length) return { word: 'Planning', tone: 'run' };
  };

  const project = (path: string, goals: SideGoal[], pinned: boolean) => {
    const label = folderName(path);
    const plans = planning.filter((p) => !p.isTask && p.repo === path && (!q || hit(label) || hit(p.goal)));
    const found = q && !hit(label) ? goals.filter((g) => hit(g.goal)) : goals;
    if (q && !hit(label) && !found.length && !plans.length) return null;
    const open = !!q || !closed[path];
    const note = open ? undefined : news(goals, plans);
    return (
      <section key={path} className="side-group">
        <div className="side-head">
          <button className={`side-project${path === current.path ? ' on' : ''}`} title={path} aria-label={label} aria-expanded={open} disabled={!!q} onClick={() => setClosed({ ...closed, [path]: open })}>
            <FolderIcon />
            <span className="side-label">{label}</span>
            <span className={`chev${open ? ' down' : ''}`} aria-hidden>
              ›
            </span>
            {note && <span className={`note ${note.tone}`}>{note.word}</span>}
          </button>
          <button className="side-icon" aria-label={`Start a goal in ${label}`} title={`Start a goal in ${label}`} onClick={() => onOpenProject(path)}>
            <PlusIcon />
          </button>
          <button
            className={`side-icon${pinned ? ' on' : ''}`}
            aria-label={`${pinned ? 'Unpin' : 'Pin'} ${label}`}
            title={pinned ? 'Unpin' : 'Pin to the top'}
            aria-pressed={pinned}
            onClick={async () => {
              await api.pinProject(path, !pinned);
              load();
            }}
          >
            <PinIcon />
          </button>
        </div>
        {open && (
          <div className="side-goals">
            {plans.map(planRow)}
            {(q || all[path] ? found : found.slice(0, SHOWN)).map((g) => row(path, false, g))}
            {!goals.length && !plans.length && <p className="faint side-empty">No goals yet</p>}
            {!q && found.length > SHOWN && (
              <button className="side-more" onClick={() => setAll((a) => ({ ...a, [path]: !a[path] }))}>
                {all[path] ? 'Show fewer' : `View all ${found.length}`}
              </button>
            )}
          </div>
        )}
      </section>
    );
  };

  const projects = (data?.projects ?? []).map((p) => project(p.path, p.goals, p.pinned)).filter(Boolean) as ReactElement[];
  const chats = [
    ...planning.filter((p) => p.isTask && (!q || hit(p.goal))).map(planRow),
    ...(data?.tasks ?? []).flatMap((t) => t.goals.filter((g) => !q || hit(g.goal)).map((g) => row(t.path, true, g))),
  ];

  /** Projects or Chats. While searching, a part without matches is left out. */
  const part = (name: string, add: string, onAdd: () => void, rows: ReactElement[], empty: string) =>
    (rows.length > 0 || !q) && (
      <section className="side-part" aria-label={name}>
        <div className="side-head">
          <h3>{name}</h3>
          <button className="side-icon on" aria-label={add} title={add} onClick={onAdd}>
            <PlusIcon />
          </button>
        </div>
        {rows.length ? rows : data && <p className="faint side-empty">{empty}</p>}
      </section>
    );

  return (
    <nav className="sidebar" aria-label="Runs">
      <div className="side-top">
        <Mark size={22} />
        <span className="name">Cadre</span>
        <button className="quiet small" onClick={onHide} aria-label="Hide the sidebar" title="Hide the sidebar (⌘\)">
          <SideIcon />
        </button>
      </div>
      <button className="side-run new" onClick={onNew}>
        <span className="icon" aria-hidden>
          +
        </span>
        <span className="side-name">New goal</span>
        <span className="note wait" aria-hidden>
          ⌘N
        </span>
      </button>
      <input className="side-search" type="search" placeholder="Search" aria-label="Search projects and goals" value={query} onChange={(e) => setQuery(e.target.value)} />
      <div className="side-scroll">
        {part('Projects', 'Add a project', onAddProject, projects, 'Add a folder to keep its goals together.')}
        {part('Chats', 'New chat', onNewChat, chats, 'Goals without a project show up here.')}
        {q && !projects.length && !chats.length && <p className="faint side-empty">Nothing matches.</p>}
      </div>
      {children}
    </nav>
  );
}

export function SideIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <rect x="1.5" y="2.5" width="13" height="11" rx="2.5" />
      <path d="M6 2.5v11" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden>
      <path d="M6 1.5v9M1.5 6h9" />
    </svg>
  );
}

function PinIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden>
      <path d="M10 1.5 14.5 6l-2 .6-2.6 2.6-.4 3.3-1.5 1.5-2.3-2.3L2 15.4.6 14l3.7-3.7L2 8l1.5-1.5 3.3-.4L9.4 3.5z" fill="currentColor" />
    </svg>
  );
}
