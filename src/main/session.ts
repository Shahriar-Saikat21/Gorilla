// One session with the brain: send frames, run the brain's commands through
// the mode gate, answer confirmations and queries, stop on Esc twice.
// Fully asynchronous: a long `type` line or a `wait` never blocks frames,
// stop or confirmations.
//
// Safe defaults: dry-run (plan, post nothing), full-screen capture, no
// confirmation without an answer from the user, Esc twice stops everything.
// This module has no Electron imports so the tests run it against the real
// brain under plain Node.

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import WebSocket from "ws";
import { inkToDraw, parseDraw, type DrawCommand } from "@shared/draw";
import { isElementLine, parseLine, postsInput, type Line } from "@shared/lines";
import { describeEvent, planLine, type Mapping } from "@shared/plan";
import {
  MediaKind,
  decodeMedia,
  encodeEnvelope,
  encodeMedia,
  labelEndsTask,
  parseBrainEvent,
  postsNothing,
  type BrainEvent,
  type ClientState,
  type CommandResult,
  type ConfirmRequest,
  type DisplayInfo,
  type FrameMeta,
  type Mode,
  type NackScope,
  type Platform,
  type SafetyEvent,
  type SessionCreate,
  type SessionCreated,
  type TaskUpdated,
  type WireCommand,
} from "@shared/protocol";
import { validBrainUrl } from "@shared/providers";
import { InputArbiter, checkMode, type Decision, type UserEvent } from "@shared/safety";
import { InjectionStopped, type Injector } from "./input/types";

export interface GrabbedFrame {
  jpeg: Uint8Array;
  width: number;
  height: number;
  /** The area the frame shows, [x, y, w, h] in global DIP points. */
  region: [number, number, number, number];
  display: number;
  /** A small grayscale fingerprint for change gating. */
  print?: number[];
}

/** The OS side of a session. */
export interface SessionHost {
  displays(): DisplayInfo[];
  grab(): Promise<GrabbedFrame | null>;
  injector: Injector;
  /** The pointer in global DIP points. */
  pointer(): { x: number; y: number };
  /** The frontmost app's name, or null when unknown. */
  frontmostApp(): string | null;
  /** Open an app or folder by name; returns observed.via. */
  open(target: string): Promise<string>;
  /** Put a PNG (base64) on the clipboard. */
  copyImage(png: string): Promise<void>;
  draw(cmd: DrawCommand, map: Mapping | null): void;
  /** Ask the user. Resolves false on timeout or when the user cannot be asked. */
  confirm(req: ConfirmRequest): Promise<boolean>;
}

export interface SessionEvents {
  label?(label: string, detail?: string): void;
  say?(text: string): void;
  task?(t: TaskUpdated): void;
  safety?(e: SafetyEvent, phase: "started" | "finished"): void;
  error?(code: string, message: string): void;
  voice?(pcm: Uint8Array): void;
  live?(type: string, data: Record<string, unknown>): void;
  command?(cmd: WireCommand, result: CommandResult): void;
  /** A step that moves the mouse or presses keys, just before it runs (also in a dry run). */
  step?(line: Line, map: Mapping | null): void;
  /** Esc twice: the session is stopped for good. */
  killed?(): void;
  /** The connection ended (not called after close() by us). */
  closed?(reason: string): void;
  log?(line: string): void;
  /** Every text frame sent (tests validate them against the protocol schema). */
  sent?(text: string): void;
}

export interface SessionOptions {
  url: string;
  clientName: string;
  platform: Platform;
  mode: Mode;
  driveConsent: boolean;
  confirmations: boolean;
  /** The owner token of the brain this app started, or null for any other brain. */
  ownerToken: string | null;
  connectTimeoutMs?: number;
}

const KEEP_FRAMES = 16;
/** An unchanged screen is still sent this often, so the brain never waits on a stale frame. */
const KEEPALIVE_S = 4;
const APP_ROLE = "gorilla owner app\n";
const BRAIN_ROLE = "gorilla owner brain\n";

export function ownerProof(token: string, role: "app" | "brain", nonce: string): string {
  return createHmac("sha256", token)
    .update((role === "app" ? APP_ROLE : BRAIN_ROLE) + nonce)
    .digest("hex");
}

