// What every OS injector shares: walking the planned events in order, held
// key and button tracking, typing pace, and stopping between events and
// characters. Each OS implements only the primitive posts.

import type { Button } from "@shared/lines";
import { Held, type PlannedEvent } from "@shared/plan";
import { InjectionStopped, type InjectionListener, type Injector } from "./types";

export interface Primitives {
  /** Move the pointer to global DIP point x, y. */
  move(x: number, y: number): void;
  /** Press or release a button where the pointer is. `clicks`: 1, 2 or 3 (click state). */
  button(b: Button, down: boolean, clicks: number): void;
  /** Wheel lines: positive dy up, positive dx left. */
  scroll(dx: number, dy: number): void;
  /** A canonical key name down or up. Throws for a key this OS cannot post. */
  key(name: string, down: boolean): void;
  /** Type one character (a whole grapheme's code points, as one string). */
  char(ch: string): void;
  /** Is the user holding a modifier the agent does not hold? */
  userModifiers?(agentHolds: readonly string[]): boolean;
  dispose?(): void;
}

/** Settings > Action speed: how quickly the agent clicks and types. */
export type Pace = "deliberate" | "balanced" | "fast";

export interface PaceTimes {
  /** Between typed characters. One at a time: Windows 11 Notepad lost and repeated characters in bursts. */
  typeMs: number;
  /** After the pointer arrives and before the button goes down, so the user sees where. */
  beforePressMs: number;
  /** The pointer glides to a click target over this long (0: it jumps). */
  glideMs: number;
}

export const PACES: Record<Pace, PaceTimes> = {
  deliberate: { typeMs: 45, beforePressMs: 450, glideMs: 320 },
  balanced: { typeMs: 12, beforePressMs: 90, glideMs: 0 },
  // Typing at 12 ms is as fast as is safe: Fast saves its time on clicks.
  fast: { typeMs: 12, beforePressMs: 0, glideMs: 0 },
};

/** Typing never goes faster than this between characters (Notepad loses bursts). */
export const TYPE_PACE_MS = 12;
/** One type line must finish well inside the brain's 30 s wait, at any pace. */
export const TYPE_LINE_BUDGET_MS = 15_000;

/** The gap between characters for a line of `count` characters: the pace's, cut so long lines still fit the budget. */
export function typeGap(pace: PaceTimes, count: number): number {
  if (count <= 1) return 0;
  return Math.max(TYPE_PACE_MS, Math.min(pace.typeMs, Math.floor(TYPE_LINE_BUDGET_MS / (count - 1))));
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export class BaseInjector implements Injector {
  private readonly tracked = new Held();
  private listener: InjectionListener | null = null;
  private pace: PaceTimes = PACES.balanced;
  /** Where the agent last put the pointer (global DIP), for gliding. */
  private at: { x: number; y: number } | null = null;

  constructor(
    readonly name: string,
    private readonly prim: Primitives | null,
    readonly unavailable: string | null,
  ) {}

  setPace(p: Pace): void {
    this.pace = PACES[p] ?? PACES.balanced;
  }

  /** Each event the agent posts is reported, so the user monitor ignores it. */
  setListener(l: InjectionListener | null): void {
    this.listener = l;
  }

  private one(e: PlannedEvent): void {
    const p = this.prim;
    if (!p) throw new Error(this.unavailable ?? "input is not available");
    this.listener?.(e);
    switch (e.t) {
      case "move":
        p.move(e.x, e.y);
        this.at = { x: e.x, y: e.y };
        break;
      case "down":
        p.button(e.button, true, e.clicks);
        break;
      case "up":
        p.button(e.button, false, e.clicks);
        break;
      case "scroll":
        p.scroll(e.dx, e.dy);
        break;
      case "keyDown":
        p.key(e.key, true);
        break;
      case "keyUp":
        p.key(e.key, false);
        break;
      default:
        return;
    }
    this.tracked.apply(e);
  }

  async post(events: PlannedEvent[], shouldStop: () => string | null): Promise<string> {
    if (!this.prim) throw new Error(this.unavailable ?? "input is not available");
    let first = true;
    for (const e of events) {
      const why = shouldStop();
      if (why) throw new InjectionStopped(why);
      if (e.t === "sleep") {
        await sleep(e.ms);
        continue;
      }
      if (e.t === "unicode") {
        const text = e.text.replace(/\r\n/gu, "\n");
        const chars = [...segment(text)];
        const gap = typeGap(this.pace, chars.length);
        for (const ch of chars) {
          if (!first) {
            await sleep(gap);
            const stop = shouldStop();
            if (stop) throw new InjectionStopped(stop);
          }
          first = false;
          this.listener?.({ t: "unicode", text: ch });
          if (ch === "\n" || ch === "\r") {
            this.prim.key("return", true);
            this.prim.key("return", false);
          } else if (ch === "\t") {
            this.prim.key("tab", true);
            this.prim.key("tab", false);
          } else {
            this.prim.char(ch);
          }
        }
        continue;
      }
      const mouseHeld = this.tracked.buttons.length > 0;
      // Deliberate: the pointer travels to a click target instead of jumping
      // (never while a button is held: that would draw).
      if (e.t === "move" && this.pace.glideMs > 0 && this.at && !mouseHeld) {
        const from = this.at;
        const steps = 12;
        for (let i = 1; i < steps; i += 1) {
          const k = i / steps;
          const ease = k * k * (3 - 2 * k);
          this.listener?.({ t: "move", x: from.x + (e.x - from.x) * ease, y: from.y + (e.y - from.y) * ease });
          this.prim.move(from.x + (e.x - from.x) * ease, from.y + (e.y - from.y) * ease);
          await sleep(this.pace.glideMs / steps);
          const stop = shouldStop();
          if (stop) throw new InjectionStopped(stop);
        }
      }
      // A beat before the button goes down, so the user sees where it lands.
      if (e.t === "down" && !mouseHeld && this.pace.beforePressMs > 0) await sleep(this.pace.beforePressMs);
      this.one(e);
      first = false;
      // A short gap between clicks of a double click and after a press, so
      // apps see distinct events.
      if (e.t === "up" || e.t === "keyUp") await sleep(8);
    }
    return "hid-events";
  }

  held(): string[] {
    return this.tracked.names();
  }

  private async release(events: PlannedEvent[]): Promise<string[]> {
    const names = this.tracked.names();
    for (const e of events) {
      try {
        this.one(e);
      } catch {
        /* keep letting go of the rest */
      }
    }
    this.tracked.clear();
    return names;
  }

  releaseAll(): Promise<string[]> {
    return this.release(this.tracked.releaseEvents());
  }

  letGo(): Promise<string[]> {
    return this.release(this.tracked.letGoEvents());
  }

  userHoldsModifier(): boolean {
    return this.prim?.userModifiers?.(this.tracked.keys) ?? false;
  }

  dispose(): void {
    try {
      void this.letGo();
    } finally {
      this.prim?.dispose?.();
    }
  }
}

/** Grapheme clusters, so an emoji with modifiers is typed whole. */
function segment(text: string): string[] {
  const Seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: { granularity: string }) => { segment(s: string): Iterable<{ segment: string }> } }).Segmenter;
  if (Seg) return [...new Seg(undefined, { granularity: "grapheme" }).segment(text)].map((s) => s.segment);
  return [...text];
}
