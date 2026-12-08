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
export function Lanes({ plan, activity }: { plan: Plan; activity: Record<string, string> }) {
  return (
    <div className="lanes">
      {LANES.map(({ owner, label }) => {
        const jobs = plan.subtasks.filter((s) => s.owner === owner);
        return (
          <section key={owner} className={`lane ${owner}`} aria-label={label} data-testid={`lane-${owner}`}>
            <h3>
              <i className={`dot ${owner}`} /> {label} <span className="faint">{jobs.length}</span>
            </h3>
            {jobs.length === 0 && <p className="faint empty">No jobs for this side.</p>}
            {jobs.map((s) => {
              const reviewer = s.note?.match(/^(claude|agy) review: (PASS|CHANGES)/);
              return (
                <article key={s.id} className={`job ${s.status}`} data-testid={`job-${s.id}`}>
                  <div className="job-top">
                    <span className="id">{s.id}</span>
                    <span className={`status ${s.status}`}>{STATUS[s.status]}</span>
                  </div>
                  <p className="title">{s.title}</p>
                  <p className="meta">
                    <code>{s.files.join(', ')}</code>
                  </p>
                  <p className="meta">Check: {s.doneCheck ? <code>{s.doneCheck}</code> : 'review only'}</p>
                  {s.dependsOn.length > 0 && <p className="meta">After {s.dependsOn.join(', ')}</p>}
                  {activity[s.id] && s.status === 'working' && <p className="activity">{activity[s.id]}</p>}
                  {reviewer && (
                    <p className={`verdict ${reviewer[1]} ${reviewer[2]}`}>
                      <i className={`dot ${reviewer[1]}`} /> {reviewer[1] === 'claude' ? 'Claude' : 'agy'} review: {reviewer[2]}
                    </p>
                  )}
                  {(s.status === 'failed' || s.status === 'held') && s.note && <p className="meta problem">{s.note}</p>}
                </article>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}
