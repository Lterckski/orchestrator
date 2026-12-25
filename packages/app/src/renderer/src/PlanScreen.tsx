import { Fragment, useState } from 'react';
import type { ChatTurn, Owner, Plan, Subtask } from '@orchestrator/engine';
import type { JobEdit, Result, Usage } from '../../preload/index';
import { backAt, nameOf, otherOf, teamOf, tightest, usedPct } from './agents';
import { Columns, Wave } from './Columns';
import { Chat, StopPlanning } from './Home';
import { plural, waves } from './jobs';
import { Segments } from './Ui';
import { Working } from './Working';

const MAX_JOBS = 6; // the engine refuses more

export interface PlanActions {
  approve: () => void;
  discard: () => void;
  move: (id: string, owner: Owner) => void;
  /** These three answer an error to show in the form, or nothing when it worked. */
  edit: (id: string, job: JobEdit) => Promise<string | void>;
  add: (wave: number, job: JobEdit, owner: Owner) => Promise<string | void>;
  remove: (id: string) => Promise<string | void>;
  /** Ask the planner for a change. Null when it was stopped. */
  ask: (message: string, history: ChatTurn[]) => Promise<Result<ChatTurn | null>>;
  stopAsking: () => void;
}

/** Gate 1. Nothing runs before Approve. After that the plan stays here to look back at, without the buttons. */
export function PlanScreen({ plan, usage, act }: { plan: Plan; usage: Usage | null; act: PlanActions | null }) {
  /** The job being edited, or "wave 2" for a new one. */
  const [form, setForm] = useState<string | null>(null);
  const [chat, setChat] = useState<ChatTurn[]>([]);
  const [change, setChange] = useState('');
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState('');
  const rows = waves(plan.subtasks);
  const low = act && !plan.only ? teamOf().filter((a) => (tightest(usage, a.id)?.left ?? 1) < 0.1 && plan.subtasks.some((s) => s.owner === a.id)) : [];

  async function send() {
    const text = change.trim();
    if (!act || !text || asking) return;
    setAsking(true);
    setError('');
    setForm(null);
    const r = await act.ask(text, chat);
    setAsking(false);
    if (!r.ok) return setError(r.error);
    if (!r.value) return; // stopped: the message is still in the box
    setChat([...chat, { who: 'you', text }, r.value]);
    setChange('');
  }

  return (
    <>
      <div className="screen-head beside">
        <h2>
          {plural(plan.subtasks.length, 'job')}
          {rows.length > 1 && ` in ${rows.length} waves`}
        </h2>
        {act && <p className="faint">Nothing runs until you approve.</p>}
      </div>
      <div className={`scroll${asking ? ' dim' : ''}`}>
        {low.map((a) => {
          const at = backAt(usage, a.id);
          return (
            <div key={a.id} className="banner">
              <p>
                <b>{at ? `${a.name} is out until ${at}.` : `${a.name} is at ${usedPct(tightest(usage, a.id)!)}% used.`}</b> It may not finish its jobs.
              </p>
              <button className="small" onClick={() => plan.subtasks.filter((s) => s.owner === a.id).forEach((s) => act!.move(s.id, otherOf(a.id)))}>
                Give its jobs to {nameOf(otherOf(a.id))}
              </button>
            </div>
          );
        })}
        {rows.map((jobs, i) => (
          <Fragment key={i}>
            <Wave
              n={i + 1}
              state={i === 0 ? 'next' : 'later'}
              note={jobs.length > 1 ? `${jobs.length} jobs, side by side` : '1 job'}
              action={
                act &&
                plan.subtasks.length < MAX_JOBS && (
                  <button className="quiet small" onClick={() => setForm(`wave ${i + 1}`)} disabled={asking}>
                    Add a job
                  </button>
                )
              }
            >
              {act && form === `wave ${i + 1}` && <JobForm team={plan.only} onSave={(job, owner) => act.add(i + 1, job, owner)} onClose={() => setForm(null)} />}
              <Columns plan={plan} jobs={jobs} onDrop={act && !plan.only ? act.move : undefined}>
                {(s) =>
                  act && form === s.id ? (
                    <JobForm key={s.id} job={s} onSave={(job) => act.edit(s.id, job)} onRemove={plan.subtasks.length > 1 ? () => act.remove(s.id) : undefined} onClose={() => setForm(null)} />
                  ) : (
                    <article
                      key={s.id}
                      className={`card${act && !plan.only ? ' movable' : ''}`}
                      data-testid={`job-${s.id}`}
                      draggable={!!act && !plan.only}
                      onDragStart={(e) => (e.dataTransfer.setData('text/x-job', s.id), (e.dataTransfer.effectAllowed = 'move'))}
                    >
                      <h4>{s.title}</h4>
                      <p className="mono files">{s.files.join(', ') || `${nameOf(s.owner)} picks the files`}</p>
                      <p className="done-when">
                        <span className="faint">Done when</span> {s.doneCheck ? <code>{s.doneCheck}</code> : 'the review passes'}
                      </p>
                      {!!s.good?.length && (
                        <details className="good">
                          <summary>What good looks like</summary>
                          <ul>
                            {s.good.map((g) => (
                              <li key={g}>{g}</li>
                            ))}
                          </ul>
                        </details>
                      )}
                      {act && (
                        <div className="card-actions">
                          <button className="quiet small" onClick={() => setForm(s.id)} disabled={asking}>
                            Edit
                          </button>
                          {!plan.only && (
                            <button className="quiet small" onClick={() => act.move(s.id, otherOf(s.owner))} disabled={asking}>
                              Give to {nameOf(otherOf(s.owner))}
                            </button>
                          )}
                        </div>
                      )}
                    </article>
                  )
                }
              </Columns>
            </Wave>
            <p className="checkpoint">{i + 1 < rows.length ? `You check wave ${i + 1} and merge it, then wave ${i + 2} starts` : 'You review the result and choose what to merge'}</p>
          </Fragment>
        ))}
      </div>
      {act && (
        <div className="ask-bar">
          {chat.length > 0 && <Chat turns={chat} />}
          {error && (
            <p className="alert" role="alert">
              {error}
            </p>
          )}
          <div className="row">
            <textarea
              aria-label="Ask for a change to the plan"
              rows={1}
              value={change}
              placeholder="Ask for a change to the plan"
              onChange={(e) => setChange(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && (e.preventDefault(), send())}
              disabled={asking}
            />
            {asking ? (
              <>
                <Working kind="planning" />
                <StopPlanning onStop={act.stopAsking} />
              </>
            ) : (
              <button className="quiet" onClick={send} disabled={!change.trim()}>
                Send
              </button>
            )}
            <div className="decide">
              <button className="quiet" onClick={act.discard} disabled={asking}>
                Discard
              </button>
              <button className="primary" onClick={act.approve} disabled={asking || !!form}>
                Approve and start
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/** A job's title, files and check as text boxes. A new check is confirmed in a Mac dialog, because it runs as a command. */
function JobForm({ job, team, onSave, onRemove, onClose }: { job?: Subtask; team?: Owner; onSave: (job: JobEdit, owner: Owner) => Promise<string | void>; onRemove?: () => Promise<string | void>; onClose: () => void }) {
  const [title, setTitle] = useState(job?.title ?? '');
  const [files, setFiles] = useState(job?.files.join(', ') ?? '');
  const [check, setCheck] = useState(job?.doneCheck ?? '');
  const [owner, setOwner] = useState<Owner>(job?.owner ?? team ?? 'claude');
  const [error, setError] = useState('');
  const done = (e: string | void) => (e ? setError(e) : onClose());
  return (
    <form
      className="card job-form"
      aria-label={job ? `Edit ${job.title}` : 'New job'}
      onSubmit={async (e) => {
        e.preventDefault();
        done(await onSave({ title, files: files.split(','), doneCheck: check.trim() || null }, owner));
      }}
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
    >
      <label>
        <span>Job</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What should this job do?" autoFocus required />
      </label>
      <label>
        <span>Files</span>
        <input className="mono" value={files} onChange={(e) => setFiles(e.target.value)} placeholder="Leave empty to let the agent pick" />
      </label>
      <label>
        <span>Done when</span>
        <input className="mono" value={check} onChange={(e) => setCheck(e.target.value)} placeholder="A command, or empty for review only" />
      </label>
      {!job && !team && <Segments label="Who does it" options={teamOf().map((a) => ({ value: a.id, label: a.name }))} value={owner} onPick={setOwner} />}
      {error && (
        <p className="bad" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        {onRemove && (
          <button type="button" className="quiet small bad" onClick={async () => done(await onRemove())}>
            Remove job
          </button>
        )}
        <span className="grow" />
        <button type="button" className="quiet small" onClick={onClose}>
          Cancel
        </button>
        <button className="small">{job ? 'Save' : 'Add job'}</button>
      </div>
    </form>
  );
}
