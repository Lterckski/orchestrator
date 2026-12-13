import { useEffect, useState } from 'react';
import type { Plan } from '@orchestrator/engine';

export function MergeScreen({ repo, plan, onMerge, onResume }: { repo: string; plan: Plan; onMerge: (ids: string[]) => void; onResume: () => void }) {
  const ready = plan.subtasks.filter((s) => s.status === 'reviewed');
  const rest = plan.subtasks.filter((s) => s.status !== 'reviewed');
  const held = rest.some((s) => s.status === 'held');
  const [picked, setPicked] = useState<string[]>(ready.filter((s) => / PASS/.test(s.note ?? '')).map((s) => s.id));
  const [reviews, setReviews] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    ready.forEach((s) => window.orchestrator.readReview(repo, s.id).then((t) => setReviews((r) => ({ ...r, [s.id]: t }))));
  }, [repo, plan]);

  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  return (
    <main className="stage">
      <div className="stage-head">
        <div>
          <h2>Review and merge</h2>
          <p className="faint">
            {ready.length} ready · merges into <code>{plan.base}</code> · never pushes
          </p>
        </div>
        <div className="actions">
          {held && (
            <button onClick={onResume} disabled={busy} title="Runs the jobs on hold again from the start. Use it once the meter shows usage has refilled.">
              Resume held jobs
            </button>
          )}
          <button onClick={() => onMerge([])} disabled={busy}>
            Not now
          </button>
          <button
            className="primary"
            disabled={!picked.length || busy}
            onClick={() => {
              setBusy(true);
              onMerge(ready.map((s) => s.id).filter((id) => picked.includes(id)));
            }}
          >
            Merge {picked.length || ''} into {plan.base}
          </button>
        </div>
      </div>
      <div className="reviews">
        {ready.map((s) => (
          <article key={s.id} className={`review ${s.owner}`} data-testid={`review-${s.id}`}>
            <label className="pick">
              <input type="checkbox" checked={picked.includes(s.id)} onChange={() => toggle(s.id)} aria-label={`Merge ${s.id}`} />
              <span className="id">{s.id}</span>
              <span className="title">{s.title}</span>
              <span className="faint">by {s.owner === 'claude' ? 'Claude' : 'agy'}</span>
            </label>
            <p className="meta">{s.note}</p>
            {reviews[s.id] && <pre className="review-text">{reviews[s.id]}</pre>}
          </article>
        ))}
        {ready.length === 0 && <p className="faint empty">Nothing is ready to merge.</p>}
        {rest.map((s) => (
          <p key={s.id} className={`meta ${s.status === 'held' ? 'held-note' : 'problem'}`}>
            {s.id} {s.title}: {s.status}
            {s.note ? ` (${s.note})` : ''}
          </p>
        ))}
      </div>
    </main>
  );
}
