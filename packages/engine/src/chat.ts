import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runAgy } from './agy.js';
import { runClaude } from './claude.js';
import { diffAgainst, stateDirOf, worktreeOf } from './git.js';
import { jobRef, runDirOf, type EngineOptions } from './orchestrate.js';
import { AGENT_NAMES, startOf, type Owner, type Plan } from './plan.js';
import { questionPrompt, type ChatTurn } from './prompts.js';

/** One message in a run's chat. `job` is what it is about; without one, the whole run. */
export interface RunTurn extends ChatTurn {
  job?: string;
  /** A change the user asked for, not a question. */
  change?: boolean;
}

const chatFile = (repo: string, plan: Plan) => join(runDirOf(repo, plan), 'chat.json');

export function readChat(repo: string, plan: Plan): RunTurn[] {
  try {
    return JSON.parse(readFileSync(chatFile(repo, plan), 'utf8')) as RunTurn[];
  } catch {
    return [];
  }
}

export function addToChat(repo: string, plan: Plan, ...turns: RunTurn[]): void {
  writeFileSync(chatFile(repo, plan), JSON.stringify([...readChat(repo, plan), ...turns], null, 2));
}

/**
 * Answer a question about a run, also while it is going. A read-only agent run of its own, so no job stops or changes.
 * The agent that has the job answers; if it is out of usage, the other one does. Both messages are kept in the run's chat.
 */
export async function askAbout(repo: string, plan: Plan, q: { text: string; job?: string }, opts: EngineOptions = {}): Promise<RunTurn> {
  const text = q.text.trim();
  if (!text) throw new Error('Type a question first.');
  const job = q.job === undefined ? undefined : plan.subtasks.find((s) => s.id === q.job);
  if (q.job !== undefined && !job) throw new Error(`No job ${q.job} in this run.`);
  const wt = job && worktreeOf(repo, jobRef(plan, job.id));
  const built = !!wt && (job.status === 'working' || job.status === 'reviewed') && existsSync(wt);
  const saved = (name: string) => {
    const f = join(runDirOf(repo, plan), name);
    return job && existsSync(f) ? readFileSync(f, 'utf8') : '';
  };
  const history = readChat(repo, plan)
    .slice(-10)
    .map((t) => `${t.who === 'you' ? 'User' : AGENT_NAMES[t.who]}${t.job ? ` (about ${t.job}${t.change ? ', asking for a change' : ''})` : ''}: ${t.text}`)
    .join('\n');
  const prompt = questionPrompt(text, plan, {
    job,
    history,
    handoff: saved(`handoffs/${job?.id}.md`),
    review: saved(`reviews/${job?.id}.md`),
    diff: built ? await diffAgainst(repo, startOf(plan, job), jobRef(plan, job.id)) : '',
  });
  const first: Owner = plan.only ?? job?.owner ?? 'claude';
  const team: Owner[] = plan.only ? [first] : [first, first === 'claude' ? 'agy' : 'claude'];
  for (const by of team) {
    const run = { id: 'question', worktree: built ? wt : repo, prompt, stateDir: stateDirOf(repo), kind: 'review' as const, signal: opts.signal };
    const r =
      by === 'agy'
        ? await runAgy({ ...run, bin: opts.agyBin, settings: opts.agents?.agy })
        : await runClaude({ ...run, bin: opts.claudeBin, settings: opts.agents?.claude });
    if (r.outcome === 'cap') continue;
    if (r.outcome === 'stopped') throw new Error('The question was stopped.');
    if (r.outcome !== 'done') throw new Error(`${AGENT_NAMES[by]} did not answer. Try again.`);
    const answer: RunTurn = { who: by, text: r.response.trim(), ...(job && { job: job.id }) };
    addToChat(repo, plan, { who: 'you', text, ...(job && { job: job.id }) }, answer);
    return answer;
  }
  throw new Error(`${team.map((a) => AGENT_NAMES[a]).join(' and ')} ${team.length > 1 ? 'are' : 'is'} out of usage, so nobody can answer right now.`);
}
