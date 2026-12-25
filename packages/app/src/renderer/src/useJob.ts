import { useEffect, useState } from 'react';
import type { FileDiff, Subtask } from '@orchestrator/engine';
import type { JobWork } from '../../preload/index';

/** A job's changes, reviews and handoff, read again whenever the job moves on, or `also` changes. Null while it loads. */
export function useJob(repo: string, run: string, s: Subtask | undefined, also = ''): JobWork | null {
  const id = s && `${run} ${s.id} ${s.status} ${s.note ?? ''} ${also}`;
  const [got, setGot] = useState<{ id: string; work: JobWork } | null>(null);
  useEffect(() => {
    if (!s || !id) return;
    let live = true;
    window.orchestrator.readJob(repo, run, s.id).then((work) => live && setGot({ id, work }));
    return () => {
      live = false;
    };
  }, [repo, id]);
  return got && got.id === id ? got.work : null;
}

export const lineCounts = (files: FileDiff[]) => ({ add: files.reduce((n, f) => n + f.add, 0), del: files.reduce((n, f) => n + f.del, 0) });
