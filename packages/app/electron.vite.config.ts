import { defineConfig } from 'electron-vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // Bundle the engine into the main process instead of loading it at runtime.
  main: { build: { externalizeDeps: { exclude: ['@orchestrator/engine'] } } },
  preload: {},
  renderer: { plugins: [react()] },
});
