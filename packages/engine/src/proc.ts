import { spawn } from 'node:child_process';

export interface ProcResult {
  code: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

/** How long a program gets to quit by itself before it is killed. */
const GRACE_MS = 3000;

/** Run a program and collect its output. onLine gets each stdout line as it arrives. Never throws: a missing program is code 127. Aborting `signal` stops it. */
export function runProcess(
  bin: string,
  args: string[],
  opts: { cwd: string; timeoutMs?: number; env?: NodeJS.ProcessEnv; onLine?: (line: string) => void; signal?: AbortSignal },
): Promise<ProcResult> {
  if (opts.signal?.aborted) return Promise.resolve({ code: 1, stdout: '', stderr: '', timedOut: false });
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const child = spawn(bin, args, { cwd: opts.cwd, env: opts.env ?? process.env, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
    // Kill the whole process group, so children of the program stop too.
    const kill = (sig: NodeJS.Signals) => {
      try {
        if (process.platform === 'win32' || !child.pid) throw new Error('no process group');
        process.kill(-child.pid, sig);
      } catch {
        child.kill(sig);
      }
    };
    let force: NodeJS.Timeout | undefined;
    const stop = () => {
      kill('SIGTERM');
      force ??= setTimeout(() => kill('SIGKILL'), GRACE_MS);
    };
    const timer = opts.timeoutMs
      ? setTimeout(() => {
          timedOut = true;
          stop();
        }, opts.timeoutMs)
      : undefined;
    opts.signal?.addEventListener('abort', stop);
    const settle = () => {
      clearTimeout(timer);
      clearTimeout(force);
      opts.signal?.removeEventListener('abort', stop);
    };
    child.stdout.setEncoding('utf8');
    let line = '';
    child.stdout.on('data', (d: string) => {
      stdout += d;
      const parts = (line + d).split('\n');
      line = parts.pop()!;
      for (const l of parts) opts.onLine?.(l);
    });
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', (err: NodeJS.ErrnoException) => {
      settle();
      resolve({ code: 127, stdout, stderr: stderr + String(err.message), timedOut });
    });
    child.on('close', (code) => {
      settle();
      if (line) opts.onLine?.(line);
      resolve({ code: code ?? 1, stdout, stderr, timedOut });
    });
  });
}

/** Run a shell command line the way the user's system does (sh on Mac/Linux, cmd on Windows). */
export function runShell(command: string, opts: { cwd: string; timeoutMs?: number; signal?: AbortSignal }): Promise<ProcResult> {
  return process.platform === 'win32'
    ? runProcess(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', command], opts)
    : runProcess('sh', ['-c', command], opts);
}
