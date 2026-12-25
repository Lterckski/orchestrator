import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from 'vitest/config';

// Runs of the fake agents must not end up in the records in ~/.orchestrator.
export default defineConfig({ test: { env: { ORCH_HOME: mkdtempSync(join(tmpdir(), 'home-')) } } });
