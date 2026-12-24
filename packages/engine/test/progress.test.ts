import { describe, it, expect } from 'vitest';
import { actionOf, parseSteps } from '../src/progress.js';

const claude = (name: string, input: object = {}) =>
  JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'ok' }, { type: 'tool_use', id: 'a', name, input }] } });
const agy = (state: string, tool_name: string, parameters: object = {}) =>
  JSON.stringify({ event: 'step_update', step_update: { step_index: 1, state, step_type: 'tool', tool_name, tool_info: { name: tool_name, parameters } } });

describe('actionOf', () => {
  it('says what claude is doing', () => {
    expect(actionOf(claude('Bash', { command: 'npm test' }))).toBe('Running a command');
    expect(actionOf(claude('Edit', { file_path: '/w/src/app.ts' }))).toBe('Editing app.ts');
    expect(actionOf(claude('Read', { file_path: '/w/README.md' }))).toBe('Reading README.md');
    expect(actionOf(claude('Grep'))).toBe('Searching the project');
    expect(actionOf(claude('Whatever'))).toBe('Using a tool');
    expect(actionOf('{"type":"user","message":{"content":[]}}')).toBe('Thinking');
  });

  it('says what agy is doing', () => {
    expect(actionOf(agy('ACTIVE', 'run_command', { CommandLine: 'ls' }))).toBe('Running a command');
    expect(actionOf(agy('ACTIVE', 'write_to_file', { TargetFile: '/w/a.md' }))).toBe('Editing a.md');
    expect(actionOf(agy('ACTIVE', 'view_file', { AbsolutePath: '/w/b.md' }))).toBe('Reading b.md');
    expect(actionOf(agy('ACTIVE', 'list_dir'))).toBe('Searching the project');
    expect(actionOf(agy('DONE', 'run_command'))).toBe('Thinking');
  });

  it('calls writing the step list what it is', () => {
    expect(actionOf(claude('Write', { file_path: '/w/JOB_STEPS.md' }))).toBe('Updating its steps');
  });

  it('ignores lines that say nothing about the work', () => {
    for (const l of ['', 'plain text', 'null', '{"type":"system"}', '{"type":"rate_limit_event"}', '{"event":"result","result":{}}']) expect(actionOf(l)).toBeUndefined();
  });
});

describe('parseSteps', () => {
  it('reads the ticked and open steps, skipping everything else', () => {
    expect(parseSteps('# Steps\n- [x] Read the code\n* [X] Write the test\n- [ ] Fix **it**\nnotes\n- plain\n')).toEqual([
      { text: 'Read the code', done: true },
      { text: 'Write the test', done: true },
      { text: 'Fix **it**', done: false },
    ]);
  });

  it('keeps a runaway list short', () => {
    const steps = parseSteps(`- [ ] ${'x'.repeat(500)}\n`.repeat(50));
    expect(steps).toHaveLength(12);
    expect(steps[0].text).toHaveLength(120);
  });
});
