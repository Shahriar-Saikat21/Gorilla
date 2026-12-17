// The app's windows. Every one loads the same renderer bundle with a hash
// route, sandboxed, with context isolation and no Node in the page.
// Gorilla's own windows are excluded from screen capture (content
// protection), so the model never sees them.

import { BrowserWindow, screen, type Display, type Rectangle } from "electron";
import { join } from "node:path";

const isDev = !!process.env.ELECTRON_RENDERER_URL;

function load(win: BrowserWindow, route: string): void {
  if (isDev) void win.loadURL(`${process.env.ELECTRON_RENDERER_URL}#/${route}`);
  else void win.loadFile(join(__dirname, "../renderer/index.html"), { hash: `/${route}` });
}

const prefs = (extra: Electron.WebPreferences = {}): Electron.WebPreferences => ({
  preload: join(__dirname, "../preload/index.js"),
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
  webSecurity: true,
  spellcheck: false,
  devTools: isDev,
  ...extra,
});

export const PANEL_SIZE = { width: 400, height: 600 };

export function createPanel(): BrowserWindow {
  const win = new BrowserWindow({
    ...PANEL_SIZE,
    show: false,
    frame: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    transparent: process.platform === "darwin",
    backgroundColor: process.platform === "darwin" ? "#00000000" : "#16171b",
    vibrancy: process.platform === "darwin" ? "popover" : undefined,
    roundedCorners: true,
    title: "Gorilla",
    webPreferences: prefs(),
  });
  win.setContentProtection(true);
  load(win, "panel");
  return win;
}

/** Place the panel next to the tray icon, inside the work area of its display. */
export function positionPanel(win: BrowserWindow, trayBounds: Rectangle | null): void {
  const { width, height } = win.getBounds();
  const anchor = trayBounds && trayBounds.width > 0 ? trayBounds : null;
  const display: Display = anchor ? screen.getDisplayNearestPoint({ x: anchor.x, y: anchor.y }) : screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const wa = display.workArea;
  let x: number;
  let y: number;
  if (anchor) {
    x = Math.round(anchor.x + anchor.width / 2 - width / 2);
    // Tray at the top (macOS, most Linux panels) or the bottom (Windows taskbar).
    y = anchor.y < wa.y + wa.height / 2 ? Math.round(anchor.y + anchor.height + 6) : Math.round(anchor.y - height - 6);
  } else {
    x = wa.x + wa.width - width - 16;
    y = process.platform === "darwin" ? wa.y + 8 : wa.y + wa.height - height - 16;
  }
  x = Math.min(Math.max(x, wa.x + 8), wa.x + wa.width - width - 8);
  y = Math.min(Math.max(y, wa.y + 8), wa.y + wa.height - height - 8);
  win.setPosition(x, y, false);
}

export function createMainWindow(route: string): BrowserWindow {
  const win = new BrowserWindow({
    width: 880,
    height: 680,
    minWidth: 720,
    minHeight: 560,
    show: false,
    title: "Gorilla",
    backgroundColor: "#16171b",
    autoHideMenuBar: true,
    webPreferences: prefs(),
  });
  win.setContentProtection(true);
  win.once("ready-to-show", () => win.show());
  load(win, route);
  return win;
}

export function createOverlay(display: Display): BrowserWindow {
  const win = new BrowserWindow({
    ...display.bounds,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    resizable: false,
    movable: false,
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    fullscreenable: false,
    enableLargerThanScreen: true,
    title: "Gorilla overlay",
    webPreferences: prefs({ backgroundThrottling: false }),
  });
  // Clicks go through, but the page still sees the pointer move (forward), so
  // it can take clicks on its own buttons (overlay:interactive).
  win.setIgnoreMouseEvents(true, { forward: true });
  win.setAlwaysOnTop(true, "screen-saver");
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.setContentProtection(true);
  load(win, "overlay");
  win.once("ready-to-show", () => win.showInactive());
  return win;
}

/** The hidden page that holds the screen stream, the microphone and playback. */
export function createMediaHost(): BrowserWindow {
  const win = new BrowserWindow({
    width: 320,
    height: 240,
    show: false,
    skipTaskbar: true,
    focusable: false,
    title: "Gorilla media",
    webPreferences: prefs({ backgroundThrottling: false }),
  });
  load(win, "media");
  return win;
}
