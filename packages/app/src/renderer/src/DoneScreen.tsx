import { useEffect, useState } from 'react';
import type { Plan } from '@orchestrator/engine';
import { emptyDesks } from './desks';
import { minutes, plural, sayJob } from './jobs';
import { Together } from './RunScreen';
import { PreviewButton } from './Preview';
import { lineCounts } from './useJob';

export function DoneScreen({ repo, plan, isTask, onNew, onChange, onPlanAgain }: { repo: string; plan: Plan; isTask: boolean; onNew: () => void; onChange: () => void; onPlanAgain: () => void }) {
  const api = window.orchestrator;
  const jobs = plan.subtasks.filter((s) => s.status === 'merged');
  const left = plan.subtasks.filter((s) => s.status !== 'merged');
  const count = left.length ? `${jobs.length} of ${plural(plan.subtasks.length, 'job')}` : plural(jobs.length, 'job');
  const [sum, setSum] = useState('');
  const [push, setPush] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const run = plan.run ?? '';
  useEffect(() => {
    let live = true;
    Promise.all(jobs.map((s) => api.readJob(repo, run, s.id))).then((all) => {
      const files = all.flatMap((w) => w.files);
      const { add, del } = lineCounts(files);
      if (live) setSum(`${plural(new Set(files.map((f) => f.path)).size, 'file')}, +${add} −${del} lines${plan.tookMs ? ` in ${minutes(plan.tookMs)}` : ''}`);
    });
    api.pushCommand(repo, run).then((r) => live && r.ok && setPush(r.value));
    return () => {
      live = false;
    };
  }, [repo, run, jobs.length]);

  return (
    <div className="scroll done">
      <div>
        <h2 className="serif" data-testid="done">
          {isTask ? `Saved ${count} to your task folder` : `Merged ${count} into ${plan.base}`}
        </h2>
        <p className="faint num sum">{sum}</p>
        {/* The check was of all jobs together, so with some left out it says nothing about what is here. */}
        {!left.length && <Together plan={plan} />}
        <ul>
          {jobs.map((s) => (
            <li key={s.id}>
              <span className="pass" aria-hidden>
                ✓
              </span>
              {s.title}
            </li>
          ))}
        </ul>
        {left.length > 0 && (
          <div className="banner" role="status" data-testid="left">
            <p>
              <b>Not {isTask ? 'saved' : 'merged'} yet, so not in {isTask ? 'your folder' : plan.base}:</b>
            </p>
            <ul>
              {left.map((s) => (
                <li key={s.id}>
                  {s.title} ({sayJob(s, plan, emptyDesks(), null).text})
                </li>
              ))}
            </ul>
          </div>
        )}
        {push ? (
          <>
            <p>Nothing was pushed. When you're ready, paste this in Terminal:</p>
            <div className="cmd">
              <code>{push}</code>
              <button className="small" onClick={() => navigator.clipboard.writeText(push).then(() => setCopied(true))}>
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
          </>
        ) : (
          <p data-testid="done-where">
            Your files are in <code>{repo}</code>
          </p>
        )}
        <div className="actions">
          {left.length > 0 && (
            <button className="primary" onClick={onChange}>
              Look at the other {left.length === 1 ? 'job' : plural(left.length, 'job')}
            </button>
          )}
          <button className={left.length ? undefined : 'primary'} onClick={onNew}>
            New goal
          </button>
          <button onClick={onChange} title="Opens the jobs, where you can ask for a change to any of them">
            Ask for a change
          </button>
          <PreviewButton repo={repo} run={run} ids={[]} base={plan.base} isTask={isTask} />
          <button onClick={() => api.showFolder(repo)}>Show in Finder</button>
          <button onClick={() => api.openTerminal(repo)}>Open in Terminal</button>
          <button className="quiet" onClick={onPlanAgain} title="Opens the start screen with this goal filled in">
            Plan again
          </button>
        </div>
      </div>
    </div>
  );
}
