import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { AgentSettings, Owner } from '@orchestrator/engine';
import type { RepoInfo } from '../../preload/index';
import { Working } from './Working';

export type AgentChoices = Partial<Record<Owner, AgentSettings>>;

type Option = { value: string; label: string };
const DEFAULT: Option = { value: '', label: 'Your default' };

/** The agents Cadre can start, with the models and effort levels each CLI accepts. agy's models come from `agy models`. */
const AGENTS: {
  id: Owner;
  name: string;
  models: Option[];
  efforts: Option[];
}[] = [
  {
    id: 'claude',
    name: 'Claude',
    models: [
      DEFAULT,
      ...['opus', 'sonnet', 'haiku', 'fable'].map((m) => ({
        value: m,
        label: m[0].toUpperCase() + m.slice(1),
      })),
    ],
    efforts: [
      DEFAULT,
      { value: 'low', label: 'Low' },
      { value: 'medium', label: 'Medium' },
      { value: 'high', label: 'High' },
      { value: 'xhigh', label: 'Extra high' },
      { value: 'max', label: 'Max' },
    ],
  },
  {
    id: 'agy',
    name: 'Antigravity',
    models: [DEFAULT],
    efforts: [DEFAULT, { value: 'low', label: 'Low' }, { value: 'medium', label: 'Medium' }, { value: 'high', label: 'High' }],
  },
];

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
  onChooseFolder: () => void;
  onNoFolder: () => void;
  choices: AgentChoices;
  setChoices: (c: AgentChoices) => void;
  children?: ReactNode;
};

/** Start screen: a greeting, one goal box, and below it the folder and each agent's model and effort. */
export function Home({ repo, repoError, goal, setGoal, planning, canPlan, onPlan, onChooseFolder, onNoFolder, choices, setChoices, children }: Props) {
  const api = window.orchestrator;
  const [agyModels, setAgyModels] = useState<Option[] | null>(null);
  // Only ask agy for its models when the user opens its picker.
  const loadAgyModels = () => agyModels ?? api.agyModels().then((ms) => setAgyModels(ms.map((m) => ({ value: m, label: m }))));
  const ready = canPlan && !!goal.trim() && !planning;

  return (
    <section className="home">
      {children}
      <h1 className="greet">
        <span className="mark big" aria-hidden>
          <i className="dot claude" />
          <i className="dot agy" />
        </span>
        {greeting()}
      </h1>
      <div className="box">
        <textarea
          id="goal"
          aria-label="What should get done?"
          rows={3}
          value={goal}
          placeholder="What should get done?"
          onChange={(e) => setGoal(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && (e.metaKey || e.ctrlKey) && ready && onPlan()}
          disabled={planning}
          autoFocus
        />
        <div className="box-foot">
          {planning ? <Working kind="planning" /> : <span />}
          <button className="send primary" aria-label="Make a plan" title="Make a plan (⌘↵)" onClick={onPlan} disabled={!ready} hidden={planning}>
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden>
              <path d="M7 12V2M2.5 6.5 7 2l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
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
        >
          {(close) => (
            <>
              <button role="menuitem" onClick={() => (close(), onChooseFolder())}>
                Choose project folder
              </button>
              <button role="menuitem" onClick={() => (close(), onNoFolder())}>
                Just a task <span className="faint">New folder in ~/Orchestrator/tasks</span>
              </button>
            </>
          )}
        </Popover>
        <div className="agents">
          {AGENTS.map((a) => {
            const models = a.id === 'agy' ? [DEFAULT, ...(agyModels ?? [])] : a.models;
            const pick = choices[a.id] ?? {};
            const set = (k: keyof AgentSettings, v: string) =>
              setChoices({
                ...choices,
                [a.id]: { ...pick, [k]: v || undefined },
              });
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
                        {models.map((m) => (
                          <button key={m.value} role="menuitemradio" aria-checked={(pick.model ?? '') === m.value} onClick={() => set('model', m.value)}>
                            {m.label}
                            {(pick.model ?? '') === m.value && <Tick />}
                          </button>
                        ))}
                        {a.id === 'agy' && !agyModels && <p className="menu-note faint">Loading models…</p>}
                      </div>
                      <div role="group" aria-label="Effort">
                        <p className="menu-head">Effort</p>
                        {a.efforts.map((e) => (
                          <button key={e.value} role="menuitemradio" aria-checked={(pick.effort ?? '') === e.value} onClick={() => set('effort', e.value)}>
                            {e.label}
                            {(pick.effort ?? '') === e.value && <Tick />}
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

/** A quiet text button that opens a small menu above or below it. Closes on Escape or a click outside. */
function Popover({
  label,
  ariaLabel,
  align = 'start',
  disabled,
  onOpen,
  children,
}: {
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
    <div className="popover" ref={ref}>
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
