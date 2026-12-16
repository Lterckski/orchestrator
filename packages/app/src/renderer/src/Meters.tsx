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


/** Gauge strip along the bottom: agy and Claude plan quota left (account-wide), plus Claude runs in this project. */
export function Meters({ repo }: { repo: string | null }) {
  const api = window.orchestrator;
  const [usage, setUsage] = useState<Usage | null>(null);
  const [checking, setChecking] = useState<'idle' | 'busy' | 'none'>('idle');

  const check = async () => {
    setChecking('busy');
    const quota = await api.checkClaude();
    setUsage((u) => (u ? { ...u, claudeQuota: quota } : u));
    setChecking(quota.length ? 'idle' : 'none');
  };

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
        {checking === 'busy' ? (
          <span className="faint">Checking…</span>
        ) : (
          <>
            {usage && usage.claudeQuota.length > 0 ? (
              <>
                <Buckets who="claude" buckets={usage.claudeQuota} />
                <ReadAge iso={oldest(usage.claudeQuota)} />
              </>
            ) : (
              <span className="faint">{checking === 'none' ? 'Claude sent no limits' : 'No recent reading'}</span>
            )}
            <button
              type="button"
              className="link"
              onClick={check}
              title="Sends Claude one tiny message to read your plan's 5-hour and weekly limits. It uses a sliver of your allowance."
            >
              {usage && usage.claudeQuota.length > 0 ? 'Refresh' : 'Check now'}
            </button>
          </>
        )}
        {repo && claude && claude.runs > 0 && (
          <>
            <span className="num">· {claude.runs} {claude.runs === 1 ? 'run' : 'runs'} here</span>
            {claude.costUsd > 0 && <span className="faint" title="What these runs would cost at API list prices. On a Pro or Max plan you are not billed this.">
              · ${claude.costUsd.toFixed(2)} at list price
            </span>}
          </>
        )}
      </div>
    </footer>
  );
}

const STALE_MS = 15 * 60_000;
const oldest = (b: QuotaBucket[]) => b.map((x) => x.asOf).filter(Boolean).sort()[0];

/** Claude's numbers come from its last report, so say how old they are once that matters. */
function ReadAge({ iso }: { iso?: string }) {
  const t = iso ? Date.parse(iso) : NaN;
  if (Number.isNaN(t)) return null;
  const ms = Date.now() - t;
  if (ms < STALE_MS) return null;
  const h = Math.floor(ms / 3600_000);
  const ago = h >= 24 ? `${Math.floor(h / 24)}d` : h >= 1 ? `${h}h` : `${Math.floor(ms / 60_000)}m`;
  return (
    <span className="faint" data-testid="claude-age" title={`Read ${new Date(t).toLocaleString()}. Usage since then, in Claude or anywhere else, is not counted.`}>
      · as of {ago} ago
    </span>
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
