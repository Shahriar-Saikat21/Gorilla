// Gorilla desktop: the app entry. One instance, a tray (menu bar) icon, a
// panel, settings and onboarding, a click-through overlay, and a hidden
// media page. Windows, macOS and Linux from one code base.

import { app, BrowserWindow, globalShortcut, ipcMain, Menu, nativeImage, screen, session, shell, systemPreferences, Tray, type IpcMainInvokeEvent } from "electron";
import { join } from "node:path";
import type { Settings } from "@shared/settings";
import { KEY_ACCOUNTS } from "@shared/providers";
import { Controller } from "./controller";
import { migrateFromElvii } from "./migrate";
import { createMainWindow, createMediaHost, createOverlay, createPanel, positionPanel } from "./windows";

// Development and tests only: a separate profile, so a test run never touches real settings or keys.
if (!app.isPackaged && process.env.GORILLA_USER_DATA) app.setPath("userData", process.env.GORILLA_USER_DATA);
// Before anything reads the profile (Chromium reads "Local State" at ready).
const migrated = migrateFromElvii(app.getPath("userData"));

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

app.setAppUserModelId("app.gorilla.desktop");
// Wayland screen capture goes through the PipeWire portal.
if (process.platform === "linux") app.commandLine.appendSwitch("enable-features", "WebRTCPipeWireCapturer");

let panel: BrowserWindow | null = null;
let mainWin: BrowserWindow | null = null;
let overlay: BrowserWindow | null = null;
let mediaHost: BrowserWindow | null = null;
let tray: Tray | null = null;
let controller: Controller | null = null;
let quitting = false;
let panelHiddenAt = 0;

const resource = (name: string): string => (app.isPackaged ? join(process.resourcesPath, "icons", name) : join(app.getAppPath(), "resources", "icons", name));

/** focus: false shows it without taking the keyboard from the app in front (a confirmation mid-task). */
function showPanel(focus = true): void {
  if (!panel || panel.isDestroyed()) {
    panel = createPanel();
    panel.on("blur", () => {
      // Stay up while a confirmation waits for the user.
      if (panel && !panel.isDestroyed() && !controller?.state.confirm && !panel.webContents.isDevToolsOpened()) {
        panel.hide();
        panelHiddenAt = Date.now();
      }
    });
    panel.on("closed", () => (panel = null));
    // The status card in the screen corner gives way to the panel, and comes back when it hides.
    panel.on("show", () => controller?.refreshOverlay());
    panel.on("hide", () => controller?.refreshOverlay());
    panel.once("ready-to-show", () => showPanel(focus));
    return;
  }
  positionPanel(panel, tray?.getBounds() ?? null);
  if (!focus) {
    if (!panel.isVisible()) panel.showInactive();
    return;
  }
  panel.show();
  panel.focus();
}

function togglePanel(): void {
  if (panel && !panel.isDestroyed() && panel.isVisible()) {
    panel.hide();
    return;
  }
  // A click on the tray icon blurs the panel first; that click must not reopen it.
  if (Date.now() - panelHiddenAt < 250) return;
  showPanel();
}

function openMain(route: string): void {
  if (mainWin && !mainWin.isDestroyed()) {
    mainWin.webContents.send("navigate", route);
    if (mainWin.isMinimized()) mainWin.restore();
    mainWin.show();
    mainWin.focus();
    return;
  }
  mainWin = createMainWindow(route);
  mainWin.on("closed", () => (mainWin = null));
}

function ensureOverlay(displayId: number): BrowserWindow | null {
  if (overlay && !overlay.isDestroyed()) return overlay;
  const display = controller?.media.display(displayId);
  if (!display) return null;
  overlay = createOverlay(display);
  overlay.on("closed", () => (overlay = null));
  return overlay;
}

function ensureMediaHost(): void {
  if (mediaHost && !mediaHost.isDestroyed()) return;
  mediaHost = createMediaHost();
  mediaHost.on("closed", () => {
    mediaHost = null;
    if (!quitting) setTimeout(ensureMediaHost, 1000); // keep capture and audio alive
  });
  mediaHost.webContents.on("render-process-gone", (_e, d) => {
    controller?.log.error(`media page gone: ${d.reason}`);
    if (!quitting && mediaHost && !mediaHost.isDestroyed()) mediaHost.destroy();
  });
}

