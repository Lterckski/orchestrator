import { useState } from 'react';
import type { AgentCheck } from '@orchestrator/engine';

/** Shown until claude and agy are both installed and signed in. Each problem comes with the Terminal line that fixes it. */
export function Setup({ checks, onRecheck }: { checks: AgentCheck[]; onRecheck: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState('');
  const bad = checks.filter((c) => !c.ok);
  if (!bad.length) return null;

  const copy = (cmd: string) => {
    navigator.clipboard.writeText(cmd);
    setCopied(cmd);
  };

  return (
    <section className="setup" data-testid="setup" aria-label="Setup">
      <h2>Before you start</h2>
      <p className="faint">This app runs Claude Code and the Antigravity CLI on your Mac, signed in with your own accounts. Open Terminal and run:</p>
      {bad.map((c) => (
        <div key={c.agent} className="setup-item">
          <p>
            <i className={`dot ${c.agent}`} aria-hidden /> {c.name} is {c.problem === 'missing' ? 'not installed' : 'not signed in'}
          </p>
          <div className="cmd">
            <code>{c.fix}</code>
            <button className="link" onClick={() => copy(c.fix ?? '')}>
              {copied === c.fix ? 'Copied' : 'Copy'}
            </button>
          </div>
          {c.hint && <p className="faint">{c.hint}</p>}
        </div>
      ))}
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
    </section>
  );
}
