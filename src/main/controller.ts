// The app's one source of truth: settings, the brain, the session, capture,
// input, the overlay and what every window shows. Windows send intents over
// IPC; everything is decided here.

import { app, clipboard, ClipboardItem, nativeImage, screen, shell, systemPreferences, type BrowserWindow } from "electron";
import { join } from "node:path";
import type { DrawCommand } from "@shared/draw";
import type { AppState, ConfirmView, FeedItem, HudState, OverlayItem, OverlayState, PermissionState, TaskView } from "@shared/ipc";
import type { Line } from "@shared/lines";
import { describeConfirm, describeStep, shownText } from "@shared/steps";
import { parseLine } from "@shared/lines";
import { toGlobal, type Mapping } from "@shared/plan";
import type { ConfirmRequest, Mode, Platform, SafetyEvent, TaskUpdated } from "@shared/protocol";
import { brainKeyAccounts, effectiveMode, liveEngine, liveSpec, isScripted, localEndpoint, providerNamed, providerSpec, redact, sttSpec, voiceServeArguments } from "@shared/providers";
import { prettyShortcut, type Settings } from "@shared/settings";
import { BrainProcess, type BrainLocations } from "./brain";
import { SpeechModels } from "./speech";
import { Talk, type TalkAction } from "./talk";
import { createInput, type InputSystem } from "./input";
import { Logger } from "./logger";
import { MediaBridge } from "./media";
import { UserMonitor } from "./monitor";
import { openTarget } from "./open-target";
import { Session, type SessionHost } from "./session";
import { HistoryStore, SecretStore, SettingsStore, storePaths } from "./store";

export const PLATFORM: Platform = process.platform === "win32" ? "windows" : process.platform === "darwin" ? "macos" : "linux";

const MAX_FEED = 80;
const DRAW_TTL_MS = 6000;
const KEEP_TTL_MS = 120_000;
const BUSY_LABELS = new Set(["Thinking", "Working", "Waiting for you"]);

export interface WindowAccess {
  panel(): BrowserWindow | null;
  showPanel(focus?: boolean): void;
  main(): BrowserWindow | null;
  overlay(): BrowserWindow | null;
  ensureOverlay(displayId: number): BrowserWindow | null;
  closeOverlay(): void;
  media(): BrowserWindow | null;
  all(): BrowserWindow[];
}

/** Custom instructions as the brain's memory text. */
function memoryText(instructions: string): string {
  const t = instructions.trim();
  return t ? `Stated preferences (always follow): ${t}` : "";
}

export class Controller {
  readonly settings: SettingsStore;
  readonly secrets: SecretStore;
  readonly history: HistoryStore;
  readonly log: Logger;
  readonly brain: BrainProcess;
  readonly media: MediaBridge;
  readonly monitor: UserMonitor;
  readonly input: InputSystem;
  private session: Session | null = null;
  private connecting: Promise<void> | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private reconnectAttempt = 0;
  private captureTimer: NodeJS.Timeout | null = null;
  private captureTick = 0;
  private settleTimer: NodeJS.Timeout | null = null;
  private stateTimer: NodeJS.Timeout | null = null;
  private feedId = 0;
  private tasks = new Map<string, TaskView>();
  private confirmWaiter: { id: string; finish: (v: boolean) => void } | null = null;
  /** The task the user said yes to for all its steps ("Allow for this task"). */
  private allowedTask: string | null = null;
  /** Live mode has no task: one Allow covers the steps of what the user last said. */
  private liveAllowed = false;
  private overlayItems: OverlayItem[] = [];
  private overlayId = 0;
  private companion: OverlayState["companion"] = null;
  private companionHide: NodeJS.Timeout | null = null;
  /** The status card in the screen corner while Gorilla listens and works. */
  private hud: HudState | null = null;
  private hudHide: NodeJS.Timeout | null = null;
  /** The brain got busy with the current request (so its next Idle means done). */
  private hudSawBusy = false;
  private liveStartTimer: NodeJS.Timeout | null = null;
  private quitting = false;
  readonly state: AppState;
  readonly speech: SpeechModels;
  private readonly talking = new Talk();
  private talkTimer: NodeJS.Timeout | null = null;

  constructor(private readonly win: WindowAccess) {
    const paths = storePaths(app.getPath("userData"));
    this.log = new Logger(join(paths.logs, "app.log"));
    this.settings = new SettingsStore(paths.settings);
    this.secrets = new SecretStore(paths.keys);
    this.history = new HistoryStore(paths.history);
    const brainLocations = (): BrainLocations => ({
      bundledDir: app.isPackaged ? join(process.resourcesPath, "brain") : null,
      brainRoots: app.isPackaged ? [] : [join(app.getAppPath(), "brain"), join(process.cwd(), "brain")],
      pythonOverride: this.settings.get().pythonPath,
      platform: process.platform,
    });
    this.brain = new BrainProcess(brainLocations, join(paths.logs, "brain.log"));
    this.speech = new SpeechModels(brainLocations, (s) => {
      if (!this.state) return;
      this.state.speech = s;
      this.push();
    });
    this.brain.onExit = (code) => this.log.info(`brain exited (${code ?? "signal"})`);
    this.input = createInput(
      (x, y) => {
        if (process.platform === "win32") {
          const p = screen.dipToScreenPoint({ x, y });
          return [p.x, p.y];
        }
        if (process.platform === "linux") {
          const s = screen.getDisplayNearestPoint({ x: Math.round(x), y: Math.round(y) }).scaleFactor || 1;
          return [x * s, y * s];
        }
        return [x, y];
      },
      (l) => this.log.warn(l),
    );
    this.monitor = new UserMonitor({
      onUser: (e) => {
        if (e.kind === "keyDown" && e.escape && !e.agent) {
          this.media.speakStop();
          this.media.voiceStop();
          this.clearDrawings();
        }
        void this.session?.onUserEvent(e);
      },
      onTalk: (on) => {
        // With a Live engine chosen, the talk keys start and end Live (a press is enough).
        if (this.settings.get().liveEngine !== "off") {
          if (on) this.toggleLive();
          return;
        }
        this.act(on ? this.talking.press() : this.talking.release());
      },
      log: (l) => this.log.warn(l),
    });
    this.input.injector.setListener((e) => this.monitor.noteInjected(e));
    this.input.injector.setPace(this.settings.get().actionSpeed);
    this.media = new MediaBridge(() => this.win.media(), {
      onAudio: (pcm) => {
        // Live mode: the microphone streams the whole time (unless muted).
        if (this.state.live.on) {
          if (!this.state.live.muted) this.session?.sendAudio(pcm);
          return;
        }
        if (!this.state.listening) return;
        this.session?.sendAudio(pcm);
        this.act(this.talking.audio(pcm));
      },
      onEvent: (kind, detail, on) => {
        if (kind === "mic-error") {
          this.state.listening = false;
          this.addFeed("error", `Microphone unavailable: ${detail ?? "no access"}. Check the microphone permission in Settings.`);
        } else if (kind === "capture-error") {
          this.log.warn(`capture error: ${detail ?? ""}`);
        } else if (kind === "speaking") {
          this.state.speaking = !!on;
        }
        this.push();
      },
      log: (l) => this.log.warn(l),
    });

    const caps = this.capabilities();
    this.state = {
      status: "idle",
      statusDetail: "",
      label: "Idle",
      provider: null,
      mode: "dry-run",
      listening: false,
      handsFree: false,
      speaking: false,
      tasks: [],
      feed: [],
      confirm: null,
      savedKeys: this.secrets.accounts(),
      capabilities: caps,
      permissions: this.permissions(),
      speech: this.speech.state,
      live: { engine: this.settings.get().liveEngine, on: false, starting: false, muted: false, error: "" },
      version: app.getVersion(),
    };
    void this.speech.refresh();
  }

