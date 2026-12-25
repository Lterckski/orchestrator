export type Owner = 'claude' | 'agy';
export const AGENT_NAMES: Record<Owner, string> = { claude: 'Claude', agy: 'Antigravity' };
export type Status = 'planned' | 'working' | 'reviewed' | 'held' | 'failed' | 'merged';

/** What sort of work a job is, for the record of who does what well. */
export const JOB_KINDS = ['screen', 'logic', 'tests', 'docs', 'refactor', 'setup'] as const;
export type JobKind = (typeof JOB_KINDS)[number];

export interface Subtask {
  id: string;
  title: string;
  kind?: JobKind;
  owner: Owner;
  files: string[];
  dependsOn: string[];
  /** A command that proves it works, or null for "review only". */
  doneCheck: string | null;
  /** What the finished work must do for the person using it. Briefs and reviews hold the work to it. */
  good?: string[];
  status: Status;
  note?: string;
  /** The merge commit, once merged. */
  commit?: string;
  /** Changes the user asked for in the chat. Every later brief and review carries them. `done` once an agent has worked on it. */
  asks?: { text: string; done?: boolean }[];
  /** The last fixes: what the check of all jobs together found, fixed on top of all of them. Cadre adds this job by itself. */
  last?: boolean;
  /** The commit this job started from, when that holds work that isn't merged yet: the jobs it builds on. Other jobs start from the plan's base. */
  from?: string;
  /** The merged job this one changes further, because the user asked for it in the chat. */
  after?: string;
  /** Another fix or review of work that was already reviewed. If it is cut off, the job goes back to reviewed and to this owner. */
  fixing?: Owner;
}

/** The check of all finished jobs combined, at the end of a run: does the goal work as a whole? */
export interface Together {
  state: 'checking' | 'fixing' | 'pass' | 'changes' | 'unfinished';
  by: Owner;
  /** The jobs that were combined. */
  ids: string[];
  /** What the reviewer found. */
  review: string;
}

export interface Plan {
  /** Names this run's saved folder and branches. Missing on plans from before runs were kept apart. */
  run?: string;
  /** Set when the user picked one agent for everything: planning, jobs and reviews. */
  only?: Owner;
  goal: string;
  base: string;
  baseSha: string;
  subtasks: Subtask[];
  /** How long its runs took so far, without the time spent waiting for the user. */
  tookMs?: number;
  /** Missing until two or more jobs are done. */
  together?: Together;
}

export const MAX_JOBS = 6;

const isStrList = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');

/** Changes the user asked for that no agent has worked on yet. */
export const newAsks = (s: Pick<Subtask, 'asks'>) => (s.asks ?? []).filter((a) => !a.done);

/** An id no job of the plan has yet. */
export const newId = (subtasks: Subtask[]) => `t${Math.max(...subtasks.map((s) => Number(s.id.slice(1)))) + 1}`;

/** Check a plan the planner returned. Errors are plain sentences for the user. With `only`, that agent owns every job, whatever the planner said. */
export function validatePlan(raw: unknown, at: { base: string; baseSha: string; only?: Owner }): { plan?: Plan; errors: string[] } {
  const errors: string[] = [];
  const r = raw as { goal?: unknown; subtasks?: unknown };
  if (!r || typeof r !== 'object' || !Array.isArray(r.subtasks)) return { errors: ['The plan has no list of subtasks.'] };
  const list = r.subtasks as Record<string, unknown>[];
  if (list.length < 2 || list.length > MAX_JOBS) errors.push(`A plan needs 2 to 6 subtasks; this one has ${list.length}.`);

  const ids = new Set<string>();
  const subtasks: Subtask[] = [];
  for (const s of list) {
    const owner = at.only ?? s?.owner;
    const id = String(s?.id ?? '');
    if (!/^t\d+$/.test(id)) errors.push(`Subtask id "${id}" should look like t1, t2, ...`);
    if (ids.has(id)) errors.push(`duplicate id ${id}`);
    ids.add(id);
    if (owner !== 'claude' && owner !== 'agy') errors.push(`${id}: owner must be claude or agy, not "${String(owner)}"`);
    if (typeof s.title !== 'string' || !s.title.trim()) errors.push(`${id}: missing title`);
    if (!isStrList(s.files) || s.files.length === 0) errors.push(`${id}: list the files it may change`);
    const deps = isStrList(s.dependsOn) ? s.dependsOn : [];
    const kind = JOB_KINDS.find((k) => k === s.kind);
    const check = typeof s.doneCheck === 'string' && s.doneCheck.trim() ? s.doneCheck.trim() : null;
    subtasks.push({
      id, title: String(s.title ?? ''), ...(kind && { kind }), owner: owner as Owner,
      files: isStrList(s.files) ? s.files : [], dependsOn: deps, doneCheck: check,
      ...(isStrList(s.good) && s.good.length && { good: s.good.slice(0, 8) }), status: 'planned',
    });
  }
  for (const s of subtasks) for (const d of s.dependsOn) if (!ids.has(d)) errors.push(`${s.id}: unknown dependency ${d}`);

  if (!errors.length) waitForNamedFiles(subtasks);
  errors.push(...clashes(subtasks));

  if (errors.length) return { errors };
  return { plan: { goal: String(r.goal ?? ''), base: at.base, baseSha: at.baseSha, subtasks, ...(at.only && { only: at.only }) }, errors };
}

