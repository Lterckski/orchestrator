import { useEffect, useRef, useState } from 'react';
import type { AgentSettings, ChatTurn, Owner } from '@orchestrator/engine';
import type { ModelGroup, RepoInfo, Usage } from '../../preload/index';
import { Mark } from './Mark';
import { Popover, Prose, Segments } from './Ui';
import { AGENTS, backAt, nameOf, otherOf, teamOf } from './agents';
import { Waveform } from './Voice';

export type AgentChoices = Partial<Record<Owner, AgentSettings>>;

const EFFORTS: Record<Owner, string[]> = { claude: ['low', 'medium', 'high', 'xhigh', 'max'], agy: ['low', 'medium', 'high'] };
const EFFORT_LABEL: Record<string, string> = { '': 'Default', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra', max: 'Max' };
const CLAUDE_MODELS: ModelGroup[] = ['opus', 'sonnet', 'haiku', 'fable'].map((model) => ({ model, efforts: [] }));
/** gemini-4-neon → Gemini 4 Neon, opus → Opus */
const pretty = (m: string) => m.replace(/(^|-)(\w)/g, (_, dash, c) => (dash ? ' ' : '') + c.toUpperCase());

/** Shown until there is a first run. */
const EXAMPLES = ['Find a bug and fix it', 'Add tests where there are none', 'Bring the README up to date'];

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
  /** The chosen folder can't be used, and why. */
  repoError: string;
  checking: boolean;
  goal: string;
  setGoal: (g: string) => void;
  canPlan: boolean;
  onPlan: () => void;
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
  usage: Usage | null;
};

