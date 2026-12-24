import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { Plan, EngineEvent, LedgerEntry, QuotaBucket, ClaudeUsage, AgentCheck, AgentSettings, Owner, ImportedProject, ChatTurn, PlanOrReply, GoalNote } from '@orchestrator/engine';

export type { GoalNote };
export type Result<T> = { ok: true; value: T } | { ok: false; error: string };
export type Usage = { agy: QuotaBucket[]; claude: ClaudeUsage | null; claudeQuota: QuotaBucket[] };
export type SidebarData = {
  projects: { path: string; pinned: boolean; lastUsed: number; goals: GoalNote[] }[];
  tasks: { path: string; goals: GoalNote[] }[];
};
export type Agents = Partial<Record<Owner, AgentSettings>>;
export type AskOpts = { agents: Agents; planner: Owner; only?: Owner; history: ChatTurn[]; edit?: boolean };
/** One model and, when its name carries the effort (gemini-4-neon-high), the efforts it comes in. */
export type ModelGroup = { model: string; efforts: string[] };
export type RepoInfo = { repo: string; base: string; baseSha: string };

function on<T>(channel: string, cb: (v: T) => void): () => void {
  const h = (_e: IpcRendererEvent, v: T) => cb(v);
  ipcRenderer.on(channel, h);
  return () => ipcRenderer.removeListener(channel, h);
}

const api = {
  chooseRepo: (): Promise<string | null> => ipcRenderer.invoke('repo:choose'),
  listSidebar: (): Promise<SidebarData> => ipcRenderer.invoke('sidebar:list'),
  importable: (): Promise<{ claude: ImportedProject[]; agy: ImportedProject[] }> => ipcRenderer.invoke('projects:imports'),
  pinProject: (path: string, pinned: boolean): Promise<void> => ipcRenderer.invoke('project:pin', path, pinned),
  checkRepo: (dir: string): Promise<Result<RepoInfo>> => ipcRenderer.invoke('repo:check', dir),
  openRun: (dir: string, run: string): Promise<Result<Plan>> => ipcRenderer.invoke('run:open', dir, run),
  newTask: (goal: string): Promise<Result<RepoInfo>> => ipcRenderer.invoke('task:new', goal),
  showFolder: (dir: string): Promise<void> => ipcRenderer.invoke('folder:show', dir),
  askPlanner: (dir: string, message: string, opts: AskOpts): Promise<Result<PlanOrReply | null>> => ipcRenderer.invoke('plan:ask', dir, message, opts),
  /** Stop planning or the run in this folder. A stopped askPlanner answers null. */
  stop: (dir: string): Promise<void> => ipcRenderer.invoke('stop', dir),
  moveJob: (dir: string, id: string, owner: Owner): Promise<Result<Plan>> => ipcRenderer.invoke('plan:move', dir, id, owner),
  startRun: (dir: string, agents: Agents): Promise<Result<Plan>> => ipcRenderer.invoke('run:start', dir, agents),
  resumeRun: (dir: string, agents: Agents): Promise<Result<Plan>> => ipcRenderer.invoke('run:resume', dir, agents),
  dictate: (): Promise<boolean> => ipcRenderer.invoke('dictate'),
  dictationSettings: (): Promise<void> => ipcRenderer.invoke('dictation:settings'),
  agyModels: (): Promise<ModelGroup[]> => ipcRenderer.invoke('agents:agy-models'),
  answerGate: (id: number, yes: boolean): Promise<void> => ipcRenderer.invoke('gate:answer', id, yes),
  merge: (dir: string, ids: string[]): Promise<Result<Plan>> => ipcRenderer.invoke('merge', dir, ids),
  readReview: (repo: string, id: string): Promise<string> => ipcRenderer.invoke('review:read', repo, id),
  readLedger: (repo: string): Promise<LedgerEntry[]> => ipcRenderer.invoke('ledger:read', repo),
  checkAgents: (): Promise<AgentCheck[]> => ipcRenderer.invoke('agents:check'),
  readUsage: (repo: string | null): Promise<Usage> => ipcRenderer.invoke('usage:read', repo),
  checkClaude: (): Promise<QuotaBucket[]> => ipcRenderer.invoke('usage:check-claude'),
  onEvent: (cb: (e: EngineEvent) => void) => on('engine:event', cb),
  onPlan: (cb: (p: Plan) => void) => on('plan:update', cb),
  onGate: (cb: (g: { id: number; ids: string[] }) => void) => on('gate:between', cb),
};

export type Api = typeof api;
contextBridge.exposeInMainWorld('orchestrator', api);
