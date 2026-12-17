// The app's settings: shape, defaults and validation of anything read back
// from disk (a hand-edited or corrupt file falls back to defaults field by
// field, never crashes the app).

import { DEFAULT_BRAIN_URL } from "./protocol";
import { DEFAULT_SPEECH_MODEL, PROVIDERS, SPEECH_MODELS, VOICE_ENGINES, VOICE_LANGUAGES, validBrainUrl, LIVE_ENGINES, type LiveEngine, type VoiceEngine } from "./providers";

export type UserMode = "dry-run" | "guide" | "drive";

export interface Settings {
  onboarded: boolean;
  provider: string;
  model: string;
  mode: UserMode;
  /** The user agreed, once, that Drive moves their pointer and types. */
  driveConsent: boolean;
  /** Ask before risky steps (sending, deleting, paying). */
  confirmations: boolean;
  brainUrl: string;
  autoStartBrain: boolean;
  /** Override for the Python that runs the brain ("" = automatic). */
  pythonPath: string;
  voiceLanguage: string;
  /** Who turns speech into text (see VOICE_ENGINES). */
  voiceEngine: VoiceEngine;
  /** The speech model for "On this computer" (see SPEECH_MODELS). */
  speechModel: string;
  speakReplies: boolean;
  /** Hold to talk, e.g. "Ctrl+Space". */
  talkShortcut: string;
  /** Show or hide the Gorilla panel (Electron accelerator). */
  panelShortcut: string;
  showCompanion: boolean;
  keepHistory: boolean;
  launchAtLogin: boolean;
  /** Frames are downscaled to at most this many pixels wide. */
  frameMaxWidth: number;
  /** Which display to share, by Electron display id; 0 = the primary one. */
  displayId: number;
  /** Live mode: one realtime model hears and watches continuously ("off" = Standard mode). */
  liveEngine: LiveEngine;
  /** The live model ("" = the engine's default). */
  liveModel: string;
  /** Live mode answers out loud too (it always answers on screen). */
  liveSpeak: boolean;
  /** How quickly Gorilla clicks and types. */
  actionSpeed: ActionSpeed;
  /** Standing preferences for every task ("Use Outlook for email"). */
  customInstructions: string;
}

export type ActionSpeed = "deliberate" | "balanced" | "fast";
export const ACTION_SPEEDS: { id: ActionSpeed; name: string; hint: string }[] = [
  { id: "deliberate", name: "Deliberate", hint: "Slower, with a pause before each click so you can follow along." },
  { id: "balanced", name: "Balanced", hint: "The default." },
  { id: "fast", name: "Fast", hint: "Clicks and types as fast as your apps keep up." },
];
export const MAX_CUSTOM_INSTRUCTIONS = 1500;

export const DEFAULT_SETTINGS: Readonly<Settings> = {
  onboarded: false,
  provider: "Demo",
  model: "",
  mode: "dry-run",
  driveConsent: false,
  confirmations: true,
  brainUrl: DEFAULT_BRAIN_URL,
  autoStartBrain: true,
  pythonPath: "",
  voiceLanguage: "",
  voiceEngine: "auto",
  speechModel: DEFAULT_SPEECH_MODEL,
  speakReplies: false,
  talkShortcut: "Ctrl+Space",
  panelShortcut: "CommandOrControl+Shift+Space",
  showCompanion: true,
  keepHistory: true,
  launchAtLogin: false,
  frameMaxWidth: 1600,
  displayId: 0,
  liveEngine: "off",
  liveModel: "",
  liveSpeak: false,
  actionSpeed: "balanced",
  customInstructions: "",
};

const MODIFIER_WORDS = new Set(["ctrl", "control", "alt", "option", "shift", "cmd", "command", "super", "win", "meta"]);

