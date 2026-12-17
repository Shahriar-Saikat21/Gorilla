// The Gorilla client-brain wire contract (protocol/gorilla-protocol.v1.json).
// Pure TypeScript, no Node or DOM APIs: shared by the main process, the
// renderer and the tests. Every outgoing payload here has exactly the keys
// the schema allows (additionalProperties: false), so optional fields are
// left out rather than sent as undefined/null unless the schema allows null.

export const SESSION_PATH = "/v1/session";
export const DEFAULT_BRAIN_URL = "ws://127.0.0.1:8765/v1/session";

export type Mode = "dry-run" | "background" | "drive" | "guide";
export const MODES: readonly Mode[] = ["dry-run", "background", "drive", "guide"];
export type Platform = "macos" | "windows" | "linux";

/** Modes that never post input. */
export function postsNothing(mode: Mode): boolean {
  return mode === "dry-run" || mode === "guide";
}

export interface DisplayInfo {
  id: number;
  width_pt: number;
  height_pt: number;
  scale: number;
  origin: [number, number];
}

export interface SessionCreate {
  client: string;
  displays: DisplayInfo[];
  modes: Mode[];
  mode: Mode;
  input_backend: string;
  capabilities: string[];
  platform: Platform;
  capture: "screen" | "app";
  confirmations: boolean;
  app_notes?: boolean;
  drive_consent?: boolean;
  target_app?: string | null;
  owner_nonce?: string;
  owner_proof?: string;
}

export interface FrameMeta {
  seq: number;
  width: number;
  height: number;
  display: number;
  scale: number;
  changed_rect?: number[];
  captured?: number;
}

export interface CommandResult {
  cmd_id: string;
  ok: boolean;
  at: number;
  error?: string;
  observed?: Record<string, unknown>;
}

export type NackScope = "user-input" | "escape" | "permission";

export interface InputNack {
  scope: NackScope;
  cmd_ids: string[];
  released: string[];
}

export interface ClientState {
  held: string[];
  pointer: { x: number; y: number };
  frontmost_app?: string | null;
  drive_consent?: boolean;
}

export interface WireCommand {
  cmd_id: string;
  line: string;
  seq?: number;
  frame_seq?: number;
  mode?: Mode;
  target?: { x: number; y: number; display?: number };
  element?: { table: string; n: number };
  ax_only?: boolean;
  image?: { png: string; width?: number; height?: number };
}

export interface SessionCreated {
  session: string;
  brain: string;
  provider?: string | null;
  decider?: string | null;
  routines?: boolean;
  voice_local?: boolean;
  owner_proof?: string;
}

export interface SafetyEvent {
  cmd_id: string;
  risk?: number | null;
  outcome?: "allow" | "confirm" | "block";
  reason?: string | null;
  target?: { x: number; y: number; display?: number };
  frame_seq?: number;
  withdrawn?: boolean;
}

export interface ConfirmRequest {
  confirm_id: string;
  cmd_id?: string | null;
  summary: string;
  countdown_s: number;
}

export type TaskState = "active" | "queued" | "done" | "stopped";

export interface TaskUpdated {
  task_id: number | string;
  state: TaskState;
  title: string;
  notes?: string[] | string;
  origin?: "user" | "model";
}

export interface InkDraw {
  shape: "circle" | "rect" | "arrow" | "line" | "text" | "clear";
  params: Record<string, unknown>;
  color?: string;
  ttl_ms?: number;
}

export interface LiveState {
  on: boolean;
  provider?: string | null;
  fps?: number | null;
  audio_rate?: number;
  error?: string;
}

/** A message from the brain, narrowed by `type`. */
export type BrainEvent =
  | { type: "session.created"; data: SessionCreated }
  | { type: "computer.label.updated"; data: { label: string; detail?: string } }
  | { type: "computer.commands"; data: { cmds: WireCommand[]; turn?: string; frame_seq?: number } }
  | { type: "computer.safety.started"; data: SafetyEvent }
  | { type: "computer.safety.finished"; data: SafetyEvent }
  | { type: "confirm.request"; data: ConfirmRequest }
  | { type: "ink.draw"; data: InkDraw }
  | { type: "say"; data: { text: string } }
  | { type: "task.updated"; data: TaskUpdated }
  | { type: "clock.report"; data: Record<string, unknown> & { cmd_id: string } }
  | { type: "error"; data: { code: string; message: string } }
  | { type: "live.state"; data: LiveState }
  | { type: "live.transcript"; data: { role: "user" | "agent"; text: string; final?: boolean } }
  | { type: "live.activity"; data: { who: "user" | "agent"; active: boolean; interrupted?: boolean } }
  | { type: "ax.query"; data: { query_id: string; app?: string | null } };

