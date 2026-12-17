// The contract between the main process and the app's windows. The main
// process owns every decision; windows render state and send intents.

import type { Settings } from "./settings";
import type { Mode, TaskState } from "./protocol";

export type ConnectionStatus = "idle" | "starting-brain" | "connecting" | "connected" | "reconnecting" | "error";

export interface TaskView {
  id: string;
  title: string;
  state: TaskState;
  notes: string[];
  origin: "user" | "model";
}

export interface ConfirmView {
  confirmId: string;
  summary: string;
  /** The step in plain words, for the card. */
  step: import("./steps").ConfirmStep;
  /** The request the step belongs to, when known ("post hello on Facebook"). */
  task: string | null;
  deadline: number; // epoch ms
}

export interface FeedItem {
  id: number;
  at: number; // epoch ms
  kind: "you" | "gorilla" | "system" | "error" | "step";
  text: string;
}

export interface Capabilities {
  platform: "windows" | "macos" | "linux";
  /** Drive mode can post input on this system (e.g. not on Wayland). */
  canDrive: boolean;
  driveNote: string | null;
  /** Whether the OS hook for Esc twice / push to talk runs. */
  globalHooks: boolean;
  secretStore: "os" | "basic" | "none";
}

export interface AppState {
  status: ConnectionStatus;
  statusDetail: string;
  label: string;
  provider: string | null;
  mode: Mode;
  listening: boolean;
  /** Listening after a tap: the request ends when the speaker stops talking. */
  handsFree: boolean;
  speaking: boolean;
  tasks: TaskView[];
  feed: FeedItem[];
  confirm: ConfirmView | null;
  savedKeys: string[];
  capabilities: Capabilities;
  permissions: PermissionState;
  speech: SpeechState;
  live: LiveView;
  version: string;
}

/** Live mode as the panel shows it. */
export interface LiveView {
  engine: import("./providers").LiveEngine;
  on: boolean;
  starting: boolean;
  muted: boolean;
  /** Why Live is not on ("" when fine). */
  error: string;
}

/** On-device speech models (Settings > Voice). */
export interface SpeechState {
  /** Whether the brain can run speech models at all. */
  runtime: "unknown" | "ok" | "missing" | "unavailable";
  /** Model specs that are downloaded and checked. */
  ready: string[];
  /** The model being downloaded, if any, and how far (0..1). */
  installing: string | null;
  progress: number;
  /** Why the last download failed ("" when it did not). */
  error: string;
}

export interface PermissionState {
  screen: "granted" | "denied" | "not-determined" | "restricted" | "unknown";
  microphone: "granted" | "denied" | "not-determined" | "restricted" | "unknown";
  accessibility: boolean | null; // macOS only; null elsewhere
}

export interface HistoryItem {
  title: string;
  at: number;
  state: TaskState;
}

/** Overlay drawing in window-local DIP coordinates. */
export type OverlayItem =
  | { kind: "circle"; id: number; x: number; y: number; r: number; color: string; label?: string; until: number }
  | { kind: "rect"; id: number; x: number; y: number; w: number; h: number; color: string; label?: string; until: number }
  | { kind: "arrow"; id: number; x1: number; y1: number; x2: number; y2: number; color: string; label?: string; until: number }
  | { kind: "line"; id: number; x1: number; y1: number; x2: number; y2: number; color: string; until: number }
  | { kind: "label"; id: number; x: number; y: number; text: string; color: string; until: number }
  | { kind: "bubble"; id: number; x: number; y: number; text: string; until: number }
  /** Where Gorilla clicks: rings that spread from the point. */
  | { kind: "ripple"; id: number; x: number; y: number; label: string; color: string; until: number }
  /** Keys Gorilla presses, as keycaps next to the pointer. */
  | { kind: "keys"; id: number; x: number; y: number; keys: string[]; text?: string; until: number };

export interface OverlayState {
  companion: { x: number; y: number; label: string; busy: boolean; visible: boolean } | null;
  items: OverlayItem[];
  stopHint: boolean;
  /** The status card in the corner: what Gorilla is doing, while it works. */
  hud: HudState | null;
}

