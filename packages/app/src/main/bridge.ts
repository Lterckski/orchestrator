import { app, BrowserWindow, dialog, ipcMain, Menu, Notification, shell } from 'electron';
import { execFile } from 'node:child_process';
import { existsSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { look } from './look';
import { registerPreview } from './preview';
import { planOrReply, openRun, runDirOf, savedStatus, moveJob, editJob, addJob, removeJob, discardPlan, handOver, askChange, askAbout, readChat, addToChat, jobFile, jobFiles, pushCommand, type ChatTurn, type RunTurn, type JobEdit, runAll, rerunJobs, mergeApproved, preflight, readLedger, stateDirOf, agyUsage, claudeRunUsage, claudeQuota, checkClaudeLimits, newTaskFolder, keepTask, clearDrafts, draftsRoot, tasksRoot, checkAgents, agyModels, groupModels, claudeProjects, agyProjects, listProjects, rememberProject, pinProject, readGoals, listTasks, isPlainFolder, plainFolderFiles, setUpFolder, type Plan, type EngineEvent, type AgentSettings, type GoalNote, type Owner } from '@orchestrator/engine';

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

/** A job as the user typed it. The engine trims and checks it. */
function jobFrom(v: unknown): JobEdit {
  const j = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  return {
    title: String(j.title ?? '').slice(0, 500),
    files: Array.isArray(j.files) ? j.files.map(String).slice(0, 100) : [],
    doneCheck: typeof j.doneCheck === 'string' ? j.doneCheck : null,
  };
}
const ownerFrom = (v: unknown): Owner => (v === 'agy' ? 'agy' : 'claude');

/** Engine calls the renderer may make. Plan approval and merge approval both come from the user's clicks. */
export function registerEngine(): void {
  const gates = new Map<number, { key: string; ids: string[]; answer: (yes: boolean) => void }>();
  let gateId = 0;
  // The plan the user approved lives here, in main. The renderer only names the run,
  // so it can't swap in other jobs or done-checks (which run as shell commands).
  const plans = new Map<string, Plan>();
  const key = (dir: string) => (existsSync(dir) ? realpathSync(dir) : dir); // /tmp vs /private/tmp on macOS
  const runKey = (dir: string, run: unknown) => `${key(dir)}\n${String(run)}`;
  /** Runs that are going now, by project. One at a time in each. */
  const running = new Map<string, string>();
  // One per folder that is being planned in, and one per run that is going, for the Stop button.
  const stops = new Map<string, AbortController>();
  const stoppable = async <T>(id: string, f: (signal: AbortSignal) => Promise<T>): Promise<T> => {
    const stop = new AbortController();
    stops.set(id, stop);
    return f(stop.signal).finally(() => stops.get(id) === stop && stops.delete(id));
  };
  ipcMain.handle('stop', (_e, dir: string, run?: string) => stops.get(run ? runKey(dir, run) : key(dir))?.abort());
  // Agents run in their own process group, so they would outlive the app.
  app.on('will-quit', () => stops.forEach((s) => s.abort()));
  const planFor = (dir: string, run: unknown) => {
    const p = plans.get(runKey(dir, run));
    if (!p) throw new Error('No plan for this project. Make a plan first.');
    return p;
  };

  registerPreview((dir, run) => ({ repo: key(dir), plan: planFor(dir, run) }));

  /** A plan that may still be changed: approving it locks it, also in the moment before its first job starts. */
  const openPlan = (dir: string, run: unknown) => {
    if (running.get(key(dir)) === runKey(dir, run)) throw new Error('This plan has already started.');
    return planFor(dir, run);
  };

  const taskRoot = () => process.env.ORCH_TASKS_ROOT || tasksRoot();

  // A goal without a project is talked over and planned in a draft folder of Cadre's own.
  // Only an approved plan gets a folder in the user's tasks folder.
  clearDrafts();
  const inside = (dir: string, root: string) => key(dir).startsWith(key(root) + '/');
  const isDraft = (dir: string) => inside(dir, draftsRoot());
  ipcMain.handle('task:new', (_e, goal: string) =>
    wrap(async () => ({ ...(await preflight(await newTaskFolder(goal, draftsRoot()))), unsaved: true })),
  );
  ipcMain.handle('task:keep', (_e, dir: string, run: string) =>
    wrap(async () => {
      if (!isDraft(dir)) throw new Error('This plan already has its folder.');
      const [was, plan] = [runKey(dir, run), openPlan(dir, run)];
      const repo = await keepTask(key(dir), plan, taskRoot());
      plans.delete(was);
      plans.set(runKey(repo, run), plan);
      return { key: runKey(repo, run), repo, plan, live: false, gate: null };
    }),
  );
  // Only folders this app planned in can be shown.
  const planned = (dir: string) => [...plans.keys()].some((k) => k.startsWith(`${key(dir)}\n`));
  ipcMain.handle('folder:show', (_e, dir: string) => planned(dir) && shell.openPath(dir));
  // Opens Terminal in that folder and runs nothing.
  ipcMain.handle('folder:terminal', (_e, dir: string) => planned(dir) && process.platform === 'darwin' && execFile('open', ['-a', 'Terminal', key(dir)]));

  const remember = (repo: string) => {
    if (!inside(repo, taskRoot()) && !isDraft(repo)) rememberProject(repo);
  };
  // A folder that isn't a git repo yet is only set up after a yes, in a dialog from here.
  const okSetUp = async (dir: string) => {
    if ([taskRoot(), draftsRoot()].some((root) => key(root) === key(dir) || inside(root, dir)))
      throw new Error('That is where Cadre keeps its task folders, one for each goal, so it can\'t be a project itself.');
    const n = (await plainFolderFiles(dir)).length;
    const box: Electron.MessageBoxOptions = {
      type: 'question',
      message: `Set up “${basename(dir)}” for Cadre?`,
      detail: `Cadre needs git to keep track of changes, and this folder doesn't use it yet. Setting it up saves a first version of ${n === 1 ? 'the 1 file' : `the ${n} files`} in it, on this Mac only. Your files don't change.\n\nSecrets (.env and key files) and installed packages are left out.\n\n${dir}`,
      buttons: ['Set it up', 'Cancel'],
      defaultId: 0,
      cancelId: 1,
    };
    const win = BrowserWindow.getAllWindows()[0];
    return (await (win ? dialog.showMessageBox(win, box) : dialog.showMessageBox(box))).response === 0;
  };
  ipcMain.handle('repo:check', (_e, dir: string) =>
    wrap(async () => {
      if (await isPlainFolder(dir)) {
        if (!(await okSetUp(dir))) return null;
        await setUpFolder(dir);
      }
      const info = await preflight(dir);
      remember(info.repo);
      return info;
    }),
  );
  // Show a past run. Main reads its saved plan and holds it, so resuming or merging it works like any other run.
  ipcMain.handle('run:open', (_e, dir: string, run: unknown) =>
    wrap(async () => {
      const id = runKey(dir, run);
      const live = running.get(key(dir)) === id;
      const plan = live ? planFor(dir, run) : await openRun(dir, String(run));
      plans.set(id, plan);
      remember(dir);
      const gate = [...gates].find(([, g]) => g.key === id);
      return { key: id, repo: key(dir), unsaved: isDraft(dir), plan, live, gate: gate ? { id: gate[0], ids: gate[1].ids } : null };
    }),
  );

  // Sidebar: projects the user opened (pinned first) and task folders, each with the goals planned there.
  const withStatus = (dir: string, goals: GoalNote[]) =>
    goals.slice(0, 20).map((g) => {
      if (!g.run) return g;
      const id = runKey(dir, g.run);
      const saved = savedStatus(dir, g.run);
      const live = running.get(key(dir)) === id;
      const asking = live && [...gates.values()].some((x) => x.key === id);
      // Saved as running but not going now: the app quit in the middle of it.
      return { ...g, status: asking ? ('asking' as const) : live ? ('running' as const) : saved === 'running' ? ('hold' as const) : saved };
    });
  ipcMain.handle('sidebar:list', () => ({
    projects: listProjects()
      .filter((p) => existsSync(p.path))
      .map((p) => ({ ...p, goals: withStatus(p.path, readGoals(p.path)) })),
    tasks: [...listTasks(draftsRoot()), ...listTasks(taskRoot())]
      .filter((t) => t.goals.length)
      .slice(0, 30)
      .map((t) => ({ ...t, goals: withStatus(t.path, t.goals) })),
  }));
  // Folders Claude Code and Antigravity already know about, to open with one click. Only folder names and
  // Antigravity's project files are read, never conversations or sign-ins.
  ipcMain.handle('projects:imports', () => ({
    claude: claudeProjects(process.env.ORCH_CLAUDE_PROJECTS || undefined).slice(0, 6),
    agy: agyProjects(process.env.ORCH_AGY_PROJECTS || undefined).slice(0, 6),
  }));
  ipcMain.handle('project:pin', (_e, path: string, pinned: boolean) => pinProject(path, pinned));
  // Plan, reply, or change the plan main already holds ("edit" names its run). The renderer never sends a plan itself.
  ipcMain.handle('plan:ask', (_e, dir: string, message: string, opts: unknown) =>
    wrap(() => stoppable(key(dir), async (signal) => {
      const o = (opts && typeof opts === 'object' ? opts : {}) as Record<string, unknown>;
      const r = await planOrReply(dir, String(message), {
        agents: agentsFrom(o.agents),
        planner: o.planner === 'agy' ? 'agy' : 'claude',
        only: o.only === 'claude' || o.only === 'agy' ? o.only : undefined,
        history: historyFrom(o.history),
        current: o.edit ? openPlan(dir, o.edit) : undefined,
        signal,
      }).catch((e) => {
        if (signal.aborted) return null; // the user stopped it, so it's not an error
        throw e;
      });
      if (r && 'plan' in r) plans.set(runKey(dir, r.plan.run), r.plan);
      return r;
    })),
  );
  // Hand a planned job to the other agent (drag and drop on the Plan screen).
  ipcMain.handle('plan:move', (_e, dir: string, run: string, id: string, owner: string) =>
    wrap(async () => moveJob(key(dir), openPlan(dir, run), String(id), ownerFrom(owner))),
  );
  // A done-check runs as a shell command, so a new one typed in the window is confirmed in a dialog from here,
  // which nothing in the window can answer.
  const okCheck = async (check: string | null, was: string | null = null) => {
    if (!check?.trim() || check.trim() === was) return true;
    const r = await dialog.showMessageBox({
      type: 'question',
      message: 'Use this command as the done check?',
      detail: `${check.trim()}\n\nIt runs on this Mac when the job is finished.`,
      buttons: ['Use it', 'Cancel'],
      defaultId: 0,
      cancelId: 1,
    });
    return r.response === 0;
  };
  ipcMain.handle('plan:edit-job', (_e, dir: string, run: string, id: string, job: unknown) =>
    wrap(async () => {
      const plan = openPlan(dir, run);
      const next = jobFrom(job);
      if (!(await okCheck(next.doneCheck, plan.subtasks.find((s) => s.id === id)?.doneCheck))) return null;
      return editJob(key(dir), openPlan(dir, run), String(id), next); // asked again: the dialog can stay open for a while
    }),
  );
  ipcMain.handle('plan:add-job', (_e, dir: string, run: string, wave: number, job: unknown, owner: string) =>
    wrap(async () => {
      const next = jobFrom(job);
      if (!(await okCheck(next.doneCheck))) return null;
      return addJob(key(dir), openPlan(dir, run), Number(wave), { ...next, owner: ownerFrom(owner) });
    }),
  );
  ipcMain.handle('plan:remove-job', (_e, dir: string, run: string, id: string) => wrap(async () => removeJob(key(dir), openPlan(dir, run), String(id))));
  ipcMain.handle('plan:discard', (_e, dir: string, run: string) =>
    wrap(async () => {
      discardPlan(key(dir), openPlan(dir, run));
      plans.delete(runKey(dir, run));
      if (isDraft(dir)) rmSync(key(dir), { recursive: true, force: true });
    }),
  );

  /** A Mac notification, only while no Cadre window is in front. Clicking it brings Cadre back. */
  const tell = (title: string, plan: Plan) => {
    if (BrowserWindow.getFocusedWindow() || !Notification.isSupported()) return;
    const n = new Notification({ title, body: plan.goal.slice(0, 120) });
    n.on('click', () => BrowserWindow.getAllWindows()[0]?.show());
    n.show();
  };

  /** To whichever window is open: on a Mac the first one can be closed and a new one opened while a run goes on. */
  const send = (channel: string, id: string, v: object) => BrowserWindow.getAllWindows().forEach((w) => w.webContents.send(channel, { key: id, ...v }));

  // The chat of each run: what was said is saved with the run, the rest only matters while the app is open.
  type Waiting = { asking: { text: string; job?: string; since: number } | null; failed: { text: string; job?: string; error: string } | null };
  const chats = new Map<string, Waiting>();
  const chatOf = (dir: string, run: unknown) => ({ asking: null, failed: null, ...chats.get(runKey(dir, run)), turns: readChat(key(dir), planFor(dir, run)) });
  const chatNow = (dir: string, run: unknown, now: Partial<Waiting>) => {
    const id = runKey(dir, run);
    chats.set(id, { asking: chats.get(id)?.asking ?? null, failed: null, ...now });
    send('chat:update', id, { chat: chatOf(dir, run) });
  };
  const changeTurn = (job: string, text: string): RunTurn => ({ who: 'you', text, job, change: true });
  const messageFrom = (v: unknown) => String(v ?? '').trim().slice(0, 4000);
  ipcMain.handle('chat:read', (_e, dir: string, run: string) => (plans.has(runKey(dir, run)) ? chatOf(dir, run) : { turns: [], asking: null, failed: null }));
  ipcMain.handle('chat:stop', (_e, dir: string, run: string) => stops.get(`${runKey(dir, run)}\nchat`)?.abort());
  // A question starts a read-only agent of its own, so it is fine while the run is going. One at a time in each run.
  ipcMain.handle('chat:ask', async (_e, dir: string, run: string, message: unknown, job: unknown, agents: unknown) => {
    const plan = planFor(dir, run);
    const id = runKey(dir, run);
    const q = { text: messageFrom(message), ...(typeof job === 'string' && { job }) };
    if (chats.get(id)?.asking) return;
    chatNow(dir, run, { asking: { ...q, since: Date.now() } });
    await stoppable(`${id}\nchat`, (signal) =>
      askAbout(key(dir), plan, q, { agents: agentsFrom(agents), signal }).then(
        () => chatNow(dir, run, { asking: null }),
        (e: Error) => chatNow(dir, run, { asking: null, failed: { ...q, error: signal.aborted ? '' : e.message } }),
      ),
    );
  });
  // A change to a job of a run that is going. The run picks it up by itself.
  ipcMain.handle('run:change', (_e, dir: string, run: string, id: string, message: unknown) =>
    wrap(async () => {
      const plan = planFor(dir, run);
      if (running.get(key(dir)) !== runKey(dir, run)) throw new Error('The run has just ended. Send it again.');
      const text = messageFrom(message);
      askChange(key(dir), plan, String(id), text);
      addToChat(key(dir), plan, changeTurn(String(id), text));
      send('plan:update', runKey(dir, run), { plan });
      chatNow(dir, run, {});
      return plan;
    }),
  );

  // Start the approved plan, or run some of its jobs again.
  const runWith = (dir: string, run: string, agents: unknown, go: (plan: Plan, opts: Parameters<typeof runAll>[2]) => Promise<Plan>) => {
    const id = runKey(dir, run);
    return wrap(async () => {
      const plan = planFor(dir, run);
      if (running.has(key(dir))) throw new Error('Another run in this project is still going. Start this one when it is done.');
      running.set(key(dir), id);
      return stoppable(id, (signal) => go(plan, {
        signal,
        look,
        agents: agentsFrom(agents),
        onEvent: (event: EngineEvent) => {
          send('engine:event', id, { event });
          if (event.type === 'status' || event.type === 'together') send('plan:update', id, { plan });
          if (event.type === 'held') tell(event.reason, plan);
        },
        approveMergeBetweenWaves: (ids, withdrawn) =>
          new Promise<boolean>((resolve) => {
            const gate = ++gateId;
            gates.set(gate, { key: id, ids, answer: resolve });
            signal.addEventListener('abort', () => (gates.delete(gate), resolve(false)));
            withdrawn.addEventListener('abort', () => (gates.delete(gate), send('gate:between', id, { gate: null }), resolve(false)));
            send('gate:between', id, { gate: { id: gate, ids } });
            tell('Cadre is waiting for you to merge', plan);
          }),
      })).finally(() => {
        running.delete(key(dir));
        send('run:end', id, { plan }); // a window that was reloaded or reopened isn't waiting for this call's answer
        tell('The run is ready to review', plan);
      });
    });
  };
  ipcMain.handle('run:start', (_e, dir: string, run: string, agents: unknown) => runWith(dir, run, agents, (plan, opts) => runAll(dir, plan, opts)));
  ipcMain.handle('run:again', (_e, dir: string, run: string, ids: unknown, owner: unknown, agents: unknown, message: unknown) => {
    const which = { ids: Array.isArray(ids) ? ids.map(String) : [], owner: owner ? ownerFrom(owner) : undefined, message: message === undefined ? undefined : messageFrom(message) };
    return runWith(dir, run, agents, async (plan, opts) => {
      const { message } = which;
      if (message !== undefined) {
        await preflight(dir).catch((e) => {
          chatNow(dir, run, { failed: { text: message, job: which.ids[0], error: '' } }); // the page shows the error
          throw e;
        });
        addToChat(key(dir), plan, ...which.ids.map((id) => changeTurn(id, message)));
        chatNow(dir, run, {});
      }
      return rerunJobs(dir, plan, which, opts);
    });
  });
  // Give a job that is on hold to the other agent while the run is going.
  ipcMain.handle('run:hand-over', (_e, dir: string, run: string, id: string, owner: string) => wrap(() => handOver(key(dir), planFor(dir, run), String(id), ownerFrom(owner))));

  ipcMain.handle('gate:answer', (_e, id: number, yes: boolean) => {
    gates.get(id)?.answer(yes);
    gates.delete(id);
  });

  ipcMain.handle('merge', (_e, dir: string, run: string, ids: string[]) =>
    wrap(async () => {
      const plan = planFor(dir, run);
      if (running.has(key(dir))) throw new Error('A run in this project is still going. Merge when it is done.');
      await mergeApproved(dir, plan, ids);
      return plan;
    }),
  );

  // Everything there is to look at for one job: its changes, its reviews and its handoff.
  ipcMain.handle('job:read', async (_e, dir: string, run: string, id: string) => {
    const plan = plans.get(runKey(dir, run));
    if (!plan || !/^t\d+$/.test(id)) return { files: [], tree: [], review: '', before: '', handoff: '' };
    const text = (name: string) => {
      const f = join(runDirOf(key(dir), plan), name);
      return existsSync(f) ? readFileSync(f, 'utf8') : '';
    };
    return { ...(await jobFiles(key(dir), plan, id)), review: text(`reviews/${id}.md`), before: text(`reviews/${id}.before.md`), handoff: text(`handoffs/${id}.md`) };
  });
  ipcMain.handle('job:file', async (_e, dir: string, run: string, id: string, path: string) => {
    const plan = plans.get(runKey(dir, run));
    return plan ? jobFile(key(dir), plan, String(id), String(path)) : null;
  });
  ipcMain.handle('push:command', (_e, dir: string, run: string) => wrap(() => pushCommand(key(dir), planFor(dir, run).base)));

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
