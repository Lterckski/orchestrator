import { useState } from 'react';
import type { Owner, Plan, Subtask } from '@orchestrator/engine';
import type { Usage } from '../../preload/index';
import { backAt, nameOf, otherOf, teamOf } from './agents';
import { Columns, Wave as WaveRow } from './Columns';
import type { Desks } from './desks';
import { finished, onNow, outOfUsage, plural, sayJob, timer, waves, whyNot } from './jobs';
import { LiveJob, Office } from './Office';
import type { AgentChoices } from './Home';
import type { Page } from './pages';
import { RunChat } from './RunChat';
import type { Tab } from './ReviewScreen';
import { Prose, Segments } from './Ui';
import { useJob } from './useJob';
import { useElapsed } from './Working';

export type BoardView = 'board' | 'office';
type Props = {
  page: Page;
  plan: Plan;
  usage: Usage | null;
  view: BoardView;
  setView: (v: BoardView) => void;
  agents: AgentChoices;
  onChange: (id: string, text: string) => Promise<string | void>;
  onGive: (ids: string[], owner: Owner) => void;
  /** Look at a job from close by while the run goes on. */
  onLook: (id: string, tab?: Tab) => void;
};

export function RunScreen({ page, plan, usage, view, setView, agents, onChange, onGive, onLook }: Props) {
  const [open, setOpen] = useState<string | null>(null);
  const done = plan.subtasks.filter(finished).length;
  const job = plan.subtasks.find((s) => s.id === open);
  const rows = waves(plan.subtasks);
  const live = page.stage === 'running';
  return (
    <>
      <div className="screen-head run-head">
        <h2 className="num">
          {done} of {plural(plan.subtasks.length, 'job')} done {live ? <Clock since={page.since} before={plan.tookMs ?? 0} /> : plan.tookMs ? <span className="faint small-text">{timer(plan.tookMs)}</span> : null}
        </h2>
        <Segments
          label="View"
          value={view}
          onPick={(v) => (setView(v), setOpen(null))}
          options={[
            { value: 'board', label: 'Board' },
            { value: 'office', label: 'Office' },
          ]}
        />
        <div className="progress" role="progressbar" aria-label="Run progress" aria-valuemin={0} aria-valuemax={plan.subtasks.length} aria-valuenow={done}>
          <div style={{ transform: `scaleX(${done / plan.subtasks.length})` }} />
        </div>
        {page.notes.map((n, i) => (
          <p key={i} className="banner">
            {n}
          </p>
        ))}
        <Together plan={plan} />
        {teamOf(plan.only).map((a) => (
          <OutBanner key={a.id} owner={a.id} plan={plan} usage={usage} onGive={onGive} />
        ))}
      </div>
      <div className="run-body">
        <div className="split">
          <div className="scroll">
            {view === 'office' ? (
              <Office desks={page.desks} plan={plan} usage={usage} onLook={onLook} />
            ) : (
              rows.map((jobs, i) => <Wave key={i} n={i + 1} jobs={jobs} page={page} plan={plan} usage={usage} open={open} setOpen={setOpen} />)
            )}
          </div>
          {job && view === 'board' && page.repo && <JobPanel key={job.id} repo={page.repo} plan={plan} s={job} desks={page.desks} usage={usage} onClose={() => setOpen(null)} />}
        </div>
      </div>
      {page.repo && <RunChat id={page.key} repo={page.repo} plan={plan} desks={page.desks} agents={agents} job={job} onJob={setOpen} first="question" onChange={onChange} />}
    </>
  );
}

function Clock({ since, before }: { since: number; before: number }) {
  const { secs } = useElapsed(since);
  return (
    <span className="faint small-text" data-testid="clock">
      {timer(before + secs * 1000)}
    </span>
  );
}

