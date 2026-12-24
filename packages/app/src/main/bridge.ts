import { app, ipcMain, Menu, shell, type WebContents } from 'electron';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { planOrReply, openRun, runDirOf, moveJob, type ChatTurn, runAll, resumeHeld, mergeApproved, preflight, readLedger, stateDirOf, agyUsage, claudeRunUsage, claudeQuota, checkClaudeLimits, newTaskFolder, tasksRoot, checkAgents, agyModels, groupModels, claudeProjects, agyProjects, listProjects, rememberProject, pinProject, readGoals, listTasks, type Plan, type EngineEvent, type AgentSettings, type Owner } from '@orchestrator/engine';

type Result<T> = { ok: true; value: T } | { ok: false; error: string };
const wrap = async <T>(f: () => Promise<T>): Promise<Result<T>> => {
  try {
    return { ok: true, value: await f() };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
};

/** Keep only a model and effort string for each known agent. The engine checks the values again before they become flags. */
function agentsFrom(v: unknown): Partial<Record<Owner, AgentSettings>> {
  const out: Partial<Record<Owner, AgentSettings>> = {};
  if (!v || typeof v !== 'object') return out;
  for (const id of ['claude', 'agy'] as const) {
    const a = (v as Record<string, unknown>)[id] as Record<string, unknown> | undefined;
    if (!a || typeof a !== 'object') continue;
    out[id] = {
      model: typeof a.model === 'string' ? a.model : undefined,
      effort: typeof a.effort === 'string' ? a.effort : undefined,
    };
  }
  return out;
}

/** Keep only well-formed chat turns, the last 20, each cut to 4000 characters. */
function historyFrom(v: unknown): ChatTurn[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((t): t is ChatTurn => !!t && typeof t === 'object' && ['you', 'claude', 'agy'].includes((t as ChatTurn).who) && typeof (t as ChatTurn).text === 'string')
    .slice(-20)
    .map((t) => ({ who: t.who, text: t.text.slice(0, 4000) }));
}

/** Engine calls the renderer may make. Plan approval and merge approval both come from the user's clicks. */
export function registerEngine(): void {
  const gates = new Map<number, (yes: boolean) => void>();
  let gateId = 0;
  // The plan the user approved lives here, in main. The renderer only names the repo,
  // so it can't swap in other jobs or done-checks (which run as shell commands).
  const plans = new Map<string, Plan>();
  const key = (dir: string) => (existsSync(dir) ? realpathSync(dir) : dir); // /tmp vs /private/tmp on macOS
  const running = new Set<string>();
  // One per folder with planning or a run going, for the Stop button.
  const stops = new Map<string, AbortController>();
  const stoppable = async <T>(dir: string, f: (signal: AbortSignal) => Promise<T>): Promise<T> => {
    const stop = new AbortController();
    stops.set(key(dir), stop);
    return f(stop.signal).finally(() => stops.get(key(dir)) === stop && stops.delete(key(dir)));
  };
  ipcMain.handle('stop', (_e, dir: string) => stops.get(key(dir))?.abort());
  // Agents run in their own process group, so they would outlive the app.
  app.on('will-quit', () => stops.forEach((s) => s.abort()));
  const planFor = (dir: string) => {
    const p = plans.get(key(dir));
    if (!p) throw new Error('No plan for this project. Make a plan first.');
    return p;
  };

  const taskRoot = () => process.env.ORCH_TASKS_ROOT || tasksRoot();

  // A task without a project gets its own fresh git folder, made only when the user asks for a plan.
  ipcMain.handle('task:new', (_e, goal: string) =>
    wrap(async () => preflight(await newTaskFolder(goal, taskRoot()))),
  );
  // Only folders this app planned in can be shown.
  ipcMain.handle('folder:show', (_e, dir: string) => plans.has(key(dir)) && shell.openPath(dir));

  const remember = (repo: string) => {
    if (!key(repo).startsWith(key(taskRoot()) + '/')) rememberProject(repo);
  };
  ipcMain.handle('repo:check', (_e, dir: string) =>
    wrap(async () => {
      const info = await preflight(dir);
      remember(info.repo);
      return info;
    }),
  );
  // Show a past run. Main reads its saved plan and holds it, so resuming or merging it works like any other run.
  ipcMain.handle('run:open', (_e, dir: string, run: unknown) =>
    wrap(async () => {
      if (running.has(key(dir))) throw new Error('This project has a run going. Wait for it to finish first.');
      const plan = await openRun(dir, String(run));
      plans.set(key(dir), plan);
      remember(dir);
      return plan;
    }),
  );

  // Sidebar: projects the user opened (pinned first) and task folders, each with the goals planned there.
  ipcMain.handle('sidebar:list', () => ({
    projects: listProjects()
      .filter((p) => existsSync(p.path))
      .map((p) => ({ ...p, goals: readGoals(p.path).slice(0, 20) })),
    tasks: listTasks(taskRoot()).slice(0, 30),
  }));
  // Folders Claude Code and Antigravity already know about, to open with one click. Only folder names and
  // Antigravity's project files are read, never conversations or sign-ins.
  ipcMain.handle('projects:imports', () => ({
    claude: claudeProjects(process.env.ORCH_CLAUDE_PROJECTS || undefined).slice(0, 6),
    agy: agyProjects(process.env.ORCH_AGY_PROJECTS || undefined).slice(0, 6),
  }));
  ipcMain.handle('project:pin', (_e, path: string, pinned: boolean) => pinProject(path, pinned));
  // Plan, reply, or change the plan main already holds ("edit"). The renderer never sends a plan itself.
  ipcMain.handle('plan:ask', (_e, dir: string, message: string, opts: unknown) =>
    wrap(() => stoppable(dir, async (signal) => {
      const o = (opts && typeof opts === 'object' ? opts : {}) as Record<string, unknown>;
      const r = await planOrReply(dir, String(message), {
        agents: agentsFrom(o.agents),
        planner: o.planner === 'agy' ? 'agy' : 'claude',
        only: o.only === 'claude' || o.only === 'agy' ? o.only : undefined,
        history: historyFrom(o.history),
        current: o.edit === true ? planFor(dir) : undefined,
        signal,
      }).catch((e) => {
        if (signal.aborted) return null; // the user stopped it, so it's not an error
        throw e;
      });
      if (r && 'plan' in r) plans.set(key(dir), r.plan);
      return r;
    })),
  );
  // Hand a planned job to the other agent (drag and drop on the Plan screen).
  ipcMain.handle('plan:move', (_e, dir: string, id: string, owner: string) =>
    wrap(async () => moveJob(key(dir), planFor(dir), String(id), owner === 'agy' ? 'agy' : 'claude')),
  );

  // Start the approved plan, or rerun the jobs a usage limit put on hold.
  const runWith = (go: typeof runAll) => (e: Electron.IpcMainInvokeEvent, dir: string, agents: unknown) => {
    const ui: WebContents = e.sender;
    const send = (ev: EngineEvent) => !ui.isDestroyed() && ui.send('engine:event', ev);
    return wrap(() => {
      const plan = planFor(dir);
      running.add(key(dir));
      return stoppable(dir, (signal) => go(dir, plan, {
        signal,
        agents: agentsFrom(agents),
        onEvent: (ev) => {
          send(ev);
          if (ev.type === 'status' && !ui.isDestroyed()) ui.send('plan:update', plan);
        },
        approveMergeBetweenWaves: (ids) =>
          new Promise<boolean>((resolve) => {
            const id = ++gateId;
            gates.set(id, resolve);
            signal.addEventListener('abort', () => (gates.delete(id), resolve(false)));
            ui.send('gate:between', { id, ids });
          }),
      })).finally(() => running.delete(key(dir)));
    });
  };
  ipcMain.handle('run:start', runWith(runAll));
  ipcMain.handle('run:resume', runWith(resumeHeld));

  ipcMain.handle('gate:answer', (_e, id: number, yes: boolean) => {
    gates.get(id)?.(yes);
    gates.delete(id);
  });

  ipcMain.handle('merge', (_e, dir: string, ids: string[]) =>
    wrap(async () => {
      const plan = planFor(dir);
      await mergeApproved(dir, plan, ids);
      return plan;
    }),
  );

  ipcMain.handle('review:read', (_e, repo: string, id: string) => {
    const plan = plans.get(key(repo));
    if (!plan || !/^t\d+$/.test(id)) return '';
    const f = join(runDirOf(repo, plan), 'reviews', `${id}.md`);
    return existsSync(f) ? readFileSync(f, 'utf8') : '';
  });

  // Meters. `agy usage` costs no quota; claude usage is summed from this repo's saved run files.
  ipcMain.handle('usage:read', async (_e, repo: string | null) => ({
    agy: await agyUsage(),
    claude: repo ? claudeRunUsage(stateDirOf(repo)) : null,
    claudeQuota: claudeQuota(),
  }));

  // Only on the user's click: it sends claude one tiny message, which uses a sliver of the plan.
  ipcMain.handle('usage:check-claude', async () => {
    await checkClaudeLimits();
    return claudeQuota();
  });

  // Setup check: are claude and agy installed and signed in? Uses no usage, reads only exit codes.
  ipcMain.handle('agents:check', () => checkAgents());
  // Only when the user opens the Antigravity picker.
  // Voice typing: macOS's own Dictation types into the focused text box (the same as Edit > Start Dictation,
  // which also stops it). Cadre never gets the audio. Nothing to start on other systems.
  ipcMain.handle('dictate', () => {
    if (process.env.ORCH_TEST_DICTATION) return true;
    if (process.platform !== 'darwin') return false;
    Menu.sendActionToFirstResponder('startDictation:');
    return true;
  });
  // Where the user picks the Dictation microphone, language and shortcut.
  ipcMain.handle('dictation:settings', () => process.platform === 'darwin' && shell.openExternal('x-apple.systempreferences:com.apple.Keyboard-Settings.extension'));
  ipcMain.handle('agents:agy-models', async () => groupModels(await agyModels()));

  ipcMain.handle('ledger:read', (_e, repo: string) => readLedger(stateDirOf(repo)));
}
