import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setup, two } from '../../engine/test/agents';
import { tempDir } from '../../engine/test/fakes';

// The browser inside Cadre: it shows what a run made, and what it shows can't reach Cadre or the Mac's files.
type Files = Record<string, string>;

/** Run the two fake jobs in a project that holds these files, up to the Review screen. */
async function review(files: Files, more?: (repo: string) => void) {
  const s = setup(two);
  for (const [name, text] of Object.entries(files)) writeFileSync(join(s.repo, name), text);
  more?.(s.repo);
  execFileSync('git', ['add', '.'], { cwd: s.repo });
  execFileSync('git', ['commit', '-qm', 'files', '--allow-empty'], { cwd: s.repo });
  const app = await electron.launch({
    args: ['.', '--no-sandbox'],
    env: { ...process.env, ORCH_HOME: tempDir('home-'), ORCH_TASKS_ROOT: tempDir('tasks-'), ORCH_TEST_REPO: s.repo, CLAUDE_BIN: s.opts.claudeBin, AGY_BIN: s.opts.agyBin },
  });
  const page = await app.firstWindow();
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.getByRole('button', { name: 'Project or folder' }).click();
  await page.getByRole('menuitem', { name: 'Choose project folder' }).click();
  await page.getByLabel('Your goal').fill('add two files');
  await page.getByRole('button', { name: 'Plan it' }).click();
  await page.getByRole('button', { name: 'Approve and start' }).click();
  await expect(page.getByRole('heading', { name: '2 ready to merge' })).toBeVisible({ timeout: 20_000 });
  return { app, page, repo: s.repo };
}
/** Run code in the previewed page. Undefined while there is none. */
const inPreview = (app: ElectronApplication, code: string) =>
  app.evaluate(async ({ BrowserWindow }, code) => {
    const view = BrowserWindow.getAllWindows()[0].contentView.children.at(-1) as Electron.WebContentsView | undefined;
    if (!view?.webContents || view.webContents.isLoading()) return undefined;
    return view.webContents.executeJavaScript(code, true).catch((e: Error) => `threw ${e.message}`);
  }, code);
const views = (app: ElectronApplication) => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children.length);
const copies = (repo: string) => readdirSync(join(repo, 'orchestrator/worktrees')).flatMap((r) => readdirSync(join(repo, 'orchestrator/worktrees', r))).filter((n) => n === 'preview');
const open = (page: Page) => page.getByRole('button', { name: 'Preview', exact: true }).click();
const calculator = '<title>Calc</title><button onclick="out.textContent=2+3">=</button><p id=out></p><script type="module" src="/lib.js"></script>';

test('Preview opens the page the jobs made, together, and it works; closing leaves nothing behind', async () => {
  const { app, page, repo } = await review({ 'index.html': calculator, 'lib.js': 'const [a, b] = await Promise.all(["t1.txt", "t2.txt"].map((f) => fetch(f).then((r) => r.text()))); window.both = a + b;', 'about.html': 'about' });
  await open(page);
  const pane = page.getByRole('dialog', { name: 'Preview' });
  await expect(pane).toContainText('2 jobs together, not merged yet');
  await expect.poll(() => inPreview(app, 'window.both')).toBe('claude\nagy\n');
  expect(await inPreview(app, 'document.querySelector("button").click(), out.textContent')).toBe('5');
  expect(existsSync(join(repo, 't1.txt'))).toBe(false);

  // It fills the space under the toolbar.
  const [box, host] = [await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children.at(-1)!.getBounds()), await pane.getByTestId('preview-page').boundingBox()];
  expect(Math.abs(box.y - host!.y) + Math.abs(box.width - host!.width) + Math.abs(box.height - host!.height)).toBeLessThan(4);

  await pane.getByLabel('Page').selectOption('about.html');
  await expect.poll(() => inPreview(app, 'document.body.textContent')).toBe('about');
  await pane.getByRole('button', { name: 'Back' }).click();
  await expect.poll(() => inPreview(app, 'document.title')).toBe('Calc');
  await expect(pane.getByLabel('Page')).toHaveValue('index.html'); // the picker follows

  await pane.getByRole('button', { name: 'Close preview' }).click();
  await expect(pane).toHaveCount(0);
  await expect.poll(() => views(app)).toBe(0);
  await expect.poll(() => copies(repo)).toEqual([]);

  // After the merge, the same button shows the project as it is now.
  await page.getByRole('button', { name: 'Merge 2 into main' }).click();
  await open(page);
  await expect(page.getByRole('dialog', { name: 'Preview' })).toContainText('main as it is now');
  await expect.poll(() => inPreview(app, 'window.both')).toBe('claude\nagy\n');
  await app.close();
  expect(copies(repo)).toEqual([]);
});

