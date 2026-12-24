import { useState } from 'react';
import type { AgentCheck, Owner } from '@orchestrator/engine';
import { Mark } from './Mark';
import { nameOf } from './agents';

/** Takes the place of the start screen until every agent that will be used is installed and signed in. */
export function Setup({ checks, onRecheck, onOnly }: { checks: AgentCheck[]; onRecheck: () => Promise<void>; onOnly: (o: Owner) => void }) {
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState('');
  const ready = checks.filter((c) => c.ok);

  const copy = (cmd: string) => navigator.clipboard.writeText(cmd).then(() => setCopied(cmd));

  return (
    <section className="setup" data-testid="setup" aria-label="Setup">
      <Mark size={36} />
      <h1>Let's get your agents ready</h1>
      <p className="faint">Cadre runs them on your Mac, signed in with your own accounts.</p>
      <ul>
        {checks.map((c) => (
          <li key={c.agent}>
            <div className="setup-row">
              <i className={`dot ${c.agent}`} aria-hidden />
              <b>{c.name}</b>
              <span className={c.ok ? 'pass' : 'warn'}>{c.ok ? '✓ Ready' : c.problem === 'missing' ? 'Not installed' : 'Not signed in'}</span>
            </div>
            {!c.ok && (
              <>
                <p className="faint">Paste this in Terminal:</p>
                <div className="cmd">
                  <code>{c.fix}</code>
                  <button className="small" onClick={() => copy(c.fix ?? '')}>
                    {copied === c.fix ? 'Copied' : 'Copy'}
                  </button>
                </div>
                {c.hint && <p className="faint">{c.hint}</p>}
              </>
            )}
          </li>
        ))}
      </ul>
      <div className="actions">
        <button
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await onRecheck();
            setBusy(false);
          }}
        >
          {busy ? 'Checking…' : 'Check again'}
        </button>
        {ready.length === 1 && checks.length > 1 && (
          <button className="quiet" onClick={() => onOnly(ready[0].agent)}>
            Use {nameOf(ready[0].agent)} only
          </button>
        )}
      </div>
    </section>
  );
}
