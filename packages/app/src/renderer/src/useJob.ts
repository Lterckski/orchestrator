import { useEffect, useState } from 'react';
import type { FileDiff, Subtask } from '@orchestrator/engine';
import type { JobWork } from '../../preload/index';

/**
 * A job's changes, files, reviews and handoff, read again whenever the job moves on, or `also` changes. With `live`, every
 * two seconds too. What was read last stays until the new answer is in. Null while the first one loads.
 */
export function useJob(repo: string, run: string, s: Subtask | undefined, also = '', live = false): JobWork | null {
  const job = s && `${run} ${s.id}`;
  const [got, setGot] = useState<{ job: string; work: JobWork } | null>(null);
  useEffect(() => {
    if (!s || !job) return;
    let open = true;
    let next: ReturnType<typeof setTimeout>;
    const read = async () => {
      const work = await window.orchestrator.readJob(repo, run, s.id).catch(() => null);
      if (!open) return;
      // The same answer keeps the same object, so nothing is drawn again.
      if (work) setGot((g) => (g?.job === job && JSON.stringify(g.work) === JSON.stringify(work) ? g : { job, work }));
      if (live) next = setTimeout(read, 2000);
    };
    void read();
    return () => {
      open = false;
      clearTimeout(next);
    };
  }, [repo, job, s?.status, s?.note, also, live]);
  return got && got.job === job ? got.work : null;
}

export const lineCounts = (files: FileDiff[]) => ({ add: files.reduce((n, f) => n + f.add, 0), del: files.reduce((n, f) => n + f.del, 0) });
