import { app, BrowserWindow, dialog, ipcMain, session, systemPreferences } from 'electron';
import { join } from 'node:path';
import { registerEngine } from './bridge';
import { fixPath } from './path';

fixPath();

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1100,
    height: 720,
    minWidth: 920,
    minHeight: 520,
    title: 'Cadre',
    backgroundColor: '#0f1115',
    webPreferences: { preload: join(__dirname, '../preload/index.js'), sandbox: true, contextIsolation: true },
  });
  // The window only ever shows the app itself: no new windows, no navigating away.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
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

registerEngine();

app.whenReady().then(() => {
  // The packaged app gets its icon from electron-builder; `npm run launch` would show Electron's in the Dock.
  if (!app.isPackaged) app.dock?.setIcon(join(__dirname, '../../assets/icon.png'));
  // The window gets the microphone, for the voice-typing waveform, and may put text on the clipboard (the Copy buttons), not read it.
  const micOnly = (permission: string, details?: { mediaTypes?: string[] }) =>
    permission === 'media' && (details?.mediaTypes ?? ['audio']).every((t) => t === 'audio');
  session.defaultSession.setPermissionRequestHandler((_wc, permission, done, details) => {
    const ok = permission === 'clipboard-sanitized-write' || micOnly(permission, details as { mediaTypes?: string[] });
    if (ok && process.platform === 'darwin') systemPreferences.askForMediaAccess('microphone').then(done);
    else done(ok);
  });
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media' || permission === 'clipboard-sanitized-write');
  createWindow();
  app.on('activate', () => BrowserWindow.getAllWindows().length === 0 && createWindow());
});
app.on('window-all-closed', () => process.platform !== 'darwin' && app.quit());
