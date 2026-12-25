import { useState } from 'react';
import type { FileDiff, Owner, Plan, Subtask } from '@orchestrator/engine';
import type { Usage } from '../../preload/index';
import { nameOf, otherOf, teamOf } from './agents';
import type { Desks } from './desks';
import { early, finished, onNow, passed, plural, reviewOf, sayJob, waves, whyNot } from './jobs';
import type { Page } from './pages';
import { OutBanner, Together, withoutVerdict } from './RunScreen';
import { PreviewButton } from './Preview';
import { Prose, Segments } from './Ui';
import { useJob } from './useJob';

export type Tab = 'changes' | 'review' | 'handoff';
type Props = {
  page: Page;
  plan: Plan;
  repo: string;
  usage: Usage | null;
  picked: string | null;
  /** What to open first. */
  first: Tab;
  setPicked: (id: string) => void;
  onMerge: (ids: string[]) => Promise<void>;
  onAgain: (ids: string[], owner?: Owner) => void;
  onBackToRun: () => void;
  onLater: () => void;
  onPlanAgain: () => void;
};

/** Gate 2, and the closer look at a wave in the middle of a run. Nothing merges without the button at the bottom. */
export function ReviewScreen({ page, plan, repo, usage, picked, first, setPicked, onMerge, onAgain, onBackToRun, onLater, onPlanAgain }: Props) {
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const [tab, setTab] = useState<Tab>(first);
  const [merging, setMerging] = useState(false);
  const live = page.stage === 'running';

  const merged = plan.subtasks.filter((s) => s.status === 'merged');
  // Between waves only the jobs in question are listed. Merged jobs leave the list, unless there is nothing else to show.
  const left = plan.subtasks.filter((s) => (page.gate ? page.gate.ids.includes(s.id) : s.status !== 'merged'));
  // The picked one stays listed too: a done agent's job can be opened after its merge.
  const jobs = left.length ? [...left, ...plan.subtasks.filter((s) => s.id === picked && !left.includes(s))] : merged;
  const cur = jobs.find((s) => s.id === picked) ?? jobs[0];
  const ticked = (s: Subtask) => s.status === 'reviewed' && (ticks[s.id] ?? passed(s));
  const chosen = jobs.filter(ticked);
  const ready = jobs.filter(passed).length;
  const look = jobs.filter((s) => s.status === 'reviewed').length;
  const unfinished = plan.subtasks.filter((s) => s.status === 'held' || s.status === 'failed');
  const wave = page.gate && waves(plan.subtasks).findIndex((w) => w.some((s) => page.gate!.ids.includes(s.id))) + 1;
  // What the button would merge. With nothing ticked, or between waves, the job that is open.
  const show = chosen.length && !live ? chosen : cur?.status === 'reviewed' ? [cur] : [];
  const target = page.isTask ? 'your task folder' : plan.base;

  return (
    <>
      {!live && teamOf(plan.only).map((a) => <OutBanner key={a.id} owner={a.id} plan={plan} usage={usage} onGive={(ids, owner) => onAgain(ids, owner)} />)}
      {!page.gate && <Together plan={plan} />}
      {page.notes.map((n, i) => (
        <p key={i} className="banner">
          {n}
        </p>
      ))}
      <div className="review">
        <div className="review-list">
          <h2>{wave ? `Wave ${wave}` : ready ? `${ready} ready to merge` : look ? `${look} to look at` : left.length ? 'Nothing to merge yet' : 'All merged'}</h2>
          {jobs.map((s) => {
            const say = sayJob(s, plan, page.desks, usage);
            return (
              <div key={s.id} className={`review-row${s === cur ? ' on' : ''}`} data-testid={`review-${s.id}`}>
                {s.status !== 'merged' && !page.gate && (
                  <input type="checkbox" checked={ticked(s)} disabled={s.status !== 'reviewed' || live} onChange={() => setTicks((t) => ({ ...t, [s.id]: !ticked(s) }))} aria-label={`Merge ${s.title}`} />
                )}
                <button aria-current={s === cur} onClick={() => (setPicked(s.id), setTab('changes'))}>
                  <span>{s.title}</span>
                  <span className={say.tone}>
                    {say.icon} {say.text}
                  </span>
                </button>
              </div>
            );
          })}
          {merged.length > 0 && jobs !== merged && !page.gate && <p className="faint already">Already merged: {plural(merged.length, 'job')}.</p>}
          {!live && unfinished.length > 0 && (
            <button className="small rerun-all" onClick={() => onAgain(unfinished.map((s) => s.id))} title="Starts the failed, stopped and held jobs over. After a usage limit, wait until it has refilled.">
              Run unfinished jobs again
            </button>
          )}
        </div>
        {cur && <JobDetail key={cur.id} repo={repo} plan={plan} s={cur} desks={page.desks} usage={usage} tab={tab} setTab={setTab} onAgain={live ? null : onAgain} />}
      </div>
      <footer className="review-foot">
        <span className="faint grow">{page.isTask ? 'Saves on this Mac only.' : 'Merges on this Mac only. Cadre never pushes.'}</span>
        {show.length > 0 && <PreviewButton disabled={merging} repo={repo} run={plan.run ?? ''} ids={show.map((s) => s.id)} base={plan.base} isTask={page.isTask} />}
        {live ? (
          <button className="primary" onClick={onBackToRun}>
            Back to the run
          </button>
        ) : (
          <>
            <button className="quiet" onClick={onPlanAgain} disabled={merging} title="Opens the start screen with this goal filled in">
              Plan again
            </button>
            <button className="quiet" onClick={onLater} disabled={merging}>
              Not now
            </button>
            <button
              className="primary"
              disabled={!chosen.length || merging}
              onClick={async () => {
                setMerging(true);
                await onMerge(chosen.map((s) => s.id));
                setMerging(false);
              }}
            >
              {merging ? 'Merging…' : `${page.isTask ? 'Save' : 'Merge'} ${chosen.length || ''} ${page.isTask ? 'to' : 'into'} ${target}`}
            </button>
          </>
        )}
      </footer>
    </>
  );
}

