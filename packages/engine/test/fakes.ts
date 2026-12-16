import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export function tempDir(prefix = 'orch-'): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

/**
 * Write a fake CLI into dir/name. It saves its arguments (one per line) to
 * dir/name.args (and keeps every call's arguments in dir/name.calls/, one file per call) and its working folder to dir/name.cwd, then runs `body` (sh).
 */
export function fakeBin(dir: string, name: string, body: string): string {
  const path = join(dir, name);
  writeFileSync(
    path,
    `#!/bin/sh\nmkdir -p "${dir}/${name}.calls"\ncall="${dir}/${name}.calls/$$"\nfor a in "$@"; do printf '%s\\n' "$a"; done > "$call"\ncp "$call" "${dir}/${name}.args"\npwd > "${dir}/${name}.cwd"\n${body}\n`,
  );
  chmodSync(path, 0o755);
  return path;
}
