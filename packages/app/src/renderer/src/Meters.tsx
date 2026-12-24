import { useCallback, useEffect, useState } from 'react';
import type { QuotaBucket } from '@orchestrator/engine';
import type { Usage } from '../../preload/index';
import { AGENTS, backAt, bucketsOf, clock, tightest } from './agents';

const LOW = 0.2;

/** Usage left for both agents. Read when it opens, every minute, after each job and when the window comes back to the front. */
export function useUsage(repo: string | null) {
  const api = window.orchestrator;
  const [usage, setUsage] = useState<Usage | null>(null);
  const read = useCallback(() => api.readUsage(repo).then(setUsage), [api, repo]);
  useEffect(() => {
    read();
    const timer = setInterval(read, 60_000);
    const off = api.onEvent(({ event }) => (event.type === 'agent-end' || event.type === 'held') && read());
    window.addEventListener('focus', read);
    return () => (clearInterval(timer), off(), window.removeEventListener('focus', read));
  }, [api, read]);
  return { usage, read };
}

/** One row per agent at the bottom of the sidebar. A click opens the details. */
export function Meters({ usage, onRead }: { usage: Usage | null; onRead: () => void }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [open]);
  return (
    <footer className="meters" aria-label="Usage">
      {open && <AgentsPanel usage={usage} onRead={onRead} onClose={() => setOpen(false)} />}
      {AGENTS.map(({ id, name }) => {
        const b = tightest(usage, id);
        const back = backAt(usage, id);
        const state = !b ? '' : b.left < 0.005 ? 'out' : b.left < LOW ? 'low' : '';
        return (
          <button key={id} className={`meter ${id} ${state}`} data-testid={`${id}-usage`} aria-expanded={open} title="Show usage details" onClick={() => setOpen(!open)}>
            <span className="meter-top">
              <span>{name}</span>
              <span className="num">{!usage ? '…' : !b ? 'Not known yet' : back ? `Back at ${back}` : `${Math.round(b.left * 100)}% left`}</span>
            </span>
            {b && <Bar name={`${name} usage left`} left={b.left} />}
          </button>
        );
      })}
    </footer>
  );
}

function Bar({ name, left }: { name: string; left: number }) {
  return (
    <span role="meter" aria-label={name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(left * 100)} className="track">
      <span className="fill" style={{ transform: `scaleX(${left})` }} />
    </span>
  );
}

function AgentsPanel({ usage, onRead, onClose }: { usage: Usage | null; onRead: () => void; onClose: () => void }) {
  const [checking, setChecking] = useState<'idle' | 'busy' | 'none'>('idle');
  const check = async () => {
    setChecking('busy');
    const quota = await window.orchestrator.checkClaude();
    onRead();
    setChecking(quota.length ? 'idle' : 'none');
  };
  const here = usage?.claude;
  return (
    <section className="agents-panel" role="dialog" aria-label="Agents">
      {AGENTS.map(({ id, name }) => {
        const buckets = bucketsOf(usage, id);
        return (
          <div key={id} className="agent-usage" data-testid={`${id}-details`}>
            <h3>
              <i className={`dot ${id}`} aria-hidden /> {name}
              {id === 'claude' && <ReadAge iso={buckets.map((b) => b.asOf).filter(Boolean).sort()[0]} />}
              {id === 'claude' && (
                <button className="link" onClick={check} disabled={checking === 'busy'} title="Sends Claude one tiny message to read your plan's limits. It uses a sliver of your allowance.">
                  {checking === 'busy' ? 'Checking…' : buckets.length ? 'Refresh' : 'Check now'}
                </button>
              )}
            </h3>
            {buckets.map((b) => (
              <Window key={b.window} name={name} b={b} />
            ))}
            {!buckets.length && <p className="faint">{id === 'agy' ? 'Antigravity gave no reading.' : checking === 'none' ? 'Claude sent no limits.' : 'No recent reading.'}</p>}
            {id === 'claude' && here && here.runs > 0 && (
              <p className="faint" title="What these runs would cost at API list prices. On a Pro or Max plan you are not billed this.">
                {here.runs} {here.runs === 1 ? 'run' : 'runs'} in this project{here.costUsd > 0 && `, $${here.costUsd.toFixed(2)} at list price`}
              </p>
            )}
          </div>
        );
      })}
      <button className="small" onClick={onClose}>
        Close
      </button>
    </section>
  );
}

function Window({ name, b }: { name: string; b: QuotaBucket }) {
  return (
    <p className="window">
      <span>{b.window === '5h' ? 'This 5 hours' : b.window === 'weekly' ? 'This week' : b.label}</span>
      <span className="num" aria-label={`${name} ${b.label.toLowerCase()} left`}>
        {Math.round(b.left * 100)}% left{b.resetsAt && b.left < 1 && `, refills ${clock(b.resetsAt)}`}
      </span>
    </p>
  );
}

const STALE_MS = 15 * 60_000;

/** Claude's numbers come from its last report, so say how old they are once that matters. */
function ReadAge({ iso }: { iso?: string }) {
  const ms = iso ? Date.now() - Date.parse(iso) : NaN;
  if (!(ms >= STALE_MS)) return null;
  const h = Math.floor(ms / 3600_000);
  const ago = h >= 24 ? `${Math.floor(h / 24)}d` : h >= 1 ? `${h}h` : `${Math.floor(ms / 60_000)}m`;
  return (
    <span className="faint age" data-testid="claude-age" title="Usage since then, in Claude or anywhere else, is not counted.">
      as of {ago} ago
    </span>
  );
}
