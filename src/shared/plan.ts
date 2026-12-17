// Frame pixels to global points, and a parsed line to the OS-neutral events
// an injector posts. Dry-run reports these as `observed.planned`.
// Scroll and drag follow the brain's own executor
// (brain/src/gorilla/act/events.py).

import { roundHalfEven, type Button, type Line } from "./lines";
import { normalizeKey } from "./keys";
import type { Platform } from "./protocol";

/** How the pixels of one frame map to global points. */
export interface Mapping {
  /** Area the frame shows, [x, y, w, h] in global points (Electron DIP). */
  region: [number, number, number, number];
  /** [width, height] of the frame in pixels. */
  frame: [number, number];
}

export function toGlobal(m: Mapping, px: number, py: number): [number, number] {
  const [w, h] = m.frame;
  if (px < 0 || py < 0 || px >= w || py >= h) throw new Error("bad_command: point outside the frame");
  const sx = m.region[2] / w;
  const sy = m.region[3] / h;
  return [m.region[0] + (px + 0.5) * sx, m.region[1] + (py + 0.5) * sy];
}

export type PlannedEvent =
  | { t: "move"; x: number; y: number }
  | { t: "down"; button: Button; clicks: number }
  | { t: "up"; button: Button; clicks: number }
  /** Wheel lines: positive dy scrolls up (content moves down), positive dx scrolls left. */
  | { t: "scroll"; dx: number; dy: number }
  | { t: "keyDown"; key: string }
  | { t: "keyUp"; key: string }
  /** Text typed as Unicode (no clipboard, no layout dependence). */
  | { t: "unicode"; text: string }
  | { t: "sleep"; ms: number };

/** One decimal, half to even, so a planned event prints the same on every OS. */
const one = (v: number): string => (roundHalfEven(v * 10) / 10).toFixed(1);

export function describeEvent(e: PlannedEvent): string {
  switch (e.t) {
    case "move":
      return `mouse_move ${one(e.x)} ${one(e.y)}`;
    case "down":
      return `mouse_down ${e.button}`;
    case "up":
      return `mouse_up ${e.button}`;
    case "scroll":
      return `scroll ${e.dx} ${e.dy}`;
    case "keyDown":
      return `key_down ${e.key}`;
    case "keyUp":
      return `key_up ${e.key}`;
    case "unicode":
      // Never the text itself: dry-run results go to the brain's logs.
      return `unicode ${[...e.text].length} chars`;
    case "sleep":
      return `sleep ${e.ms}`;
  }
}

/** `hold mouse right` parses to the key `mouse_right`: that button. */
export function mouseButton(key: string): Button | null {
  if (key === "mouse_left") return "left";
  if (key === "mouse_right") return "right";
  if (key === "mouse_middle") return "middle";
  return null;
}

/** Pixels of the screenshot per wheel line (events.py SCROLL_PX_PER_LINE). */
export const SCROLL_PX_PER_LINE = 40;
/** Wheel lines per command, either way: a runaway scroll is refused. */
export const MAX_SCROLL_LINES = 200;

/** Screenshot pixels (positive dy = scroll down) to wheel lines (positive = up). */
export function scrollLines(d: number): number {
  if (d === 0) return 0;
  let lines = -Math.round(d / SCROLL_PX_PER_LINE);
  if (lines === 0) lines = d > 0 ? -1 : 1;
  return lines;
}

function key(name: string, platform: Platform): string {
  const k = normalizeKey(name, platform);
  if (k === null) throw new Error(`bad_command: unknown key ${JSON.stringify(name)}`);
  return k;
}