  private capabilities(): AppState["capabilities"] {
    return {
      platform: PLATFORM,
      canDrive: this.input.injector.unavailable === null,
      driveNote: this.input.injector.unavailable,
      globalHooks: this.monitor.active,
      secretStore: this.secrets.backend(),
    };
  }

  permissions(): PermissionState {
    const media = (k: "screen" | "microphone"): PermissionState["screen"] => {
      try {
        return systemPreferences.getMediaAccessStatus(k) as PermissionState["screen"];
      } catch {
        return "unknown";
      }
    };
    return {
      screen: process.platform === "linux" ? "unknown" : media("screen"),
      microphone: process.platform === "linux" ? "unknown" : media("microphone"),
      accessibility: process.platform === "darwin" ? systemPreferences.isTrustedAccessibilityClient(false) : null,
    };
  }

  // ------------------------------------------------------------ lifecycle

  start(): void {
    const s = this.settings.get();
    this.monitor.start();
    this.monitor.setTalkShortcut(s.talkShortcut);
    this.state.capabilities = this.capabilities();
    if (!this.state.capabilities.globalHooks) {
      this.addFeed("system", "Esc twice and hold-to-talk need the global keyboard hook, which did not start. Use the Stop and microphone buttons instead.");
    }
    if (s.onboarded) void this.connect();
    this.push();
  }

  async shutdown(): Promise<void> {
    this.quitting = true;
    this.stopCaptureLoop();
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.confirmWaiter?.finish(false);
    this.monitor.stop();
    try {
      await this.session?.close();
    } catch {
      /* closing anyway */
    }
    this.session = null;
    this.input.injector.dispose();
    this.speech.dispose();
    await this.brain.stop();
    this.log.close();
  }

  // ------------------------------------------------------------ state to windows

  private push(): void {
    if (this.stateTimer) return;
    this.stateTimer = setTimeout(() => {
      this.stateTimer = null;
      this.state.tasks = this.sortedTasks();
      this.state.savedKeys = this.secrets.accounts();
      for (const w of this.win.all()) if (!w.isDestroyed()) w.webContents.send("state", this.state);
    }, 16);
  }

  getState(): AppState {
    this.state.tasks = this.sortedTasks();
    this.state.permissions = this.permissions();
    return this.state;
  }

  private sortedTasks(): TaskView[] {
    const order: Record<string, number> = { active: 0, queued: 1, done: 2, stopped: 3 };
    const all = [...this.tasks.values()];
    const live = all.filter((t) => t.state === "active" || t.state === "queued");
    const ended = all.filter((t) => t.state === "done" || t.state === "stopped").slice(-6);
    return [...live, ...ended].sort((a, b) => (order[a.state] ?? 9) - (order[b.state] ?? 9));
  }

  private setStatus(status: AppState["status"], detail = ""): void {
    this.state.status = status;
    this.state.statusDetail = redact(detail, this.secrets.all());
    this.push();
  }

  addFeed(kind: FeedItem["kind"], text: string): void {
    const clean = redact(text, this.secrets.all()).slice(0, 2000);
    if (kind === "error" || kind === "system") this.log.info(`${kind}: ${clean}`);
    else this.log.info(`feed ${kind} (${clean.length} chars)`);
    this.state.feed = [...this.state.feed, { id: ++this.feedId, at: Date.now(), kind, text: clean }].slice(-MAX_FEED);
    this.push();
  }

  // ------------------------------------------------------------ connection

  connect(): Promise<void> {
    if (this.connecting) return this.connecting;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.connecting = this.doConnect().finally(() => {
      this.connecting = null;
    });
    return this.connecting;
  }

