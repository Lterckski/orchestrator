import { useEffect, useMemo, useReducer, useState } from 'react';
import type { Plan, EngineEvent, Owner, Subtask, AgentCheck } from '@orchestrator/engine';
import type { RepoInfo } from '../../preload/index';
import { Lanes } from './Lanes';
import { MergeScreen } from './MergeScreen';
import { Meters } from './Meters';
import { Office } from './Office';
import { Setup } from './Setup';
import { Working } from './Working';
import { Sidebar } from './Sidebar';
import { deskReducer, emptyDesks } from './desks';

type Stage = 'start' | 'planning' | 'plan' | 'running' | 'merge' | 'done';

export function App() {
  const api = window.orchestrator;
  const [repo, setRepo] = useState<RepoInfo | null>(null);
  const [repoError, setRepoError] = useState('');
  const [goal, setGoal] = useState('');
  const [taskMode, setTaskMode] = useState(false);
  const [stage, setStage] = useState<Stage>('start');
  const [plan, setPlan] = useState<Plan | null>(null);
  const [error, setError] = useState('');
  const [activity, setActivity] = useState<Record<string, string>>({});
  const [notices, setNotices] = useState<string[]>([]);
  const [gate, setGate] = useState<{ id: number; ids: string[] } | null>(null);
  const [merged, setMerged] = useState<string[]>([]);
  const [checks, setChecks] = useState<AgentCheck[] | null>(null);
  const recheck = () => api.checkAgents().then(setChecks);
  const agentsReady = !!checks && checks.every((c) => c.ok);
  useEffect(() => {
    recheck();
  }, []);
  const [listed, relist] = useReducer((n: number) => n + 1, 0);
  const [desks, deskEvent] = useReducer(deskReducer, undefined, emptyDesks);
  const [view, setView] = useState<'board' | 'office'>(() => (localStorage.getItem('view') === 'office' ? 'office' : 'board'));
  const pickView = (v: 'board' | 'office') => (setView(v), localStorage.setItem('view', v));

  useEffect(() => {
    const offs = [
      api.onPlan((p) => setPlan(p)),
      api.onGate((g) => setGate(g)),
      api.onEvent((e: EngineEvent) => {
        deskEvent(e);
        if (e.type === 'held') setNotices((n) => [...n, e.reason]);
        if (e.type === 'agent-start')
          setActivity((a) => ({ ...a, [e.id]: `${e.agent} ${e.kind === 'task' ? 'working' : e.kind === 'fix' ? 'fixing review points' : 'reviewing'}` }));
        if (e.type === 'agent-end') setActivity((a) => ({ ...a, [e.id]: `${e.agent} ${e.kind} ${e.outcome}${e.verdict ? ` · ${e.verdict}` : ''}` }));
      }),
    ];
    return () => offs.forEach((off) => off());
  }, [api]);

  async function choose() {
    const dir = await api.chooseRepo();
    if (!dir) return;
    const r = await api.checkRepo(dir);
    if (r.ok) {
      setRepo(r.value);
      setRepoError('');
      setTaskMode(false);
      relist();
    } else {
      setRepo(null);
      setRepoError(r.error);
    }
  }

  async function makePlan() {
    if ((!repo && !taskMode) || !goal.trim() || !agentsReady) return;
    setStage('planning');
    setError('');
    let dir = repo?.repo;
    if (!dir) {
      const t = await api.newTask(goal.trim());
      if (!t.ok) {
        setError(t.error);
        setStage('start');
        return;
      }
      setRepo(t.value);
      dir = t.value.repo;
    }
    const r = await api.makePlan(dir, goal.trim());
    relist();
    if (r.ok) {
      setPlan(r.value);
      setStage('plan');
    } else {
      setError(r.error);
      setStage('start');
    }
  }

  async function start(resume = false) {
    if (!repo || !plan) return;
    setStage('running');
    deskEvent('reset');
    if (resume) setNotices([]);
    const r = await (resume ? api.resumeRun : api.startRun)(repo.repo);
    if (r.ok) setPlan(r.value);
    else setError(r.error);
    setStage('merge');
  }

  async function merge(ids: string[]) {
    if (!repo || !plan) return;
    if (ids.length) {
      const r = await api.merge(repo.repo, ids);
      if (!r.ok) return setError(r.error);
      setPlan(r.value);
    }
    setMerged(ids);
    setStage('done');
  }

  function reset() {
    setStage('start');
    setPlan(null);
    setGoal('');
    setActivity({});
    setNotices([]);
    setMerged([]);
    setError('');
    if (taskMode)
      setRepo(null); // each task gets its own folder
    else if (repo) api.checkRepo(repo.repo).then((r) => r.ok && setRepo(r.value));
  }

  function clear() {
    setStage('start');
    setPlan(null);
    setActivity({});
    setNotices([]);
    setMerged([]);
    setError('');
    setRepoError('');
  }

  function startNew() {
    clear();
    setGoal('');
    setRepo(null);
    setTaskMode(false);
  }

  async function open(path: string, isTask: boolean, pastGoal?: string) {
    const r = await api.checkRepo(path);
    clear();
    if (!r.ok) return setError(r.error);
    setRepo(r.value);
    setTaskMode(isTask);
    setGoal(pastGoal ?? '');
    relist();
  }

  const counts = useMemo(() => {
    const c: Record<Owner, number> = { claude: 0, agy: 0 };
    plan?.subtasks.forEach((s: Subtask) => c[s.owner]++);
    return c;
  }, [plan]);

  const busy = stage === 'planning' || stage === 'running';
  return (
    <div className="shell">
      <Sidebar current={repo?.repo ?? null} refresh={listed} free={!busy} onNew={startNew} onOpen={open} />
      <div className="desk">
        <header className="bar">
          <span className="mark" aria-hidden>
            <i className="dot claude" />
            <i className="dot agy" />
          </span>
          <span className="name">Orchestrator</span>
          {repo && (
            <button className="repo" onClick={choose} title="Choose another project" disabled={stage === 'running' || stage === 'planning'}>
              {repo.repo.split('/').pop()} <span className="faint">· {repo.base}</span>
            </button>
          )}
          <ol className="steps" aria-label="Progress">
            {(['Goal', 'Plan', 'Run', 'Merge'] as const).map((label, i) => {
              const at = { start: 0, planning: 0, plan: 1, running: 2, merge: 3, done: 4 }[stage];
              return (
                <li key={label} className={i < at ? 'past' : i === at ? 'now' : ''}>
                  {label}
                </li>
              );
            })}
          </ol>
        </header>

        {error && (
          <p className="alert" role="alert" data-testid="error">
            {error}
          </p>
        )}

        {(stage === 'start' || stage === 'planning') && (
          <main className="goal">
            {checks && stage === 'start' && <Setup checks={checks} onRecheck={recheck} />}
            {!repo && !taskMode ? (
              <section className="intro">
                <h1>Two agents, one goal.</h1>
                <p>
                  Claude Code and Antigravity work side by side in separate copies of your project, then review each other. Nothing runs until you approve the
                  plan, and nothing merges until you say so.
                </p>
                <div className="choices">
                  <button className="primary" onClick={choose}>
                    Choose project folder
                  </button>
                  <button onClick={() => (setTaskMode(true), setRepoError(''))}>Just a task</button>
                </div>
                {repoError && (
                  <p className="alert inline" data-testid="repo-status">
                    {repoError}
                  </p>
                )}
              </section>
            ) : (
              <section className="compose">
                {repo ? (
                  <p className="ready" data-testid="repo-status" title={repo.repo}>
                    <span className="ok-dot" aria-hidden /> Ready: <b>{repo.repo.split('/').pop()}</b> on <code>{repo.base}</code>
                  </p>
                ) : (
                  <p className="task-note">
                    <button className="link" onClick={() => setTaskMode(false)} disabled={stage === 'planning'}>
                      ← Back
                    </button>{' '}
                    No project needed: this runs in a new folder in <code>~/Orchestrator/tasks</code>.
                  </p>
                )}
                <label htmlFor="goal">What should get done?</label>
                <textarea
                  id="goal"
                  rows={4}
                  value={goal}
                  placeholder={
                    taskMode
                      ? 'Write a script that renames my photos by the date they were taken'
                      : 'Add a settings page with a dark mode toggle, and tests for it'
                  }
                  onChange={(e) => setGoal(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && (e.metaKey || e.ctrlKey) && makePlan()}
                  disabled={stage === 'planning'}
                />
                <div className="row">
                  {stage === 'planning' ? <Working kind="planning" /> : <span className="faint">Claude plans it first, without changing anything. ⌘↵</span>}
                  <button className="primary" onClick={makePlan} disabled={!goal.trim() || !agentsReady || stage === 'planning'} hidden={stage === 'planning'}>
                    Make a plan
                  </button>
                </div>
              </section>
            )}
          </main>
        )}

        {plan && stage === 'plan' && (
          <main className="stage">
            <div className="stage-head">
              <div className="head-text">
                <p className="eyebrow">The plan</p>
                <Goal text={plan.goal} />
                <p className="faint summary">
                  {plan.subtasks.length} jobs: Claude takes {counts.claude}, Antigravity takes {counts.agy}. Each side reviews the other's work.
                </p>
              </div>
              <div className="actions">
                <button onClick={reset}>Cancel</button>
                <button className="primary" onClick={() => start()}>
                  Approve and start
                </button>
              </div>
            </div>
            <Lanes plan={plan} activity={{}} live={false} />
          </main>
        )}

        {plan && stage === 'running' && (
          <main className="stage">
            <div className="stage-head">
              <div className="head-text">
                <p className="eyebrow">Running side by side</p>
                <Goal text={plan.goal} />
                <Working kind="running" />
              </div>
              <div className="view-switch" role="group" aria-label="View">
                <button aria-pressed={view === 'board'} onClick={() => pickView('board')}>
                  Board
                </button>
                <button aria-pressed={view === 'office'} onClick={() => pickView('office')}>
                  Office
                </button>
              </div>
            </div>
            {notices.map((n) => (
              <p key={n} className="alert warn">
                {n}
              </p>
            ))}
            {view === 'office' ? <Office desks={desks} /> : <Lanes plan={plan} activity={activity} />}
            {gate && (
              <div className="gate" role="dialog" aria-label="Merge before the next wave">
                <p>
                  The next jobs build on <b>{gate.ids.join(', ')}</b>. Merge {gate.ids.length > 1 ? 'them' : 'it'} into <code>{plan.base}</code> now so they can
                  start?
                </p>
                <div className="actions">
                  <button onClick={() => (api.answerGate(gate.id, false), setGate(null))}>Stop here</button>
                  <button className="primary" onClick={() => (api.answerGate(gate.id, true), setGate(null))}>
                    Merge and continue
                  </button>
                </div>
              </div>
            )}
          </main>
        )}

        {plan && repo && stage === 'merge' && <MergeScreen repo={repo.repo} plan={plan} onMerge={merge} onResume={() => start(true)} />}

        {plan && stage === 'done' && (
          <main className="goal">
            <section className="intro">
              <h1 data-testid="done">{merged.length ? `Merged ${merged.join(', ')} into ${plan.base}.` : 'Nothing was merged.'}</h1>
              {taskMode && repo ? (
                <p data-testid="done-where">
                  Your files are in <code>{repo.repo}</code>.{' '}
                  <button className="link" onClick={() => api.showFolder(repo.repo)}>
                    Show in Finder
                  </button>
                </p>
              ) : (
                <p>
                  {merged.length ? 'Nothing was pushed. Push from your own Terminal when you are happy with it.' : 'The work stays on the orch/<id> branches.'}
                </p>
              )}
              <button className="primary" onClick={reset}>
                New goal
              </button>
            </section>
          </main>
        )}
        <Meters repo={repo?.repo ?? null} />
      </div>
    </div>
  );
}

/** Long goals are clamped to a few lines, with a toggle to read the whole thing. */
function Goal({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const long = text.length > 160;
  return (
    <div className="goal-text">
      <h2 className={long && !open ? 'clamped' : ''}>{text}</h2>
      {long && (
        <button className="link" onClick={() => setOpen(!open)}>
          {open ? 'Show less' : 'Show the whole goal'}
        </button>
      )}
    </div>
  );
}