/** Start screen: a greeting, one goal box, and in it the folder and the agents' settings. */
export function Home({ repo, repoError, checking, goal, setGoal, canPlan, onPlan, onChooseFolder, onNoFolder, onOpenFolder, choices, setChoices, chat, planner, setPlanner, only, setOnly, usage }: Props) {
  const api = window.orchestrator;
  const [agyModels, setAgyModels] = useState<ModelGroup[] | null>(null);
  // Only ask agy for its models when the user opens the settings.
  const loadAgyModels = () => only !== 'claude' && !agyModels && api.agyModels().then(setAgyModels);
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
  type Imports = Awaited<ReturnType<typeof api.importable>>;
  const [imports, setImports] = useState<Imports | null>(null);
  const loadImports = () => api.importable().then(setImports);
  const ready = canPlan && !!goal.trim();
  const send = () => {
    if (!ready) return;
    if (listening) stopListening();
    onPlan();
  };
  const shown = repo?.unsaved ? null : repo;
  const folder = shown?.repo.split('/').pop();
  const plans = only ?? planner;
  const out = backAt(usage, plans);

  return (
    <section className="home">
      {chat.length === 0 ? (
        <h1 className="greet serif">
          <Mark size={36} />
          {greeting()}
        </h1>
      ) : (
        <Chat turns={chat} />
      )}
      <div className="box">
        <textarea
          ref={box}
          className={listening ? 'dictating' : undefined}
          aria-label="Your goal"
          rows={3}
          value={goal}
          placeholder={listening ? 'Listening…' : chat.length ? 'Reply' : 'What should we build?'}
          onChange={(e) => setGoal(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && listening) stopListening();
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
          autoFocus
        />
        <div className="box-foot">
          <Popover
            label={
              <span data-testid="repo-status" title={shown?.repo ?? 'Cadre makes a new folder in ~/Orchestrator/tasks'}>
                <FolderIcon /> {checking ? 'Checking the folder…' : shown ? `${folder} · ${shown.base}` : 'New task folder'}
              </span>
            }
            ariaLabel={shown ? `Project or folder: ${folder} on ${shown.base}` : 'Project or folder: new task folder'}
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
          <Popover menu={false} className="settings" ariaLabel="Agent settings" onOpen={loadAgyModels} label={only ? `${nameOf(only)} only` : `${nameOf(planner)} plans`}>
            {() => (
              <>
                <div className="setting">
                  <span>Who works</span>
                  <Segments label="Who works" value={only ?? 'both'} onPick={(v) => setOnly(v === 'both' ? null : v)} options={[{ value: 'both', label: 'Both' }, ...AGENTS.map((a) => ({ value: a.id, label: `${a.name} only` }))]} />
                </div>
                {!only && (
                  <div className="setting">
                    <span>Who plans</span>
                    <Segments label="Who plans" value={planner} onPick={setPlanner} options={AGENTS.map((a) => ({ value: a.id, label: a.name }))} />
                  </div>
                )}
                {teamOf(only).map((a) => (
                  <AgentSetting key={a.id} id={a.id} models={a.id === 'agy' ? agyModels : CLAUDE_MODELS} pick={choices[a.id] ?? {}} save={(next) => setChoices({ ...choices, [a.id]: next })} />
                ))}
                {only && <p className="faint">{nameOf(only)} plans, does the jobs and reviews them itself.</p>}
              </>
            )}
          </Popover>
          {listening ? <Waveform /> : <span className="faint grow">{micNote}</span>}
          <div className="mic-group">
            <button className={`mic quiet${listening ? ' on' : ''}`} aria-label="Voice typing" aria-pressed={listening} title={listening ? 'Stop voice typing' : 'Voice typing (macOS Dictation)'} onClick={dictate}>
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
                <rect x="5.5" y="1.75" width="5" height="8" rx="2.5" fill={listening ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.4" />
                <path d="M3 7.5a5 5 0 0 0 10 0M8 12.5v2" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
              </svg>
            </button>
            <Popover label={null} ariaLabel="Voice typing options" align="end" className="mic-more">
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
          <button className="primary" onClick={send} disabled={!ready}>
            {chat.length ? 'Send' : 'Plan it'}
          </button>
        </div>
      </div>
      <div className="under">
        {repoError ? (
          <p className="warn" data-testid="repo-error" role="alert">
            {repoError}
            <br />
            You can still plan this goal: it gets a new task folder.
          </p>
        ) : out ? (
          <p className="warn">
            {nameOf(plans)} is out until {out}.{' '}
            {!only && (
              <button className="link" onClick={() => setPlanner(otherOf(planner))}>
                Plan with {nameOf(otherOf(planner))}
              </button>
            )}
          </p>
        ) : (
          !goal &&
          !chat.length && (
            <div className="examples">
              {EXAMPLES.map((x) => (
                <button key={x} className="quiet" onClick={() => (setGoal(x), box.current?.focus())}>
                  {x}
                </button>
              ))}
            </div>
          )
        )}
      </div>
    </section>
  );
}

/** One agent's model and effort. "Default" is what its command uses when you run it in Terminal, except that Antigravity builds with less thinking (settingsFor in the engine). */
function AgentSetting({ id, models, pick, save }: { id: Owner; models: ModelGroup[] | null; pick: AgentSettings; save: (s: AgentSettings) => void }) {
  const name = nameOf(id);
  const { group, baked } = selected(models ?? [], pick);
  // A model whose names carry the effort (gemini-4-neon-high) takes its effort from the name, so no separate --effort.
  const inName = !!group?.efforts.length;
  const pickModel = (g?: ModelGroup) => {
    if (!g) return save({ effort: inName ? undefined : pick.effort });
    if (!g.efforts.length) return save({ model: g.model, effort: inName ? undefined : pick.effort });
    const keep = baked ?? pick.effort;
    const e = keep && g.efforts.includes(keep) ? keep : g.efforts.includes('medium') ? 'medium' : g.efforts[0];
    save({ model: `${g.model}-${e}` });
  };
  const pickEffort = (e: string) => (inName ? save({ model: `${group!.model}-${e}` }) : save({ ...pick, effort: e || undefined }));
  return (
    <div className="agent-setting">
      <div className="setting">
        <span>
          <i className={`dot ${id}`} aria-hidden /> {name}
        </span>
        <select aria-label={`${name} model`} value={group?.model ?? pick.model ?? ''} onChange={(e) => pickModel(models?.find((g) => g.model === e.target.value))}>
          <option value="">Default model</option>
          {!models && <option disabled>Loading models…</option>}
          {pick.model && !group && <option value={pick.model}>{pretty(pick.model)}</option>}
          {models?.map((g) => (
            <option key={g.model} value={g.model}>
              {pretty(g.model)}
            </option>
          ))}
        </select>
      </div>
      <div className="setting">
        <span className="faint">Effort</span>
        <Segments label={`${name} effort`} value={inName ? (baked ?? '') : (pick.effort ?? '')} onPick={pickEffort} options={(inName ? group!.efforts : ['', ...EFFORTS[id]]).map((e) => ({ value: e, label: EFFORT_LABEL[e] ?? e }))} />
      </div>
      {id === 'agy' && !pick.model && !pick.effort && <p className="faint small-text">Default thinks less when it builds, and fully when it reviews.</p>}
    </div>
  );
}

export const FolderIcon = () => (
  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
    <path d="M1.5 4.5v8a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1v-6a1 1 0 0 0-1-1H8L6.5 3.5h-4a1 1 0 0 0-1 1z" />
  </svg>
);

/** Sits where the send button was while the planner works. */
export function StopPlanning({ onStop, label = 'Stop planning' }: { onStop?: () => void; label?: string }) {
  return (
    <button className="send primary" aria-label={label} title={label} onClick={onStop} disabled={!onStop}>
      <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden>
        <rect x="2.5" y="2.5" width="9" height="9" rx="2" fill="currentColor" />
      </svg>
    </button>
  );
}

/** The conversation so far: your messages on the right, the agents' on the left. A note is a small line under a message. */
export function Chat<T extends ChatTurn>({ turns, note }: { turns: T[]; note?: (t: T) => string }) {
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
              <i className={`dot ${t.who}`} aria-hidden /> {nameOf(t.who)}
            </span>
          )}
          {t.who === 'you' ? t.text : <Prose text={t.text} />}
          {note?.(t) && <span className="faint block">{note(t)}</span>}
        </div>
      ))}
      <div ref={end} />
    </div>
  );
}