export interface Envelope {
  type: string;
  id: string;
  session: string | null;
  ts: number;
  data: Record<string, unknown>;
}

/** One outgoing text frame. */
export function encodeEnvelope(type: string, session: string | null, ts: number, id: number, data: object): string {
  const env: Envelope = { type, id: `c_${id}`, session, ts: Number.isFinite(ts) && ts > 0 ? ts : 0, data: data as Record<string, unknown> };
  return JSON.stringify(env);
}

const BRAIN_TYPES = new Set([
  "session.created",
  "computer.label.updated",
  "computer.commands",
  "computer.safety.started",
  "computer.safety.finished",
  "confirm.request",
  "ink.draw",
  "say",
  "task.updated",
  "clock.report",
  "error",
  "live.state",
  "live.transcript",
  "live.activity",
  "ax.query",
]);

/**
 * Parse one text frame from the brain. Unknown event types come back as
 * null (ignored, so a newer brain does not break an older client); a frame
 * that is not a JSON envelope throws.
 */
export function parseBrainEvent(text: string): BrainEvent | null {
  const raw: unknown = JSON.parse(text);
  if (typeof raw !== "object" || raw === null) throw new Error("brain frame is not an object");
  const env = raw as { type?: unknown; data?: unknown };
  if (typeof env.type !== "string" || typeof env.data !== "object" || env.data === null) {
    throw new Error("brain frame without type or data");
  }
  if (!BRAIN_TYPES.has(env.type)) return null;
  const ev = { type: env.type, data: env.data } as BrainEvent;
  if (ev.type === "computer.commands") {
    const cmds = (ev.data as { cmds?: unknown }).cmds;
    if (!Array.isArray(cmds)) throw new Error("computer.commands without cmds");
    for (const c of cmds) {
      if (typeof c !== "object" || c === null || typeof c.cmd_id !== "string" || typeof c.line !== "string") {
        throw new Error("malformed command");
      }
    }
  }
  return ev;
}

// ---------------------------------------------------------------- media
// [1 byte kind][8 bytes float64 ts][4 bytes uint32 seq][payload], header big endian (>BdI).

export const MEDIA_HEADER_BYTES = 13;
export const MediaKind = { ScreenFrame: 1, AudioIn: 2, VoiceOut: 3 } as const;
export type MediaKind = (typeof MediaKind)[keyof typeof MediaKind];

export function encodeMedia(kind: MediaKind, ts: number, seq: number, payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(MEDIA_HEADER_BYTES + payload.byteLength);
  const view = new DataView(out.buffer);
  view.setUint8(0, kind);
  view.setFloat64(1, Number.isFinite(ts) && ts > 0 ? ts : 0, false);
  view.setUint32(9, seq >>> 0, false);
  out.set(payload, MEDIA_HEADER_BYTES);
  return out;
}

export function decodeMedia(frame: Uint8Array): { kind: number; ts: number; seq: number; payload: Uint8Array } {
  if (frame.byteLength < MEDIA_HEADER_BYTES) throw new Error("short media frame");
  const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
  const kind = view.getUint8(0);
  if (kind < 1 || kind > 3) throw new Error("unknown media kind");
  const ts = view.getFloat64(1, false);
  if (!Number.isFinite(ts) || ts < 0) throw new Error("invalid media timestamp");
  const seq = view.getUint32(9, false);
  return { kind, ts, seq, payload: frame.subarray(MEDIA_HEADER_BYTES) };
}

/** Labels after which nothing of the task is left to run (macOS client rule). */
export function labelEndsTask(label: string): boolean {
  return label === "Paused" || label === "Listening";
}
