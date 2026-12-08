import { defineConfig } from '@playwright/test';

// One worker: Electron downloads its binary on first launch, and parallel launches race on it (ETXTBSY).
export default defineConfig({ testDir: 'test', timeout: 30_000, workers: 1 });
