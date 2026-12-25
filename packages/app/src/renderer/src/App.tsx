import { useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import type { AgentCheck, ChatTurn, Owner } from '@orchestrator/engine';
import type { JobEdit, SideGoal } from '../../preload/index';
import { nameOf } from './agents';
import { DoneScreen } from './DoneScreen';
import { Home, StopPlanning, loadChoices, type AgentChoices } from './Home';
import { finished } from './jobs';
import { Meters, useUsage } from './Meters';
import { emptyDraft, newPage, pageFrom, pagesReducer, type Draft, type Page, type View } from './pages';
import { PlanScreen, type PlanActions } from './PlanScreen';
import { ReviewScreen, type Tab } from './ReviewScreen';
import { RunScreen, type BoardView } from './RunScreen';
import { Setup } from './Setup';
import { SideIcon, Sidebar } from './Sidebar';
import { Ask } from './Ui';
import { Working } from './Working';

const VIEWS: { value: View; label: string }[] = [
  { value: 'plan', label: 'Plan' },
  { value: 'run', label: 'Run' },
  { value: 'review', label: 'Review' },
  { value: 'done', label: 'Done' },
];
let planned = 0;

export function App() {
  const api = window.orchestrator;
  // Every goal is a page that keeps going while another one is on screen. No current page means the start screen.
  const [pages, dispatch] = useReducer(pagesReducer, {});
  const [current, setCurrentState] = useState<string | null>(null);
  const at = useRef<string | null>(null); // the same, for code that waited for an agent
  const setCurrent = (key: string | null) => ((at.current = key), setCurrentState(key));
  const page = current ? pages[current] : undefined;
  const [picked, setPicked] = useState<string | null>(null);
  const [firstTab, setFirstTab] = useState<Tab>('changes');

  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [repoError, setRepoError] = useState('');
  // While a folder is being checked, no goal can be sent: it would run as a task in a new folder instead.
  const [checking, setChecking] = useState(false);

  const [checks, setChecks] = useState<AgentCheck[] | null>(null);
  const recheck = () => api.checkAgents().then(setChecks);
  useEffect(() => {
    recheck();
  }, []);
  const [listed, relist] = useReducer((n: number) => n + 1, 0);
  const { usage, read: readUsage } = useUsage(page?.repo ?? draft.repo?.repo ?? null);

  const [boardView, setBoardViewState] = useState<BoardView>(() => (localStorage.getItem('view') === 'office' ? 'office' : 'board'));
  const setBoardView = (v: BoardView) => (setBoardViewState(v), localStorage.setItem('view', v));
  const [side, setSideState] = useState(() => localStorage.getItem('sidebar') !== 'hidden');
  const setSide = (on: boolean) => (setSideState(on), localStorage.setItem('sidebar', on ? 'shown' : 'hidden'));
  const [agents, setAgents] = useState<AgentChoices>(loadChoices);
  const pickAgents = (a: AgentChoices) => (setAgents(a), localStorage.setItem('agents', JSON.stringify(a)));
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
  const [question, setQuestion] = useState<'stop' | 'discard' | null>(null);

  useEffect(() => {
    const offs = [
      api.onPlan(({ key, plan }) => (dispatch({ type: 'set', key, to: { plan } }), relist())),
      api.onGate(({ key, gate }) => (dispatch({ type: 'set', key, to: { gate } }), relist())),
      api.onEnd(({ key, plan }) => (dispatch({ type: 'end', key, plan }), relist())),
      api.onEvent(({ key, event }) => dispatch({ type: 'event', key, event })),
    ];
    return () => offs.forEach((off) => off());
  }, [api]);

  // Someone who signed in from Terminal shouldn't have to press anything when they come back.
  useEffect(() => {
    if (agentsReady || !checks) return;
    window.addEventListener('focus', recheck);
    return () => window.removeEventListener('focus', recheck);
  }, [agentsReady, checks]);

  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || document.querySelector('dialog[open]')) return;
      if (e.key === 'n') startNew();
      else if (e.key === '\\') setSide(!side);
      else if (e.key === '1' || e.key === '2') setBoardView(e.key === '1' ? 'board' : 'office');
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  });

  // ---- The start screen

  const show = (key: string, view?: View) => {
    if (view) dispatch({ type: 'set', key, to: { view } });
    setPicked(null);
    setFirstTab('changes');
    setQuestion(null);
    setCurrent(key);
  };
  function toStart(d: Draft) {
    setDraft(d);
    setRepoError('');
    setQuestion(null);
    setCurrent(null);
  }
  /** A new goal stays in the project you were in. */
  function startNew() {
    const keep = page && !page.isTask && page.repo ? { repo: page.repo, base: page.base, baseSha: '' } : !page && !draft.isTask ? draft.repo : null;
    toStart({ ...emptyDraft, repo: keep });
  }

  async function useFolder(dir: string, d: Draft) {
    toStart(d);
    setChecking(true);
    const r = await api.checkRepo(dir).finally(() => setChecking(false));
    if (r.ok) setDraft((x) => ({ ...x, repo: r.value, isTask: d.isTask }));
    else {
      setDraft((x) => ({ ...x, repo: null }));
      setRepoError(r.error);
    }
    relist();
  }

  async function chooseFolder(d: Draft) {
    const dir = await api.chooseRepo();
    if (dir) useFolder(dir, { ...d, isTask: false, error: '' });
  }

  async function plan() {
    const { goal, repo, isTask, chat } = draft;
    const message = goal.trim();
    if (!message || !agentsReady || checking) return;
    if (repo && Object.values(pages).some((p) => p.stage === 'planning' && !p.draft && p.repo === repo.repo)) return setDraft({ ...draft, error: 'Another goal is being planned in this project. Send this one when that plan is ready.' });
    const key = `planning ${++planned}`;
    dispatch({ type: 'put', page: newPage({ key, repo: repo?.repo ?? null, base: repo?.base ?? '', unsaved: repo?.unsaved, isTask: isTask || !repo, goal: message, planner: only ?? planner }) });
    show(key);
    setDraft(emptyDraft);

    /** No plan came out of it: the goal goes back in the box, now or when the user opens it again. */
    const back = (d: Draft) => {
      if (at.current !== key) return dispatch({ type: 'set', key, to: { draft: d } });
      dispatch({ type: 'drop', key });
      toStart(d);
    };
    const was: Draft = { goal: message, repo, isTask, chat, error: '' };
    let where = repo;
    if (!where) {
      // No folder picked: it is planned in a draft, and gets a task folder when the plan is approved.
      const t = await api.newTask(message);
      if (!t.ok) return back({ ...was, error: t.error });
      where = t.value;
      dispatch({ type: 'set', key, to: { repo: where.repo, base: where.base, unsaved: true } });
    }
    was.repo = where;
    was.isTask = isTask || !repo;
    const r = await api.askPlanner(where.repo, message, { agents, planner, only: only ?? undefined, history: chat });
    relist();
    if (!r.ok) return back({ ...was, error: r.error });
    if (!r.value) return back(was); // stopped
    if ('reply' in r.value) return back({ ...was, goal: '', chat: [...chat, { who: 'you', text: message }, { who: r.value.by, text: r.value.reply }] });
    const p = r.value.plan;
    const next = pageFrom({ key: `${where.repo}\n${p.run}`, repo: where.repo, unsaved: where.unsaved, plan: p, live: false, gate: null }, was.isTask);
    dispatch({ type: 'put', page: { ...next, planner: only ?? planner } });
    dispatch({ type: 'drop', key });
    if (at.current === key) show(next.key);
  }

  // ---- Opening something from the sidebar

  async function openRun(path: string, isTask: boolean, goal: SideGoal) {
    if (!goal.run) return useFolder(path, { ...emptyDraft, goal: goal.goal, isTask });
    const known = Object.values(pages).find((p) => p.plan?.run === goal.run && p.repo?.split('/').pop() === path.split('/').pop());
    if (known && known.stage === 'running') return show(known.key, known.gate ? 'run' : undefined);
    const r = await api.openRun(path, goal.run);
    if (!r.ok) return toStart({ ...emptyDraft, error: r.error });
    dispatch({ type: 'put', page: { ...pageFrom(r.value, isTask), planner: known?.planner ?? r.value.plan.only ?? 'claude' } });
    show(r.value.key);
  }

  function openPage(key: string) {
    const p = pages[key];
    if (!p?.draft) return show(key);
    dispatch({ type: 'drop', key });
    toStart(p.draft);
  }

  // ---- What can be done with the run on screen

  /** Start the plan, or some of its jobs again. The page follows along by its events. */
  async function go(p: Page, ids?: string[], owner?: Owner, message?: string) {
    if (!p.repo || !p.plan?.run) return;
    dispatch({ type: 'start', key: p.key });
    // Someone asking for a change or one more fix stays where they are. Anything else is a run to watch.
    const fix = message !== undefined || ids?.length === 1 && p.plan.subtasks.find((s) => s.id === ids[0])?.status === 'reviewed';
    if (!fix) dispatch({ type: 'set', key: p.key, to: { view: 'run' } });
    if (p.unsaved) {
      const kept = await api.keepTask(p.repo, p.plan.run);
      if (!kept.ok) return dispatch({ type: 'end', key: p.key, error: kept.error });
      const was = p.key;
      p = { ...pageFrom(kept.value, true), planner: p.planner, view: 'run' };
      dispatch({ type: 'put', page: p });
      dispatch({ type: 'start', key: p.key });
      dispatch({ type: 'drop', key: was });
      if (at.current === was) show(p.key);
    }
    const r = await (ids ? api.runAgain(p.repo!, p.plan!.run!, ids, owner ?? null, agents, message) : api.startRun(p.repo!, p.plan!.run!, agents));
    dispatch({ type: 'end', key: p.key, plan: r.ok ? r.value : undefined, error: r.ok ? '' : r.error });
    relist();
  }

  /** Change a job as the user asks: inside the run that is going, or as a new round. Answers what went wrong. */
  async function change(p: Page, id: string, message: string): Promise<string | void> {
    if (p.stage !== 'running') return void go(p, [id], undefined, message); // the page follows it, and shows its error
    const r = await api.askChange(p.repo!, p.plan!.run!, id, message);
    if (!r.ok) return r.error;
  }

  /** Give held jobs to the other agent: into the run that is going, or as a new round. */
  async function give(p: Page, ids: string[], owner: Owner) {
    if (p.stage !== 'running') return go(p, ids, owner);
    for (const id of ids) {
      const r = await api.handOver(p.repo!, p.plan!.run!, id, owner);
      dispatch({ type: 'set', key: p.key, to: r.ok ? { plan: r.value } : { error: r.error } });
    }
  }

  async function merge(p: Page, ids: string[]) {
    const r = await api.merge(p.repo!, p.plan!.run!, ids);
    if (r.ok) dispatch({ type: 'set', key: p.key, to: { plan: r.value, error: '', notes: [], view: 'done' } });
    else {
      // Jobs before a conflict are merged already, so show the run as it is now.
      const now = await api.openRun(p.repo!, p.plan!.run!);
      dispatch({ type: 'set', key: p.key, to: { error: r.error, ...(now.ok && { plan: now.value.plan }) } });
    }
    relist();
  }

  function stop(p: Page) {
    if (!p.repo) return;
    dispatch({ type: 'set', key: p.key, to: { stopping: true, gate: null } });
    api.stop(p.repo, p.plan?.run);
  }

  const planActions = (p: Page): PlanActions => {
    const [repo, run] = [p.repo!, p.plan!.run!];
    /** Show the changed plan, or hand back what went wrong. Null means the user said no. */
    const keep = (r: { ok: true; value: Page['plan'] } | { ok: false; error: string }) => {
      if (!r.ok) return r.error;
      if (!r.value) return 'The job was not changed.';
      dispatch({ type: 'set', key: p.key, to: { plan: { ...r.value }, error: '' } });
    };
    return {
      approve: () => go(p),
      discard: () => setQuestion('discard'),
      move: async (id, owner) => {
        const error = keep(await api.moveJob(repo, run, id, owner));
        if (error) dispatch({ type: 'set', key: p.key, to: { error } });
      },
      edit: async (id: string, job: JobEdit) => keep(await api.editJob(repo, run, id, job)),
      add: async (wave, job, owner) => keep(await api.addJob(repo, run, wave, job, owner)),
      remove: async (id) => keep(await api.removeJob(repo, run, id)),
      ask: async (message, history) => {
        const r = await api.askPlanner(repo, message, { agents, planner: p.planner, history, edit: run });
        if (!r.ok) return r;
        if (!r.value) return { ok: true, value: null };
        const by = p.plan!.only ?? p.planner;
        if ('reply' in r.value) return { ok: true, value: { who: r.value.by, text: r.value.reply } };
        dispatch({ type: 'set', key: p.key, to: { plan: r.value.plan } });
        return { ok: true, value: { who: by, text: 'I changed the plan.' } satisfies ChatTurn };
      },
      stopAsking: () => api.stop(repo),
    };
  };

  async function discard(p: Page) {
    setQuestion(null);
    const r = await api.discardPlan(p.repo!, p.plan!.run!);
    if (!r.ok) return dispatch({ type: 'set', key: p.key, to: { error: r.error } });
    dispatch({ type: 'drop', key: p.key });
    relist();
    startNew();
  }

  const planAgain = (p: Page) => useFolder(p.repo!, { ...emptyDraft, goal: p.goal, isTask: p.isTask });

  const run = page?.plan;
  /** Which stages of the run on screen there is something to see in. */
  const reached = (v: View) => {
    if (!page || !run) return v === 'plan';
    if (v === 'plan') return true;
    if (page.stage === 'plan') return false;
    if (v === 'done') return page.stage === 'finished' && run.subtasks.some((s) => s.status === 'merged');
    return v === 'run' || run.subtasks.some((s) => finished(s) || s.status === 'working') || page.stage === 'finished';
  };

  /** The stage the goal itself is in, whichever one is on screen. */
  const now: View = !page || !run || page.stage === 'planning' || page.stage === 'plan' ? 'plan' : page.stage === 'running' ? 'run' : run.subtasks.every((s) => s.status === 'merged') ? 'done' : 'review';

  return (
    <div className="shell">
      {side && (
        <Sidebar
          current={{ run: page?.plan?.run, path: page ? undefined : draft.repo?.repo }}
          currentKey={current}
          planning={Object.values(pages).filter((p) => p.stage === 'planning')}
          refresh={listed}
          onNew={startNew}
          onNewChat={() => toStart({ ...emptyDraft, isTask: true, goal: page ? '' : draft.goal })}
          onAddProject={() => chooseFolder(page ? emptyDraft : draft)}
          onOpenPage={openPage}
          onOpenRun={openRun}
          onOpenProject={(path) => useFolder(path, { ...emptyDraft, goal: page ? '' : draft.goal })}
          onHide={() => setSide(false)}
        >
          <Meters usage={usage} onRead={readUsage} />
        </Sidebar>
      )}
      <main className="main" key={current ?? 'start'}>
        {!page && !side && (
          <div className="top-left">
            <ShowSide onShow={() => setSide(true)} />
          </div>
        )}
        {!page && (
          <div className="center">
            {needed && !agentsReady ? (
              <Setup checks={needed} onRecheck={recheck} onOnly={setOnly} />
            ) : (
              <>
                {draft.error && (
                  <p className="alert" role="alert" data-testid="error">
                    {draft.error}
                  </p>
                )}
                <Home
                  repo={draft.repo}
                  repoError={repoError}
                  checking={checking}
                  goal={draft.goal}
                  setGoal={(goal) => setDraft((d) => ({ ...d, goal }))}
                  canPlan={agentsReady && !checking}
                  onPlan={plan}
                  onChooseFolder={() => chooseFolder(draft)}
                  onOpenFolder={(path) => useFolder(path, { ...draft, isTask: false, error: '' })}
                  onNoFolder={() => (setDraft((d) => ({ ...d, repo: null, isTask: true })), setRepoError(''))}
                  choices={agents}
                  setChoices={pickAgents}
                  chat={draft.chat}
                  planner={planner}
                  setPlanner={setPlanner}
                  only={only}
                  setOnly={setOnly}
                  usage={usage}
                />
              </>
            )}
          </div>
        )}

        {page && (
          <>
            <header className="page-head">
              {!side && <ShowSide onShow={() => setSide(true)} />}
              <div className="page-head-body">
                <Title text={page.goal} where={page.repo && !page.unsaved ? `${page.repo.split('/').pop()} · ${page.base}` : 'New task folder'} />
                <div className="stage-row">
                  <Stages view={page.view} now={now} reached={reached} onPick={(view) => dispatch({ type: 'set', key: page.key, to: { view } })} />
                  {page.stage === 'running' && (
                    <button onClick={() => setQuestion('stop')} disabled={page.stopping}>
                      {page.stopping ? 'Stopping…' : 'Stop'}
                    </button>
                  )}
                  {page.stage === 'planning' && <StopPlanning onStop={page.repo ? () => stop(page) : undefined} />}
                </div>
              </div>
            </header>
            {page.error && (
              <p className="alert" role="alert" data-testid="error">
                {page.error}
              </p>
            )}
            {page.stage === 'planning' ? (
              <div className="scroll planning">
                <p>{nameOf(page.planner)} is reading the project</p>
                <Working kind="planning" since={page.since} />
                <div className="cols" style={{ '--n': 2 } as React.CSSProperties} aria-hidden>
                  <div className="ghost-card" />
                  <div className="ghost-card" />
                  <div className="ghost-card" />
                </div>
              </div>
            ) : (
              run &&
              page.repo && (
                <>
                  {page.view === 'plan' && <PlanScreen key={page.key} plan={run} usage={usage} act={page.stage === 'plan' ? planActions(page) : null} />}
                  {page.view === 'run' && (
                    <RunScreen
                      page={page}
                      plan={run}
                      usage={usage}
                      view={boardView}
                      setView={setBoardView}
                      agents={agents}
                      onChange={(id, text) => change(page, id, text)}
                      onGive={(ids, owner) => give(page, ids, owner)}
                      onGate={(yes) => {
                        api.answerGate(page.gate!.id, yes);
                        dispatch({ type: 'set', key: page.key, to: { gate: null } });
                      }}
                      onLook={(id, tab = 'changes') => (setPicked(id), setFirstTab(tab), dispatch({ type: 'set', key: page.key, to: { view: 'review' } }))}
                    />
                  )}
                  {page.view === 'review' && (
                    <ReviewScreen
                      key={page.key}
                      page={page}
                      plan={run}
                      repo={page.repo}
                      usage={usage}
                      picked={picked}
                      first={firstTab}
                      setPicked={setPicked}
                      agents={agents}
                      onChange={(id, text) => change(page, id, text)}
                      onMerge={(ids) => merge(page, ids)}
                      onAgain={(ids, owner) => go(page, ids, owner)}
                      onBackToRun={() => dispatch({ type: 'set', key: page.key, to: { view: 'run' } })}
                      onLater={startNew}
                      onPlanAgain={() => planAgain(page)}
                    />
                  )}
                  {page.view === 'done' && <DoneScreen repo={page.repo} plan={run} isTask={page.isTask} onNew={startNew} onChange={() => dispatch({ type: 'set', key: page.key, to: { view: 'review' } })} onPlanAgain={() => planAgain(page)} />}
                </>
              )
            )}
          </>
        )}
      </main>
      {page && question === 'stop' && (
        <Ask
          title="Stop the run?"
          text="Finished jobs stay ready to review. The rest can be started again later."
          no="Keep going"
          yes="Stop the run"
          onNo={() => setQuestion(null)}
          onYes={() => (setQuestion(null), page.stage === 'running' && stop(page))}
        />
      )}
      {page && question === 'discard' && <Ask title="Discard this plan?" text="Nothing has been built yet, so only the plan goes away." no="Keep it" yes="Discard" onNo={() => setQuestion(null)} onYes={() => discard(page)} />}
    </div>
  );
}