/** Whether one job waits for another, directly or through others. */
export function waitsFor(subtasks: Subtask[], from: string, to: string, seen = new Set<string>()): boolean {
  if (seen.has(from)) return false;
  seen.add(from);
  const s = subtasks.find((x) => x.id === from);
  return !!s && s.dependsOn.some((d) => d === to || waitsFor(subtasks, d, to, seen));
}

/** A job whose title names a file another job writes ("wired to calc.js") needs the real file, so it waits for that job. */
function waitForNamedFiles(subtasks: Subtask[]): void {
  const names = (a: Subtask, b: Subtask) =>
    b.files.some((f) => {
      const base = f.split('/').pop()!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return !!base && !a.files.includes(f) && new RegExp(`(?<![\\w.-])${base}(?![\\w-]|\\.\\w)`).test(a.title);
    });
  for (const a of subtasks)
    for (const b of subtasks)
      if (a !== b && names(a, b) && !names(b, a) && !waitsFor(subtasks, a.id, b.id) && !waitsFor(subtasks, b.id, a.id)) a.dependsOn = [...a.dependsOn, b.id];
}

/** Subtasks with no dependency path between them may run at once, so they must not share files. */
export function clashes(subtasks: Subtask[]): string[] {
  const errors: string[] = [];
  for (let i = 0; i < subtasks.length; i++)
    for (let j = i + 1; j < subtasks.length; j++) {
      const a = subtasks[i], b = subtasks[j];
      if (waitsFor(subtasks, a.id, b.id) || waitsFor(subtasks, b.id, a.id)) continue;
      for (const f of a.files) if (b.files.includes(f)) errors.push(`${a.id} and ${b.id} both change ${f} but could run at the same time.`);
    }
  return errors;
}

/** Jobs grouped by when they can start: the first wave waits for nothing, the next one for reviewed work from the waves before it. */
export function waves<T extends Pick<Subtask, 'id' | 'dependsOn'>>(subtasks: T[]): T[][] {
  const out: T[][] = [];
  const placed = new Set<string>();
  let rest = subtasks;
  while (rest.length) {
    const ready = rest.filter((s) => s.dependsOn.every((d) => placed.has(d)));
    const wave = ready.length ? ready : rest; // jobs that wait for each other can't be ordered
    out.push(wave);
    wave.forEach((s) => placed.add(s.id));
    rest = rest.filter((s) => !wave.includes(s));
  }
  return out;
}

export type RunStatus = 'plan' | 'running' | 'ready' | 'hold' | 'merged';

/** A whole run in one word, for a list of runs. */
export function runStatus(plan: Plan): RunStatus {
  const has = (...st: Status[]) => plan.subtasks.some((s) => st.includes(s.status));
  if (plan.subtasks.every((s) => s.status === 'planned')) return 'plan';
  if (has('working', 'planned')) return 'running';
  if (has('reviewed')) return 'ready';
  return has('held', 'failed') ? 'hold' : 'merged';
}

/** Where a job's own changes start. */
export const startOf = (plan: Plan, s: Subtask) => s.from ?? plan.base;

/** Subtasks that can start now: planned, with every dependency reviewed or merged. One more round on finished work waits for nothing. */
export function nextWave(plan: Plan): Subtask[] {
  const finished = new Set(plan.subtasks.filter((s) => s.status === 'reviewed' || s.status === 'merged').map((s) => s.id));
  return plan.subtasks.filter((s) => s.status === 'planned' && (!!s.fixing || s.dependsOn.every((d) => finished.has(d))));
}

const cell = (t: string) => t.replace(/\|/g, '\\|');

export function renderPlanMd(plan: Plan): string {
  const rows = plan.subtasks.map(
    (s) =>
      `| ${s.id} | ${cell(s.title)} | ${s.owner} | ${cell(s.files.join(', '))} | ${s.dependsOn.join(', ') || '-'} | ${cell(s.doneCheck ?? 'review only')} | ${s.status} |`,
  );
  return [
    `# Plan: ${plan.goal}`,
    `Base: ${plan.base} @ ${plan.baseSha}`,
    '',
    '| id | subtask | owner | files | depends on | done-check | status |',
    '|----|---------|-------|-------|------------|------------|--------|',
    ...rows,
    '',
    ...plan.subtasks.flatMap((s) => (s.good?.length ? [`What good looks like for ${s.id}:`, ...s.good.map((g) => `- ${g}`), ''] : [])),
  ].join('\n');
}
