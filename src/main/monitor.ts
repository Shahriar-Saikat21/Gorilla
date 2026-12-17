// The user's own keyboard and mouse, through a global hook (uiohook-napi:
// low-level hooks on Windows, a CGEventTap on macOS, XRecord on X11). Never
// swallows input. Feeds Esc twice and takeover to the session, and the
// hold-to-talk chord to the app.
//
// Telling the agent's input apart: the hook sees the agent's own injected
// events too, and the hook libraries do not expose the injection tag. Each
// injected event is reported here first; a hook event of the same family
// within a short window is the agent's. Escape is matched on its own, so a
// long typed line never hides the user's Esc twice.

import type { PlannedEvent } from "@shared/plan";
import type { UserEvent } from "@shared/safety";
import { parseTalkShortcut } from "@shared/settings";

type Hook = typeof import("uiohook-napi");

const AGENT_WINDOW_MS = 150;
const ESC_KEYCODE = 1;

const MOD_CODES: Readonly<Record<string, number[]>> = {
  ctrl: [29, 3613],
  alt: [56, 3640],
  shift: [42, 54],
  cmd: [3675, 3676],
};

/** uiohook keycodes for a talk key name. */
export function talkKeycode(key: string, k: Record<string, number>): number | null {
  if (key === "space") return k.Space ?? null;
  if (key === "tab") return k.Tab ?? null;
  if (key === "`" || key === "backquote") return k.Backquote ?? null;
  if (/^[a-z]$/u.test(key)) return k[key.toUpperCase()] ?? null;
  if (/^[0-9]$/u.test(key)) return k[key] ?? null;
  if (/^f([1-9]|1[0-2])$/u.test(key)) return k[key.toUpperCase()] ?? null;
  return null;
}

export interface MonitorCallbacks {
  onUser(e: UserEvent): void;
  onTalk(on: boolean): void;
  log(line: string): void;
}

export class UserMonitor {
  private hook: Hook | null = null;
  private running = false;
  private lastKey = -Infinity;
  private lastEsc = -Infinity;
  private lastMouse = -Infinity;
  private talk: { mods: number[][]; key: number } | null = null;
  private talking = false;
  private readonly down = new Set<number>();

  constructor(private readonly cb: MonitorCallbacks) {}

  get active(): boolean {
    return this.running;
  }

  /** Start the hook. False when the OS refuses it (missing permission, no X display). */
  start(): boolean {
    if (this.running) return true;
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      this.hook = require("uiohook-napi") as Hook;
    } catch (e) {
      this.cb.log(`input hook unavailable: ${(e as Error).message}`);
      return false;
    }
    const { uIOhook } = this.hook;
    const now = (): number => performance.now();
    uIOhook.on("keydown", (e) => {
      const t = now();
      this.down.add(e.keycode);
      const escape = e.keycode === ESC_KEYCODE;
      const agent = escape ? t - this.lastEsc < AGENT_WINDOW_MS : t - this.lastKey < AGENT_WINDOW_MS;
      if (!agent && this.talk && !this.talking && e.keycode === this.talk.key && this.talk.mods.every((codes) => codes.some((c) => this.down.has(c)))) {
        this.talking = true;
        this.cb.onTalk(true);
        return; // the talk chord is not a takeover
      }
      this.cb.onUser({ kind: "keyDown", escape, agent, t: t / 1000 });
    });
    uIOhook.on("keyup", (e) => {
      const t = now();
      this.down.delete(e.keycode);
      if (this.talking && this.talk && (e.keycode === this.talk.key || this.talk.mods.some((codes) => codes.includes(e.keycode)))) {
        this.talking = false;
        this.cb.onTalk(false);
        return;
      }
      this.cb.onUser({ kind: "keyUp", agent: t - this.lastKey < AGENT_WINDOW_MS, t: t / 1000 });
    });
    const mouse = (kind: UserEvent["kind"]) => (): void => {
      const t = now();
      this.cb.onUser({ kind, agent: t - this.lastMouse < AGENT_WINDOW_MS, t: t / 1000 });
    };
    uIOhook.on("mousedown", mouse("mouseDown"));
    uIOhook.on("mouseup", mouse("mouseUp"));
    uIOhook.on("mousemove", mouse("mouseMove"));
    uIOhook.on("wheel", mouse("scroll"));
    try {
      uIOhook.start();
      this.running = true;
    } catch (e) {
      this.cb.log(`input hook did not start: ${(e as Error).message}`);
      uIOhook.removeAllListeners();
      return false;
    }
    return true;
  }

  setTalkShortcut(s: string): void {
    const parsed = parseTalkShortcut(s);
    const keys = this.hook?.UiohookKey as unknown as Record<string, number> | undefined;
    if (!parsed || !keys) {
      this.talk = null;
      return;
    }
    const key = talkKeycode(parsed.key, keys);
    this.talk = key === null ? null : { key, mods: parsed.modifiers.map((m) => MOD_CODES[m] ?? []) };
  }

  /** The injector reports every event it posts. */
  noteInjected(e: PlannedEvent): void {
    const t = performance.now();
    switch (e.t) {
      case "keyDown":
      case "keyUp":
        this.lastKey = t;
        if (e.key === "escape") this.lastEsc = t;
        break;
      case "unicode":
        this.lastKey = t;
        break;
      case "move":
      case "down":
      case "up":
      case "scroll":
        this.lastMouse = t;
        break;
      default:
        break;
    }
  }

  stop(): void {
    if (!this.running || !this.hook) return;
    try {
      this.hook.uIOhook.stop();
    } catch {
      /* already stopped */
    }
    this.hook.uIOhook.removeAllListeners();
    this.running = false;
    this.talking = false;
    this.down.clear();
  }
}
