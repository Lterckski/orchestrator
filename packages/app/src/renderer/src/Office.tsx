import { useState, type ReactNode } from 'react';
import type { Owner, Plan } from '@orchestrator/engine';
import type { Usage } from '../../preload/index';
import type { Desk, Desks, Live, Mood } from './desks';
import { nameOf, teamOf } from './agents';
import { sayJob } from './jobs';
import type { Tab } from './ReviewScreen';
import { useElapsed } from './Working';

const SAY: Record<Mood, string> = {
  idle: 'Waiting for a job',
  working: 'Working',
  reviewing: 'Reviewing the other side',
  fixing: 'Fixing review points',
  held: 'On hold',
  done: 'Done for now',
};

/** One pixel workstation. All motion is CSS on transform/opacity, keyed off data-mood. */
function Station({ owner, desk, alone, titles, children }: { owner: Owner; desk: Desk; alone: boolean; titles: string[]; children?: ReactNode }) {
  return (
    <figure className={`station ${owner}`} data-testid={`desk-${owner}`} data-mood={desk.mood}>
      <svg viewBox="0 0 48 32" shapeRendering="crispEdges" aria-hidden>
        <defs>
          <clipPath id={`screen-${owner}`}>
            <rect x="28" y="7" width="11" height="8" />
          </clipPath>
        </defs>
        {/* floor shadow and chair */}
        <rect x="6" y="29" width="36" height="1" className="px-shadow" />
        <rect x="9" y="17" width="2" height="10" className="px-chair" />
        <rect x="9" y="25" width="8" height="2" className="px-chair" />
        {/* the agent */}
        <g className="agent">
          <rect x="12" y="9" width="5" height="5" className="px-skin" />
          <rect x="16" y="11" width="1" height="1" className="px-eye" />
          <rect x="11" y="14" width="7" height="8" className="px-body" />
          <rect x="12" y="22" width="5" height="5" className="px-legs" />
          <g className="hands">
            <rect x="18" y="17" width="5" height="2" className="px-body" />
          </g>
        </g>
        {/* desk */}
        <rect x="20" y="19" width="24" height="2" className="px-desk" />
        <rect x="22" y="21" width="2" height="8" className="px-desk-leg" />
        <rect x="40" y="21" width="2" height="8" className="px-desk-leg" />
        <rect x="22" y="18" width="9" height="1" className="px-keys" />
        {/* monitor */}
        <rect x="32" y="16" width="2" height="3" className="px-stand" />
        <rect x="27" y="6" width="13" height="10" className="px-bezel" />
        <g className="screen">
          <rect x="28" y="7" width="11" height="8" className="px-screen" />
          <g clipPath={`url(#screen-${owner})`}>
          <g className="code">
            <rect x="29" y="8" width="6" height="1" />
            <rect x="29" y="10" width="8" height="1" />
            <rect x="30" y="12" width="5" height="1" />
            <rect x="29" y="14" width="7" height="1" />
            <rect x="29" y="16" width="4" height="1" />
            <rect x="30" y="18" width="7" height="1" />
            <rect x="29" y="20" width="6" height="1" />
            <rect x="29" y="22" width="8" height="1" />
          </g>
          </g>
          <g className="lens">
            <rect x="29" y="9" width="3" height="3" className="px-lens" />
            <rect x="32" y="12" width="1" height="1" className="px-lens" />
          </g>
          <g className="tick">
            <rect x="30" y="11" width="2" height="1" />
            <rect x="31" y="12" width="2" height="1" />
            <rect x="33" y="10" width="2" height="1" />
            <rect x="34" y="9" width="2" height="1" />
          </g>
        </g>
        {/* held: a coffee mug and a zZ */}
        <g className="mug">
          <rect x="41" y="16" width="2" height="3" className="px-mug" />
        </g>
        <g className="zz">
          <rect x="18" y="3" width="4" height="1" />
          <rect x="20" y="4" width="1" height="1" />
          <rect x="19" y="5" width="1" height="1" />
          <rect x="18" y="6" width="4" height="1" />
        </g>
      </svg>
      <figcaption>
        <span className="who">
          <i className={`dot ${owner}`} aria-hidden /> {nameOf(owner)}
        </span>
        <span className="mood" data-testid={`mood-${owner}`}>
          {desk.held && desk.mood === 'held' ? `${SAY.held}: ${desk.held}` : alone && desk.mood === 'reviewing' ? 'Reviewing its work' : SAY[desk.mood]}
        </span>
        <span className="faint jobs">{titles.length ? titles.join(' · ') : `${desk.did.length} finished`}</span>
        {children}
      </figcaption>
    </figure>
  );
}

