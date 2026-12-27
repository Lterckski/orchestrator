import { app, BrowserWindow, dialog, ipcMain, net, protocol, session, WebContentsView, type IpcMainInvokeEvent, type Session } from 'electron';
import { realpathSync, statSync } from 'node:fs';
import { join, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { closePreview, localUrl, openPreview, runShell, type Plan, type Preview } from '@orchestrator/engine';

export const SCHEME = 'cadre-preview';
// Must run before the app is ready. "Standard" and "secure" make it behave like a normal https site.
protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);

/** How long installing and starting a dev server may take. */
const START_MS = 5 * 60_000;

/** The files of the copy, as a site. Nothing outside it, also not through a link in it. */
export function serveFiles(from: Session, dir: string): void {
  const root = realpathSync(dir);
  from.protocol.handle(SCHEME, (req) => {
    try {
      const url = new URL(req.url);
      let file = realpathSync(join(root, decodeURIComponent(url.pathname)));
      if (statSync(file).isDirectory()) {
        if (!url.pathname.endsWith('/')) return Response.redirect(`${url.origin}${url.pathname}/${url.search}`);
        file = realpathSync(join(file, 'index.html'));
      }
      if (file.startsWith(root + sep)) return net.fetch(pathToFileURL(file).href);
    } catch {
      // not there
    }
    return new Response('Not found', { status: 404 });
  });
}

export const pageUrl = (page: string) => `${SCHEME}://work/${page.split('/').map(encodeURIComponent).join('/')}`;

/** Run the project's own dev server and wait for the address it prints. */
function startServer(start: NonNullable<Preview['start']>, signal: AbortSignal): { url: Promise<string>; ended: Promise<unknown> } {
  let found: (url: string) => void;
  const printed = new Promise<string>((resolve) => (found = resolve));
  // BROWSER=none: some dev servers open the browser by themselves.
  const ended = runShell(start.command, {
    cwd: start.cwd,
    env: { ...process.env, BROWSER: 'none' },
    signal,
    onLine: (line) => {
      const url = localUrl(line);
      if (url) found(url);
    },
  });
  const failed = ended.then((r): never => {
    const said = (r.stdout + r.stderr).trim().split('\n').slice(-12).join('\n');
    throw new Error(`The project's own server stopped before there was a page to show.\n\n${said}`);
  });
  const late = new Promise<never>((_, reject) => setTimeout(reject, START_MS, new Error('The project was started, but it never said at which address its page is.')).unref());
  return { url: Promise.race([printed, failed, late]), ended };
}

