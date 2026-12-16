import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export function tempDir(prefix = 'orch-'): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

/**
 * Write a fake CLI into dir/name. It saves its arguments (one per line) to
 * dir/name.args (and appends them to dir/name.history) and its working folder to dir/name.cwd, then runs `body` (sh).
 */
export function fakeBin(dir: string, name: string, body: string): string {
  const path = join(dir, name);
  writeFileSync(
    path,
    `#!/bin/sh\nargs=$(for a in "$@"; do printf '%s\\n' "$a"; done)\nprintf '%s\\n' "$args" > "${dir}/${name}.args"\n# One append per call, so calls running at once (a job and \`agy usage\`) can't mix their lines.\nprintf '%s\\n' "$args" >> "${dir}/${name}.history"\npwd > "${dir}/${name}.cwd"\n${body}\n`,
  );
  chmodSync(path, 0o755);
  return path;
}
