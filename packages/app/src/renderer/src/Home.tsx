import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { AgentSettings, ChatTurn, Owner } from '@orchestrator/engine';
import type { ModelGroup, RepoInfo } from '../../preload/index';
import { Mark } from './Mark';
import { Working } from './Working';
import { Waveform } from './Voice';

export type AgentChoices = Partial<Record<Owner, AgentSettings>>;

type Option = { value: string; label: string };
const DEFAULT: Option = { value: '', label: 'Your default' };
const EFFORT_LABEL: Record<string, string> = { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max' };
const effortOptions = (efforts: string[]): Option[] => efforts.map((e) => ({ value: e, label: EFFORT_LABEL[e] ?? e }));
/** gemini-4-neon → Gemini 4 Neon, opus → Opus */
const pretty = (m: string) => m.replace(/(^|-)(\w)/g, (_, dash, c) => (dash ? ' ' : '') + c.toUpperCase());

/** The agents Cadre can start, with the models and effort levels each CLI accepts. agy's models come from `agy models`. */
const AGENTS: { id: Owner; name: string; models: ModelGroup[]; efforts: string[] }[] = [
  {
    id: 'claude',
    name: 'Claude',
    models: ['opus', 'sonnet', 'haiku', 'fable'].map((model) => ({ model, efforts: [] })),
    efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
  },
  { id: 'agy', name: 'Antigravity', models: [], efforts: ['low', 'medium', 'high'] },
];

/** Which model group a saved pick belongs to, and the effort baked into its name, if any. */
function selected(models: ModelGroup[], pick: AgentSettings): { group?: ModelGroup; baked?: string } {
  for (const g of models) {
    if (pick.model === g.model) return { group: g };
    const e = g.efforts.find((e) => pick.model === `${g.model}-${e}`);
    if (e) return { group: g, baked: e };
  }
  return {};
}

export function loadChoices(): AgentChoices {
  try {
    return JSON.parse(localStorage.getItem('agents') ?? '{}') as AgentChoices;
  } catch {
    return {};
  }
}

const greeting = () => {
  const h = new Date().getHours();
  return h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
};

type Props = {
  repo: RepoInfo | null;
  repoError: string;
  goal: string;
  setGoal: (g: string) => void;
  planning: boolean;
  canPlan: boolean;
  onPlan: () => void;
  /** Missing until the folder being planned in is known. */
  onStop?: () => void;
  onChooseFolder: () => void;
  onNoFolder: () => void;
  onOpenFolder: (path: string) => void;
  choices: AgentChoices;
  setChoices: (c: AgentChoices) => void;
  /** Messages so far, when the planner replied instead of planning. */
  chat: ChatTurn[];
  planner: Owner;
  setPlanner: (o: Owner) => void;
  /** One agent for everything, or null for both. */
  only: Owner | null;
  setOnly: (o: Owner | null) => void;
  children?: ReactNode;
};

/** Start screen: a greeting, one goal box, and below it the folder and each agent's model and effort. */
export function Home({
  repo,
  repoError,
  goal,
  setGoal,
  planning,
  canPlan,
  onPlan,
  onStop,
  onChooseFolder,
  onNoFolder,
  onOpenFolder,
  choices,
  setChoices,
  chat,
  planner,
  setPlanner,
  only,
  setOnly,
  children,
}: Props) {
  const api = window.orchestrator;
  const [agyModels, setAgyModels] = useState<ModelGroup[] | null>(null);
  // Only ask agy for its models when the user opens its picker.
  const loadAgyModels = () => agyModels ?? api.agyModels().then(setAgyModels);
  const box = useRef<HTMLTextAreaElement>(null);
  const [micNote, setMicNote] = useState('');
  const [listening, setListening] = useState(false);
  // macOS types what you say straight into the focused box. If Dictation is off, macOS offers to turn it on.
  // The same action stops it again, so the button toggles.
  const dictate = async () => {
    box.current?.focus();
    const ok = await api.dictate();
    setMicNote(ok ? '' : 'Voice typing needs macOS Dictation.');
    setListening(ok && !listening);
  };
  // Esc or sending also stops Dictation.
  const stopListening = () => {
    setListening(false);
    api.dictate();
  };
  useEffect(() => {
    if (planning && listening) stopListening();
  }, [planning]);
  type Imports = Awaited<ReturnType<typeof api.importable>>;
  const [imports, setImports] = useState<Imports | null>(null);
  const loadImports = () => api.importable().then(setImports);
  const ready = canPlan && !!goal.trim() && !planning;

  return (
    <section className="home">
      {children}
      {chat.length === 0 ? (
        <h1 className="greet">
          <Mark size={36} />
          {greeting()}
        </h1>
      ) : (
        <Chat turns={chat} />
      )}
      <div className="box">
        <textarea
          ref={box}
          id="goal"
          className={listening ? 'dictating' : undefined}
          aria-label="What should get done?"
          rows={3}
          value={goal}
          placeholder={listening ? 'Listening…' : 'What should get done?'}
          onChange={(e) => setGoal(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && listening) stopListening();
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && ready) onPlan();
          }}
          disabled={planning}
          autoFocus
        />
        <div className="box-foot">
          {planning ? <Working kind="planning" /> : listening ? <Waveform /> : <span className="faint">{micNote}</span>}
          <div className="mic-group" hidden={planning}>
            <button
              className={`mic quiet${listening ? ' on' : ''}`}
              aria-label="Voice typing"
              aria-pressed={listening}
              title={listening ? 'Stop voice typing' : 'Voice typing (macOS Dictation)'}
              onClick={dictate}
              disabled={planning}
            >
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
                <rect x="5.5" y="1.75" width="5" height="8" rx="2.5" fill={listening ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.4" />
                <path d="M3 7.5a5 5 0 0 0 10 0M8 12.5v2" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
              </svg>
            </button>
            <Popover label={null} ariaLabel="Voice typing options" align="end" disabled={planning} className="mic-more">
              {(close) => (
                <>
                  <button role="menuitem" onClick={() => (close(), api.dictationSettings())}>
                    Dictation settings… <span className="faint">Microphone, language and shortcut</span>
                  </button>
                  <p className="menu-note faint">What you say is turned into text by macOS. Cadre only sees how loud it is.</p>
                </>
              )}
            </Popover>
          </div>
          {planning ? (
            <StopPlanning onStop={onStop} />
          ) : (
            <button className="send primary" aria-label="Make a plan" title="Make a plan (⌘↵)" onClick={onPlan} disabled={!ready}>
              <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden>
                <path d="M7 12V2M2.5 6.5 7 2l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          )}
        </div>
      </div>

      <div className="under">
        <Popover
          label={
            repo ? (
              <span data-testid="repo-status" title={repo.repo}>
                <span className="ok-dot" aria-hidden /> {repo.repo.split('/').pop()} <span className="faint">{repo.base}</span>
              </span>
            ) : (
              'Project or folder'
            )
          }
          ariaLabel={repo ? `Project or folder: ${repo.repo.split('/').pop()} on ${repo.base}` : undefined}
          disabled={planning}
          onOpen={loadImports}
        >
          {(close) => (
            <>
              <button role="menuitem" onClick={() => (close(), onChooseFolder())}>
                Choose project folder
              </button>
              <button role="menuitem" onClick={() => (close(), onNoFolder())}>
                Just a task <span className="faint">New folder in ~/Orchestrator/tasks</span>
              </button>
              {(
                [
                  ['claude', 'From Claude Code'],
                  ['agy', 'From Antigravity'],
                ] as const
              ).map(([from, title]) => {
                const list = (imports?.[from] ?? []).filter((p) => p.path !== repo?.repo);
                return (
                  list.length > 0 && (
                    <div key={from} role="group" aria-label={title} className="menu-section">
                      <p className="menu-head">
                        <i className={`dot ${from}`} aria-hidden /> {title}
                      </p>
                      {list.map((p) => (
                        <button key={p.path} role="menuitem" title={p.path} onClick={() => (close(), onOpenFolder(p.path))}>
                          {p.name}
                        </button>
                      ))}
                    </div>
                  )
                );
              })}
            </>
          )}
        </Popover>
        <div className="agents">
          <Popover
            align="end"
            ariaLabel={`Works with ${only ? `${only === 'agy' ? 'Antigravity' : 'Claude'} only` : 'both agents'}`}
            disabled={planning}
            label={only ? `${only === 'agy' ? 'Antigravity' : 'Claude'} only` : 'Both agents'}
          >
            {(close) => (
              <>
                <p className="menu-title">Who does the work</p>
                {(
                  [
                    [null, 'Both, side by side'],
                    ['claude', 'Claude only'],
                    ['agy', 'Antigravity only'],
                  ] as const
                ).map(([id, name]) => (
                  <button key={name} role="menuitemradio" aria-checked={only === id} onClick={() => (setOnly(id), close())}>
                    {id && <i className={`dot ${id}`} aria-hidden />} {name}
                    {only === id && <Tick />}
                  </button>
                ))}
                <p className="menu-foot faint">With one agent, it plans, does the jobs and reviews them itself. The other one gets no work.</p>
              </>
            )}
          </Popover>
          {!only && (
            <Popover
              align="end"
              ariaLabel={`Plans with ${planner === 'agy' ? 'Antigravity' : 'Claude Code'}`}
              disabled={planning}
              label={
                <>
                  <span className="faint">Plans with</span> <i className={`dot ${planner}`} aria-hidden /> {planner === 'agy' ? 'Antigravity' : 'Claude'}
                </>
              }
            >
              {(close) => (
                <>
                  <p className="menu-title">Who writes the plan</p>
                  {(
                    [
                      ['claude', 'Claude Code'],
                      ['agy', 'Antigravity'],
                    ] as const
                  ).map(([id, name]) => (
                    <button key={id} role="menuitemradio" aria-checked={planner === id} onClick={() => (setPlanner(id), close())}>
                      <i className={`dot ${id}`} aria-hidden /> {name}
                      {planner === id && <Tick />}
                    </button>
                  ))}
                  <p className="menu-foot faint">It reads your project without changing anything, with the model and effort you picked for it.</p>
                </>
              )}
            </Popover>
          )}
          {AGENTS.filter((a) => !only || a.id === only).map((a) => {
            const models = a.id === 'agy' ? (agyModels ?? []) : a.models;
            const pick = choices[a.id] ?? {};
            const save = (next: AgentSettings) => setChoices({ ...choices, [a.id]: next });
            const { group, baked } = selected(models, pick);
            // A model whose names carry the effort (gemini-4-neon-high) takes its effort from the name, so no separate --effort.
            const efforts = group?.efforts.length ? effortOptions(group.efforts) : [DEFAULT, ...effortOptions(a.efforts)];
            const effortNow = group?.efforts.length ? baked : (pick.effort ?? '');
            const pickModel = (g?: ModelGroup) => {
              if (!g) return save({ effort: pick.effort });
              if (!g.efforts.length) return save({ model: g.model, effort: group?.efforts.length ? undefined : pick.effort });
              const keep = baked ?? pick.effort;
              const e = keep && g.efforts.includes(keep) ? keep : g.efforts.includes('medium') ? 'medium' : g.efforts[0];
              save({ model: `${g.model}-${e}` });
            };
            const pickEffort = (e: string) => (group?.efforts.length ? save({ model: `${group.model}-${e}` }) : save({ ...pick, effort: e || undefined }));
            const modelOptions: { key: string; label: string; on: boolean; g?: ModelGroup }[] = [
              { key: '', label: DEFAULT.label, on: !pick.model },
              ...models.map((g) => ({ key: g.model, label: pretty(g.model), on: group === g, g })),
            ];
            return (
              <Popover
                key={a.id}
                align="end"
                ariaLabel={`${a.name} model and effort`}
                onOpen={a.id === 'agy' ? loadAgyModels : undefined}
                disabled={planning}
                label={
                  <>
                    <i className={`dot ${a.id}`} aria-hidden /> {a.name}
                  </>
                }
              >
                {() => (
                  <>
                    <p className="menu-title">{a.name}</p>
                    <div className="menu-cols">
                      <div role="group" aria-label="Model">
                        <p className="menu-head">Model</p>
                        {modelOptions.map((m) => (
                          <button key={m.key} role="menuitemradio" aria-checked={m.on} onClick={() => pickModel(m.g)}>
                            {m.label}
                            {m.on && <Tick />}
                          </button>
                        ))}
                        {a.id === 'agy' && !agyModels && <p className="menu-note faint">Loading models…</p>}
                      </div>
                      <div role="group" aria-label="Effort">
                        <p className="menu-head">Effort</p>
                        {efforts.map((e) => (
                          <button key={e.value} role="menuitemradio" aria-checked={effortNow === e.value} onClick={() => pickEffort(e.value)}>
                            {e.label}
                            {effortNow === e.value && <Tick />}
                          </button>
                        ))}
                      </div>
                    </div>
                    <p className="menu-foot faint">
                      Your default is what <code>{a.id}</code> uses when you run it in Terminal.
                    </p>
                  </>
                )}
              </Popover>
            );
          })}
        </div>
      </div>
      {repoError && (
        <p className="alert inline" data-testid="repo-status">
          {repoError}
        </p>
      )}
    </section>
  );
}

/** Sits where the send button was while the planner works. */
export function StopPlanning({ onStop }: { onStop?: () => void }) {
  return (
    <button className="send primary" aria-label="Stop planning" title="Stop planning" onClick={onStop} disabled={!onStop}>
      <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden>
        <rect x="2.5" y="2.5" width="9" height="9" rx="2" fill="currentColor" />
      </svg>
    </button>
  );
}

/** The conversation so far: your messages on the right, the planner's on the left. */
export function Chat({ turns }: { turns: ChatTurn[] }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Braces matter: newer Chromium returns a promise from scrollIntoView, and React would call it on unmount.
    end.current?.scrollIntoView({ block: 'end' });
  }, [turns.length]);
  return (
    <div className="chat" aria-label="Conversation" role="log">
      {turns.map((t, i) => (
        <div key={i} className={`bubble ${t.who}`} data-testid={`chat-${t.who}`}>
          {t.who !== 'you' && (
            <span className="by">
              <i className={`dot ${t.who}`} aria-hidden /> {t.who === 'agy' ? 'Antigravity' : 'Claude'}
            </span>
          )}
          {t.text}
        </div>
      ))}
      <div ref={end} />
    </div>
  );
}

/** A quiet text button that opens a small menu above or below it. Closes on Escape or a click outside. */
function Popover({
  label,
  ariaLabel,
  align = 'start',
  disabled,
  onOpen,
  className,
  children,
}: {
  className?: string;
  label: ReactNode;
  ariaLabel?: string;
  align?: 'start' | 'end';
  disabled?: boolean;
  onOpen?: () => void;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => (document.removeEventListener('mousedown', away), document.removeEventListener('keydown', esc));
  }, [open]);
  return (
    <div className={`popover${className ? ' ' + className : ''}`} ref={ref}>
      <button
        className="quiet"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => (!open && onOpen?.(), setOpen(!open))}
      >
        {label}
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
          <path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && (
        <div className={`menu ${align}`} role="menu">
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

const Tick = () => (
  <svg className="check" width="12" height="12" viewBox="0 0 12 12" aria-hidden>
    <path d="M2.5 6.5 5 9l4.5-6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
