import { basename } from 'node:path';

/** The step list a job keeps in its worktree while it works. Read live, and removed before anything is committed. */
export const STEPS_FILE = 'JOB_STEPS.md';

export interface Step {
  text: string;
  done: boolean;
}

/** The checklist lines of a job's step list, at most 12, each cut to 120 characters. */
export function parseSteps(md: string): Step[] {
  return [...md.matchAll(/^\s*[-*] \[([ xX])\] +(.+)$/gm)].slice(0, 12).map((m) => ({ text: m[2].trim().slice(0, 120), done: m[1] !== ' ' }));
}

// Tool names of both CLIs: claude's are capitalised, agy's are snake_case.
const ACTIONS: [RegExp, string][] = [
  [/^(Bash|run_command)$/, 'Running a command'],
  [/^(Edit|Write|NotebookEdit|write_to_file|(multi_)?replace_file_content|sed_file)$/, 'Editing'],
  [/^(Read|view_file)$/, 'Reading'],
  [/^(Grep|Glob|grep_search|find_by_name|list_dir)$/, 'Searching the project'],
  [/^(WebSearch|WebFetch|search_web|read_url_content)$/, 'Searching the web'],
];

function describeTool(name: string, input: Record<string, unknown> = {}): string {
  const label = ACTIONS.find(([re]) => re.test(name))?.[1] ?? 'Using a tool';
  if (label !== 'Editing' && label !== 'Reading') return label;
  const path = input.file_path ?? input.notebook_path ?? input.TargetFile ?? input.AbsolutePath;
  const file = typeof path === 'string' ? basename(path) : 'a file';
  return file === STEPS_FILE ? 'Updating its steps' : `${label} ${file}`;
}

/** What an agent is doing, from one line of its stream-json output (claude's or agy's). Undefined when the line doesn't say. */
export function actionOf(line: string): string | undefined {
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return undefined;
  }
  if (msg?.type === 'assistant') {
    const content = msg.message?.content;
    const tool = Array.isArray(content) ? content.filter((c) => c?.type === 'tool_use').pop() : undefined;
    return tool ? describeTool(String(tool.name), tool.input) : 'Thinking';
  }
  if (msg?.type === 'user') return 'Thinking';
  const step = msg?.event === 'step_update' ? msg.step_update : undefined;
  if (!step) return undefined;
  return step.step_type === 'tool' && step.state === 'ACTIVE' ? describeTool(String(step.tool_name), step.tool_info?.parameters) : 'Thinking';
}
