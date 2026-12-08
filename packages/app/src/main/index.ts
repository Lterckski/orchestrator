import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import { join } from 'node:path';
import { preflight } from '@orchestrator/engine';

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1100,
    height: 720,
    minWidth: 760,
    minHeight: 520,
    title: 'Orchestrator',
    backgroundColor: '#0f1115',
    webPreferences: { preload: join(__dirname, '../preload/index.js'), sandbox: true, contextIsolation: true },
  });
  if (process.env.ELECTRON_RENDERER_URL) win.loadURL(process.env.ELECTRON_RENDERER_URL);
  else win.loadFile(join(__dirname, '../renderer/index.html'));
}

// The renderer can only ask for these, through the preload bridge.
ipcMain.handle('repo:choose', async () => {
  // Tests set this so they don't need a real dialog.
  if (process.env.ORCH_TEST_REPO) return process.env.ORCH_TEST_REPO;
  const r = await dialog.showOpenDialog({ properties: ['openDirectory'], title: 'Choose a project folder' });
  return r.canceled ? null : r.filePaths[0];
});

ipcMain.handle('repo:check', async (_e, dir: string) => {
  try {
    const { repo, base, baseSha } = await preflight(dir);
    return { ok: true as const, repo, base, baseSha };
  } catch (err) {
    return { ok: false as const, error: (err as Error).message };
  }
});

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => BrowserWindow.getAllWindows().length === 0 && createWindow());
});
app.on('window-all-closed', () => process.platform !== 'darwin' && app.quit());