  private async doConnect(): Promise<void> {
    await this.closeSession();
    if (this.quitting) return;
    const s = this.settings.get();
    const ep = localEndpoint(s.brainUrl);
    if (!ep) {
      this.setStatus("error", "The brain URL must point at this computer.");
      return;
    }
    let mode: Mode = effectiveMode(s.mode, s.provider, s.driveConsent);
    if (mode === "drive" && this.input.injector.unavailable) {
      this.addFeed("system", this.input.injector.unavailable);
      mode = "dry-run";
    }
    if (mode === "drive" && process.platform === "darwin" && !systemPreferences.isTrustedAccessibilityClient(false)) {
      this.addFeed("system", "Drive mode needs Accessibility access for Gorilla (System Settings > Privacy & Security > Accessibility). Planning in dry run until then.");
      mode = "dry-run";
    }

    let token: string | null = null;
    let url = s.brainUrl;
    if (s.autoStartBrain) {
      this.setStatus("starting-brain", "Starting the brain…");
      const stt = sttSpec(s.voiceEngine, s.speechModel, this.secrets.accounts().includes("OPENAI_API_KEY"));
      const extra = [...voiceServeArguments(stt, s.voiceLanguage)];
      if (isScripted(s.provider)) extra.push("--decider", "local"); // the demo needs no key and no network
      const out = await this.brain.ensure(ep.host, ep.port, providerSpec(s.provider, s.model), extra, () => this.secrets.pick(brainKeyAccounts(s.provider, stt, s.liveEngine)));
      if (this.quitting) return;
      if (out.kind === "failed") {
        this.log.error(`brain failed: ${out.message}`);
        this.setStatus("error", out.message);
        return;
      }
      if (out.kind === "already-running") {
        this.setStatus(
          "error",
          `Another program is using port ${ep.port}, so Gorilla did not connect to it. Quit that program, or to use a brain you started yourself, turn off "Start the brain automatically" in Settings > Brain.`,
        );
        return;
      }
      token = this.brain.ownerToken(ep.host, ep.port);
      // The literal address the brain bound, so the name cannot resolve elsewhere.
      const host = ep.host.includes(":") ? `[${ep.host}]` : ep.host;
      url = `ws://${host}:${ep.port}/v1/session`;
    }

    this.setStatus("connecting", "Connecting…");
    const session = new Session(
      {
        url,
        clientName: `Gorilla-desktop/${app.getVersion()}`,
        platform: PLATFORM,
        mode,
        driveConsent: s.driveConsent && mode === "drive",
        confirmations: s.confirmations,
        ownerToken: token,
      },
      this.sessionHost(),
      {
        label: (l, detail) => this.onLabel(l, detail),
        say: (t) => this.onSay(t),
        task: (t) => this.onTask(t),
        safety: (e, phase) => this.onSafety(e, phase),
        error: (code, message) => this.onBrainError(code, message),
        voice: (pcm) => this.media.voice(pcm),
        command: (c, r) => {
          // Never the command text: it can hold what the agent types.
          this.log.info(`command ${c.cmd_id} ${r.ok ? "ok" : `failed: ${r.error ?? ""}`} via ${String(r.observed?.via ?? "-")}`);
          this.scheduleSettledFrame();
        },
        step: (line, map) => this.onStep(line, map),
        killed: () => this.onStopped("Stopped: Esc pressed twice."),
        closed: (why) => this.onClosed(why),
        live: (type, data) => this.onLive(type, data),
        log: (l) => this.log.info(l),
      },
    );
    try {
      const created = await session.connect();
      if (this.quitting) {
        await session.close();
        return;
      }
      this.session = session;
      this.reconnectAttempt = 0;
      this.state.mode = mode;
      this.state.provider = created.provider ?? null;
      this.state.label = "Listening";
      this.setStatus("connected", "");
      if (!token && !s.autoStartBrain) {
        this.addFeed("system", `Using the brain already running at ${s.brainUrl}. Keys saved in Gorilla are not sent to it.`);
      }
      void session.captureOnce(true).then(() => session.sendState(true));
      if (s.customInstructions.trim()) session.setMemory(memoryText(s.customInstructions));
      this.startCaptureLoop();
      this.ensureOverlay();
      // Development smoke test: ask once after the first connect.
      const smoke = !app.isPackaged ? process.env.GORILLA_SMOKE_ASK : undefined;
      if (smoke) {
        delete process.env.GORILLA_SMOKE_ASK;
        setTimeout(() => void this.ask(smoke), 1500);
      }
    } catch (e) {
      const msg = (e as Error).message;
      this.log.warn(`connect failed: ${msg}`);
      this.setStatus("error", msg);
      if (this.reconnectAttempt > 0) this.scheduleReconnect();
    }
  }

  private async closeSession(): Promise<void> {
    this.endLiveLocally();
    this.stopCaptureLoop();
    const s = this.session;
    this.session = null;
    this.tasks.clear();
    if (s) {
      try {
        await s.close();
      } catch {
        /* closing anyway */
      }
    }
  }

