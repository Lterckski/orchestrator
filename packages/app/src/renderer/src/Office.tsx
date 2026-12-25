import { useState, type ReactNode } from 'react';
import type { Owner, Plan } from '@orchestrator/engine';
import type { Usage } from '../../preload/index';
import type { Desk, Desks, Live, Mood } from './desks';
import { nameOf, teamOf } from './agents';
import type { Tab } from './ReviewScreen';
import { Scene } from './Scene';
import { sayJob } from './jobs';
import { useElapsed } from './Working';

const SAY: Record<Mood, string> = {
  idle: 'Waiting for a job',
  working: 'Working',
  reviewing: 'Reviewing the other side',
  fixing: 'Fixing review points',
  held: 'On hold',
  done: 'Done for now',
};

/** One agent's card: its pixel desk, and what it is doing. */
function Station({ owner, desk, alone, titles, children }: { owner: Owner; desk: Desk; alone: boolean; titles: string[]; children?: ReactNode }) {
  return (
    <figure className={`station ${owner}`} data-testid={`desk-${owner}`} data-mood={desk.mood}>
      <Scene owner={owner} mood={desk.mood} />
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