const STEP = { done: 'Done', now: 'In progress', next: 'Not started' };

/** One running job under its agent's card: the steps it set itself, then what it is doing and for how long. */
export function LiveJob({ title, live }: { title: string | null; live: Live }) {
  const { time } = useElapsed(live.since);
  const current = live.steps.findIndex((s) => !s.done);
  return (
    <section className="live-job" aria-label={title ?? 'Now'}>
      {title && <h3>{title}</h3>}
      {live.steps.length > 0 && (
        <ol>
          {live.steps.map((s, i) => {
            const state = s.done ? 'done' : i === current ? 'now' : 'next';
            return (
              <li key={i} className={state}>
                <svg viewBox="0 0 16 16" role="img" aria-label={STEP[state]}>
                  {state === 'done' ? <path d="M3.5 8.5l3 3 6-7" /> : <circle cx="8" cy="8" r="6" />}
                </svg>
                {s.text}
              </li>
            );
          })}
        </ol>
      )}
      <p className="live-now">
        <span className="pixels" aria-hidden>
          <i />
          <i />
          <i />
          <i />
        </span>
        <span className="live-action">{live.action}</span> <span className="secs">{time}</span>
      </p>
    </section>
  );
}

type OfficeProps = { desks: Desks; plan: Plan; usage: Usage | null; onLook: (id: string, tab?: Tab) => void };

/** An agent's card with its running jobs below it, or the jobs it finished once it has nothing to do. */
function Seat({ owner, desks, plan, usage, onLook }: OfficeProps & { owner: Owner }) {
  const [open, setOpen] = useState(false);
  const desk = desks[owner];
  const free = !desk.on.length && desk.did.length > 0;
  const titleOf = (job: string) => {
    const [id, kind] = job.split(' ');
    const title = plan.subtasks.find((s) => s.id === id)?.title ?? id;
    return kind === 'review' ? `Review: ${title}` : kind === 'fix' ? `Fix: ${title}` : title;
  };
  return (
    <div className={`seat ${owner}`}>
      <Station owner={owner} desk={desk} alone={!!plan.only} titles={desk.on.map(titleOf)}>
        {free && (
          <button className="small view-work" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? 'Hide its work' : 'View its work'}
          </button>
        )}
      </Station>
      <div className="seat-jobs" data-testid={`live-${owner}`}>
        {desk.on.map((job) => (
          <LiveJob key={job} title={titleOf(job)} live={desk.live[job]} />
        ))}
        {free && open && (
          <ul className="did" data-testid={`did-${owner}`} aria-label={`What ${nameOf(owner)} finished`}>
            {desk.did.map((job) => {
              const [id, kind] = job.split(' ');
              const s = plan.subtasks.find((x) => x.id === id);
              if (!s) return null;
              const say = sayJob(s, plan, desks, usage);
              return (
                <li key={job} className="live-job">
                  <div className="grow">
                    <h3>{titleOf(job)}</h3>
                    <p className={say.tone}>
                      {say.icon} {say.text}
                    </p>
                  </div>
                  <button className="small" onClick={() => onLook(id, kind === 'review' ? 'review' : 'changes')}>
                    {kind === 'review' ? 'Read review' : 'View changes'}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

/** Live view of the agents at their desks: both, or the one the plan uses. */
export function Office(props: OfficeProps) {
  const { plan } = props;
  return (
    <div className={`office${plan.only ? ' one' : ''}`} aria-label="Office view">
      {teamOf(plan.only).map(({ id }) => (
        <Seat key={id} owner={id} {...props} />
      ))}
    </div>
  );
}
