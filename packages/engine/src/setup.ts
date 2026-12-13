import { runProcess } from './proc.js';
import { claudeBin } from './claude.js';
import { agyBin } from './agy.js';
import type { Owner } from './plan.js';

export interface AgentCheck {
  agent: Owner;
  name: string;
  ok: boolean;
  problem?: 'missing' | 'signed-out';
  /** What to type in Terminal to fix it. */
  fix?: string;
  /** What happens after typing it. */
  hint?: string;
}

/**
 * Each agent the app can run, and how to check it without spending usage.
 * Only the exit code is read: the output may name the account, and the app has no use for it.
 */
const AGENTS: { agent: Owner; name: string; bin: () => string; check: string[]; install: string; signIn: string; signInHint: string }[] = [
  {
    agent: 'claude',
    name: 'Claude Code',
    bin: claudeBin,
    check: ['auth', 'status'],
    install: 'curl -fsSL https://claude.ai/install.sh | bash',
    signIn: 'claude',
    signInHint: 'It asks you to sign in the first time. Type /exit when it is done.',
  },
  {
    agent: 'agy',
    name: 'Antigravity CLI',
    bin: agyBin,
    check: ['usage', '--json'],
    install: 'curl -fsSL https://antigravity.google/cli/install.sh | bash',
    signIn: 'agy',
    signInHint: 'Pick Google OAuth and sign in in your browser. Press Ctrl+C when it is done.',
  },
];

/** Is each agent installed and signed in? */
export async function checkAgents(bins: { claudeBin?: string; agyBin?: string } = {}): Promise<AgentCheck[]> {
  return Promise.all(
    AGENTS.map(async (a) => {
      const bin = (a.agent === 'claude' ? bins.claudeBin : bins.agyBin) ?? a.bin();
      const r = await runProcess(bin, a.check, { cwd: process.cwd(), timeoutMs: 20_000 });
      if (r.code === 0) return { agent: a.agent, name: a.name, ok: true };
      const missing = r.code === 127;
      return { agent: a.agent, name: a.name, ok: false, problem: missing ? 'missing' : 'signed-out', fix: missing ? a.install : a.signIn, hint: missing ? `Then run "${a.signIn}" to sign in.` : a.signInHint } as AgentCheck;
    }),
  );
}