/** The browser inside Cadre. It shows code that agents wrote, so it gets a session of its own, no bridge to Cadre and no permissions. */
export function registerPreview(planFor: (dir: string, run: unknown) => { repo: string; plan: Plan }): void {
  let count = 0;
  let current: { win: BrowserWindow; view?: WebContentsView; pages: string[]; close: () => Promise<void> } | undefined;

  const open = async (e: IpcMainInvokeEvent, dir: string, run: unknown, ids: unknown) => {
    await current?.close();
    const { repo, plan } = planFor(dir, run);
    const win = BrowserWindow.fromWebContents(e.sender)!;
    const stop = new AbortController();
    let made: Promise<Preview> | undefined;
    let ended: Promise<unknown> | undefined;
    let closing: Promise<void> | undefined;
    const me: NonNullable<typeof current> = {
      win,
      pages: [],
      close: () =>
        (closing ??= (async () => {
          stop.abort();
          win.webContents.off('did-start-loading', me.close);
          win.off('closed', me.close);
          if (me.view) {
            if (!win.isDestroyed()) win.contentView.removeChildView(me.view);
            me.view.webContents.close();
          }
          await made?.catch(() => {});
          await ended;
          await closePreview(repo, plan);
          if (current === me) current = undefined;
        })()),
    };
    current = me;
    // The page that asked for it is gone after a reload, so nothing could close it.
    win.webContents.on('did-start-loading', me.close);
    win.on('closed', me.close);

    try {
      made = openPreview(repo, plan, Array.isArray(ids) ? ids.map(String) : []);
      const { dir: copy, pages, start } = await made;
      if (stop.signal.aborted) return null;

      let url: string;
      const own = session.fromPartition(`preview-${++count}`); // in memory only, new each time
      if (start) {
        const r = await dialog.showMessageBox(win, {
          type: 'question',
          message: 'Start this project to preview it?',
          detail: `${start.command}\n\n“${start.command.split(' ').at(-1)}” runs: ${start.script}\n\nIt runs on this Mac, in a copy of the project, until you close the preview. Installing downloads the packages the project asks for.`,
          buttons: ['Start it', 'Cancel'],
          defaultId: 0,
          cancelId: 1,
        });
        if (r.response !== 0 || stop.signal.aborted) return (await me.close(), null);
        const server = startServer(start, stop.signal);
        ended = server.ended;
        url = await server.url;
      } else {
        if (!pages.length) {
          const waiting = !(Array.isArray(ids) && ids.length) ? plan.subtasks.filter((s) => s.status === 'reviewed') : [];
          throw new Error(
            waiting.length
              ? `There is no web page in what you have so far. Finished but not added yet: ${waiting.map((s) => `“${s.title}”`).join(', ')}. Go to Review to preview and add them.`
              : 'There is no web page in this work, so there is nothing to show here.',
          );
        }
        serveFiles(own, copy);
        me.pages = pages;
        url = pageUrl(pages[0]);
      }
      if (stop.signal.aborted) return null;

      own.setPermissionRequestHandler((_wc, _permission, done) => done(false));
      own.setPermissionCheckHandler(() => false);
      const view = new WebContentsView({ webPreferences: { session: own, sandbox: true, contextIsolation: true, safeDialogs: true } });
      const wc = view.webContents;
      const home = new URL(url).host;
      wc.setWindowOpenHandler(() => ({ action: 'deny' }));
      const stay = (ev: Electron.Event, to: string) => new URL(to).host !== home && ev.preventDefault();
      wc.on('will-navigate', (ev) => stay(ev, ev.url));
      wc.on('will-redirect', (ev) => ev.isMainFrame && stay(ev, ev.url));
      wc.on('did-navigate', (_ev, to) => {
        const page = pages.find((p) => pageUrl(p) === to.split(/[?#]/)[0]);
        if (page && !win.isDestroyed()) win.webContents.send('preview:at', page);
      });
      // ⌘R would reload Cadre itself.
      wc.on('before-input-event', (ev, k) => {
        if (k.type !== 'keyDown' || !(k.meta || k.control) || k.key.toLowerCase() !== 'r') return;
        ev.preventDefault();
        wc.reload();
      });
      view.setBounds({ x: 0, y: 0, width: 0, height: 0 }); // the window says where it goes
      me.view = view;
      win.contentView.addChildView(view);
      // Some servers print their address just before they answer.
      for (let left = 10; ; left--) {
        const failed = await wc.loadURL(url).catch((err: Error) => err);
        if (stop.signal.aborted) return null;
        if (!failed) break;
        if (!left) throw failed;
        await new Promise((r) => setTimeout(r, 500));
      }
      return { pages };
    } catch (err) {
      const stopped = stop.signal.aborted;
      await me.close();
      if (stopped) return null;
      throw err;
    }
  };

  ipcMain.handle('preview:open', async (e, dir: string, run: unknown, ids: unknown) => {
    try {
      return { ok: true, value: await open(e, dir, run, ids) };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  });
  ipcMain.handle('preview:place', (e, r: Record<'x' | 'y' | 'width' | 'height', number>) => {
    const zoom = e.sender.getZoomFactor();
    const px = (n: unknown) => Math.max(0, Math.round((Number(n) || 0) * zoom));
    current?.view?.setBounds({ x: px(r?.x), y: px(r?.y), width: px(r?.width), height: px(r?.height) });
  });
  ipcMain.handle('preview:page', (_e, page: string) => {
    if (current?.pages.includes(page)) current.view?.webContents.loadURL(pageUrl(page)).catch(() => {});
  });
  ipcMain.handle('preview:back', () => current?.view?.webContents.navigationHistory.goBack());
  ipcMain.handle('preview:reload', () => current?.view?.webContents.reload());
  ipcMain.handle('preview:close', () => current?.close());

  // Stop the dev server and remove the copy before Cadre is gone.
  app.on('before-quit', (e) => {
    if (!current) return;
    e.preventDefault();
    current.close().finally(() => app.quit());
  });
}
