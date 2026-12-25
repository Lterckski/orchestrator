import { useEffect, useState } from 'react';
import type { Plan, RunTurn, Subtask } from '@orchestrator/engine';
import type { RunChatState } from '../../preload/index';
import { nameOf } from './agents';
import type { Desks } from './desks';
import { Chat, StopPlanning } from './Home';
import { newAsks, onNow } from './jobs';
import type { AgentChoices } from './Home';
import { Segments } from './Ui';
import { Working } from './Working';

type Mode = 'question' | 'change';
type Props = {
  id: string;
  repo: string;
  plan: Plan;
  desks: Desks;
  agents: AgentChoices;
  /** The job it is about. Without one, the whole run. */
  job?: Subtask;
  /** Lets the user pick the job here, where no job is open. */
  onJob?: (id: string | null) => void;
  first: Mode;
  /** Ask for a change to a job. Answers an error, or nothing when it is on its way. */
  onChange: (id: string, text: string) => Promise<string | void>;
};

/** A message box under a run: ask something on the side while the jobs go on, or ask for a change to one of them. */
export function RunChat({ id, repo, plan, desks, agents, job, onJob, first, onChange }: Props) {
  const api = window.orchestrator;
  const run = plan.run ?? '';
  const [mode, setMode] = useState<Mode>(first);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [chat, setChat] = useState<RunChatState>({ turns: [], asking: null, failed: null });
  useEffect(() => {
    let open = true;
    const show = (c: RunChatState) => {
      if (!open) return;
      setChat(c);
      // What wasn't sent goes back in the box, unless something new is in it.
      if (c.failed && (onJob || c.failed.job === job?.id)) (setError(c.failed.error), setText((t) => t || c.failed!.text));
    };
    api.readChat(repo, run).then(show);
    const off = api.onChat(({ key, chat }) => key === id && show(chat));
    return () => ((open = false), off());
  }, [id, repo, run]);

  const change = mode === 'change';
  // A question can start with /btw, whatever is picked.
  const aside = /^\/btw\b\s*/i;
  const asks = !change || aside.test(text.trim());
  const ready = !!text.trim().replace(aside, '') && (asks ? !chat.asking : !!job);

  async function send() {
    const message = text.trim();
    if (!ready) return;
    setError('');
    setText('');
    if (asks) return api.askRun(repo, run, message.replace(aside, ''), job?.id ?? null, agents);
    const e = await onChange(job!.id, message);
    if (e) (setError(e), setText((t) => t || message));
  }

  const turns: RunTurn[] = [...chat.turns, ...(chat.asking ? [{ who: 'you' as const, ...chat.asking }] : [])].filter((t) => onJob || t.job === job?.id);
  const title = (jobId?: string) => plan.subtasks.find((s) => s.id === jobId)?.title;
  const note = (t: RunTurn) => {
    if (t.who !== 'you') return '';
    const about = onJob && t.job ? `“${title(t.job)}”` : '';
    return [about, t.change ? sayChange(t, plan, desks) : ''].filter(Boolean).join(' · ');
  };
  return (
    <section className="ask-bar run-chat" aria-label="Chat about this run">
      {turns.length > 0 && <Chat turns={turns} note={note} />}
      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
      {chat.asking && (
        <div className="row answering">
          <Working kind="answering" since={chat.asking.since} />
          <StopPlanning label="Stop answering" onStop={() => api.stopAnswer(repo, run)} />
        </div>
      )}
      <div className="row">
        <Segments
          label="What to send"
          value={mode}
          onPick={setMode}
          options={[
            { value: 'question', label: 'Question' },
            { value: 'change', label: 'Change' },
          ]}
        />
        {onJob && (
          <select aria-label="About" value={job?.id ?? ''} onChange={(e) => onJob(e.target.value || null)}>
            <option value="" disabled={change}>
              {change ? 'Pick a job' : 'The whole run'}
            </option>
            {plan.subtasks.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>
        )}
        <textarea
          aria-label={change ? 'Ask for a change' : 'Ask a question'}
          rows={1}
          value={text}
          placeholder={change ? (job?.status === 'merged' ? 'What should change? It becomes a new job on top of the merged work.' : 'What should change in this job?') : 'Ask anything. The jobs keep going.'}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && (e.preventDefault(), send())}
        />
        <button onClick={send} disabled={!ready}>
          Send
        </button>
      </div>
    </section>
  );
}

/** What became of a change the user asked for. */
function sayChange(t: RunTurn, plan: Plan, desks: Desks): string {
  // A change to merged work is made by a job that comes after it.
  const jobs = plan.subtasks.filter((x) => x.id === t.job || x.after === t.job).reverse();
  const s = jobs.find((x) => x.asks?.some((a) => a.text === t.text));
  const ask = [...(s?.asks ?? [])].reverse().find((a) => a.text === t.text);
  if (!s || !ask) return 'Not made';
  const who = nameOf(s.owner);
  if (s.id !== t.job) {
    if (s.status === 'merged') return 'Made and merged';
    if (ask.done && s.status === 'reviewed') return 'Made as a new job, ready for you to look at';
    if (s.status === 'working' && !ask.done && ask === s.asks![0]) return `${who} is making this change as a new job`;
  }
  if (ask.done) return s.status === 'working' ? 'Made, now in review' : 'Made';
  if (s.fixing || onNow(desks, s.id)?.kind === 'fix') return `${who} is making this change`;
  if (s.status === 'planned') return `${who} gets it when the job starts`;
  if (s.status === 'held' || s.status === 'failed') return 'Waits until the job is started again';
  return newAsks(s).length && s.status === 'reviewed' ? 'Next in line' : `${who} gets it after what it is doing now`;
}
