import type { ReactNode } from 'react';
import type { Owner, Plan, Subtask } from '@orchestrator/engine';
import { teamOf } from './agents';

/** One stage of the plan: a numbered stop on the line that runs down the screen, with its jobs beside it. */
export function Wave({ n, state, note, action, children }: { n: number; state: 'next' | 'later' | 'done'; note: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className={`wave ${state}`} aria-label={`Wave ${n}`}>
      <span className="stop num" aria-hidden>
        {state === 'done' ? '✓' : n}
      </span>
      <div className="wave-body">
        <div className="wave-head">
          <h3>Wave {n}</h3>
          <span className="faint">{note}</span>
          {action}
        </div>
        {children}
      </div>
    </section>
  );
}

/** One wave of jobs with a column for each agent of the plan. */
export function Columns({ plan, jobs, onDrop, children }: { plan: Plan; jobs: Subtask[]; onDrop?: (id: string, owner: Owner) => void; children: (s: Subtask) => ReactNode }) {
  const team = teamOf(plan.only);
  return (
    <div className="cols" style={{ '--n': team.length } as React.CSSProperties}>
      {team.map(({ id, name }) => (
        <div
          key={id}
          className="col"
          role="group"
          aria-label={name}
          data-testid={`lane-${id}`}
          onDragOver={onDrop && ((e) => (e.preventDefault(), e.currentTarget.classList.add('drop')))}
          onDragLeave={onDrop && ((e) => !e.currentTarget.contains(e.relatedTarget as Node) && e.currentTarget.classList.remove('drop'))}
          onDrop={
            onDrop &&
            ((e) => {
              e.preventDefault();
              e.currentTarget.classList.remove('drop');
              const job = e.dataTransfer.getData('text/x-job');
              if (job && plan.subtasks.find((s) => s.id === job)?.owner !== id) onDrop(job, id);
            })
          }
        >
          <p className="col-head">
            <i className={`dot ${id}`} aria-hidden /> {name}
          </p>
          {jobs.some((s) => s.owner === id) ? jobs.filter((s) => s.owner === id).map(children) : <p className="no-job">No job in this wave</p>}
        </div>
      ))}
    </div>
  );
}
