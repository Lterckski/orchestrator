import { useState } from 'react';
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

/**
 * The two lanes side by side, or one when the plan uses one agent. A review is shown in the other side's colour: work crosses over.
 * With onMove (the Plan screen), a job card can be dragged to the other lane, or moved with its button.
 */
export function Lanes({
  plan,
  activity,
  live = true,
  onMove,
}: {
  plan: Plan;
  activity: Record<string, string>;
  live?: boolean;
  onMove?: (id: string, owner: Owner) => void;
}) {
  const titleOf = (id: string) => plan.subtasks.find((s) => s.id === id)?.title ?? id;
  const [over, setOver] = useState<Owner | null>(null);
  const drop = (owner: Owner) => (e: React.DragEvent) => {
    e.preventDefault();
    setOver(null);
    const id = e.dataTransfer.getData('text/x-job');
    if (id && plan.subtasks.find((s) => s.id === id)?.owner !== owner) onMove?.(id, owner);
  };
  return (
    <div className={`lanes${plan.only ? ' one' : ''}`}>
      {LANES.filter((l) => !plan.only || l.owner === plan.only).map(({ owner, label }) => {
        const jobs = plan.subtasks.filter((s) => s.owner === owner);
        return (
          <section
            key={owner}
            className={`lane ${owner}${over === owner ? ' drop' : ''}`}
            aria-label={label}
            data-testid={`lane-${owner}`}
            onDragOver={onMove ? (e) => (e.preventDefault(), setOver(owner)) : undefined}
            onDragLeave={onMove ? (e) => !e.currentTarget.contains(e.relatedTarget as Node) && setOver(null) : undefined}
            onDrop={onMove ? drop(owner) : undefined}
          >
            <h3>
              <i className={`dot ${owner}`} /> {label} <span className="count">{jobs.length}</span>
            </h3>
            {jobs.length === 0 && <p className="faint empty">Nothing for this side.</p>}
            {jobs.map((s, i) => {
              const reviewer = s.note?.match(/^(claude|agy) review: (PASS|CHANGES)/);
              return (
                <article
                  key={s.id}
                  className={`job ${s.status}${onMove ? ' movable' : ''}`}
                  data-testid={`job-${s.id}`}
                  style={{ '--i': i } as React.CSSProperties}
                  draggable={!!onMove}
                  onDragStart={onMove ? (e) => (e.dataTransfer.setData('text/x-job', s.id), (e.dataTransfer.effectAllowed = 'move')) : undefined}
                  onDragEnd={() => setOver(null)}
                >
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
                    <p className="meta">Done when: {s.doneCheck ? <code>{s.doneCheck}</code> : plan.only ? 'the review approves it' : 'the other side approves it'}</p>
                    {onMove && (
                      <button className="link move" onClick={() => onMove(s.id, owner === 'claude' ? 'agy' : 'claude')}>
                        Give to {owner === 'claude' ? 'Antigravity' : 'Claude Code'}
                      </button>
                    )}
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
