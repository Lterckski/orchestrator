import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { Plan, EngineEvent, LedgerEntry, QuotaBucket, ClaudeUsage, AgentCheck, AgentSettings, Owner, ImportedProject, ChatTurn, RunTurn, PlanOrReply, GoalNote, JobEdit, FileDiff, RunStatus } from '@orchestrator/engine';

export type { FileDiff, JobEdit };
/** A goal in the sidebar. 'asking' is a run that waits for a yes between waves. */
export type SideGoal = GoalNote & { status?: RunStatus | 'asking' };
export type Gate = { id: number; ids: string[] };
/** A run as main holds it. `key` names it in every event. */
/** `unsaved`: no task folder yet, because its plan isn't approved. */
export type OpenedRun = { key: string; repo: string; unsaved?: boolean; plan: Plan; live: boolean; gate: Gate | null };
export type JobWork = { files: FileDiff[]; tree: string[]; review: string; before: string; handoff: string };
/** A run's chat: what was said, the question that waits for an answer, and the last message that couldn't be sent. */
export type RunChatState = { turns: RunTurn[]; asking: { text: string; job?: string; since: number } | null; failed: { text: string; job?: string; error: string } | null };
export type Result<T> = { ok: true; value: T } | { ok: false; error: string };
export type Usage = { agy: QuotaBucket[]; claude: ClaudeUsage | null; claudeQuota: QuotaBucket[] };
export type SidebarData = {
  projects: { path: string; pinned: boolean; lastUsed: number; goals: SideGoal[] }[];
  tasks: { path: string; goals: SideGoal[] }[];
};
export type Agents = Partial<Record<Owner, AgentSettings>>;
export type AskOpts = { agents: Agents; planner: Owner; only?: Owner; history: ChatTurn[]; /** The run whose plan to change. */ edit?: string };
/** One model and, when its name carries the effort (gemini-4-neon-high), the efforts it comes in. */
export type ModelGroup = { model: string; efforts: string[] };
export type RepoInfo = { repo: string; base: string; baseSha: string; unsaved?: boolean };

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
  /** Null when the folder isn't a git repo yet and the user said no to setting it up. */
  checkRepo: (dir: string): Promise<Result<RepoInfo | null>> => ipcRenderer.invoke('repo:check', dir),
  openRun: (dir: string, run: string): Promise<Result<OpenedRun>> => ipcRenderer.invoke('run:open', dir, run),
  newTask: (goal: string): Promise<Result<RepoInfo>> => ipcRenderer.invoke('task:new', goal),
  /** Give an approved plan without a project its own task folder. The run has a new key and folder after this. */
  keepTask: (dir: string, run: string): Promise<Result<OpenedRun>> => ipcRenderer.invoke('task:keep', dir, run),
  showFolder: (dir: string): Promise<void> => ipcRenderer.invoke('folder:show', dir),
  openTerminal: (dir: string): Promise<void> => ipcRenderer.invoke('folder:terminal', dir),
  askPlanner: (dir: string, message: string, opts: AskOpts): Promise<Result<PlanOrReply | null>> => ipcRenderer.invoke('plan:ask', dir, message, opts),
  /** Stop a run, or without one the planning in this folder. A stopped askPlanner answers null. */
  stop: (dir: string, run?: string): Promise<void> => ipcRenderer.invoke('stop', dir, run),
  moveJob: (dir: string, run: string, id: string, owner: Owner): Promise<Result<Plan>> => ipcRenderer.invoke('plan:move', dir, run, id, owner),
  /** Null when the user said no to a new done-check. */
  editJob: (dir: string, run: string, id: string, job: JobEdit): Promise<Result<Plan | null>> => ipcRenderer.invoke('plan:edit-job', dir, run, id, job),
  addJob: (dir: string, run: string, wave: number, job: JobEdit, owner: Owner): Promise<Result<Plan | null>> => ipcRenderer.invoke('plan:add-job', dir, run, wave, job, owner),
  removeJob: (dir: string, run: string, id: string): Promise<Result<Plan>> => ipcRenderer.invoke('plan:remove-job', dir, run, id),
  discardPlan: (dir: string, run: string): Promise<Result<void>> => ipcRenderer.invoke('plan:discard', dir, run),
  startRun: (dir: string, run: string, agents: Agents): Promise<Result<Plan>> => ipcRenderer.invoke('run:start', dir, run, agents),
  /** Run jobs again: reviewed ones get one more fix, the others start over. With an owner, that agent takes them. With a message, they are changed as it says. */
  runAgain: (dir: string, run: string, ids: string[], owner: Owner | null, agents: Agents, message?: string): Promise<Result<Plan>> => ipcRenderer.invoke('run:again', dir, run, ids, owner, agents, message),
  /** Ask for a change to a job while the run is going. */
  askChange: (dir: string, run: string, id: string, message: string): Promise<Result<Plan>> => ipcRenderer.invoke('run:change', dir, run, id, message),
  readChat: (dir: string, run: string): Promise<RunChatState> => ipcRenderer.invoke('chat:read', dir, run),
  /** Ask a question about a run, or one of its jobs. The answer comes through onChat. */
  askRun: (dir: string, run: string, text: string, job: string | null, agents: Agents): Promise<void> => ipcRenderer.invoke('chat:ask', dir, run, text, job, agents),
  stopAnswer: (dir: string, run: string): Promise<void> => ipcRenderer.invoke('chat:stop', dir, run),
  handOver: (dir: string, run: string, id: string, owner: Owner): Promise<Result<Plan>> => ipcRenderer.invoke('run:hand-over', dir, run, id, owner),
  dictate: (): Promise<boolean> => ipcRenderer.invoke('dictate'),
  dictationSettings: (): Promise<void> => ipcRenderer.invoke('dictation:settings'),
  agyModels: (): Promise<ModelGroup[]> => ipcRenderer.invoke('agents:agy-models'),
  answerGate: (id: number, yes: boolean): Promise<void> => ipcRenderer.invoke('gate:answer', id, yes),
  merge: (dir: string, run: string, ids: string[]): Promise<Result<Plan>> => ipcRenderer.invoke('merge', dir, run, ids),
  readJob: (dir: string, run: string, id: string): Promise<JobWork> => ipcRenderer.invoke('job:read', dir, run, id),
  /** The text of a file the job left as it was, or null when there is nothing to show. */
  readJobFile: (dir: string, run: string, id: string, path: string): Promise<string | null> => ipcRenderer.invoke('job:file', dir, run, id, path),
  /** The Terminal line that pushes the merged work, or null when there is nowhere to push to. */
  pushCommand: (dir: string, run: string): Promise<Result<string | null>> => ipcRenderer.invoke('push:command', dir, run),
  /** Show what these reviewed jobs made, on top of the project. Null when it was closed or not wanted. */
  openPreview: (dir: string, run: string, ids: string[]): Promise<Result<{ pages: string[] } | null>> => ipcRenderer.invoke('preview:open', dir, run, ids),
  placePreview: (at: { x: number; y: number; width: number; height: number }): Promise<void> => ipcRenderer.invoke('preview:place', at),
  previewPage: (page: string): Promise<void> => ipcRenderer.invoke('preview:page', page),
  previewBack: (): Promise<void> => ipcRenderer.invoke('preview:back'),
  reloadPreview: (): Promise<void> => ipcRenderer.invoke('preview:reload'),
  /** The page the preview went to by itself: a link, or Back. */
  onPreviewPage: (cb: (page: string) => void) => on('preview:at', cb),
  closePreview: (): Promise<void> => ipcRenderer.invoke('preview:close'),
  readLedger: (repo: string): Promise<LedgerEntry[]> => ipcRenderer.invoke('ledger:read', repo),
  checkAgents: (): Promise<AgentCheck[]> => ipcRenderer.invoke('agents:check'),
  readUsage: (repo: string | null): Promise<Usage> => ipcRenderer.invoke('usage:read', repo),
  checkClaude: (): Promise<QuotaBucket[]> => ipcRenderer.invoke('usage:check-claude'),
  onEvent: (cb: (v: { key: string; event: EngineEvent }) => void) => on('engine:event', cb),
  onPlan: (cb: (v: { key: string; plan: Plan }) => void) => on('plan:update', cb),
  onEnd: (cb: (v: { key: string; plan: Plan }) => void) => on('run:end', cb),
  onChat: (cb: (v: { key: string; chat: RunChatState }) => void) => on('chat:update', cb),
  /** Null when the question was taken back, because the user asked for a change first. */
  onGate: (cb: (v: { key: string; gate: Gate | null }) => void) => on('gate:between', cb),
};

export type Api = typeof api;
contextBridge.exposeInMainWorld('orchestrator', api);