  private onClosed(why: string): void {
    if (this.quitting) return;
    this.log.warn(`session closed: ${why}`);
    this.session = null;
    this.stopCaptureLoop();
    this.state.label = "Idle";
    this.setStatus("reconnecting", "The connection to the brain was lost. Reconnecting…");
    this.reconnectAttempt = Math.max(1, this.reconnectAttempt);
    this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    if (this.quitting || this.reconnectTimer) return;
    const delays = [1000, 2000, 5000, 10_000, 15_000];
    const ms = delays[Math.min(this.reconnectAttempt - 1, delays.length - 1)] ?? 15_000;
    this.reconnectAttempt += 1;
    if (this.reconnectAttempt > 8) {
      this.setStatus("error", "Gorilla could not reconnect to the brain. Use Retry, or check Settings > Brain.");
      return;
    }
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect();
    }, ms);
  }

  /** Settings that change the brain or the session reconnect (and restart our own brain when needed). */
  applySettings(prev: Settings, next: Settings): void {
    if (prev.talkShortcut !== next.talkShortcut) this.monitor.setTalkShortcut(next.talkShortcut);
    if (prev.showCompanion !== next.showCompanion || prev.displayId !== next.displayId) {
      if (next.showCompanion) this.ensureOverlay(true);
      else this.win.closeOverlay();
    }
    if (prev.displayId !== next.displayId) this.media.stopCapture();
    if (prev.actionSpeed !== next.actionSpeed) this.input.injector.setPace(next.actionSpeed);
    if (prev.customInstructions !== next.customInstructions) this.session?.setMemory(memoryText(next.customInstructions));
    if (prev.liveEngine !== next.liveEngine || prev.liveModel !== next.liveModel || prev.liveSpeak !== next.liveSpeak) {
      if (this.state.live.on || this.state.live.starting) this.stopLive("Live mode changed in Settings. Press your talk keys to start it again.");
      this.state.live = { ...this.state.live, engine: next.liveEngine, error: "" };
      this.push();
    }
    const keys: (keyof Settings)[] = ["provider", "model", "mode", "driveConsent", "confirmations", "brainUrl", "autoStartBrain", "pythonPath", "voiceLanguage", "voiceEngine", "speechModel", "displayId", "liveEngine"];
    if (next.onboarded && keys.some((k) => prev[k] !== next[k])) {
      this.reconnectAttempt = 0;
      void this.connect();
    }
  }

  onKeysChanged(): void {
    this.state.savedKeys = this.secrets.accounts();
    this.push();
    if (this.settings.get().onboarded && this.settings.get().autoStartBrain) void this.connect();
  }

  // ------------------------------------------------------------ the session's OS side

  private sessionHost(): SessionHost {
    return {
      displays: () => this.media.displays(this.settings.get().displayId),
      grab: () => this.media.grab(this.settings.get().displayId, this.settings.get().frameMaxWidth),
      injector: this.input.injector,
      pointer: () => screen.getCursorScreenPoint(),
      frontmostApp: () => this.input.frontmostApp(),
      open: (target) => openTarget(target, (p) => shell.openPath(p), (url) => shell.openExternal(url)),
      copyImage: async (png) => {
        const bytes = Buffer.from(png, "base64");
        // Only a real PNG goes on the clipboard.
        if (nativeImage.createFromBuffer(bytes).isEmpty()) throw new Error("bad_command: the image could not be read");
        await clipboard.write([new ClipboardItem({ "image/png": new Blob([bytes], { type: "image/png" }) })]);
      },
      draw: (cmd, map) => this.draw(cmd, map),
      confirm: (req) => this.askConfirm(req),
    };
  }

  private startCaptureLoop(): void {
    this.stopCaptureLoop();
    this.captureTick = 0;
    this.captureTimer = setInterval(() => {
      const s = this.session;
      if (!s?.open) return;
      this.captureTick += 1;
      const busy = BUSY_LABELS.has(this.state.label) || s.busy || this.state.listening || this.state.live.on;
      // Busy: every 0.5 s (sent only when the screen changed). Idle: every 3 s.
      if (busy || this.captureTick % 6 === 0) void s.captureOnce(false);
      if (this.captureTick % 2 === 0) s.sendState();
    }, 500);
  }

  private stopCaptureLoop(): void {
    if (this.captureTimer) clearInterval(this.captureTimer);
    this.captureTimer = null;
    if (this.settleTimer) clearTimeout(this.settleTimer);
    this.settleTimer = null;
  }

  /** A fresh frame shortly after the last command of a batch, so the brain sees the result. */
  private scheduleSettledFrame(): void {
    if (this.settleTimer) clearTimeout(this.settleTimer);
    this.settleTimer = setTimeout(() => {
      this.settleTimer = null;
      void this.session?.captureOnce(true);
    }, 300);
  }

  // ------------------------------------------------------------ brain events

  private onLabel(label: string, detail?: string): void {
    this.state.label = label;
    if (this.state.live.on) {
      // Live keeps its card up: working while a step runs, listening after.
      if (label === "Listening" || label === "Idle" || label === "Paused") this.hideCompanionSoon();
      if (BUSY_LABELS.has(label)) this.setHud({ phase: label === "Waiting for you" ? "waiting" : "working", title: label === "Waiting for you" ? "Needs your OK" : "Live, working" });
      else if (label === "Listening" || label === "Idle") this.setHud({ phase: "listening", title: this.state.live.muted ? "Live, muted" : "Live, listening", action: null, keys: [] });
    } else if (label === "Listening" || label === "Idle" || label === "Paused") {
      this.hideCompanionSoon();
      if (this.hud && this.hudSawBusy && (this.hud.phase === "thinking" || this.hud.phase === "working" || this.hud.phase === "waiting")) {
        this.setHud({ phase: "done", title: "Done", action: null, keys: [] }, 5000);
      }
    } else if (this.companion) this.companion = { ...this.companion, busy: true, label };
    if (this.hud && !this.state.listening && !this.state.live.on) {
      if (label === "Thinking" && this.hud.phase !== "working") {
        this.hudSawBusy = true;
        this.setHud({ phase: "thinking", title: "Thinking…" });
      } else if (label === "Working") {
        this.hudSawBusy = true;
        this.setHud({ phase: "working", title: "Working…" });
      } else if (label === "Waiting for you") {
        this.hudSawBusy = true;
        this.setHud({ phase: "waiting", title: "Waiting for you", action: null, keys: [] });
      }
    }
    this.pushOverlay();
    this.push();
    this.log.info(`label ${label}`);
  }

  private onSay(text: string): void {
    this.addFeed("gorilla", text);
    if (this.hud && this.hud.phase !== "listening") this.setHud({ said: shownText(text, 160) });
    const s = this.settings.get();
    if (s.speakReplies) this.media.speak(text, s.voiceLanguage);
    if (s.showCompanion) {
      const at = this.companion ?? this.defaultBubblePoint();
      if (at) {
        this.overlayItems.push({ kind: "bubble", id: ++this.overlayId, x: at.x, y: at.y, text: text.slice(0, 400), until: Date.now() + Math.min(12_000, 3000 + text.length * 60) });
        this.pushOverlay();
      }
    }
  }

  private onTask(t: TaskUpdated): void {
    const id = String(t.task_id);
    const notes = Array.isArray(t.notes) ? t.notes : typeof t.notes === "string" && t.notes ? [t.notes] : [];
    const prev = this.tasks.get(id);
    this.tasks.set(id, { id, title: t.title, state: t.state, notes, origin: t.origin ?? "user" });
    if (this.hud && (t.origin ?? "user") === "user" && this.hud.phase !== "listening") {
      if (t.state === "active" && t.title) this.setHud({ task: shownText(t.title, 90) });
      const note = notes.at(-1);
      if (t.state === "done" && note) this.setHud({ said: shownText(note, 160) });
    }
    if ((t.state === "done" || t.state === "stopped") && this.allowedTask === id) this.allowedTask = null;
    if ((t.state === "done" || t.state === "stopped") && prev?.state !== t.state) {
      if ((t.origin ?? "user") === "user" && this.settings.get().keepHistory) this.history.add({ title: t.title, at: Date.now(), state: t.state });
      const note = notes.at(-1);
      if (t.state === "done" && note) this.addFeed("step", `Done: ${note}`);
    }
    this.push();
  }

  private onSafety(e: SafetyEvent, phase: "started" | "finished"): void {
    const s = this.session;
    if (!s) return;
    if (phase === "started" && e.target) {
      const map = s.mappingFor(e.frame_seq);
      const p = this.toOverlay(map, e.target.x, e.target.y);
      if (p && this.settings.get().showCompanion) {
        if (this.companionHide) clearTimeout(this.companionHide);
        this.companion = { x: p.x, y: p.y, label: this.state.label, busy: true, visible: true };
        this.pushOverlay();
      }
    }
    if (phase === "finished" && e.withdrawn) this.hideCompanionSoon(200);
    if (phase === "finished" && e.outcome === "block" && e.reason) {
      this.addFeed("system", `Blocked: ${e.reason}`);
      if (this.hud) this.setHud({ said: shownText(`Blocked: ${e.reason}`, 160) });
    }
  }

  private onBrainError(code: string, message: string): void {
    this.log.warn(`brain error ${code}: ${message}`);
    if (this.hud) this.setHud({ phase: "problem", title: "Couldn't do that", action: null, keys: [], said: shownText(message, 160) }, 7000);
    if (code === "missing_key") {
      const p = providerNamed(this.settings.get().provider);
      this.addFeed("error", `${message} Add your ${p.name} key in Settings > Model.`);
      return;
    }
    if (code === "audio_empty" || code === "audio_busy") {
      this.addFeed("system", message);
      return;
    }
    if (code === "dry_run_only") {
      this.addFeed("system", "The Demo model only plans (dry run). Pick a real model in Settings to act.");
      return;
    }
    this.addFeed("error", message);
  }

  private onStopped(text: string): void {
    // Esc twice ends Live mode too: the session is replaced.
    this.endLiveLocally();
    // Esc twice also drops a request still being spoken (never sent).
    this.talking.reset();
    this.syncTalkHint();
    if (this.state.listening) {
      this.state.listening = false;
      this.media.micStop();
    }
    this.allowedTask = null;
    this.liveAllowed = false;
    this.addFeed("system", text);
    if (this.hud) this.setHud({ phase: "stopped", title: "Stopped", action: null, keys: [], said: null }, 2500);
    this.clearDrawings();
    this.hideCompanionSoon(0);
    this.media.speakStop();
    this.media.voiceStop();
    this.confirmWaiter?.finish(false);
    // A stopped session stays stopped; open a fresh one so the next request works.
    setTimeout(() => void this.connect(), 700);
  }

  // ------------------------------------------------------------ user intents

  async ask(text: string): Promise<{ ok: boolean; error?: string }> {
    const t = text.trim();
    if (t.length === 0) return { ok: false, error: "Type what you want Gorilla to do." };
    if (t.length > 2000) return { ok: false, error: "That request is too long (2000 characters at most)." };
    if (!this.session?.open) await this.connect();
    const s = this.session;
    if (!s?.open) return { ok: false, error: this.state.statusDetail || "Gorilla is not connected to its brain." };
    this.addFeed("you", t);
    this.startHud({ phase: "thinking", title: "Thinking…", task: shownText(t, 90) });
    await this.clearTheWay();
    await s.captureOnce(true);
    s.sendState(true);
    s.sendText(t);
    return { ok: true };
  }

  /**
   * Drive works on the app behind the panel: hide the panel so its clicks do
   * not land on it and its keys go to that app, not to Gorilla's text box.
   * Windows gives the keyboard back to the previous window a moment later.
   */
  private async clearTheWay(): Promise<void> {
    if (this.state.mode !== "drive") return;
    const p = this.win.panel();
    if (!p || p.isDestroyed() || !p.isVisible()) return;
    p.hide();
    await new Promise((r) => setTimeout(r, 200));
  }

  // ------------------------------------------------------------ Live mode

  /** The talk keys and the panel's Live button: start Live, or end it. */
  toggleLive(): void {
    if (this.state.live.on || this.state.live.starting) this.stopLive("Live mode ended.");
    else void this.startLive();
  }

  async startLive(): Promise<void> {
    const s = this.settings.get();
    const engine = liveEngine(s.liveEngine);
    const spec = liveSpec(s.liveEngine, s.liveModel);
    if (!spec) {
      this.addFeed("system", "Live mode is off. Choose a Live engine in Settings > Live.");
      return;
    }
    if (engine.keyAccount && !this.secrets.accounts().includes(engine.keyAccount)) {
      const msg = `Live mode needs your ${engine.name} key. Add it in Settings > Live.`;
      this.state.live = { ...this.state.live, error: msg };
      this.addFeed("error", msg);
      this.startHud({ phase: "problem", title: "Live needs a key", said: msg });
      this.setHud({}, 7000);
      return;
    }
    if (!this.session?.open) await this.connect();
    const session = this.session;
    if (!session?.open) return;
    this.state.live = { engine: s.liveEngine, on: false, starting: true, muted: false, error: "" };
    this.startHud({ phase: "thinking", title: `Starting ${engine.name}…` });
    this.push();
    this.media.speakStop();
    session.liveStart(spec, s.liveSpeak);
    if (this.liveStartTimer) clearTimeout(this.liveStartTimer);
    this.liveStartTimer = setTimeout(() => {
      this.liveStartTimer = null;
      if (this.state.live.starting) this.liveFailed(`${engine.name} did not answer. Check your connection and key, then try again.`);
    }, 20_000);
  }

  stopLive(why = ""): void {
    const was = this.state.live.on || this.state.live.starting;
    this.session?.liveStop();
    this.endLiveLocally();
    if (was && why) this.addFeed("system", why);
    if (was) this.setHud({ phase: "stopped", title: "Live mode ended", action: null, keys: [], said: null }, 2500);
  }

  /** The mic button in Live: stop sending the microphone, or start again. */
  toggleLiveMute(): void {
    if (!this.state.live.on) return;
    const muted = !this.state.live.muted;
    this.state.live = { ...this.state.live, muted };
    if (muted) this.media.micStop();
    else this.media.micStart();
    this.setHud({ phase: "listening", title: muted ? "Live, muted" : "Live, listening" });
    this.push();
  }

  private endLiveLocally(): void {
    if (this.liveStartTimer) clearTimeout(this.liveStartTimer);
    this.liveStartTimer = null;
    const was = this.state.live.on;
    this.liveAllowed = false;
    this.state.live = { ...this.state.live, on: false, starting: false, muted: false };
    if (was && !this.state.listening) this.media.micStop();
    this.push();
  }

  private liveFailed(reason: string): void {
    this.endLiveLocally();
    const msg = shownText(reason, 240);
    this.state.live = { ...this.state.live, error: msg };
    this.addFeed("error", `Live mode could not start: ${msg}`);
    this.setHud({ phase: "problem", title: "Live couldn't start", action: null, keys: [], said: msg }, 8000);
    this.push();
  }

  /** live.state / live.transcript / live.activity from the brain. */
  private onLive(type: string, data: Record<string, unknown>): void {
    if (type === "live.state") {
      if (data.on === true) {
        if (this.liveStartTimer) clearTimeout(this.liveStartTimer);
        this.liveStartTimer = null;
        this.state.live = { ...this.state.live, on: true, starting: false, muted: false, error: "" };
        // Push to talk and Live never run together.
        this.talking.reset();
        this.syncTalkHint();
        this.state.listening = false;
        this.media.micStart();
        this.startHud({ phase: "listening", title: "Live, listening" });
        this.log.info(`live on (${String(data.provider ?? "")})`);
        this.push();
      } else {
        const err = typeof data.error === "string" ? data.error : "";
        const wasLive = this.state.live.on || this.state.live.starting;
        this.log.info(`live off${err ? `: ${err}` : ""}`);
        if (err && wasLive) this.liveFailed(err);
        else this.endLiveLocally();
      }
      return;
    }
    if (!this.state.live.on) return;
    if (type === "live.transcript") {
      const text = typeof data.text === "string" ? data.text.trim() : "";
      if (!text) return;
      const final = data.final !== false;
      if (data.role === "user") {
        this.setHud({ task: shownText(text, 90) });
        if (final) {
          this.addFeed("you", text);
          // Something new was asked: its risky steps need their own OK.
          this.liveAllowed = false;
        }
      } else {
        this.setHud({ said: shownText(text, 160) });
        if (final) this.addFeed("gorilla", text);
      }
      return;
    }
    if (type === "live.activity") {
      const active = data.active === true;
      if (data.who === "user" && active) this.setHud({ phase: "listening", title: "Live, hearing you" });
      else if (data.who === "agent") this.setHud(active ? { phase: "working", title: "Live, answering" } : { phase: "listening", title: this.state.live.muted ? "Live, muted" : "Live, listening" });
    }
  }

  /** The panel's mic button: start listening hands-free, or send what was said. */
  talkButton(): void {
    this.act(this.talking.toggle());
  }

  private act(a: TalkAction): void {
    if (!a) {
      this.syncTalkHint();
      return;
    }
    this.log.info(a.do === "start" ? `talk start (${this.talking.mode})` : `talk send (${a.why})`);
    if (a.do === "start") void this.talk(true);
    else {
      if (a.why === "no-speech") {
        this.addFeed("system", `Didn't hear anything. ${this.talkHowTo()}`);
        this.setHud({ phase: "problem", title: "Didn't hear anything", said: this.talkHowTo() }, 6000);
      }
      void this.talk(false);
    }
  }

  private talkHowTo(): string {
    return `Hold ${prettyShortcut(this.settings.get().talkShortcut, process.platform === "darwin")} while you speak, or tap it once and just talk.`;
  }

  /** Hands-free listening shows in the panel, and a timer ends it when the mic goes quiet. */
  private syncTalkHint(): void {
    const handsFree = this.talking.mode === "hands-free";
    if (this.state.handsFree !== handsFree) {
      this.state.handsFree = handsFree;
      this.push();
    }
    if (handsFree && !this.talkTimer) {
      this.talkTimer = setInterval(() => this.act(this.talking.tick()), 250);
    } else if (!handsFree && this.talkTimer) {
      clearInterval(this.talkTimer);
      this.talkTimer = null;
    }
  }

  async talk(on: boolean): Promise<void> {
    if (on) {
      if (this.state.listening) return;
      if (!this.session?.open) await this.connect();
      if (!this.session?.open) {
        this.talking.reset();
        this.syncTalkHint();
        return;
      }
      this.media.speakStop();
      this.media.voiceStop();
      this.state.listening = true;
      this.startHud({ phase: "listening", title: "Listening…" });
      this.media.micStart();
      void this.session.captureOnce(true);
    } else {
      this.talking.reset();
      this.syncTalkHint();
      if (!this.state.listening) return;
      this.state.listening = false;
      this.media.micStop();
      // Kept up until the brain is busy: a silent clip ends in an error, which the card shows.
      if (this.hud?.phase === "listening") this.setHud({ phase: "thinking", title: "Got it. Thinking…" }, 30_000);
      void this.clearTheWay();
      // The last chunk of PCM is still on its way from the media page.
      setTimeout(() => this.session?.endAudio(), 150);
    }
    this.push();
  }

  async stopAll(): Promise<void> {
    const s = this.session;
    if (s?.open) await s.interrupt("escape");
    this.onStopped("Stopped.");
  }

  taskAction(action: "activate" | "dismiss" | "finish", id: string): void {
    if (!this.tasks.has(id)) return;
    this.session?.taskAction(action, id);
  }

  /** The user task Gorilla works on now, if any. */
  private activeUserTask(): TaskView | null {
    for (const t of this.tasks.values()) if (t.state === "active" && t.origin === "user") return t;
    return null;
  }

  private askConfirm(req: ConfirmRequest): Promise<boolean> {
    this.confirmWaiter?.finish(false);
    const mac = process.platform === "darwin";
    const step = describeConfirm(req.summary, mac, parseLine);
    const task = this.activeUserTask();
    // "Allow for this task": the user already said yes to every step of it.
    if (task && this.allowedTask === task.id) {
      this.log.info("confirm: allowed for this task");
      return Promise.resolve(true);
    }
    if (!task && this.state.live.on && this.liveAllowed) {
      this.log.info("confirm: allowed for this Live request");
      return Promise.resolve(true);
    }
    const panel = this.win.panel();
    const openedBefore = !!panel && !panel.isDestroyed() && panel.isVisible();
    // The app Gorilla types into: it gets the keyboard back after the answer.
    const giveBack = this.input.rememberFocus();
    return new Promise<boolean>((resolve) => {
      const ms = Math.round(Math.min(Math.max(req.countdown_s, 5), 120) * 1000);
      let done = false;
      const finish = (v: boolean): void => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (this.confirmWaiter?.id === req.confirm_id) {
          this.confirmWaiter = null;
          this.state.confirm = null;
          this.push();
        }
        // A click on Allow made the panel the active window, and the next keys
        // would land in it: hide it and give the keyboard back to the app.
        const p = this.win.panel();
        if ((!openedBefore || this.state.mode === "drive") && p && !p.isDestroyed() && p.isVisible()) p.hide();
        if (v && giveBack) {
          giveBack();
          // The app needs a moment to take the keyboard before the next keys arrive.
          setTimeout(() => resolve(v), 250);
        } else resolve(v);
      };
      const timer = setTimeout(() => finish(false), ms);
      this.confirmWaiter = { id: req.confirm_id, finish };
      const view: ConfirmView = { confirmId: req.confirm_id, summary: req.summary, step, task: task ? shownText(task.title, 90) : null, deadline: Date.now() + ms };
      this.state.confirm = view;
      this.push();
      if (this.hud) this.setHud({ phase: "waiting", title: "Needs your OK", action: null, keys: [], said: "Click Allow in the Gorilla panel to let it finish this task." });
      // Shown without focus, so typing in the app in front never answers it.
      this.win.showPanel(false);
    });
  }

  /** Allow covers the rest of the task: Gorilla asks at most once per task. */
  answerConfirm(id: string, approved: boolean, _forTask = false): void {
    if (this.confirmWaiter?.id !== id) return;
    if (approved) {
      const t = this.activeUserTask();
      if (t) this.allowedTask = t.id;
      else if (this.state.live.on) this.liveAllowed = true;
    }
    this.confirmWaiter.finish(approved);
  }

  // ------------------------------------------------------------ overlay

  private overlayOrigin(): { x: number; y: number } | null {
    const o = this.win.overlay();
    if (!o || o.isDestroyed()) return null;
    const b = o.getBounds();
    return { x: b.x, y: b.y };
  }

  private toOverlay(map: Mapping | null, px: number, py: number): { x: number; y: number } | null {
    const origin = this.overlayOrigin();
    if (!map || !origin) return null;
    const cx = Math.min(Math.max(px, 0), map.frame[0] - 1);
    const cy = Math.min(Math.max(py, 0), map.frame[1] - 1);
    const [gx, gy] = toGlobal(map, cx, cy);
    return { x: gx - origin.x, y: gy - origin.y };
  }

  private scale(map: Mapping | null): number {
    return map ? map.region[2] / map.frame[0] : 1;
  }

  private defaultBubblePoint(): { x: number; y: number } | null {
    const o = this.win.overlay();
    if (!o || o.isDestroyed()) return null;
    const b = o.getBounds();
    return { x: b.width / 2, y: 80 };
  }

  private ensureOverlay(recreate = false): void {
    const s = this.settings.get();
    if (!s.showCompanion) return;
    if (recreate) this.win.closeOverlay();
    this.win.ensureOverlay(s.displayId);
  }

  private draw(cmd: DrawCommand, map: Mapping | null): void {
    if (cmd.shape.kind === "clear") {
      this.clearDrawings();
      return;
    }
    if (!this.settings.get().showCompanion) return;
    const until = Date.now() + (cmd.keep ? KEEP_TTL_MS : DRAW_TTL_MS);
    const k = this.scale(map);
    const sh = cmd.shape;
    const id = ++this.overlayId;
    let item: OverlayItem | null = null;
    if (sh.kind === "circle") {
      const p = this.toOverlay(map, sh.x, sh.y);
      if (p) item = { kind: "circle", id, x: p.x, y: p.y, r: sh.r * k, color: cmd.color, label: sh.label, until };
    } else if (sh.kind === "rect") {
      const p = this.toOverlay(map, sh.x, sh.y);
      if (p) item = { kind: "rect", id, x: p.x, y: p.y, w: sh.w * k, h: sh.h * k, color: cmd.color, label: sh.label, until };
    } else if (sh.kind === "arrow" || sh.kind === "line") {
      const a = this.toOverlay(map, sh.x1, sh.y1);
      const b = this.toOverlay(map, sh.x2, sh.y2);
      if (a && b) {
        item =
          sh.kind === "arrow"
            ? { kind: "arrow", id, x1: a.x, y1: a.y, x2: b.x, y2: b.y, color: cmd.color, label: sh.label, until }
            : { kind: "line", id, x1: a.x, y1: a.y, x2: b.x, y2: b.y, color: cmd.color, until };
      }
    } else if (sh.kind === "label") {
      const p = this.toOverlay(map, sh.x, sh.y);
      if (p) item = { kind: "label", id, x: p.x, y: p.y, text: sh.text, color: cmd.color, until };
    }
    if (!item) return;
    // At most 24 drawings on screen: the oldest goes first.
    this.overlayItems = [...this.overlayItems.filter((i) => i.until > Date.now()), item].slice(-24);
    this.pushOverlay();
  }

  /** A mark's X on screen. */
  dismissMark(id: number): void {
    const before = this.overlayItems.length;
    this.overlayItems = this.overlayItems.filter((i) => i.id !== id);
    if (this.overlayItems.length !== before) this.pushOverlay();
  }

  clearDrawings(): void {
    this.overlayItems = [];
    this.pushOverlay();
  }

  private hideCompanionSoon(ms = 2500): void {
    if (this.companionHide) clearTimeout(this.companionHide);
    this.companionHide = setTimeout(() => {
      this.companion = null;
      this.pushOverlay();
    }, ms);
  }

  /** Panel shown or hidden: the status card steps aside for it. */
  refreshOverlay(): void {
    this.pushOverlay();
  }

  /** A fresh status card for a new request. */
  private startHud(next: Partial<HudState>): void {
    this.hud = null;
    this.hudSawBusy = false;
    this.setHud({ action: null, keys: [], task: null, said: null, ...next });
  }

  /** Change the status card; hide it `hideAfterMs` later (0: keep it up). */
  private setHud(next: Partial<HudState>, hideAfterMs = 0): void {
    if (this.hudHide) {
      clearTimeout(this.hudHide);
      this.hudHide = null;
    }
    const base: HudState = this.hud ?? { phase: "thinking", title: "Thinking…", action: null, keys: [], task: null, said: null, mode: this.state.mode, hint: "", inset: { right: 0, bottom: 0 }, live: false, muted: false, canStop: false };
    const hud: HudState = { ...base, ...next, mode: this.state.mode, live: this.state.live.on, muted: this.state.live.muted };
    hud.canStop = hud.phase === "thinking" || hud.phase === "working" || hud.phase === "waiting";
    hud.hint = this.hudHint(hud.phase);
    this.hud = hud;
    if (hideAfterMs > 0) {
      this.hudHide = setTimeout(() => {
        this.hudHide = null;
        this.hud = null;
        this.pushOverlay();
      }, hideAfterMs);
    }
    this.pushOverlay();
  }

  private hudHint(phase: HudState["phase"]): string {
    const mac = process.platform === "darwin";
    const keys = prettyShortcut(this.settings.get().talkShortcut, mac);
    if (this.state.live.on) {
      if (phase === "done" || phase === "stopped" || phase === "problem") return "";
      if (this.state.live.muted) return `Muted. Unmute in the panel, or press ${keys} to end Live.`;
      return `Just talk. Say "stop" or press Esc twice to stop a task, ${keys} to end Live.`;
    }
    if (phase === "listening") return this.talking.mode === "hands-free" ? `Speak now. Stop talking to send, or tap ${keys}.` : `Speak now. Let go of ${keys} to send.`;
    if (phase === "done" || phase === "stopped" || phase === "problem") return "";
    if (this.state.mode === "drive") return "Hands off the mouse. Press Esc twice to stop.";
    if (this.state.mode === "guide") return "Gorilla points; you do the clicking.";
    if (this.state.mode === "dry-run") return "Dry run: shows the steps, touches nothing.";
    return "Esc twice to stop.";
  }

  /** How much of this display's right and bottom edge the taskbar or dock takes. */
  private taskbarInset(o: BrowserWindow): { right: number; bottom: number } {
    const b = o.getBounds();
    const wa = screen.getDisplayMatching(b).workArea;
    return { right: Math.max(0, b.x + b.width - (wa.x + wa.width)), bottom: Math.max(0, b.y + b.height - (wa.y + wa.height)) };
  }

  /** A mouse or keyboard step: say it on the card, and show it where it happens. */
  private onStep(line: Line, map: Mapping | null): void {
    const v = describeStep(line, process.platform === "darwin");
    if (!v) return;
    this.hudSawBusy = true;
    if (!this.hud) this.startHud({});
    this.setHud({ phase: "working", title: "Working…", action: v.action, keys: v.keys });
    if (!this.settings.get().showCompanion) return;
    const now = Date.now();
    const items: OverlayItem[] = [];
    const ring = (x: number, y: number, label: string, color = "#7c5cff"): void => {
      items.push({ kind: "ripple", id: ++this.overlayId, x, y, label, color, until: now + 1400 });
    };
    let at: { x: number; y: number } | null = null;
    if (line.kind === "click" || line.kind === "double" || line.kind === "move" || line.kind === "scroll") {
      at = this.toOverlay(map, line.x, line.y);
      // The pointer's own tag names the step, so the rings carry no label.
      if (at && v.effect === "click") ring(at.x, at.y, "");
      if (at && v.effect === "scroll") ring(at.x, at.y, "", "#4f7cff");
    } else if (line.kind === "drag") {
      const a = this.toOverlay(map, line.x1, line.y1);
      const b = this.toOverlay(map, line.x2, line.y2);
      if (a && b) {
        items.push({ kind: "arrow", id: ++this.overlayId, x1: a.x, y1: a.y, x2: b.x, y2: b.y, color: "#7c5cff", until: now + 1800 });
        ring(a.x, a.y, "From");
        ring(b.x, b.y, "");
        at = b;
      }
    }
    if (at) {
      if (this.companionHide) clearTimeout(this.companionHide);
      this.companion = { x: at.x, y: at.y, label: v.action, busy: true, visible: true };
    }
    // Keys and typing show next to the pointer (or mid-screen when it has not moved yet).
    if (v.effect === "none") {
      const p = this.companion ?? this.defaultBubblePoint();
      if (p) {
        const text = line.kind === "type" || line.kind === "open" || v.keys.length === 0 ? v.action : undefined;
        items.push({ kind: "keys", id: ++this.overlayId, x: p.x, y: p.y, keys: v.keys, text, until: now + 1600 });
      }
    }
    if (items.length > 0) this.overlayItems = [...this.overlayItems.filter((i) => i.until > now && i.kind !== "keys"), ...items].slice(-24);
    this.pushOverlay();
  }

  private pushOverlay(): void {
    const o = this.win.overlay();
    if (!o || o.isDestroyed()) return;
    const now = Date.now();
    this.overlayItems = this.overlayItems.filter((i) => i.until > now);
    const p = this.win.panel();
    const panelUp = !!p && !p.isDestroyed() && p.isVisible();
    // The status card says how to stop, so the old bottom hint shows only without it.
    const hud = this.hud && !panelUp ? { ...this.hud, inset: this.taskbarInset(o) } : null;
    const state: OverlayState = { companion: this.companion, items: this.overlayItems, stopHint: !hud && BUSY_LABELS.has(this.state.label) && this.state.mode === "drive", hud };
    o.webContents.send("overlay", state);
  }
}
