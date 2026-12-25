import type { Owner, Plan } from '@orchestrator/engine';
import type { Desk, Desks, Live, Mood } from './desks';
import { nameOf, teamOf } from './agents';
import { Scene } from './Scene';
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
function Station({ owner, desk, alone, titles }: { owner: Owner; desk: Desk; alone: boolean; titles: string[] }) {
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
        <span className="faint jobs">{titles.length ? titles.join(' · ') : `${desk.finished} finished`}</span>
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

/** An agent's card with its running jobs below it. */
function Seat({ owner, desk, plan }: { owner: Owner; desk: Desk; plan: Plan }) {
  const titleOf = (job: string) => {
    const [id, kind] = job.split(' ');
    const title = plan.subtasks.find((s) => s.id === id)?.title ?? id;
    return kind === 'review' ? `Review: ${title}` : kind === 'fix' ? `Fix: ${title}` : title;
  };
  return (
    <div className={`seat ${owner}`}>
      <Station owner={owner} desk={desk} alone={!!plan.only} titles={desk.on.map(titleOf)} />
      <div className="seat-jobs" data-testid={`live-${owner}`}>
        {desk.on.map((job) => (
          <LiveJob key={job} title={titleOf(job)} live={desk.live[job]} />
        ))}
      </div>
    </div>
  );
}

/** Live view of the agents at their desks: both, or the one the plan uses. */
export function Office({ desks, plan }: { desks: Desks; plan: Plan }) {
  return (
    <div className={`office${plan.only ? ' one' : ''}`} aria-label="Office view">
      {teamOf(plan.only).map(({ id }) => (
        <Seat key={id} owner={id} desk={desks[id]} plan={plan} />
      ))}
    </div>
  );
}
