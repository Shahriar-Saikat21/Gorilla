// The only bridge between Gorilla's pages and the main process. Pages get
// a fixed set of intents (window.gorilla), never ipcRenderer itself.

import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import type { GorillaApi } from "@shared/ipc";

function listen<T>(channel: string, cb: (v: T) => void): () => void {
  const fn = (_e: IpcRendererEvent, v: T): void => cb(v);
  ipcRenderer.on(channel, fn);
  return () => {
    ipcRenderer.removeListener(channel, fn);
  };
}

const api: GorillaApi = {
  getState: () => ipcRenderer.invoke("state:get"),
  getSettings: () => ipcRenderer.invoke("settings:get"),
  setSettings: (patch) => ipcRenderer.invoke("settings:set", patch),
  saveKey: (account, value) => ipcRenderer.invoke("keys:save", account, value),
  deleteKey: (account) => ipcRenderer.invoke("keys:delete", account),
  ask: (text) => ipcRenderer.invoke("ask", text),
  stopAll: () => ipcRenderer.invoke("stop"),
  confirm: (id, approved, forTask) => ipcRenderer.invoke("confirm", id, approved, forTask === true),
  taskAction: (action, id) => ipcRenderer.invoke("task", action, id),
  talk: (on) => ipcRenderer.invoke("talk", on),
  reconnect: () => ipcRenderer.invoke("reconnect"),
  openSettings: (section) => ipcRenderer.invoke("open:settings", section ?? ""),
  openExternal: (url) => ipcRenderer.invoke("open:external", url),
  openLogs: () => ipcRenderer.invoke("open:logs"),
  requestPermission: (kind) => ipcRenderer.invoke("permission", kind),
  history: () => ipcRenderer.invoke("history:list"),
  clearHistory: () => ipcRenderer.invoke("history:clear"),
  listDisplays: () => ipcRenderer.invoke("displays"),
  finishOnboarding: () => ipcRenderer.invoke("onboarding:finish"),
  hidePanel: () => ipcRenderer.invoke("panel:hide"),
  quit: () => ipcRenderer.invoke("quit"),
  speechRefresh: () => ipcRenderer.invoke("speech:refresh"),
  speechInstall: (spec) => ipcRenderer.invoke("speech:install", spec),
  speechCancel: () => ipcRenderer.invoke("speech:cancel"),
  speechRemove: (spec) => ipcRenderer.invoke("speech:remove", spec),
  live: (action) => ipcRenderer.invoke("live", action),
  overlayInteractive: (on) => ipcRenderer.invoke("overlay:interactive", on === true),
  dismissMark: (id) => ipcRenderer.invoke("marks:dismiss", id),
  clearMarks: () => ipcRenderer.invoke("marks:clear"),
  onState: (cb) => listen("state", cb),
  onOverlay: (cb) => listen("overlay", cb),
  onNavigate: (cb) => listen("navigate", cb),
  onMedia: (cb) => listen("media:command", cb),
  mediaGrabbed: (r) => ipcRenderer.send("media:grabbed", r),
  mediaAudio: (pcm) => ipcRenderer.send("media:audio", pcm),
  mediaEvent: (e) => ipcRenderer.send("media:event", e),
};

contextBridge.exposeInMainWorld("gorilla", api);
