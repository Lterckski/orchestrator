import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';

/**
 * A Mac app opened from Finder or the Dock gets a bare PATH, so `claude` and `agy` aren't found.
 * Ask the user's login shell for its PATH, and add agy's default install folder.
 */
export function fixPath(): void {
  if (process.platform === 'win32') return;
  let fromShell = '';
  try {
    const out = execFileSync(process.env.SHELL || '/bin/zsh', ['-ilc', 'printf "__PATH__%s__PATH__" "$PATH"'], { encoding: 'utf8', timeout: 5000 });
    fromShell = out.match(/__PATH__(.*)__PATH__/)?.[1] ?? '';
  } catch {
    /* keep what we have */
  }
  const parts = [...fromShell.split(':'), ...(process.env.PATH ?? '').split(':'), join(homedir(), '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin'];
  process.env.PATH = [...new Set(parts.filter(Boolean))].join(':');
}