function allWindows(): BrowserWindow[] {
  return [panel, mainWin, overlay].filter((w): w is BrowserWindow => !!w && !w.isDestroyed());
}

function trayIcon(): Electron.NativeImage {
  if (process.platform === "darwin") {
    const img = nativeImage.createFromPath(resource("trayTemplate.png"));
    img.setTemplateImage(true);
    return img;
  }
  return nativeImage.createFromPath(resource(process.platform === "win32" ? "tray.ico" : "tray.png"));
}

function buildTrayMenu(): Menu {
  const s = controller!.settings.get();
  const caps = controller!.state.capabilities;
  const setMode = (mode: Settings["mode"]) => () => {
    if (mode === "drive" && !s.driveConsent) {
      openMain("settings/safety");
      return;
    }
    applySettings({ mode });
  };
  return Menu.buildFromTemplate([
    { label: "Open Gorilla", click: () => showPanel() },
    { type: "separator" },
    { label: "Dry run (plan only)", type: "radio", checked: s.mode === "dry-run", click: setMode("dry-run") },
    { label: "Guide (explain and point)", type: "radio", checked: s.mode === "guide", click: setMode("guide") },
    { label: "Drive (clicks and types)", type: "radio", checked: s.mode === "drive", enabled: caps.canDrive, click: setMode("drive") },
    { type: "separator" },
    { label: "Stop everything", click: () => void controller?.stopAll() },
    { label: "Settings…", click: () => openMain("settings") },
    { label: "History…", click: () => openMain("history") },
    { type: "separator" },
    { label: "Quit Gorilla", role: "quit" },
  ]);
}

function refreshTray(): void {
  if (!tray || !controller) return;
  tray.setToolTip(`Gorilla: ${controller.state.label}`);
  if (process.platform === "linux") tray.setContextMenu(buildTrayMenu()); // some Linux panels never send click
}

function createTray(): void {
  tray = new Tray(trayIcon());
  tray.setToolTip("Gorilla");
  tray.on("click", () => togglePanel());
  tray.on("right-click", () => tray?.popUpContextMenu(buildTrayMenu()));
  refreshTray();
}

function registerShortcut(accel: string): void {
  globalShortcut.unregisterAll();
  try {
    if (!globalShortcut.register(accel, () => togglePanel())) controller?.log.warn(`shortcut ${accel} is taken by another app`);
  } catch (e) {
    controller?.log.warn(`bad shortcut ${accel}: ${(e as Error).message}`);
  }
}

function applySettings(patch: Partial<Settings>): Settings {
  const c = controller!;
  const prev = c.settings.get();
  const next = c.settings.update(patch);
  if (prev.panelShortcut !== next.panelShortcut) registerShortcut(next.panelShortcut);
  if (prev.launchAtLogin !== next.launchAtLogin && process.platform !== "linux") {
    app.setLoginItemSettings({ openAtLogin: next.launchAtLogin });
  }
  c.applySettings(prev, next);
  refreshTray();
  return next;
}

/** Only Gorilla's own pages may call into the main process. */
function trusted(e: IpcMainInvokeEvent | Electron.IpcMainEvent): boolean {
  return allWindows().some((w) => w.webContents === e.sender);
}

function handle<A extends unknown[], R>(channel: string, fn: (...args: A) => R | Promise<R>): void {
  ipcMain.handle(channel, async (e, ...args) => {
    if (!trusted(e)) throw new Error("untrusted sender");
    return fn(...(args as A));
  });
}

const str = (v: unknown, max = 4096): string => {
  if (typeof v !== "string" || v.length > max) throw new Error("bad argument");
  return v;
};

