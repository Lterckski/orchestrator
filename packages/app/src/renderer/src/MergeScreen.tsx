import { useEffect, useState, type ReactNode } from 'react';
import type { Plan } from '@orchestrator/engine';
import { Lanes } from './Lanes';

type Props = {
  repo: string;
  plan: Plan;
  onMerge: (ids: string[]) => Promise<void>;
  onResume: () => void;
  /** A run reopened from the sidebar: also shows its goal and job board. */
  past?: { title: ReactNode; onAgain: () => void; onClose: () => void };
};

export function MergeScreen({ repo, plan, onMerge, onResume, past }: Props) {
  const ready = plan.subtasks.filter((s) => s.status === 'reviewed');
  const reviewed = plan.subtasks.filter((s) => s.status === 'reviewed' || s.status === 'merged');
  const rest = plan.subtasks.filter((s) => !reviewed.includes(s));
  const unfinished = rest.some((s) => s.status === 'held' || s.status === 'failed');
  const [picked, setPicked] = useState<string[]>(ready.filter((s) => / PASS/.test(s.note ?? '')).map((s) => s.id));
  const [reviews, setReviews] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    reviewed.forEach((s) => window.orchestrator.readReview(repo, s.id).then((t) => setReviews((r) => ({ ...r, [s.id]: t }))));
  }, [repo, plan]);

  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  return (
    <main className="stage">
      <div className={`stage-head${past ? ' stacked' : ''}`}>
        <div className="head-text">
          {past ? (
            <>
              <p className="eyebrow">Past run</p>
              {past.title}
            </>
          ) : (
            <h2>Review and merge</h2>
          )}
          <p className={past ? 'faint summary' : 'faint'}>
            {past && !ready.length ? (
              'Nothing waiting to be merged.'
            ) : (
              <>
                {ready.length} ready · merges into <code>{plan.base}</code> · never pushes
              </>
            )}
          </p>
        </div>
        <div className="actions">
          {unfinished && (
            <button onClick={onResume} disabled={busy} title="Runs the failed and held jobs again from the start. After a usage limit, wait until the meter shows it has refilled.">
              Run unfinished jobs again
            </button>
          )}
          {past ? (
            <>
              <button onClick={past.onAgain} disabled={busy} title="Opens the start screen with this goal filled in.">
                Plan again
              </button>
              <button onClick={past.onClose} disabled={busy}>
                Close
              </button>
            </>
          ) : (
            <button onClick={() => onMerge([])} disabled={busy}>
              Not now
            </button>
          )}
          {(!past || ready.length > 0) && (
            <button
              className="primary"
              disabled={!picked.length || busy}
              onClick={async () => {
                setBusy(true);
                await onMerge(ready.map((s) => s.id).filter((id) => picked.includes(id)));
                setBusy(false);
              }}
            >
              Merge {picked.length || ''} into {plan.base}
            </button>
          )}
        </div>
      </div>
      {past && <Lanes plan={plan} activity={{}} />}
      <div className="reviews">
        {reviewed.map((s) => (
          <article key={s.id} className={`review ${s.owner}`} data-testid={`review-${s.id}`}>
            <label className="pick">
              {s.status === 'reviewed' && <input type="checkbox" checked={picked.includes(s.id)} onChange={() => toggle(s.id)} aria-label={`Merge ${s.id}`} />}
              <span className="id">{s.id}</span>
              <span className="title">{s.title}</span>
              <span className="faint">
                by {s.owner === 'claude' ? 'Claude' : 'agy'}
                {s.status === 'merged' && ' · merged'}
              </span>
            </label>
            <p className="meta">{s.note}</p>
            {reviews[s.id] && <pre className="review-text">{reviews[s.id]}</pre>}
          </article>
        ))}
        {!past && ready.length === 0 && <p className="faint empty">Nothing is ready to merge.</p>}
        {!past && rest.map((s) => (
          <p key={s.id} className={`meta ${s.status === 'held' ? 'held-note' : 'problem'}`}>
            {s.id} {s.title}: {s.status}
            {s.note ? ` (${s.note})` : ''}
          </p>
        ))}
      </div>
    </main>
  );
}