/** Events for a pixel line. Element, open and draw lines go elsewhere. */
export function planLine(line: Line, map: Mapping | null, platform: Platform): PlannedEvent[] {
  const need = (): Mapping => {
    if (map === null) throw new Error("no_frame_mapping");
    return map;
  };
  const at = (x: number, y: number): PlannedEvent => {
    const [gx, gy] = toGlobal(need(), x, y);
    return { t: "move", x: gx, y: gy };
  };
  const clicks = (button: Button, n: number): PlannedEvent[] => {
    const out: PlannedEvent[] = [];
    for (let i = 1; i <= n; i++) out.push({ t: "down", button, clicks: i }, { t: "up", button, clicks: i });
    return out;
  };
  switch (line.kind) {
    case "move":
      return [at(line.x, line.y)];
    case "click":
      return [at(line.x, line.y), ...clicks(line.button, line.count)];
    case "double":
      return [at(line.x, line.y), ...clicks("left", 2)];
    case "drag": {
      const m = need();
      const [x1, y1] = toGlobal(m, line.x1, line.y1);
      const [x2, y2] = toGlobal(m, line.x2, line.y2);
      // Pressed, a short pause, then eight steps: apps that track a drag
      // see it move, as the brain's own executor does.
      const out: PlannedEvent[] = [{ t: "move", x: x1, y: y1 }, { t: "down", button: "left", clicks: 1 }, { t: "sleep", ms: 50 }];
      const steps = 8;
      for (let i = 1; i <= steps; i++) {
        out.push({ t: "move", x: x1 + ((x2 - x1) * i) / steps, y: y1 + ((y2 - y1) * i) / steps }, { t: "sleep", ms: 12 });
      }
      out.push({ t: "up", button: "left", clicks: 1 });
      return out;
    }
    case "scroll": {
      const dy = scrollLines(line.dy);
      const dx = scrollLines(line.dx);
      if (Math.abs(dx) > MAX_SCROLL_LINES || Math.abs(dy) > MAX_SCROLL_LINES) {
        throw new Error("bad_command: scroll distance too large");
      }
      return [at(line.x, line.y), { t: "scroll", dx, dy }];
    }
    case "type":
      return [{ t: "unicode", text: line.text }];
    case "press": {
      const keys = line.keys.map((k) => key(k, platform));
      return [...keys.map((k): PlannedEvent => ({ t: "keyDown", key: k })), ...[...keys].reverse().map((k): PlannedEvent => ({ t: "keyUp", key: k }))];
    }
    case "hold": {
      const b = mouseButton(line.key);
      return [b ? { t: "down", button: b, clicks: 1 } : { t: "keyDown", key: key(line.key, platform) }];
    }
    case "release": {
      if (line.key === "all") return []; // the session lets go of what is held
      const b = mouseButton(line.key);
      return [b ? { t: "up", button: b, clicks: 1 } : { t: "keyUp", key: key(line.key, platform) }];
    }
    case "wait":
      return [{ t: "sleep", ms: line.ms }];
    default:
      return [];
  }
}

/**
 * What the agent holds down after the events it posted (drive mode): keys
 * pressed and not released (`hold control`), and mouse buttons. Let go of on
 * Esc twice, takeover, a failed post and exit.
 */
export class Held {
  keys: string[] = [];
  buttons: Button[] = [];
  pointer: [number, number] | null = null;
  pressedAt: [number, number] | null = null;

  apply(e: PlannedEvent): void {
    switch (e.t) {
      case "keyDown":
        if (!this.keys.includes(e.key)) this.keys.push(e.key);
        break;
      case "keyUp":
        this.keys = this.keys.filter((k) => k !== e.key);
        break;
      case "move":
        this.pointer = [e.x, e.y];
        break;
      case "down":
        if (!this.buttons.includes(e.button)) {
          if (this.buttons.length === 0) this.pressedAt = this.pointer;
          this.buttons.push(e.button);
        }
        break;
      case "up":
        this.buttons = this.buttons.filter((b) => b !== e.button);
        if (this.buttons.length === 0) this.pressedAt = null;
        break;
      default:
        break;
    }
  }

  isEmpty(): boolean {
    return this.keys.length === 0 && this.buttons.length === 0;
  }

  /** Names for `computer.input.nack` released and `client.state` held. */
  names(): string[] {
    return [...this.keys, ...this.buttons.map((b) => `mouse_${b}`)];
  }

  /** Buttons up first, then keys up in the reverse order they went down. */
  releaseEvents(): PlannedEvent[] {
    return [
      ...this.buttons.map((b): PlannedEvent => ({ t: "up", button: b, clicks: 1 })),
      ...[...this.keys].reverse().map((k): PlannedEvent => ({ t: "keyUp", key: k })),
    ];
  }

  /**
   * What a stop lets go with: a held button first moves back to where it
   * went down (a button fires where it is released), then everything goes
   * up. A `release all` line uses releaseEvents: it ends a drag where it is.
   */
  letGoEvents(): PlannedEvent[] {
    const back: PlannedEvent[] =
      this.pressedAt && this.buttons.length > 0 ? [{ t: "move", x: this.pressedAt[0], y: this.pressedAt[1] }] : [];
    return [...back, ...this.releaseEvents()];
  }

  clear(): void {
    this.keys = [];
    this.buttons = [];
    this.pressedAt = null;
  }
}