function proofsMatch(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Mean absolute difference of two fingerprints, 0..255. */
export function printDistance(a: number[] | undefined, b: number[] | undefined): number {
  if (!a || !b || a.length !== b.length || a.length === 0) return 255;
  let d = 0;
  for (let i = 0; i < a.length; i++) d += Math.abs(a[i]! - b[i]!);
  return d / a.length;
}

const INTERRUPTED = "bad_command: interrupted by the user";
const STOPPED = "bad_command: stopped by the user";

export class Session {
  private ws: WebSocket | null = null;
  private readonly started = performance.now();
  private ids = 0;
  private sessionId: string | null = null;
  created: SessionCreated | null = null;
  private seq = 0;
  private audioSeq = 0;
  private readonly frames = new Map<number, Mapping>();
  private lastPrint: number[] | undefined;
  private lastFrameAt = -Infinity;
  private readonly arbiter = new InputArbiter();
  private queue: WireCommand[] = [];
  private current: WireCommand | null = null;
  private running = false;
  /** Bumped by every interrupt and stop: a command started under an older generation stops. */
  private gen = 0;
  private wakers = new Set<() => void>();
  private capturing = false;
  private closedByUs = false;
  stopped = false;
  label = "Idle";
  private lastState = "";

  constructor(
    private readonly opts: SessionOptions,
    private readonly host: SessionHost,
    private readonly events: SessionEvents = {},
  ) {}

  /** Seconds since the session began: the clock of every ts, at and captured. */
  now(): number {
    return (performance.now() - this.started) / 1000;
  }

  get mode(): Mode {
    return this.opts.mode;
  }

  get open(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN && this.created !== null;
  }

  /** Busy: commands queued or running, or the agent holds input. */
  get busy(): boolean {
    return this.current !== null || this.queue.length > 0 || this.host.injector.held().length > 0;
  }

  private log(line: string): void {
    this.events.log?.(line);
  }

  private send(type: string, data: object): void {
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    this.ids += 1;
    const text = encodeEnvelope(type, this.sessionId, this.now(), this.ids, data);
    this.events.sent?.(text);
    ws.send(text);
  }

  private sendBinary(bytes: Uint8Array): void {
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send(bytes);
  }

  /** Connect, send session.create, and wait for session.created. */
  async connect(): Promise<SessionCreated> {
    if (!validBrainUrl(this.opts.url)) throw new Error("The brain URL must be ws://127.0.0.1:PORT/v1/session on this computer.");
    const timeout = this.opts.connectTimeoutMs ?? 8000;
    const ws = new WebSocket(this.opts.url, { handshakeTimeout: timeout, perMessageDeflate: false, maxPayload: 64 * 1024 * 1024 });
    ws.binaryType = "nodebuffer";
    this.ws = ws;
    const nonce = this.opts.ownerToken ? randomBytes(32).toString("hex") : null;

    return await new Promise<SessionCreated>((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => fail(new Error("The brain did not answer in time.")), timeout);
      const fail = (e: Error): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.closedByUs = true;
        try {
          ws.terminate();
        } catch {
          /* already gone */
        }
        reject(e);
      };
      ws.on("open", () => {
        const create = this.sessionCreate(nonce);
        this.send("session.create", create);
      });
      ws.on("message", (data: Buffer, isBinary: boolean) => {
        if (isBinary) {
          this.onBinary(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
          return;
        }
        let ev: BrainEvent | null;
        try {
          ev = parseBrainEvent(data.toString("utf8"));
        } catch (e) {
          this.log(`unreadable brain frame: ${(e as Error).message}`);
          return;
        }
        if (!ev) return;
        if (!settled) {
          if (ev.type !== "session.created") return;
          if (nonce && this.opts.ownerToken) {
            const expected = ownerProof(this.opts.ownerToken, "brain", nonce);
            const got = ev.data.owner_proof;
            if (typeof got !== "string" || !proofsMatch(got, expected)) {
              fail(new Error("Another program answered on the brain's port, so Gorilla did not connect to it."));
              return;
            }
          }
          settled = true;
          clearTimeout(timer);
          this.created = ev.data;
          this.sessionId = ev.data.session;
          resolve(ev.data);
          return;
        }
        this.handle(ev);
      });
      ws.on("close", (code: number, reason: Buffer) => {
        const why = reason.toString("utf8") || `closed (${code})`;
        if (!settled) {
          fail(new Error(code === 1008 ? `The brain refused the session: ${why}` : `The brain closed the connection: ${why}`));
          return;
        }
        this.onClosed(why);
      });
      ws.on("error", (err: Error) => {
        if (!settled) fail(new Error(`Cannot reach the brain: ${err.message}`));
        else this.log(`socket error: ${err.message}`);
      });
    });
  }

  private sessionCreate(nonce: string | null): SessionCreate {
    const mode = this.opts.mode;
    const modes: Mode[] = mode === "dry-run" ? ["dry-run"] : ["dry-run", mode];
    const create: SessionCreate = {
      client: this.opts.clientName,
      displays: this.host.displays(),
      modes,
      mode,
      input_backend: postsNothing(mode) ? "dry-run" : this.host.injector.name,
      // draw: the model may point, circle and write notes on the overlay (it
      // never sees them: the overlay is hidden from capture, so no draw.visible).
      // No "ax.query": this app does not read other apps' controls, and
      // claiming it made the brain wait 1.5 s on an empty list per click.
      capabilities: ["draw", "live", "voice.out"],
      platform: this.opts.platform,
      capture: "screen",
      confirmations: this.opts.confirmations,
    };
    if (mode === "drive") create.drive_consent = this.opts.driveConsent;
    if (nonce && this.opts.ownerToken) {
      create.owner_nonce = nonce;
      create.owner_proof = ownerProof(this.opts.ownerToken, "app", nonce);
    }
    return create;
  }

  private onClosed(why: string): void {
    const wasOurs = this.closedByUs;
    this.ws = null;
    this.wakeAll();
    this.gen += 1;
    this.queue = [];
    void this.releaseInput();
    if (!wasOurs) this.events.closed?.(why);
  }

  /** Close the session; lets go of anything the agent holds. */
  async close(): Promise<void> {
    this.closedByUs = true;
    this.gen += 1;
    this.queue = [];
    this.wakeAll();
    await this.releaseInput();
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      try {
        ws.close(1000, "client closed");
      } catch {
        ws.terminate();
      }
    }
  }

  // ------------------------------------------------------------ client -> brain

  sendText(text: string): void {
    this.send("input.text.append", { text });
  }

  sendAudio(pcm: Uint8Array): void {
    if (pcm.byteLength === 0 || pcm.byteLength % 2 !== 0) return;
    this.audioSeq = (this.audioSeq + 1) >>> 0;
    this.sendBinary(encodeMedia(MediaKind.AudioIn, this.now(), this.audioSeq, pcm));
  }

  endAudio(): void {
    this.send("input.audio.end", {});
  }

  /** Live mode: the brain opens a realtime session with `provider` (e.g. "gemini-live"). */
  liveStart(provider: string, speak: boolean): void {
    this.send("live.start", { provider, speak });
  }

  liveStop(): void {
    this.send("live.stop", {});
  }

  /** Standing preferences for the planner ("" clears them). */
  setMemory(text: string): void {
    this.send("memory.set", { text: text.slice(0, 2000) });
  }

  taskAction(action: "activate" | "dismiss" | "finish", taskId: number | string): void {
    const n = typeof taskId === "string" && /^\d+$/u.test(taskId) ? Number(taskId) : taskId;
    this.send(`task.${action}`, { task_id: n });
  }

  /** client.state: held keys, the pointer and (without a target app) the frontmost app. Sent on change. */
  sendState(force = false): void {
    if (!this.open) return;
    const p = this.host.pointer();
    const state: ClientState = {
      held: this.host.injector.held(),
      pointer: { x: Math.round(p.x), y: Math.round(p.y) },
      frontmost_app: this.host.frontmostApp(),
    };
    if (this.opts.mode === "drive") state.drive_consent = this.opts.driveConsent;
    const key = JSON.stringify(state);
    if (!force && key === this.lastState) return;
    this.lastState = key;
    this.send("client.state", state);
  }

  /**
   * Capture and send one frame. Unchanged frames are skipped unless `force`
   * or the last one is older than KEEPALIVE_S. Never runs while a command
   * runs, so every input acknowledged so far was posted before `captured`.
   */
  async captureOnce(force = false): Promise<boolean> {
    if (!this.open || this.stopped || this.capturing || this.current !== null) return false;
    this.capturing = true;
    try {
      const captured = this.now();
      const f = await this.host.grab();
      if (!f || !this.open || f.width <= 0 || f.height <= 0) return false;
      const stale = this.now() - this.lastFrameAt >= KEEPALIVE_S;
      if (!force && !stale && printDistance(f.print, this.lastPrint) < 1.5) return false;
      this.seq = (this.seq + 1) >>> 0;
      const seq = this.seq;
      this.sendBinary(encodeMedia(MediaKind.ScreenFrame, this.now(), seq, f.jpeg));
      const meta: FrameMeta = {
        seq,
        width: f.width,
        height: f.height,
        display: f.display,
        scale: f.width / f.region[2],
        captured,
      };
      this.send("media.frame.meta", meta);
      this.frames.set(seq, { region: f.region, frame: [f.width, f.height] });
      for (const k of this.frames.keys()) {
        if (this.frames.size <= KEEP_FRAMES) break;
        this.frames.delete(k);
      }
      this.lastPrint = f.print;
      this.lastFrameAt = this.now();
      return true;
    } catch (e) {
      this.log(`capture failed: ${(e as Error).message}`);
      return false;
    } finally {
      this.capturing = false;
    }
  }

  latestMapping(): Mapping | null {
    let last: Mapping | null = null;
    for (const m of this.frames.values()) last = m;
    return last;
  }

  mappingFor(seq: number | undefined): Mapping | null {
    if (seq === undefined) return this.latestMapping();
    return this.frames.get(seq) ?? null;
  }

  // ------------------------------------------------------------ brain -> client

  private onBinary(bytes: Uint8Array): void {
    try {
      const m = decodeMedia(bytes);
      if (m.kind === MediaKind.VoiceOut && m.payload.byteLength % 2 === 0) this.events.voice?.(m.payload);
    } catch (e) {
      this.log(`bad media frame: ${(e as Error).message}`);
    }
  }

  private handle(ev: BrainEvent): void {
    switch (ev.type) {
      case "session.created":
        return;
      case "computer.label.updated": {
        this.label = ev.data.label;
        if (labelEndsTask(ev.data.label)) {
          // The task ended: what is left never runs and nothing stays held.
          this.queue = [];
          void this.releaseInput();
        }
        this.events.label?.(ev.data.label, ev.data.detail);
        return;
      }
      case "say":
        this.events.say?.(ev.data.text);
        return;
      case "task.updated":
        this.events.task?.(ev.data);
        return;
      case "error":
        this.events.error?.(ev.data.code, ev.data.message);
        return;
      case "computer.safety.started":
        this.events.safety?.(ev.data, "started");
        return;
      case "computer.safety.finished":
        this.events.safety?.(ev.data, "finished");
        return;
      case "computer.commands":
        this.queue.push(...ev.data.cmds);
        void this.runQueue();
        return;
      case "confirm.request":
        void this.answerConfirm(ev.data);
        return;
      case "ax.query":
        // No bound target app: no other app's elements are ever read.
        this.send("ax.result", { query_id: ev.data.query_id, app: null, elements: [] });
        return;
      case "ink.draw": {
        // v1 ink, in pixels of the latest frame. Drawings never post input.
        const cmd = inkToDraw(ev.data);
        if (cmd) this.host.draw(cmd, this.latestMapping());
        return;
      }
      case "live.state":
      case "live.transcript":
      case "live.activity":
      case "clock.report":
        this.events.live?.(ev.type, ev.data as unknown as Record<string, unknown>);
        return;
    }
  }

  private async answerConfirm(req: ConfirmRequest): Promise<void> {
    let approved = false;
    if (!this.stopped) {
      try {
        approved = await this.host.confirm(req);
      } catch {
        approved = false;
      }
    }
    this.send("confirm.reply", { confirm_id: req.confirm_id, approved: approved && !this.stopped });
  }

  // ------------------------------------------------------------ commands

  private async runQueue(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      while (this.queue.length > 0 && this.ws) {
        const c = this.queue.shift()!;
        this.current = c;
        const gen = this.gen;
        let result: CommandResult;
        try {
          result = await this.execute(c, gen);
        } finally {
          this.current = null;
        }
        this.send("computer.command.results", { results: [result] });
        this.events.command?.(c, result);
      }
    } finally {
      this.running = false;
    }
    this.sendState();
  }

  private async execute(c: WireCommand, gen: number): Promise<CommandResult> {
    try {
      const observed = await this.run(c, gen);
      return { cmd_id: c.cmd_id, ok: true, at: this.now(), observed };
    } catch (e) {
      const msg = e instanceof InjectionStopped ? INTERRUPTED : e instanceof Error ? e.message : String(e);
      return { cmd_id: c.cmd_id, ok: false, at: this.now(), error: msg };
    }
  }

  private async run(c: WireCommand, gen: number): Promise<Record<string, unknown>> {
    if (this.stopped) throw new Error(STOPPED);
    if (gen !== this.gen) throw new Error(INTERRUPTED);
    let line: Line;
    try {
      line = parseLine(c.line);
    } catch (e) {
      throw new Error(`bad_command: ${(e as Error).message}`);
    }
    if (line.kind === "wait") {
      await this.sleep(line.ms, gen);
      if (gen !== this.gen) throw new Error(INTERRUPTED);
      return { via: "noop" };
    }
    if (line.kind === "draw") {
      const cmd = parseDraw(line.verb, line.rest);
      this.host.draw(cmd, this.mappingFor(c.frame_seq ?? c.seq));
      return { via: "overlay" };
    }
    if (!postsInput(line)) return { via: "noop" };

    const mode = this.opts.mode;
    checkMode(mode, c.mode, this.opts.driveConsent, false);
    if (isElementLine(line)) throw new Error("no_target_app");

    if (line.kind === "release" && line.key === "all") {
      if (mode === "dry-run") return { via: "dry-run", planned: ["release all"] };
      const released = await this.host.injector.releaseAll();
      return { via: "hid-events", released };
    }
    if (line.kind === "open") {
      this.events.step?.(line, null);
      if (mode === "dry-run") return { via: "dry-run", planned: ["open"] };
      return { via: await this.host.open(line.target) };
    }
    if (line.kind === "copy") {
      if (!c.image?.png) throw new Error("bad_command: copy without an image");
      this.events.step?.(line, null);
      if (mode === "dry-run") return { via: "dry-run", planned: ["copy"] };
      await this.host.copyImage(c.image.png);
      return { via: "noop" };
    }

    const needsMap = line.kind !== "type" && line.kind !== "press" && line.kind !== "hold" && line.kind !== "release";
    const seq = c.frame_seq ?? c.seq;
    let map: Mapping | null = null;
    if (needsMap) {
      if (seq === undefined) throw new Error("no_frame_mapping");
      map = this.frames.get(seq) ?? null;
      if (!map) throw new Error("no_frame_mapping");
    }
    const events = planLine(line, map, this.opts.platform);
    this.events.step?.(line, map);
    if (mode === "dry-run") return { via: "dry-run", planned: events.map(describeEvent) };

    const inj = this.host.injector;
    if (inj.unavailable) throw new Error(`bad_command: ${inj.unavailable}`);
    if (inj.userHoldsModifier?.()) throw new Error("bad_command: the user is holding a modifier key; try again");
    try {
      const via = await inj.post(events, () => (this.stopped ? "stopped" : gen !== this.gen ? "interrupted" : null));
      return { via };
    } catch (e) {
      // Part of the events may have gone out: let go of anything held first.
      const released = await this.releaseInput();
      if (released.length > 0) this.log(`released after a failed post: ${released.join(", ")}`);
      throw e;
    }
  }

  private sleep(ms: number, gen: number): Promise<void> {
    return new Promise((resolve) => {
      const done = (): void => {
        clearTimeout(t);
        this.wakers.delete(done);
        resolve();
      };
      const t = setTimeout(done, ms);
      this.wakers.add(done);
      if (gen !== this.gen) done();
    });
  }

  private wakeAll(): void {
    for (const w of [...this.wakers]) w();
  }

  /** Let go of every key and button the agent holds, as a stop does. Never throws. */
  async releaseInput(): Promise<string[]> {
    if (postsNothing(this.opts.mode)) return [];
    try {
      return await this.host.injector.letGo();
    } catch (e) {
      this.log(`release failed: ${(e as Error).message}`);
      return [];
    }
  }

  // ------------------------------------------------------------ the user

  /**
   * One user input event from the OS monitor. Esc twice stops the session
   * for good; other user input NACKs what is in flight (not in guide mode,
   * where the user keeps working).
   */
  async onUserEvent(e: UserEvent): Promise<Decision> {
    const interrupts = this.opts.mode !== "guide" && this.opts.mode !== "background";
    const d = this.arbiter.observe(e, interrupts && this.busy);
    if (d === "ignore") return d;
    await this.interrupt(d === "killAll" ? "escape" : "user-input");
    if (d === "killAll") this.events.killed?.();
    return d;
  }

  /** Stop what runs now. `escape` also stops the session for good (Esc twice, the Stop button). */
  async interrupt(scope: NackScope): Promise<void> {
    if (scope === "escape") this.stopped = true;
    this.gen += 1;
    this.wakeAll();
    const running = this.current ? [this.current.cmd_id] : [];
    const dropped = this.queue.splice(0);
    const released = await this.releaseInput();
    const at = this.now();
    this.send("computer.input.nack", { scope, cmd_ids: [...running, ...dropped.map((c) => c.cmd_id)], released });
    if (dropped.length > 0) {
      this.send("computer.command.results", {
        results: dropped.map((c): CommandResult => ({ cmd_id: c.cmd_id, ok: false, at, error: INTERRUPTED })),
      });
    }
  }
}