export interface HudState {
  phase: "listening" | "thinking" | "working" | "waiting" | "done" | "stopped" | "problem";
  /** "Listening", "Thinking", "Working"... */
  title: string;
  /** The current step in words ("Clicking", "Typing “hello”"), when there is one. */
  action: string | null;
  /** Keys of the current step, shown as keycaps. */
  keys: string[];
  /** The request being worked on. */
  task: string | null;
  /** Gorilla's last words for this request ("Paint is open."), or what went wrong. */
  said: string | null;
  mode: Mode;
  /** How to stop, or what the mode means. */
  hint: string;
  /** Space the taskbar takes at the right and bottom of this display (px). */
  inset: { right: number; bottom: number };
  /** Live mode is on (the card shows Mute and End Live), and muted. */
  live: boolean;
  muted: boolean;
  /** A task runs: the card shows Stop. */
  canStop: boolean;
}

/** Commands the media host (hidden window) runs for the main process. */
export type MediaCommand =
  | { op: "capture-start"; sourceId: string; width: number; height: number }
  | { op: "capture-stop" }
  | { op: "grab"; reqId: number; maxWidth: number; quality: number }
  | { op: "mic-start"; deviceId?: string }
  | { op: "mic-stop" }
  | { op: "voice-chunk"; pcm: ArrayBuffer }
  | { op: "voice-stop" }
  | { op: "speak"; text: string; lang: string }
  | { op: "speak-stop" };

export interface GrabResult {
  reqId: number;
  ok: boolean;
  jpeg?: ArrayBuffer;
  width?: number;
  height?: number;
  /** Small grayscale fingerprint for change gating. */
  print?: number[];
  error?: string;
}

/** What the preload exposes as window.gorilla. */
export interface GorillaApi {
  getState(): Promise<AppState>;
  getSettings(): Promise<Settings>;
  setSettings(patch: Partial<Settings>): Promise<Settings>;
  saveKey(account: string, value: string): Promise<{ ok: boolean; error?: string }>;
  deleteKey(account: string): Promise<void>;
  ask(text: string): Promise<{ ok: boolean; error?: string }>;
  stopAll(): Promise<void>;
  /** forTask: yes to this and every later step of the same task. */
  confirm(confirmId: string, approved: boolean, forTask?: boolean): Promise<void>;
  taskAction(action: "activate" | "dismiss" | "finish", taskId: string): Promise<void>;
  talk(on: boolean): Promise<void>;
  reconnect(): Promise<void>;
  openSettings(section?: string): Promise<void>;
  openExternal(url: string): Promise<void>;
  openLogs(): Promise<void>;
  requestPermission(kind: "screen" | "microphone" | "accessibility"): Promise<void>;
  history(): Promise<HistoryItem[]>;
  clearHistory(): Promise<void>;
  listDisplays(): Promise<{ id: number; label: string; primary: boolean }[]>;
  finishOnboarding(): Promise<void>;
  hidePanel(): Promise<void>;
  quit(): Promise<void>;
  speechRefresh(): Promise<void>;
  speechInstall(spec: string): Promise<void>;
  speechCancel(): Promise<void>;
  speechRemove(spec: string): Promise<void>;
  /** Live mode: "toggle" starts or ends it, "mute" mutes or unmutes the microphone. */
  live(action: "toggle" | "mute"): Promise<void>;
  /** The overlay page: the pointer is over one of its buttons (it takes clicks), or left it. */
  overlayInteractive(on: boolean): Promise<void>;
  /** Close one mark on screen (its X), or all of them. */
  dismissMark(id: number): Promise<void>;
  clearMarks(): Promise<void>;
  onState(cb: (s: AppState) => void): () => void;
  onOverlay(cb: (s: OverlayState) => void): () => void;
  onNavigate(cb: (route: string) => void): () => void;
  // Media host only.
  onMedia(cb: (c: MediaCommand) => void): () => void;
  mediaGrabbed(r: GrabResult): void;
  mediaAudio(pcm: ArrayBuffer): void;
  mediaEvent(e: { kind: "capture-ended" | "capture-error" | "mic-error" | "speaking"; detail?: string; on?: boolean }): void;
}