const ShowSide = ({ onShow }: { onShow: () => void }) => (
  <button className="quiet small" onClick={onShow} aria-label="Show the sidebar" title="Show the sidebar (⌘\)">
    <SideIcon />
  </button>
);

/** The four stages as numbered steps on a line: ticked when behind the goal, filled when on screen. */
function Stages({ view, now, reached, onPick }: { view: View; now: View; reached: (v: View) => boolean; onPick: (v: View) => void }) {
  const at = VIEWS.findIndex((v) => v.value === now);
  return (
    <div className="stages" role="group" aria-label="Stages">
      {VIEWS.map(({ value, label }, i) => {
        const past = i < at || now === 'done';
        return (
          <button key={value} className={past ? 'past' : undefined} aria-pressed={value === view} aria-current={value === now ? 'step' : undefined} disabled={!reached(value)} onClick={() => onPick(value)}>
            <span className="step" aria-hidden>
              {past ? '✓' : i + 1}
            </span>
            {label}
          </button>
        );
      })}
    </div>
  );
}

/** The goal in two lines at a readable width. A longer one has a button that shows all of it. */
function Title({ text, where }: { text: string; where: string }) {
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);
  const ref = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const h = ref.current!;
    // Measured only while folded: opened, everything fits and the button to fold it has to stay.
    const measure = () => !h.classList.contains('open') && setCut(h.scrollHeight > h.clientHeight + 1);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(h);
    return () => watch.disconnect();
  }, [text, open]);
  return (
    <div className="page-title">
      <h1 ref={ref} id="goal" className={open ? 'open' : ''}>
        {text}
      </h1>
      <div className="page-meta">
        {cut && (
          <button className="small" aria-expanded={open} aria-controls="goal" onClick={() => setOpen(!open)}>
            {open ? 'Show less' : 'Show full goal'}
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
              <path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        )}
        <p className="faint">{where}</p>
      </div>
    </div>
  );
}
