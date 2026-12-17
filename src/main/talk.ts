// When a spoken request starts and ends. Two ways to talk, both on the same
// keys (Ctrl+Space by default):
//   hold  - hold the keys while speaking; letting go sends it.
//   tap   - tap the keys (or click the mic), then speak; Gorilla sends it when
//           you stop talking, or when you tap again.
// Pure logic with an injected clock, so tests drive it. No Electron imports.

/** A tap is a press shorter than this. */
export const TAP_MS = 450;
/** Hands-free: this much quiet after speech ends the request. */
export const END_SILENCE_MS = 1100;
/** Hands-free: give up when nothing was said for this long. */
export const NO_SPEECH_MS = 8000;
/** Hands-free: the longest request (the brain transcribes at most 60 s). */
export const MAX_MS = 45_000;

export type TalkMode = "idle" | "held" | "hands-free";
/** What the controller does next: start or end the recording. "send" with nothing heard still ends it (the brain says so). */
export type TalkAction = { do: "start" } | { do: "send"; why: "released" | "tapped" | "silence" | "no-speech" | "too-long" } | null;

/** Loudness of 16-bit PCM in dBFS. */
export function pcmDbfs(pcm: Uint8Array): number {
  const n = pcm.byteLength >> 1;
  if (n === 0) return -120;
  const view = new DataView(pcm.buffer, pcm.byteOffset, n * 2);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const v = view.getInt16(i * 2, true) / 32768;
    sum += v * v;
  }
  const rms = Math.sqrt(sum / n);
  return rms > 0 ? 20 * Math.log10(rms) : -120;
}

export class Talk {
  mode: TalkMode = "idle";
  private pressedAt = 0;
  private startedAt = 0;
  private spoke = false;
  private lastVoiceAt = 0;
  private floorDb = -60;
  private chunks = 0;

  constructor(private readonly now: () => number = Date.now) {}

  /** Whether speech was heard in this request so far. */
  get heard(): boolean {
    return this.spoke;
  }

  /** The talk keys went down. */
  press(): TalkAction {
    const t = this.now();
    if (this.mode === "hands-free") return this.end("tapped");
    if (this.mode === "held") return null; // key repeat
    this.begin("held", t);
    this.pressedAt = t;
    return { do: "start" };
  }

  /** The talk keys came up. */
  release(): TalkAction {
    if (this.mode !== "held") return null;
    if (this.now() - this.pressedAt < TAP_MS) {
      // A tap: keep listening until they stop talking.
      this.mode = "hands-free";
      return null;
    }
    return this.end("released");
  }

  /** The mic button in the panel: start hands-free, or send what was said. */
  toggle(): TalkAction {
    if (this.mode === "idle") {
      this.begin("hands-free", this.now());
      return { do: "start" };
    }
    return this.end("tapped");
  }

  /** A chunk of microphone PCM arrived. */
  audio(pcm: Uint8Array): TalkAction {
    if (this.mode === "idle") return null;
    const t = this.now();
    const db = pcmDbfs(pcm);
    // The room's level: before any speech it follows the room freely (a fan
    // that was already on); after it, only quiet chunks move it, so a long
    // sentence cannot raise it over itself.
    if (this.chunks++ === 0) this.floorDb = Math.min(db, -45);
    else if (!this.spoke || db < this.floorDb + 6) this.floorDb = 0.85 * this.floorDb + 0.15 * db;
    if (db > Math.max(-48, this.floorDb + 12)) {
      this.spoke = true;
      this.lastVoiceAt = t;
    }
    return this.tick();
  }

  /** Time passed (called on a timer too, in case the mic sends nothing). */
  tick(): TalkAction {
    if (this.mode !== "hands-free") return null;
    const t = this.now();
    if (t - this.startedAt >= MAX_MS) return this.end("too-long");
    if (this.spoke && t - this.lastVoiceAt >= END_SILENCE_MS) return this.end("silence");
    if (!this.spoke && t - this.startedAt >= NO_SPEECH_MS) return this.end("no-speech");
    return null;
  }

  /** Stop without sending (Esc twice, disconnect). */
  reset(): void {
    this.mode = "idle";
  }

  private begin(mode: TalkMode, t: number): void {
    this.mode = mode;
    this.startedAt = t;
    this.spoke = false;
    this.lastVoiceAt = t;
    this.chunks = 0;
    this.floorDb = -60;
  }

  private end(why: Extract<TalkAction, { do: "send" }>["why"]): TalkAction {
    this.mode = "idle";
    return { do: "send", why };
  }
}
