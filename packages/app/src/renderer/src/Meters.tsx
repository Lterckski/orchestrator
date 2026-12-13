import { useEffect, useState } from 'react';
import type { EngineEvent } from '@orchestrator/engine';
import type { QuotaBucket } from '@orchestrator/engine';
import type { Usage } from '../../preload/index';

const LOW = 0.2;

function refillTime(iso: string): string {
  const d = new Date(iso);
  const soon = d.getTime() - Date.now() < 20 * 3600_000;
  return d.toLocaleString([], soon ? { hour: 'numeric', minute: '2-digit' } : { weekday: 'short', hour: 'numeric', minute: '2-digit' });
}

const tokens = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n));

/** Gauge strip along the bottom: agy quota left, and what Claude has used in this project. */
export function Meters({ repo }: { repo: string | null }) {
  const api = window.orchestrator;
  const [usage, setUsage] = useState<Usage | null>(null);

  useEffect(() => {
    let live = true;
    const read = () => api.readUsage(repo).then((u) => live && setUsage(u));
    read();
    const timer = setInterval(read, 60_000);
    const off = api.onEvent((e: EngineEvent) => e.type === 'agent-end' && read());
    return () => {
      live = false;
      clearInterval(timer);
      off();
    };
  }, [api, repo]);

  const claude = usage?.claude;
  return (
    <footer className="gauges" aria-label="Usage">
      <div className="gauge-group" data-testid="agy-usage">
        <i className="dot agy" aria-hidden />
        <span className="who">agy</span>
        {!usage ? <span className="faint">…</span> : usage.agy.length === 0 ? <span className="faint">Quota unknown</span> : <Buckets who="agy" buckets={usage.agy} />}
      </div>
      <div className="gauge-group" data-testid="claude-usage">
        <i className="dot claude" aria-hidden />
        <span className="who">Claude</span>
        {usage && usage.claudeQuota.length > 0 ? (
          <Buckets who="claude" buckets={usage.claudeQuota} />
        ) : !repo || !claude ? (
          <span className="faint">Pick a project to see its usage</span>
        ) : claude.runs === 0 ? (
          <span className="faint">No Claude runs in this project yet</span>
        ) : (
          <>
            <span className="num">{claude.runs} {claude.runs === 1 ? 'run' : 'runs'}</span>
            {claude.inputTokens + claude.outputTokens > 0 && <span className="faint">· {tokens(claude.inputTokens + claude.outputTokens)} tokens</span>}
            {claude.costUsd > 0 && <span className="faint" title="What these runs would cost at API list prices. On a Pro or Max plan you are not billed this.">
              · ${claude.costUsd.toFixed(2)} at list price
            </span>}
          </>
        )}
      </div>
    </footer>
  );
}

/** One bar per window: what's left, and when it refills. */
function Buckets({ who, buckets }: { who: 'agy' | 'claude'; buckets: QuotaBucket[] }) {
  return (
    <>
      {buckets.map((b) => {
        const pct = Math.round(b.left * 100);
        return (
          <span key={b.window} className="gauge">
            <span className="gauge-label">{b.label}</span>
            <span
              role="meter"
              aria-label={`${who} ${b.label.toLowerCase()} quota left`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pct}
              className={`track ${who}${b.left < LOW ? ' low' : ''}`}
            >
              <span className="fill" style={{ transform: `scaleX(${b.left})` }} />
            </span>
            <span className="num">{pct}% left</span>
            {b.resetsAt && b.left < 1 && <span className="faint">· refills {refillTime(b.resetsAt)}</span>}
          </span>
        );
      })}
    </>
  );
}
