import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from '@playwright/test';

// Runs of the fake agents must not end up in the records in ~/.orchestrator.
process.env.ORCH_HOME ??= mkdtempSync(join(tmpdir(), 'home-'));

// One worker: Electron downloads its binary on first launch, and parallel launches race on it (ETXTBSY).
export default defineConfig({ testDir: 'test', timeout: 30_000, workers: 1 });
