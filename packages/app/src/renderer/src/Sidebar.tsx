import { useEffect, useState, type ReactElement } from 'react';
import type { GoalNote, SidebarData } from '../../preload/index';

const SHOWN = 5;
const nameOf = (path: string) => path.split('/').pop() || path;

type Props = {
  /** The open project or task folder, if any. */
  current: string | null;
  /** Changes whenever the lists may have changed (a project opened, a goal planned). */
  refresh: number;
  /** False while planning or running, so the user can't switch away mid-job. */
  free: boolean;
  onNew: () => void;
  /** With a goal, reopens its run, or fills the goal in if that run was not saved. */
  onOpen: (path: string, isTask: boolean, goal?: GoalNote) => void;
};

/** Left rail: New, search, projects (pinned first) and tasks, each with the goals planned there. */
export function Sidebar({ current, refresh, free, onNew, onOpen }: Props) {
  const api = window.orchestrator;
  const [data, setData] = useState<SidebarData>({ projects: [], tasks: [] });
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [all, setAll] = useState<Record<string, boolean>>({});

  const load = () => api.listSidebar().then(setData);
  useEffect(() => {
    load();
  }, [api, refresh]);

  const q = query.trim().toLowerCase();
  const hit = (s: string) => s.toLowerCase().includes(q);
  const pin = async (path: string, pinned: boolean) => {
    await api.pinProject(path, pinned);
    load();
  };

  const group = (path: string, goals: GoalNote[], isTask: boolean, pinned?: boolean) => {
    const label = isTask ? goals[goals.length - 1]?.goal || nameOf(path) : nameOf(path);
    const shownGoals = q ? goals.filter((g) => hit(g.goal)) : goals;
    if (q && !hit(label) && shownGoals.length === 0) return null;
    const expanded = q ? shownGoals.length > 0 : (open[path] ?? true);
    const list = isTask && goals.length < 2 ? [] : all[path] ? shownGoals : shownGoals.slice(0, SHOWN);
    return (
      <li key={path} className={path === current ? 'here' : ''}>
        <div className="side-row">
          <button
            className="side-item"
            title={path}
            disabled={!free}
            onClick={() => {
              setOpen((o) => ({ ...o, [path]: true }));
              onOpen(path, isTask, isTask ? goals[0] : undefined);
            }}
          >
            <span className="side-name">{label}</span>
          </button>
          {!isTask && (
            <>
              {goals.length > 0 && !q && (
                <button
                  className="side-icon"
                  aria-label={`${expanded ? 'Hide' : 'Show'} goals in ${label}`}
                  aria-expanded={expanded}
                  onClick={() => setOpen((o) => ({ ...o, [path]: !expanded }))}
                >
                  <span className={`chev${expanded ? ' down' : ''}`} aria-hidden>
                    ›
                  </span>
                </button>
              )}
              <button
                className={`side-icon pin${pinned ? ' on' : ''}`}
                aria-label={`${pinned ? 'Unpin' : 'Pin'} ${label}`}
                aria-pressed={pinned}
                onClick={() => pin(path, !pinned)}
              >
                <PinIcon />
              </button>
            </>
          )}
        </div>
        {expanded && list.length > 0 && (
          <ul className="side-goals">
            {list.map((g) => (
              <li key={g.at + g.goal}>
                <button
                  className="side-goal"
                  disabled={!free}
                  title={`${g.goal}\n${new Date(g.at).toLocaleString()}`}
                  onClick={() => onOpen(path, isTask, g)}
                >
                  {g.goal}
                </button>
              </li>
            ))}
            {!q && shownGoals.length > SHOWN && (
              <li>
                <button className="side-goal more" onClick={() => setAll((a) => ({ ...a, [path]: !a[path] }))}>
                  {all[path] ? 'Show fewer' : `View all ${shownGoals.length}`}
                </button>
              </li>
            )}
          </ul>
        )}
      </li>
    );
  };

  const pinned = data.projects.filter((p) => p.pinned);
  const rest = data.projects.filter((p) => !p.pinned);
  const sections: [string, ReactElement[]][] = [
    ['Pinned', pinned.map((p) => group(p.path, p.goals, false, true)).filter(Boolean) as ReactElement[]],
    ['Projects', rest.map((p) => group(p.path, p.goals, false, false)).filter(Boolean) as ReactElement[]],
    ['Tasks', data.tasks.map((t) => group(t.path, t.goals, true)).filter(Boolean) as ReactElement[]],
  ];

  return (
    <nav className="sidebar" aria-label="Projects and past goals">
      <button className="side-new" onClick={onNew} disabled={!free}>
        <span aria-hidden>+</span> New
      </button>
      <input
        className="side-search"
        type="search"
        placeholder="Search"
        aria-label="Search projects and goals"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="side-scroll">
        {sections.map(([title, items]) =>
          items.length ? (
            <section key={title}>
              <h3>{title}</h3>
              <ul>{items}</ul>
            </section>
          ) : null,
        )}
        {sections.every(([, items]) => items.length === 0) && <p className="faint side-empty">{q ? 'Nothing matches.' : 'Projects you open show up here.'}</p>}
      </div>
    </nav>
  );
}

function PinIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden>
      <path d="M10 1.5 14.5 6l-2 .6-2.6 2.6-.4 3.3-1.5 1.5-2.3-2.3L2 15.4.6 14l3.7-3.7L2 8l1.5-1.5 3.3-.4L9.4 3.5z" fill="currentColor" />
    </svg>
  );
}