test('a previewed page cannot reach Cadre, other files, permissions, new windows or other sites', async () => {
  const outside = join(tempDir('secret-'), 'secret.txt');
  writeFileSync(outside, 'top secret');
  const { app, page } = await review({ 'index.html': 'hi' }, (repo) => symlinkSync(outside, join(repo, 'link.txt')));
  await open(page);
  await expect.poll(() => inPreview(app, 'document.body.textContent.trim()')).toBe('hi');
  expect(await inPreview(app, '[typeof orchestrator, typeof require, typeof process].join()')).toBe('undefined,undefined,undefined');
  expect(await inPreview(app, 'fetch("/link.txt").then((r) => r.status)')).toBe(404);
  expect(await inPreview(app, 'fetch("/..%2f..%2f..%2f..%2fREADME.md").then((r) => r.status)')).toBe(404);
  expect(await inPreview(app, `fetch(${JSON.stringify('file://' + outside)}).then(() => "read", () => "refused")`)).toBe('refused');
  expect(await inPreview(app, 'navigator.mediaDevices.getUserMedia({ audio: true }).then(() => "heard", () => "refused")')).toBe('refused');
  expect(await inPreview(app, 'window.open("https://example.com") === null')).toBe(true);
  await inPreview(app, 'void (location.href = "https://example.com")');
  await page.waitForTimeout(500);
  expect(await inPreview(app, 'document.body.textContent.trim()')).toBe('hi');
  await app.close();
});

test('a project with a dev server is started after a yes, and stopped with the preview', async () => {
  const server = 'require("http").createServer((q, r) => r.end("<p>served</p>")).listen(0, function () { console.log("Local: http://localhost:" + this.address().port); require("fs").writeFileSync(process.env.PID_FILE, String(process.pid)); });';
  const pidFile = join(tempDir('pid-'), 'pid');
  process.env.PID_FILE = pidFile;
  const { app, page } = await review({ 'package.json': JSON.stringify({ scripts: { dev: 'node server.js' } }), 'server.js': server });
  const answer = (response: number) =>
    app.evaluate(({ dialog }, response) => {
      dialog.showMessageBox = (async (_w: unknown, o: { detail: string }) => (((globalThis as { told?: string }).told = o.detail), { response, checkboxChecked: false })) as unknown as typeof dialog.showMessageBox;
    }, response);
  await answer(1);
  await open(page);
  await expect(page.getByRole('dialog', { name: 'Preview' })).toHaveCount(0);
  expect(await app.evaluate(() => (globalThis as { told?: string }).told)).toContain('npm run dev');
  expect(existsSync(pidFile)).toBe(false);

  await answer(0);
  await open(page);
  await expect.poll(() => inPreview(app, 'document.body.textContent'), { timeout: 15_000 }).toBe('served');
  const pid = Number(execFileSync('cat', [pidFile], { encoding: 'utf8' }));
  await page.getByRole('button', { name: 'Close preview' }).click();
  const alive = () => {
    try {
      return process.kill(pid, 0);
    } catch {
      return false;
    }
  };
  await expect.poll(alive).toBe(false);
  await app.close();
});

test('it says so when there is no page to open, or the dev server fails', async () => {
  const none = await review({});
  await open(none.page);
  await expect(none.page.getByRole('dialog', { name: 'Preview' }).getByRole('alert')).toContainText('no web page');
  await none.app.close();

  const broken = await review({ 'package.json': JSON.stringify({ scripts: { dev: 'echo the port is taken && exit 3' } }) });
  await broken.app.evaluate(({ dialog }) => {
    dialog.showMessageBox = (async () => ({ response: 0, checkboxChecked: false })) as unknown as typeof dialog.showMessageBox;
  });
  await open(broken.page);
  await expect(broken.page.getByRole('dialog', { name: 'Preview' }).getByRole('alert')).toContainText('the port is taken', { timeout: 15_000 });
  await broken.app.close();
});

test('reloading the Cadre window takes the preview away with it', async () => {
  const { app, page } = await review({ 'index.html': 'hi' });
  await open(page);
  await expect.poll(() => inPreview(app, 'document.body.textContent.trim()')).toBe('hi');
  await page.reload();
  await expect.poll(() => views(app)).toBe(0);
  await app.close();
});
