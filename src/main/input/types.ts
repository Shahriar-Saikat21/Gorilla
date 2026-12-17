import type { PlannedEvent } from "@shared/plan";

/** Thrown by an injector when a line must stop part way (user took over, Esc, lost focus). */
export class InjectionStopped extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = "InjectionStopped";
  }
}

/** Posts the agent's input on one OS. Coordinates are Electron global DIP points. */
export interface Injector {
  /** `input_backend` in session.create. */
  readonly name: string;
  /** Why this injector cannot post input here, or null when it can. */
  readonly unavailable: string | null;
  /**
   * Post events in order. `shouldStop` is checked between events and between
   * typed characters; when it returns a reason the line stops and throws
   * InjectionStopped. Returns the `observed.via` value.
   */
  post(events: PlannedEvent[], shouldStop: () => string | null): Promise<string>;
  /** Keys and buttons the agent holds now. */
  held(): string[];
  /** Let go of everything; returns what was released (`release all`: ends a drag where it is). */
  releaseAll(): Promise<string[]>;
  /** Let go as a stop does: a held button first returns to where it went down. */
  letGo(): Promise<string[]>;
  /** Is the user holding a modifier the agent does not hold? */
  userHoldsModifier?(): boolean;
  dispose(): void;
}

/** Notified for each event the agent injects, so the user monitor can tell them apart. */
export type InjectionListener = (e: PlannedEvent) => void;
