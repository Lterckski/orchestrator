import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import type { SideGoal, SidebarData } from '../../preload/index';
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
  onOpenPage: (key: string) => void;
  onOpenRun: (path: string, isTask: boolean, goal: SideGoal) => void;
  onOpenProject: (path: string, isTask: boolean) => void;
  onHide: () => void;
  children?: ReactNode;
};

/** Left rail: every run by project, each with its status, and the usage meters below. */
export function Sidebar({ current, planning, currentKey, refresh, onNew, onOpenPage, onOpenRun, onOpenProject, onHide, children }: Props) {
  const api = window.orchestrator;
  const [data, setData] = useState<SidebarData | null>(null);
  const [query, setQuery] = useState('');
  const [closed, setClosed] = useState<Record<string, boolean>>({});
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

  const project = (path: string, goals: SideGoal[], pinned: boolean) => {
    const label = folderName(path);
    const found = q && !hit(label) ? goals.filter((g) => hit(g.goal)) : goals;
    if (q && !hit(label) && !found.length) return null;
    const open = !!q || !closed[path];
    return (
      <section key={path} className="side-group">
        <div className="side-head">
          <button className={`side-project${path === current.path ? ' on' : ''}`} title={`New goal in ${path}`} onClick={() => onOpenProject(path, false)}>
            {label}
          </button>
          {goals.length > 0 && !q && (
            <button className="side-icon" aria-label={`${open ? 'Hide' : 'Show'} goals in ${label}`} aria-expanded={open} onClick={() => setClosed((c) => ({ ...c, [path]: open }))}>
              <span className={`chev${open ? ' down' : ''}`} aria-hidden>
                ›
              </span>
            </button>
          )}
          <button
            className={`side-icon${pinned ? ' on' : ''}`}
            aria-label={`${pinned ? 'Unpin' : 'Pin'} ${label}`}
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
          <>
            {(q || all[path] ? found : found.slice(0, SHOWN)).map((g) => row(path, false, g))}
            {!q && found.length > SHOWN && (
              <button className="side-more" onClick={() => setAll((a) => ({ ...a, [path]: !a[path] }))}>
                {all[path] ? 'Show fewer' : `View all ${found.length}`}
              </button>
            )}
          </>
        )}
      </section>
    );
  };

  const projects = (data?.projects ?? []).map((p) => project(p.path, p.goals, p.pinned)).filter(Boolean) as ReactElement[];
  const tasks = (data?.tasks ?? []).flatMap((t) => t.goals.filter((g) => !q || hit(g.goal)).map((g) => row(t.path, true, g)));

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
        {planning.map((p) => (
          <button key={p.key} className={`side-run${p.key === currentKey ? ' on' : ''}`} title={p.goal} onClick={() => onOpenPage(p.key)}>
            <span className="icon run" aria-hidden>
              {p.draft ? '◆' : '●'}
            </span>
            <span className="side-name">{p.goal}</span>
            <span className={`note ${p.draft ? 'warn' : 'run'}`}>{p.draft ? 'Your turn' : 'Planning'}</span>
          </button>
        ))}
        {projects}
        {tasks.length > 0 && (
          <section className="side-group">
            <h3>Tasks</h3>
            {tasks}
          </section>
        )}
        {data && !projects.length && !tasks.length && !planning.length && <p className="faint side-empty">{q ? 'Nothing matches.' : 'Your goals show up here.'}</p>}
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

function PinIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden>
      <path d="M10 1.5 14.5 6l-2 .6-2.6 2.6-.4 3.3-1.5 1.5-2.3-2.3L2 15.4.6 14l3.7-3.7L2 8l1.5-1.5 3.3-.4L9.4 3.5z" fill="currentColor" />
    </svg>
  );
}
