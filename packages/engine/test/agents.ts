import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fakeBin, tempDir } from './fakes.js';

// Fake agents. Plan mode = review (or planning, for claude). Otherwise do the task:
// create "<id>.txt" written by the agent, and HANDOFF.md. Behaviour knobs are files in the bin folder.
const common = (name: string, planFlag: string, wrap: (text: string) => string, tool: string) => `
bins=$(dirname "$0")
[ -f "$bins/${name}.signed-out" ] && { [ "$1" = usage ] || [ "$1" = auth ]; } && exit 1
[ "$1" = auth ] && exit 0
[ "$1" = models ] && { cat "$bins/${name}.models" 2>/dev/null; exit 0; }
[ "$1" = usage ] && { cat "$bins/${name}.usage" 2>/dev/null || echo '{}'; exit 0; }
prompt="$2"
# The shell finds the id by itself: a pipe through sed that comes back empty would write ".txt" and still look like work.
id=\${prompt#*"
Task t"}
[ "$id" = "$prompt" ] && id= || id=t\${id%%:*}
# together: the verdict lines of the check of all jobs together (together-once: only of the first one). refused-once: do the work, then get refused before the handoff.
if [ -f "$bins/${name}.refused-once" ] && [ -n "$id" ]; then rm "$bins/${name}.refused-once"; echo ${name} >> "$id.txt"; echo 'auto-denied' >&2; printf '%s' '${wrap('')}'; exit 0; fi
refused() { [ -f "$bins/${name}.refused" ] && { echo 'auto-denied' >&2; printf '%s' '${wrap('')}'; exit 0; }; }
case "$*" in
  *"${planFlag}"*)
    if printf '%s' "$prompt" | grep -q 'You are planning'; then [ -f "$bins/plan.delay" ] && sleep "$(cat "$bins/plan.delay")"; cat "$bins/plan.response"; exit 0; fi
    if printf '%s' "$prompt" | grep -q 'You are answering'; then
      [ -f "$bins/${name}.cap" ] && { echo "RESOURCE_EXHAUSTED: quota" >&2; exit 1; }
      [ -f "$bins/answer.delay" ] && sleep "$(cat "$bins/answer.delay")"
      refused; printf '%s' '${wrap('It is a small file.')}'; exit 0
    fi
    refused
    if printf '%s' "$prompt" | grep -q 'You are checking'; then
      ls > "$bins/together.files"; [ -f "$bins/keep-look" ] && cp .cadre-look/* "$(cat "$bins/keep-look")" # the pictures are gone with the folder
      v=$(cat "$bins/together" 2>/dev/null || cat "$bins/together-once" 2>/dev/null || echo 'VERDICT: PASS'); rm -f "$bins/together-once"
      printf '%s' '${wrap('VV')}' | sed "s/VV/$v/"; exit 0
    fi
    [ -f "$bins/${name}.review-delay" ] && sleep "$(cat "$bins/${name}.review-delay")"
    n=$(cat "$bins/${name}.reviews" 2>/dev/null || echo 0); n=$((n+1)); echo $n > "$bins/${name}.reviews"
    v=PASS; [ -f "$bins/${name}.changes" ] && v=CHANGES; [ -f "$bins/${name}.changes-once" ] && [ $n = 1 ] && v=CHANGES
    printf '%s' '${wrap('VERDICT: VV')}' | sed "s/VV/$v/"; exit 0;;
esac
[ -f "$bins/${name}.cap" ] && { echo "RESOURCE_EXHAUSTED: quota" >&2; exit 1; }
refused
[ -n "$id" ] || { echo "fake ${name}: no task id in the prompt" >&2; exit 1; }
# last.fails: the job that makes the last fixes fails.
printf '%s' "$prompt" | grep -q 'These are the last fixes' && [ -f "$bins/last.fails" ] && { echo 'it broke' >&2; exit 1; }
touch "$bins/started.$id"
[ -f "$bins/${name}.delay" ] && sleep "$(cat "$bins/${name}.delay")"
# Barrier: wait (up to 5s) until N jobs have started, to prove they run side by side.
want=$(cat "$bins/barrier" 2>/dev/null || echo 1); i=0
while [ "$(ls "$bins" | grep -c '^started\.')" -lt "$want" ] && [ $i -lt 50 ]; do sleep 0.1; i=$((i+1)); done
# steps: write a step list and report a tool call, then hold for that many seconds.
if [ -f "$bins/steps" ]; then
  printf -- '- [x] Read the code\\n- [ ] Write %s.txt\\n- [ ] Check it\\n' "$id" > JOB_STEPS.md
  echo '${tool}'
  sleep "$(cat "$bins/steps")"
fi
echo ${name} >> "$id.txt"
echo "did $id" > HANDOFF.md
[ -f "$bins/try" ] && cp "$bins/try" TRY_IT.json # try: the steps to try the page with
echo $id >> "$bins/${name}.done"
printf '%s' '${wrap('done')}'
`;
const claudeBody = common('claude', '--permission-mode plan', (t) => `{"type":"result","subtype":"success","is_error":false,"result":"${t}","total_cost_usd":0.25}`, `{"type":"assistant","message":{"content":[{"type":"tool_use","id":"a","name":"Bash","input":{"command":"npm test"}}]}}`);
const agyBody = common('agy', '--mode plan', (t) => `{"status":"SUCCESS","response":"${t}"}`, `{"event":"step_update","step_update":{"state":"ACTIVE","step_type":"tool","tool_name":"write_to_file","tool_info":{"name":"write_to_file","parameters":{"TargetFile":"/w/notes.md"}}}}`);

export function setup(subtasks: object[]) {
  const repo = tempDir('repo-');
  const g = (...a: string[]) => execFileSync('git', a, { cwd: repo });
  g('init', '-q', '-b', 'main');
  g('config', 'user.email', 't@t');
  g('config', 'user.name', 't');
  writeFileSync(join(repo, 'README.md'), 'hi\n');
  g('add', '.');
  g('commit', '-q', '-m', 'init');
  const bins = tempDir('bins-');
  const planText = '```json\n' + JSON.stringify({ goal: 'g', subtasks }) + '\n```';
  writeFileSync(join(bins, 'plan.response'), JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: planText }));
  const opts = { claudeBin: fakeBin(bins, 'claude', claudeBody), agyBin: fakeBin(bins, 'agy', agyBody) };
  return { repo, bins, opts };
}

export const two = [
  { id: 't1', title: 'one', owner: 'claude', files: ['t1.txt'], dependsOn: [], doneCheck: 'test -f t1.txt' },
  { id: 't2', title: 'two', owner: 'agy', files: ['t2.txt'], dependsOn: [], doneCheck: null },
];

/** Environment for an app test that needs both agents installed and signed in, and doesn't care what they do. */
export const ready = () => {
  const { opts } = setup(two);
  return { CLAUDE_BIN: opts.claudeBin, AGY_BIN: opts.agyBin };
};
