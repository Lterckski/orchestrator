import { useEffect, useMemo, useReducer, useState } from 'react';
import type { Plan, EngineEvent, Owner, Subtask, AgentCheck, ChatTurn } from '@orchestrator/engine';
import type { GoalNote, RepoInfo } from '../../preload/index';
import { Lanes } from './Lanes';
import { MergeScreen } from './MergeScreen';
import { Mark } from './Mark';
import { Meters } from './Meters';
import { Office } from './Office';
import { Setup } from './Setup';
import { Working } from './Working';
import { Sidebar } from './Sidebar';
import { Home, Chat, StopPlanning, loadChoices, type AgentChoices } from './Home';
import { deskReducer, emptyDesks } from './desks';

type Stage = 'start' | 'planning' | 'plan' | 'running' | 'merge' | 'done';

export function App() {
  const api = window.orchestrator;
  const [repo, setRepo] = useState<RepoInfo | null>(null);
  const [repoError, setRepoError] = useState('');
  // While a folder is being checked, no goal can be sent: it would run as a task in a new folder instead.
  const [checking, setChecking] = useState(false);
  const checkRepo = async (dir: string) => {
    setChecking(true);
    return api.checkRepo(dir).finally(() => setChecking(false));
  };
  const [goal, setGoal] = useState('');
  const [taskMode, setTaskMode] = useState(false);
  const [stage, setStage] = useState<Stage>('start');
  const [plan, setPlan] = useState<Plan | null>(null);
  /** The plan on screen was reopened from the sidebar. */
  const [past, setPast] = useState(false);
  const [error, setError] = useState('');
  const [activity, setActivity] = useState<Record<string, string>>({});
  const [notices, setNotices] = useState<string[]>([]);
  const [gate, setGate] = useState<{ id: number; ids: string[] } | null>(null);
  const [merged, setMerged] = useState<string[]>([]);
  const [checks, setChecks] = useState<AgentCheck[] | null>(null);
  const recheck = () => api.checkAgents().then(setChecks);
  useEffect(() => {
    recheck();
  }, []);
  const [listed, relist] = useReducer((n: number) => n + 1, 0);
  const [desks, deskEvent] = useReducer(deskReducer, undefined, emptyDesks);
  const [view, setView] = useState<'board' | 'office'>(() => (localStorage.getItem('view') === 'office' ? 'office' : 'board'));
  const [agents, setAgents] = useState<AgentChoices>(loadChoices);
  const pickAgents = (a: AgentChoices) => (setAgents(a), localStorage.setItem('agents', JSON.stringify(a)));
  const [chat, setChat] = useState<ChatTurn[]>([]);
  const [planner, setPlannerState] = useState<Owner>(() => (localStorage.getItem('planner') === 'agy' ? 'agy' : 'claude'));
  const setPlanner = (o: Owner) => (setPlannerState(o), localStorage.setItem('planner', o));
  /** One agent for everything, or null for both side by side. A plan already made keeps its own (plan.only). */
  const [only, setOnlyState] = useState<Owner | null>(() => {
    const o = localStorage.getItem('only');
    return o === 'claude' || o === 'agy' ? o : null;
  });
  const setOnly = (o: Owner | null) => (setOnlyState(o), o ? localStorage.setItem('only', o) : localStorage.removeItem('only'));
  // An agent that won't be used doesn't have to be installed.
  const needed = checks?.filter((c) => !only || c.agent === only);
  const agentsReady = !!needed && needed.every((c) => c.ok);
  const [edit, setEdit] = useState('');
  const [editing, setEditing] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [editNote, setEditNote] = useState<ChatTurn | null>(null);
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
    const r = await checkRepo(dir);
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
    if (!goal.trim() || !agentsReady || checking) return;
    setStage('planning');
    setError('');
    let dir = repo?.repo;
    if (!dir) {
      // No folder picked: the goal runs as a task in a new folder.
      setTaskMode(true);
      const t = await api.newTask(goal.trim());
      if (!t.ok) {
        setError(t.error);
        setStage('start');
        return;
      }
      setRepo(t.value);
      dir = t.value.repo;
    }
    const message = goal.trim();
    const r = await api.askPlanner(dir, message, { agents, planner, only: only ?? undefined, history: chat });
    relist();
    if (r.ok && !r.value) {
      setStage('start'); // stopped: the goal is still in the box
    } else if (r.ok && r.value && 'reply' in r.value) {
      // Not a coding goal: answer it and stay here, ready for the next message.
      setChat([...chat, { who: 'you', text: message }, { who: r.value.by, text: r.value.reply }]);
      setGoal('');
      setStage('start');
    } else if (r.ok) {
      if (!r.value || !('plan' in r.value)) return;
      setPlan(r.value.plan);
      setEditNote(null);
      setStage('plan');
    } else {
      setError(r.error);
      setStage('start');
    }
  }

  // Ask the planner to change the plan on screen. Main changes the plan it holds; a plain answer shows under the box.
  async function askEdit() {
    const message = edit.trim();
    if (!repo || !message || editing) return;
    setEditing(true);
    setError('');
    const r = await api.askPlanner(repo.repo, message, { agents, planner, history: chat, edit: true });
    setEditing(false);
    if (!r.ok) return setError(r.error);
    if (!r.value) return; // stopped
    setEdit('');
    if ('reply' in r.value) setEditNote({ who: r.value.by, text: r.value.reply });
    else {
      setPlan(r.value.plan);
      setEditNote(null);
    }
  }

  async function move(id: string, owner: Owner) {
    if (!repo) return;
    const r = await api.moveJob(repo.repo, id, owner);
    if (r.ok) setPlan({ ...r.value });
    else setError(r.error);
  }

  async function start(resume = false) {
    if (!repo || !plan) return;
    setStage('running');
    setStopping(false);
    setPast(false);
    setError('');
    deskEvent('reset');
    if (resume) setNotices([]);
    const r = await (resume ? api.resumeRun : api.startRun)(repo.repo, agents);
    if (r.ok) setPlan(r.value);
    else setError(r.error);
    setStage('merge');
  }

  function stopRun() {
    if (!repo) return;
    setStopping(true);
    setGate(null);
    api.stop(repo.repo);
  }

  async function merge(ids: string[]) {
    if (!repo || !plan) return;
    setError('');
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
    setChat([]);
    setEditNote(null);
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
    setPast(false);
    setPlan(null);
    setChat([]);
    setEditNote(null);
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

  /** Sidebar click: show that run as it was, or open the project (with the goal filled in, for a goal with no saved run). */
  async function openPast(path: string, isTask: boolean, note?: GoalNote) {
    if (!note?.run) return open(path, isTask, note?.goal);
    const r = await api.openRun(path, note.run);
    clear();
    if (!r.ok) return setError(r.error);
    setRepo({ repo: path, base: r.value.base, baseSha: r.value.baseSha });
    setTaskMode(isTask);
    setGoal('');
    setPlan(r.value);
    const started = r.value.subtasks.some((s) => s.status !== 'planned');
    setPast(started);
    setStage(started ? 'merge' : 'plan');
    relist();
  }

  async function open(path: string, isTask: boolean, pastGoal?: string) {
    const r = await checkRepo(path);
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
      <Sidebar current={repo?.repo ?? null} refresh={listed} free={!busy} onNew={startNew} onOpen={openPast} />
      <div className="desk">
        <header className="bar">
          <Mark size={20} />
          <span className="name">Cadre</span>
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
            <Home
              repo={repo}
              repoError={repoError}
              goal={goal}
              setGoal={setGoal}
              planning={stage === 'planning'}
              canPlan={agentsReady && !checking}
              onPlan={makePlan}
              onStop={repo ? () => api.stop(repo.repo) : undefined}
              onChooseFolder={choose}
              onOpenFolder={(path) => open(path, false, goal)}
              onNoFolder={() => (setRepo(null), setTaskMode(true), setRepoError(''))}
              choices={agents}
              setChoices={pickAgents}
              chat={chat}
              planner={planner}
              setPlanner={setPlanner}
              only={only}
              setOnly={setOnly}
            >
              {needed && stage === 'start' && <Setup checks={needed} onRecheck={recheck} />}
            </Home>
          </main>
        )}

        {plan && stage === 'plan' && (
          <main className="stage">
            <div className="stage-head">
              <div className="head-text">
                <p className="eyebrow">The plan</p>
                <Goal text={plan.goal} />
                <p className="faint summary">
                  {plan.only
                    ? `${plan.subtasks.length} jobs for ${plan.only === 'agy' ? 'Antigravity' : 'Claude'}. It also reviews them, each in a fresh read-only run.`
                    : `${plan.subtasks.length} jobs: Claude takes ${counts.claude}, Antigravity takes ${counts.agy}. Each side reviews the other's work.`}
                </p>
              </div>
              <div className="actions">
                <button onClick={reset}>Cancel</button>
                <button className="primary" onClick={() => start()} disabled={editing}>
                  Approve and start
                </button>
              </div>
            </div>
            <Lanes plan={plan} activity={{}} live={false} onMove={plan.only ? undefined : move} />
            <div className="plan-chat">
              {editNote && <Chat turns={[editNote]} />}
              <div className="row">
                <textarea
                  aria-label="Change the plan"
                  rows={1}
                  value={edit}
                  placeholder={`Ask for a change, like “merge t2 into t1”${plan.only ? '' : ' or “give the tests to Claude”'}`}
                  onChange={(e) => setEdit(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), askEdit())}
                  disabled={editing}
                />
                {editing ? (
                  <>
                    <Working kind="planning" />
                    <StopPlanning onStop={repo ? () => api.stop(repo.repo) : undefined} />
                  </>
                ) : (
                  <button onClick={askEdit} disabled={!edit.trim()}>
                    Change plan
                  </button>
                )}
              </div>
              {!plan.only && <p className="faint">Or drag a card to the other side to switch who does it.</p>}
            </div>
          </main>
        )}

        {plan && stage === 'running' && (
          <main className="stage">
            <div className="stage-head">
              <div className="head-text">
                <p className="eyebrow">{plan.only ? `Running with ${plan.only === 'agy' ? 'Antigravity' : 'Claude'} only` : 'Running side by side'}</p>
                <Goal text={plan.goal} />
                <Working kind="running" />
              </div>
              <div className="actions">
                <div className="view-switch" role="group" aria-label="View">
                  <button aria-pressed={view === 'board'} onClick={() => pickView('board')}>
                    Board
                  </button>
                  <button aria-pressed={view === 'office'} onClick={() => pickView('office')}>
                    Office
                  </button>
                </div>
                <button onClick={stopRun} disabled={stopping} title="Stops every running job. Finished jobs can still be merged; the rest go on hold.">
                  {stopping ? 'Stopping…' : 'Stop'}
                </button>
              </div>
            </div>
            {notices.map((n) => (
              <p key={n} className="alert warn">
                {n}
              </p>
            ))}
            {view === 'office' ? <Office desks={desks} plan={plan} /> : <Lanes plan={plan} activity={activity} />}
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

        {plan && repo && stage === 'merge' && (
          <MergeScreen
            key={plan.run}
            repo={repo.repo}
            plan={plan}
            onMerge={merge}
            onResume={() => start(true)}
            past={past ? { title: <Goal text={plan.goal} />, onAgain: () => open(repo.repo, taskMode, plan.goal), onClose: startNew } : undefined}
          />
        )}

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
                  {merged.length ? 'Nothing was pushed. Push from your own Terminal when you are happy with it.' : 'The work stays on its orch/ branches. Reopen this run from the sidebar to merge it later.'}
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
