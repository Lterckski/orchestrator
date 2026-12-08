import { contextBridge, ipcRenderer } from 'electron';

export type RepoCheck = { ok: true; repo: string; base: string; baseSha: string } | { ok: false; error: string };

const api = {
  chooseRepo: (): Promise<string | null> => ipcRenderer.invoke('repo:choose'),
  checkRepo: (dir: string): Promise<RepoCheck> => ipcRenderer.invoke('repo:check', dir),
};

export type Api = typeof api;
contextBridge.exposeInMainWorld('orchestrator', api);
