import { session, WebContentsView } from 'electron';
import type { Look, TryIt, TryStep } from '@orchestrator/engine';
import { pageUrl, SCHEME, serveFiles } from './preview';

const SIZE = { width: 1100, height: 800 };
const PHONE = { width: 390, height: 780 };
/** One page with its steps may take this long. */
const LIMIT = 60_000;
let count = 0;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Open pages of a folder out of sight, use them as a person would, and take a picture after each step.
 * Agents wrote these pages, so like in the preview they get a session of their own, no bridge to Cadre and no permissions.
 */
export async function look(dir: string, tries: TryIt[], signal?: AbortSignal): Promise<Look[]> {
  const out: Look[] = [];
  for (const t of tries) out.push(await lookAt(dir, t, signal));
  return out;
}

async function lookAt(dir: string, { page, steps }: TryIt, signal?: AbortSignal): Promise<Look> {
  const own = session.fromPartition(`look-${++count}`); // in memory only, new each time
  serveFiles(own, dir);
  own.setPermissionRequestHandler((_wc, _permission, done) => done(false));
  own.setPermissionCheckHandler(() => false);
  own.on('will-download', (e) => e.preventDefault());
  const view = new WebContentsView({ webPreferences: { session: own, sandbox: true, contextIsolation: true, offscreen: true, disableDialogs: true, backgroundThrottling: false } });
  const wc = view.webContents;
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  const stay = (e: Electron.Event, to: string) => !to.startsWith(`${SCHEME}:`) && e.preventDefault();
  wc.on('will-navigate', (e) => stay(e, e.url));
  wc.on('will-redirect', (e) => stay(e, e.url));

  const look: Look = { page, shots: [], errors: [] };
  const send = (method: string, params?: object) => wc.debugger.sendCommand(method, params);
  // What is typed in a text box isn't part of the page's text.
  const text = () => wc.executeJavaScript(`(document.body?.innerText ?? '') + [...document.querySelectorAll('input:not([type=password]), textarea')].filter((e) => e.value).map((e) => '\\n[typed: ' + e.value + ']').join('')`).then(String);
  const shoot = async (name: string, problem?: string) => {
    await wait(350); // let a transition end
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    look.shots.push({ name, png: Buffer.from(data, 'base64'), text: problem ?? (await text()) });
  };
  const size = (s: typeof SIZE) => send('Emulation.setDeviceMetricsOverride', { ...s, deviceScaleFactor: 1, mobile: false });

  const work = async () => {
    await wc.loadURL('about:blank'); // the debugger has nothing to talk to before a first page
    wc.debugger.attach();
    wc.debugger.on('message', (_e, method, p) => {
      if (method === 'Runtime.exceptionThrown') look.errors.push(p.exceptionDetails.exception?.description ?? p.exceptionDetails.text);
      if (method === 'Log.entryAdded' && p.entry.level === 'error') look.errors.push(`${p.entry.text} ${p.entry.url ?? ''}`.trim());
    });
    view.setBounds({ x: 0, y: 0, ...SIZE });
    await Promise.all([send('Page.enable'), send('Runtime.enable'), send('Log.enable'), size(SIZE)]);
    await wc.loadURL(pageUrl(page));
    await shoot('as it opens');
    for (const s of steps) {
      const problem = await act(wc, send, s).then(() => undefined, (e: Error) => `(this step did not work: ${e.message})`);
      await shoot(nameOf(s), problem);
    }
    await size(PHONE);
    await shoot('the same moment on a phone-sized window');
    return look;
  };

  let stop = () => {};
  const ended = new Promise<never>((_, reject) => {
    const late = setTimeout(reject, LIMIT, new Error('it took too long'));
    const abort = () => reject(new Error('stopped'));
    signal?.addEventListener('abort', abort);
    stop = () => (clearTimeout(late), signal?.removeEventListener('abort', abort));
  });
  try {
    return await Promise.race([work(), ended]);
  } finally {
    stop();
    wc.close();
  }
}

const nameOf = (s: TryStep) => ('click' in s ? `after clicking ${s.click}` : 'press' in s ? `after pressing ${s.press}` : `after typing "${s.type}" into ${s.into}`);

/** Do one step with real mouse and key events, so a covered button or a missing key handler shows. */
async function act(wc: Electron.WebContents, send: (method: string, params?: object) => Promise<unknown>, s: TryStep): Promise<void> {
  if ('press' in s) return press(send, s.press);
  // Typing at the page itself: no click, which would press whatever is in the middle of it.
  if ('type' in s && /^(body|html|document)$/i.test(s.into.trim())) {
    await wc.executeJavaScript('document.activeElement?.blur()');
    return typeKeys(send, s.type);
  }
  const at = (await wc.executeJavaScript(`(() => {
    const el = document.querySelector(${JSON.stringify('click' in s ? s.click : s.into)});
    if (!el) return null;
    el.scrollIntoView({ block: 'center', behavior: 'instant' });
    const r = el.getBoundingClientRect();
    return r.width && r.height ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null;
  })()`)) as { x: number; y: number } | null;
  if (!at) throw new Error(`nothing visible matches ${'click' in s ? s.click : s.into}`);
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, ...at, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 });
  if ('type' in s) await typeKeys(send, s.type);
}

/** One key press per character, because a page that listens for keys never notices text that is just put in. */
async function typeKeys(send: (method: string, params?: object) => Promise<unknown>, text: string): Promise<void> {
  for (const c of text.replace(/\r\n?/g, '\n')) await press(send, c === '\n' ? 'Enter' : c);
}

const KEYS: Record<string, { code: number; text?: string }> = {
  Enter: { code: 13, text: '\r' }, Escape: { code: 27 }, Backspace: { code: 8 }, Delete: { code: 46 }, Tab: { code: 9 },
  ArrowLeft: { code: 37 }, ArrowUp: { code: 38 }, ArrowRight: { code: 39 }, ArrowDown: { code: 40 },
};

async function press(send: (method: string, params?: object) => Promise<unknown>, key: string): Promise<void> {
  const known = KEYS[key] ?? (key === 'Space' ? { code: 32, text: ' ' } : [...key].length === 1 ? { code: 0, text: key } : undefined);
  if (!known) throw new Error(`there is no key called ${key}`);
  const k = { key: key === 'Space' ? ' ' : key, windowsVirtualKeyCode: known.code };
  await send('Input.dispatchKeyEvent', { type: known.text ? 'keyDown' : 'rawKeyDown', ...k, text: known.text });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', ...k });
}
