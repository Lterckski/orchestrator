import { spawn } from 'node:child_process';

export interface ProcResult {
  code: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

/** Run a program and collect its output. onLine gets each stdout line as it arrives. Never throws: a missing program is code 127. */
export function runProcess(
  bin: string,
  args: string[],
  opts: { cwd: string; timeoutMs?: number; env?: NodeJS.ProcessEnv; onLine?: (line: string) => void },
): Promise<ProcResult> {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const child = spawn(bin, args, { cwd: opts.cwd, env: opts.env ?? process.env, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
    const timer = opts.timeoutMs
      ? setTimeout(() => {
          timedOut = true;
          // Kill the whole process group, so children of the program stop too.
          try {
            if (process.platform === 'win32' || !child.pid) throw new Error('no process group');
            process.kill(-child.pid, 'SIGTERM');
          } catch {
            child.kill('SIGTERM');
          }
        }, opts.timeoutMs)
      : undefined;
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
      if (timer) clearTimeout(timer);
      resolve({ code: 127, stdout, stderr: stderr + String(err.message), timedOut });
    });
    child.on('close', (code) => {
      if (timer) clearTimeout(timer);
      if (line) opts.onLine?.(line);
      resolve({ code: code ?? 1, stdout, stderr, timedOut });
    });
  });
}

/** Run a shell command line the way the user's system does (sh on Mac/Linux, cmd on Windows). */
export function runShell(command: string, opts: { cwd: string; timeoutMs?: number }): Promise<ProcResult> {
  return process.platform === 'win32'
    ? runProcess(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', command], opts)
    : runProcess('sh', ['-c', command], opts);
}