function JobDetail({ repo, plan, s, desks, usage, tab, setTab, onAgain }: { repo: string; plan: Plan; s: Subtask; desks: Desks; usage: Usage | null; tab: Tab; setTab: (t: Tab) => void; onAgain: Props['onAgain'] | null }) {
  const now = onNow(desks, s.id);
  const work = useJob(repo, plan.run ?? '', s, now?.kind);
  const show = finished(s) || (early(s, desks) && (!work || work.files.length > 0));
  const r = reviewOf(s);
  const other = otherOf(s.owner);
  const actions: { name: string; owner?: Owner }[] = [];
  if (s.status === 'reviewed' && (r?.verdict === 'CHANGES' || r?.checkFailed)) actions.push({ name: 'Ask for the fix' }, { name: `Have ${nameOf(other)} fix it`, owner: other });
  else if (s.status === 'reviewed' && !r?.verdict) actions.push({ name: 'Ask for the review again' });
  else if (s.status === 'held' || s.status === 'failed') actions.push({ name: s.note?.includes('before it started') || s.note?.startsWith('waiting') ? 'Start this job' : 'Try again' }, { name: `Give to ${nameOf(other)}`, owner: other });

  return (
    <div className="review-detail" data-testid="job-detail">
      <div className="detail-head">
        <div className="grow">
          <h3>{s.title}</h3>
          <p>
            <i className={`dot ${s.owner}`} aria-hidden /> By {nameOf(s.owner)}
            {r?.verdict && (r.self ? `, reviewed by ${nameOf(r.by)} too${plan.only ? '' : ', so look closely'}` : `, reviewed by ${nameOf(r.by)}`)}
          </p>
        </div>
        {onAgain &&
          actions
            .filter((a) => !a.owner || !plan.only)
            .map((a) => (
              <button key={a.name} className="small" onClick={() => onAgain([s.id], a.owner)}>
                {a.name}
              </button>
            ))}
      </div>
      {!show ? (
        <p className="soft">{whyNot(s, plan, usage)}</p>
      ) : (
        <>
          <Segments
            label="What to look at"
            value={tab}
            onPick={setTab}
            options={[
              { value: 'changes', label: 'Changes' },
              { value: 'review', label: 'Review' },
              { value: 'handoff', label: 'Handoff' },
            ]}
          />
          {!work ? (
            <div className="ghost-card" aria-label="Loading" />
          ) : tab === 'changes' ? (
            work.files.length ? work.files.map((f) => <DiffCard key={f.path} f={f} />) : <p className="soft">There are no changes to show.</p>
          ) : tab === 'review' ? (
            <ReviewText s={s} plan={plan} desks={desks} review={work.review} before={work.before} />
          ) : work.handoff ? (
            <Prose text={work.handoff} />
          ) : (
            <p className="soft">{nameOf(s.owner)} left no handoff note.</p>
          )}
        </>
      )}
    </div>
  );
}

function ReviewText({ s, plan, desks, review, before }: { s: Subtask; plan: Plan; desks: Desks; review: string; before: string }) {
  const r = reviewOf(s);
  const say = sayJob(s.status === 'merged' ? { ...s, status: 'reviewed' } : s, plan, desks, null);
  return (
    <>
      <p className={`review-say ${say.tone}`}>
        {say.icon} {r?.self && !plan.only ? `${say.text}. No other agent looked at it.` : say.text}
      </p>
      {r?.checkFailed && s.doneCheck && (
        <p>
          <code>{s.doneCheck}</code> didn't pass.
        </p>
      )}
      <Prose text={withoutVerdict(review)} />
      {before && before !== review && (
        <details className="before">
          <summary>The review before the last fix</summary>
          <Prose text={withoutVerdict(before)} />
        </details>
      )}
    </>
  );
}

const FOLD = 400;
const MOST = 3000;

/** One file's changes. Long ones start folded. shortcut: shows the first 3,000 lines of a file, add paging if people hit it. */
function DiffCard({ f }: { f: FileDiff }) {
  const lines = f.lines.filter((l) => l[0] !== '\\');
  return (
    <details className="diff" open={lines.length <= FOLD}>
      <summary>
        <code className="grow">{f.path}</code>
        {!f.binary && (
          <>
            <code className="pass">+{f.add}</code>
            <code className="bad">−{f.del}</code>
          </>
        )}
      </summary>
      {f.extra && <p className="extra">⚠ This file wasn't in the plan you approved.</p>}
      {f.binary && <p className="faint extra-note">Not a text file, so there are no lines to show.</p>}
      {lines.length > 0 && (
        <div className="lines">
          {lines.slice(0, MOST).map((l, i) =>
            l.startsWith('@@') ? (
              i > 0 && <div key={i} className="gap" aria-hidden />
            ) : (
              <div key={i} className={`line ${l[0] === '+' ? 'add' : l[0] === '-' ? 'del' : ''}`}>
                <span>{l[0] === '-' ? '−' : l[0] === '+' ? '+' : ''}</span>
                <span>{l.slice(1)}</span>
              </div>
            ),
          )}
          {lines.length > MOST && <p className="faint extra-note">{lines.length - MOST} more lines are not shown here.</p>}
        </div>
      )}
    </details>
  );
}
