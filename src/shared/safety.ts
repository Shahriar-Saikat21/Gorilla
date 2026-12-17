// Client-side safety: Esc twice stops everything, user input interrupts the
// agent, the session mode gates every command, confirmations default to deny.

import type { Mode } from "./protocol";

export type UserEventKind = "keyDown" | "keyUp" | "mouseDown" | "mouseUp" | "mouseMove" | "scroll";

export interface UserEvent {
  kind: UserEventKind;
  escape?: boolean;
  /** True when the event is the agent's own injected input. */
  agent?: boolean;
  /** Seconds, any monotonic clock. */
  t: number;
}

export type Decision = "ignore" | "interrupt" | "killAll";

export class KillSwitch {
  private lastEscape: number | null = null;
  reason: string | null = null;
  constructor(private readonly windowS = 1.0) {}

  get stopped(): boolean {
    return this.reason !== null;
  }

  /** True when this Esc is the second within the window. */
  onEscape(t: number): boolean {
    if (this.lastEscape !== null && t - this.lastEscape >= 0 && t - this.lastEscape <= this.windowS) {
      this.trigger("Esc pressed twice");
      this.lastEscape = null;
      return true;
    }
    this.lastEscape = t;
    return false;
  }

  trigger(why: string): void {
    if (this.reason === null) this.reason = why;
  }

  reset(): void {
    this.reason = null;
    this.lastEscape = null;
  }
}

export class InputArbiter {
  readonly kill = new KillSwitch();
  private moves: number[] = [];

  observe(e: UserEvent, agentBusy: boolean): Decision {
    if (e.agent) return "ignore";
    if (e.kind === "keyDown" && e.escape) {
      if (this.kill.onEscape(e.t)) return "killAll";
      return agentBusy ? "interrupt" : "ignore";
    }
    if (!agentBusy) return "ignore";
    switch (e.kind) {
      case "keyDown":
      case "mouseDown":
      case "scroll":
        return "interrupt";
      case "mouseMove":
        this.moves = this.moves.filter((t) => e.t - t <= 0.25);
        this.moves.push(e.t);
        return this.moves.length >= 3 ? "interrupt" : "ignore";
      default:
        return "ignore";
    }
  }
}

/** May a command with `cmdMode` run in a session in `sessionMode`? Throws the bad_command reason. */
export function checkMode(sessionMode: Mode, cmdMode: Mode | undefined, driveConsent: boolean, bound: boolean): void {
  if (cmdMode !== undefined && cmdMode !== sessionMode) {
    throw new Error(`bad_command: mode ${cmdMode} in a ${sessionMode} session`);
  }
  switch (sessionMode) {
    case "dry-run":
      return;
    case "guide":
      // Defense in depth: the brain never sends acting lines in guide.
      throw new Error("bad_command: guide mode never acts");
    case "background":
      if (!bound) throw new Error("no_target_app");
      return;
    case "drive":
      if (!driveConsent) throw new Error("bad_command: drive needs consent");
      return;
  }
}
