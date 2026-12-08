import { useState } from 'react';
import type { RepoCheck } from '../../preload/index';

export function App() {
  const [check, setCheck] = useState<RepoCheck | null>(null);

  async function choose() {
    const dir = await window.orchestrator.chooseRepo();
    if (dir) setCheck(await window.orchestrator.checkRepo(dir));
  }

  return (
    <main className="shell">
      <header className="top">
        <span className="brand">Orchestrator</span>
        <span className="sub">Claude + Antigravity, side by side</span>
      </header>
      <section className="empty">
        <h1>Pick a project to start</h1>
        <p>Choose a git repo with everything committed. Nothing runs until you approve a plan.</p>
        <button onClick={choose}>Choose project folder</button>
        {check?.ok && (
          <p className="ok" data-testid="repo-status">
            Ready: <code>{check.repo}</code> on <code>{check.base}</code> @ {check.baseSha.slice(0, 7)}
          </p>
        )}
        {check && !check.ok && (
          <p className="err" data-testid="repo-status">
            {check.error}
          </p>
        )}
      </section>
    </main>
  );
}