/** How the check of all finished jobs combined went. Nothing to say until two jobs are done. */
export function Together({ plan }: { plan: Plan }) {
  const t = plan.together;
  if (!t) return null;
  const who = nameOf(t.by);
  const text = {
    checking: `${who} is trying out the finished jobs together.`,
    pass: `✓ ${who} checked the finished jobs together: they fit, and the result is good to go.`,
    fixing: `${who} found things to improve in the whole. They are being fixed before you review it.`,
    changes: '⚠ The jobs passed one by one, but the whole is not right yet.',
    unfinished: "⚠ The check of all jobs together didn't finish, so nobody knows yet if they fit.",
  }[t.state];
  return (
    <div className={`banner${t.state !== 'changes' && t.state !== 'unfinished' ? ' calm' : ''}`} role="status" data-testid="together">
      <p>{text}</p>
      {(t.state === 'changes' || t.state === 'fixing') && (
        <details>
          <summary>What {who} found</summary>
          <Prose text={t.review.replace(/^[\s*_`#>]*(VERDICT|JOB):.*\n?/gim, '').trim()} />
        </details>
      )}
    </div>
  );
}

/** Says which agent is out, until when, and what waits for it. */
export function OutBanner({ owner, plan, usage, onGive }: { owner: Owner; plan: Plan; usage: Usage | null; onGive: (ids: string[], owner: Owner) => void }) {
  const held = plan.subtasks.filter((s) => s.owner === owner && outOfUsage(s));
  if (!held.length) return null;
  const at = backAt(usage, owner);
  return (
    <div className="banner" data-testid={`out-${owner}`}>
      <p>
        <b>
          {nameOf(owner)} is out{at ? ` until ${at}` : ' of usage for now'}.
        </b>{' '}
        {held.length === 1 ? `“${held[0].title}” is on hold.` : `${held.length} jobs are on hold.`}
      </p>
      {!plan.only && (
        <button
          className="small"
          onClick={() =>
            onGive(
              held.map((s) => s.id),
              otherOf(owner),
            )
          }
        >
          Give {held.length === 1 ? 'it' : 'them'} to {nameOf(otherOf(owner))}
        </button>
      )}
    </div>
  );
}

function Wave({ n, jobs, page, plan, usage, open, setOpen }: { n: number; jobs: Subtask[]; page: Page; plan: Plan; usage: Usage | null; open: string | null; setOpen: (id: string | null) => void }) {
  const all = (...st: Subtask['status'][]) => jobs.every((s) => st.includes(s.status));
  const state = all('merged') ? 'Merged' : all('planned') && n > 1 ? `Starts by itself after wave ${n - 1}` : all('reviewed', 'merged') ? 'Reviewed' : jobs.some((s) => s.status === 'working' || s.status === 'planned') ? 'Running' : 'On hold';
  return (
    <WaveRow n={n} state={all('reviewed', 'merged') ? 'done' : all('planned') && n > 1 ? 'later' : 'next'} note={state}>
      {all('merged') ? (
        <p className="merged-wave">
          <span className="pass" aria-hidden>
            ✓
          </span>{' '}
          {jobs.map((s) => s.title).join(' · ')}
        </p>
      ) : (
        <Columns plan={plan} jobs={jobs}>
          {(s) => {
            const say = sayJob(s, plan, page.desks, usage);
            const now = onNow(page.desks, s.id);
            return (
              <button key={s.id} className={`card ${s.status}`} data-testid={`job-${s.id}`} aria-expanded={open === s.id} onClick={() => setOpen(open === s.id ? null : s.id)}>
                <span className="card-title">{s.title}</span>
                <span className={`card-status ${say.tone}`}>
                  {now?.kind === 'review' && now.by !== s.owner ? (
                    <span className="hand" aria-hidden>
                      <i className={`dot ${s.owner}`} />
                      <i className="moving" />
                      <i className={`dot ${now.by}`} />
                    </span>
                  ) : (
                    s.status === 'working' && <i className={`dot breathe ${now?.by ?? s.owner}`} aria-hidden />
                  )}
                  {say.icon && <span aria-hidden>{say.icon}</span>} {say.text}
                </span>
              </button>
            );
          }}
        </Columns>
      )}
    </WaveRow>
  );
}

/** One job from close by: what its agent is doing now, or how it went. */
function JobPanel({ repo, plan, s, desks, usage, onClose }: { repo: string; plan: Plan; s: Subtask; desks: Desks; usage: Usage | null; onClose: () => void }) {
  const work = useJob(repo, plan.run ?? '', s);
  const now = onNow(desks, s.id);
  const live = now && desks[now.by].live[`${s.id} ${now.kind}`];
  const say = sayJob(s, plan, desks, usage);
  return (
    <aside className={`job-panel ${now?.by ?? s.owner}`} aria-label={s.title} data-testid="job-panel">
      <div className="panel-head">
        <h3>{s.title}</h3>
        <button className="quiet small" onClick={onClose}>
          Close
        </button>
      </div>
      <p className="faint">
        <i className={`dot ${s.owner}`} aria-hidden /> {nameOf(s.owner)}
      </p>
      <p className={say.tone}>
        {say.icon} {say.text}
      </p>
      {live && <LiveJob title={null} live={live} />}
      {!live && !finished(s) && <p className="soft">{whyNot(s, plan, usage)}</p>}
      {finished(s) && work?.review && <Prose text={withoutVerdict(work.review)} />}
    </aside>
  );
}

export const withoutVerdict = (review: string) => review.replace(/^[\s*_`#>]*VERDICT:.*\n?/i, '').trim();
