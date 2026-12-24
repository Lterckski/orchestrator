import type { Owner, Plan, Subtask } from './plan.js';
import { MAX_JOBS, clashes, waves } from './plan.js';
import { savePlan } from './orchestrate.js';

/** What the user can write on a job by hand. */
export interface JobEdit {
  title: string;
  /** Empty means the agent picks the files. */
  files: string[];
  doneCheck: string | null;
}

const clean = (e: JobEdit): JobEdit => {
  const title = e.title.trim();
  if (!title) throw new Error('A job needs a title.');
  return { title, files: e.files.map((f) => f.trim()).filter(Boolean), doneCheck: e.doneCheck?.trim() || null };
};

/** Try a changed job list, and keep it only if the jobs still fit together. */
function change(repo: string, plan: Plan, subtasks: Subtask[]): Plan {
  if (plan.subtasks.some((s) => s.status !== 'planned')) throw new Error('This plan has already started.');
  const [clash] = clashes(subtasks);
  if (clash) throw new Error(clash);
  plan.subtasks = subtasks;
  savePlan(repo, plan);
  return plan;
}

export function editJob(repo: string, plan: Plan, id: string, edit: JobEdit): Plan {
  if (!plan.subtasks.some((s) => s.id === id)) throw new Error(`No job ${id} in this plan.`);
  const next = clean(edit);
  return change(repo, plan, plan.subtasks.map((s) => (s.id === id ? { ...s, ...next } : s)));
}

/** Add a job to a wave (1 is the first). It waits for every job of the wave before it. */
export function addJob(repo: string, plan: Plan, wave: number, job: JobEdit & { owner: Owner }): Plan {
  if (plan.subtasks.length >= MAX_JOBS) throw new Error(`A plan can hold ${MAX_JOBS} jobs.`);
  const id = `t${Math.max(...plan.subtasks.map((s) => Number(s.id.slice(1)))) + 1}`;
  const dependsOn = (waves(plan.subtasks)[wave - 2] ?? []).map((s) => s.id);
  return change(repo, plan, [...plan.subtasks, { id, ...clean(job), owner: plan.only ?? job.owner, dependsOn, status: 'planned' }]);
}

/** Take a job out. Jobs that waited for it now wait for what it waited for. */
export function removeJob(repo: string, plan: Plan, id: string): Plan {
  const gone = plan.subtasks.find((s) => s.id === id);
  if (!gone) throw new Error(`No job ${id} in this plan.`);
  if (plan.subtasks.length === 1) throw new Error('This is the only job. Discard the plan instead.');
  const rewire = (s: Subtask) => (s.dependsOn.includes(id) ? { ...s, dependsOn: [...new Set(s.dependsOn.flatMap((d) => (d === id ? gone.dependsOn : [d])))] } : s);
  return change(repo, plan, plan.subtasks.filter((s) => s !== gone).map(rewire));
}