function registerIpc(): void {
  const c = controller!;
  handle("state:get", () => c.getState());
  handle("settings:get", () => c.settings.get());
  handle("settings:set", (patch: unknown) => {
    if (typeof patch !== "object" || patch === null || Array.isArray(patch)) throw new Error("bad settings");
    return applySettings(patch as Partial<Settings>);
  });
  handle("keys:save", (account: unknown, value: unknown) => {
    try {
      const a = str(account, 64);
      if (!KEY_ACCOUNTS.includes(a)) throw new Error("unknown key name");
      c.secrets.set(a, str(value));
      c.onKeysChanged();
      return { ok: true };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  });
  handle("keys:delete", (account: unknown) => {
    c.secrets.delete(str(account, 64));
    c.onKeysChanged();
  });
  handle("ask", (text: unknown) => c.ask(str(text, 4000)));
  handle("stop", () => c.stopAll());
  handle("confirm", (id: unknown, approved: unknown, forTask: unknown) => c.answerConfirm(str(id, 128), approved === true, forTask === true));
  handle("task", (action: unknown, id: unknown) => {
    if (action !== "activate" && action !== "dismiss" && action !== "finish") throw new Error("bad action");
    c.taskAction(action, str(id, 64));
  });
  handle("talk", () => c.talkButton());
  handle("reconnect", () => c.connect());
  handle("open:settings", (section: unknown) => openMain(typeof section === "string" && /^[a-z/]{0,32}$/u.test(section) ? `settings${section ? `/${section}` : ""}` : "settings"));
  handle("open:external", (url: unknown) => {
    const u = str(url, 512);
    if (!/^https:\/\//u.test(u)) throw new Error("only https links");
    return shell.openExternal(u);
  });
  handle("open:logs", () => shell.openPath(join(app.getPath("userData"), "logs")));
  handle("permission", async (kind: unknown) => {
    if (kind === "microphone" && process.platform === "darwin") await systemPreferences.askForMediaAccess("microphone");
    else if (kind === "accessibility" && process.platform === "darwin") systemPreferences.isTrustedAccessibilityClient(true);
    else if (kind === "screen" && process.platform === "darwin") await shell.openExternal("x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture");
    else if (kind === "microphone" && process.platform === "win32") await shell.openExternal("ms-settings:privacy-microphone");
  });
  handle("history:list", () => c.history.list());
  handle("history:clear", () => c.history.clear());
  handle("displays", () => {
    const primary = screen.getPrimaryDisplay().id;
    return screen.getAllDisplays().map((d, i) => ({
      id: d.id,
      label: `${d.label || `Display ${i + 1}`} (${d.bounds.width}×${d.bounds.height})`,
      primary: d.id === primary,
    }));
  });
  handle("onboarding:finish", () => {
    applySettings({ onboarded: true });
    void c.connect();
    mainWin?.close();
    showPanel();
  });
  handle("panel:hide", () => panel?.hide());
  handle("quit", () => app.quit());
  handle("speech:refresh", () => c.speech.refresh().then(() => undefined));
  handle("speech:install", (spec: unknown) => {
    if (typeof spec === "string") void c.speech.install(spec);
  });
  handle("speech:cancel", () => c.speech.cancel());
  handle("speech:remove", (spec: unknown) => (typeof spec === "string" ? c.speech.remove(spec) : undefined));
  handle("live", (action: unknown) => {
    if (action === "toggle") c.toggleLive();
    else if (action === "mute") c.toggleLiveMute();
  });
  // The overlay lets clicks through everywhere except its own buttons (a
  // mark's X, the status card's Stop): the page says when the pointer is on one.
  handle("overlay:interactive", (on: unknown) => {
    if (overlay && !overlay.isDestroyed()) overlay.setIgnoreMouseEvents(on !== true, { forward: true });
  });
  handle("marks:dismiss", (id: unknown) => {
    if (typeof id === "number" && Number.isInteger(id)) c.dismissMark(id);
  });
  handle("marks:clear", () => c.clearDrawings());
}

function harden(): void {
  // No page may open windows, navigate away or load remote content.
  app.on("web-contents-created", (_e, wc) => {
    wc.setWindowOpenHandler(({ url }) => {
      if (/^https:\/\//u.test(url)) void shell.openExternal(url);
      return { action: "deny" };
    });
    wc.on("will-navigate", (e, url) => {
      const dev = process.env.ELECTRON_RENDERER_URL;
      if (!(dev && url.startsWith(dev))) e.preventDefault();
    });
    wc.on("will-attach-webview", (e) => e.preventDefault());
  });
  // The microphone for our own pages only; screen capture goes through the display-media handler.
  session.defaultSession.setPermissionRequestHandler((wc, permission, callback) => {
    const ours = allWindows().some((w) => w.webContents === wc) || (mediaHost && wc === mediaHost.webContents);
    callback(!!ours && (permission === "media" || permission === "display-capture" || permission === "notifications"));
  });
  session.defaultSession.setPermissionCheckHandler((wc, permission) => {
    const ours = !!wc && (allWindows().some((w) => w.webContents === wc) || (mediaHost !== null && wc === mediaHost.webContents));
    return ours && (permission === "media" || permission === "notifications");
  });
}

app.on("second-instance", () => {
  if (controller?.settings.get().onboarded) showPanel();
  else openMain("onboarding");
});

app.whenReady().then(() => {
  if (process.platform === "darwin") app.dock?.hide();
  Menu.setApplicationMenu(null);
  harden();
  controller = new Controller({
    panel: () => panel,
    showPanel,
    main: () => mainWin,
    overlay: () => overlay,
    ensureOverlay,
    closeOverlay: () => {
      overlay?.destroy();
      overlay = null;
    },
    media: () => mediaHost,
    all: allWindows,
  });
  ensureMediaHost();
  registerIpc();
  createTray();
  registerShortcut(controller.settings.get().panelShortcut);
  if (migrated.profile.length > 0 || migrated.home) {
    controller.log.info(`moved over from Elvii: ${[...migrated.profile, ...(migrated.home ? ["~/.elvii"] : [])].join(", ")}`);
    if (migrated.profile.length > 0) controller.addFeed("system", "Elvii is now Gorilla. Your settings and keys came along.");
  }
  controller.start();
  setInterval(refreshTray, 2000);
  if (!controller.settings.get().onboarded) openMain("onboarding");
  else if (process.platform !== "darwin") showPanel();
  if (!app.isPackaged && process.env.GORILLA_SMOKE_SHOTS) smokeShots(process.env.GORILLA_SMOKE_SHOTS);
});

/** Development only: save what each window shows (content protection hides them from screenshots). */
function smokeShots(dir: string): void {
  const routes = (process.env.GORILLA_SMOKE_ROUTES ?? "").split(",").filter(Boolean);
  // GORILLA_SMOKE_EVERY=ms: keep shooting (the overlay mid-task).
  const every = Number(process.env.GORILLA_SMOKE_EVERY ?? 0);
  let n = 0;
  const shoot = async (): Promise<void> => {
    const { writeFileSync, mkdirSync } = await import("node:fs");
    mkdirSync(dir, { recursive: true });
    // GORILLA_SMOKE_NO_PANEL: as if the user clicked into another app (the status card shows).
    if (process.env.GORILLA_SMOKE_NO_PANEL && panel?.isVisible()) panel.hide();
    const named: [string, BrowserWindow | null][] = [["panel", panel], ["main", mainWin], ["overlay", overlay]];
    for (const [name, w] of named) {
      if (!w || w.isDestroyed() || !w.isVisible()) continue;
      const img = await w.webContents.capturePage();
      writeFileSync(join(dir, `${n}-${name}.png`), img.toPNG());
    }
    n += 1;
    const next = routes.shift();
    if (next) {
      openMain(next);
      setTimeout(() => void shoot(), 2500);
    } else if (every > 0 && n < 40) setTimeout(() => void shoot(), every);
  };
  setTimeout(() => void shoot(), Number(process.env.GORILLA_SMOKE_FIRST ?? 9000));
}

// A tray app keeps running with no window open.
app.on("window-all-closed", () => undefined);

app.on("before-quit", (e) => {
  if (quitting) return;
  quitting = true;
  e.preventDefault();
  globalShortcut.unregisterAll();
  const done = (): void => {
    tray?.destroy();
    app.exit(0);
  };
  const timeout = setTimeout(done, 5000);
  void (controller?.shutdown() ?? Promise.resolve()).finally(() => {
    clearTimeout(timeout);
    done();
  });
});

process.on("exit", () => controller?.brain.killNow());
process.on("uncaughtException", (e) => controller?.log.error(`uncaught: ${e.stack ?? e.message}`));
process.on("unhandledRejection", (e) => controller?.log.error(`unhandled rejection: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`));
