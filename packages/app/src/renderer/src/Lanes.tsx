import type { Plan, Owner, Subtask } from '@orchestrator/engine';

const LANES: { owner: Owner; label: string }[] = [
  { owner: 'claude', label: 'Claude Code' },
  { owner: 'agy', label: 'Antigravity' },
];

const STATUS: Record<Subtask['status'], string> = {
  planned: 'Waiting',
  working: 'Working',
  reviewed: 'Reviewed',
  held: 'On hold',
  failed: 'Failed',
  merged: 'Merged',
};

/** The two lanes side by side. A review is shown in the other side's colour: work crosses over. */
export function Lanes({ plan, activity, live = true }: { plan: Plan; activity: Record<string, string>; live?: boolean }) {
  const titleOf = (id: string) => plan.subtasks.find((s) => s.id === id)?.title ?? id;
  return (
    <div className="lanes">
      {LANES.map(({ owner, label }) => {
        const jobs = plan.subtasks.filter((s) => s.owner === owner);
        return (
          <section key={owner} className={`lane ${owner}`} aria-label={label} data-testid={`lane-${owner}`}>
            <h3>
              <i className={`dot ${owner}`} /> {label} <span className="count">{jobs.length}</span>
            </h3>
            {jobs.length === 0 && <p className="faint empty">Nothing for this side.</p>}
            {jobs.map((s, i) => {
              const reviewer = s.note?.match(/^(claude|agy) review: (PASS|CHANGES)/);
              return (
                <article key={s.id} className={`job ${s.status}`} data-testid={`job-${s.id}`} style={{ '--i': i } as React.CSSProperties}>
                  <div className="job-top">
                    <p className="title">{s.title}</p>
                    {live && s.status !== 'planned' && <span className={`status ${s.status}`}>{STATUS[s.status]}</span>}
                  </div>
                  {s.dependsOn.length > 0 && <p className="meta">Starts after {s.dependsOn.map(titleOf).join(' and ')}</p>}
                  {activity[s.id] && s.status === 'working' && <p className="activity">{activity[s.id]}</p>}
                  {reviewer && (
                    <p className={`verdict ${reviewer[1]} ${reviewer[2]}`}>
                      <i className={`dot ${reviewer[1]}`} /> {reviewer[1] === 'claude' ? 'Claude' : 'agy'} review: {reviewer[2]}
                    </p>
                  )}
                  {(s.status === 'failed' || s.status === 'held') && s.note && <p className="meta problem">{s.note}</p>}
                  <details className="more">
                    <summary>Details</summary>
                    <p className="meta">
                      Files: <code>{s.files.join(', ')}</code>
                    </p>
                    <p className="meta">Done when: {s.doneCheck ? <code>{s.doneCheck}</code> : 'the other side approves it'}</p>
                  </details>
                </article>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}
