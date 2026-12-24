import { describe, it, expect } from 'vitest';
import { realpathSync } from 'node:fs';
import { runProcess, runShell } from '../src/proc.js';

describe('runProcess', () => {
  it('returns exit code, stdout and stderr, in the given folder', async () => {
    const r = await runProcess('sh', ['-c', 'pwd; echo oops >&2; exit 2'], { cwd: '/tmp' });
    expect(r.code).toBe(2);
    expect(r.stdout.trim()).toBe(realpathSync('/tmp'));
    expect(r.stderr.trim()).toBe('oops');
  });

  it('reports a missing program as code 127 instead of throwing', async () => {
    const r = await runProcess('/no/such/bin', [], { cwd: '/tmp' });
    expect(r.code).toBe(127);
  });

  it('kills a run that passes its timeout', async () => {
    const r = await runProcess('sh', ['-c', 'sleep 5'], { cwd: '/tmp', timeoutMs: 100 });
    expect(r.timedOut).toBe(true);
  });

  it('runs a command line through the system shell', async () => {
    const r = await runShell('echo hi && exit 3', { cwd: '/tmp' });
    expect(r.stdout.trim()).toBe('hi');
    expect(r.code).toBe(3);
  });

  it('hands over each output line while the program runs, whole even when it arrives in pieces', async () => {
    const lines: string[] = [];
    const r = await runProcess('sh', ['-c', "printf 'one\\ntw'; sleep 0.1; printf 'o \\303'; sleep 0.1; printf '\\251\\nend'"], { cwd: '/tmp', onLine: (l) => lines.push(l) });
    expect(lines).toEqual(['one', 'two é', 'end']);
    expect(r.stdout).toBe('one\ntwo é\nend');
  });
});