/** "Ctrl+Space" -> { modifiers: ["ctrl"], key: "space" }; null when it is not a usable chord. */
export function parseTalkShortcut(s: string): { modifiers: string[]; key: string } | null {
  const parts = s
    .split("+")
    .map((p) => p.trim().toLowerCase())
    .filter((p) => p.length > 0);
  if (parts.length === 0) return null;
  const key = parts[parts.length - 1]!;
  const mods = parts.slice(0, -1);
  // A lone modifier would fire on every shortcut that uses it; a bare key on every keystroke.
  if (mods.length === 0 || mods.some((m) => !MODIFIER_WORDS.has(m))) return null;
  const canon = (m: string): string =>
    m === "control" ? "ctrl" : m === "option" ? "alt" : ["command", "super", "win", "meta"].includes(m) ? "cmd" : m;
  const modifiers = [...new Set(mods.map(canon))];
  if (!/^([a-z0-9]|space|f([1-9]|1[0-2])|tab|backquote|`)$/u.test(key)) return null;
  return { modifiers, key };
}

function pick<T>(v: unknown, ok: (x: unknown) => boolean, fallback: T): T {
  return ok(v) ? (v as T) : fallback;
}

const isBool = (x: unknown): boolean => typeof x === "boolean";
const isStr = (max: number) => (x: unknown): boolean => typeof x === "string" && x.length <= max;

/** Settings from untrusted JSON: every field checked, defaults for the rest. */
export function sanitizeSettings(raw: unknown): Settings {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_SETTINGS;
  return {
    onboarded: pick(r.onboarded, isBool, d.onboarded),
    provider: pick(r.provider, (x) => typeof x === "string" && PROVIDERS.some((p) => p.name === x), d.provider),
    model: pick(r.model, (x) => isStr(200)(x) && !/[\s]/u.test((x as string).trim()), d.model),
    mode: pick(r.mode, (x) => x === "dry-run" || x === "guide" || x === "drive", d.mode),
    driveConsent: pick(r.driveConsent, isBool, d.driveConsent),
    confirmations: pick(r.confirmations, isBool, d.confirmations),
    brainUrl: pick(r.brainUrl, (x) => typeof x === "string" && validBrainUrl(x), d.brainUrl),
    autoStartBrain: pick(r.autoStartBrain, isBool, d.autoStartBrain),
    pythonPath: pick(r.pythonPath, isStr(1024), d.pythonPath),
    voiceLanguage: pick(r.voiceLanguage, (x) => VOICE_LANGUAGES.some((l) => l.code === x), d.voiceLanguage),
    // Older settings had one switch, voiceLocal, for a Whisper server.
    voiceEngine: pick(r.voiceEngine, (x) => VOICE_ENGINES.some((e) => e.id === x), r.voiceLocal === true ? "whisper-server" : d.voiceEngine),
    speechModel: pick(r.speechModel, (x) => SPEECH_MODELS.some((m) => m.spec === x), d.speechModel),
    liveEngine: pick(r.liveEngine, (x) => LIVE_ENGINES.some((e) => e.id === x), d.liveEngine),
    liveModel: pick(r.liveModel, (x) => typeof x === "string" && x.length <= 120 && /^[\w./:@+-]*$/u.test(x), d.liveModel),
    liveSpeak: pick(r.liveSpeak, (x) => typeof x === "boolean", d.liveSpeak),
    actionSpeed: pick(r.actionSpeed, (x) => ACTION_SPEEDS.some((a) => a.id === x), d.actionSpeed),
    customInstructions: pick(r.customInstructions, (x) => typeof x === "string" && x.length <= MAX_CUSTOM_INSTRUCTIONS, d.customInstructions),
    speakReplies: pick(r.speakReplies, isBool, d.speakReplies),
    talkShortcut: pick(r.talkShortcut, (x) => typeof x === "string" && parseTalkShortcut(x) !== null, d.talkShortcut),
    panelShortcut: pick(r.panelShortcut, (x) => isStr(64)(x) && /^[A-Za-z0-9+ ]+$/u.test(x as string), d.panelShortcut),
    showCompanion: pick(r.showCompanion, isBool, d.showCompanion),
    keepHistory: pick(r.keepHistory, isBool, d.keepHistory),
    launchAtLogin: pick(r.launchAtLogin, isBool, d.launchAtLogin),
    frameMaxWidth: pick(r.frameMaxWidth, (x) => typeof x === "number" && Number.isInteger(x) && x >= 640 && x <= 3840, d.frameMaxWidth),
    displayId: pick(r.displayId, (x) => typeof x === "number" && Number.isInteger(x) && x >= 0, d.displayId),
  };
}

/** "Ctrl+Space" shown the way this OS writes it. */
export function prettyShortcut(s: string, mac: boolean): string {
  if (!mac) return s.replace("CommandOrControl", "Ctrl");
  return s
    .replace("CommandOrControl", "⌘")
    .replace(/ctrl/iu, "⌃")
    .replace(/alt|option/iu, "⌥")
    .replace(/shift/iu, "⇧")
    .replace(/cmd|command|super|meta/iu, "⌘")
    .replace(/\+/gu, "");
}
