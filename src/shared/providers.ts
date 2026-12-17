// Which models the app offers and how they reach the brain. Port of
// app/Sources/GorillaCore/BrainLaunch.swift (pure logic, no I/O).

import type { Mode } from "./protocol";

export interface Provider {
  /** Shown in the UI and stored in settings. */
  name: string;
  /** The brain's spec prefix. */
  vendor: string;
  /** Secret-store account and the brain's environment variable, when a key is needed. */
  keyAccount: string | null;
  defaultModel: string;
  keyHint: string;
  /** Where to get a key (opened in the browser), when there is one. */
  keyUrl?: string;
}

export const PROVIDERS: readonly Provider[] = [
  { name: "OpenRouter", vendor: "openrouter", keyAccount: "OPENROUTER_API_KEY", defaultModel: "google/gemini-3.1-flash-lite", keyHint: "One key for many models", keyUrl: "https://openrouter.ai/keys" },
  { name: "OpenAI", vendor: "openai", keyAccount: "OPENAI_API_KEY", defaultModel: "gpt-6-luna", keyHint: "OpenAI API key", keyUrl: "https://platform.openai.com/api-keys" },
  { name: "Anthropic", vendor: "anthropic", keyAccount: "ANTHROPIC_API_KEY", defaultModel: "claude-haiku-5-5", keyHint: "Anthropic API key", keyUrl: "https://console.anthropic.com/settings/keys" },
  { name: "Gemini", vendor: "gemini", keyAccount: "GEMINI_API_KEY", defaultModel: "gemini-3.1-flash-lite", keyHint: "Google AI Studio key", keyUrl: "https://aistudio.google.com/apikey" },
  { name: "DeepSeek", vendor: "deepseek", keyAccount: "DEEPSEEK_API_KEY", defaultModel: "deepseek-flash", keyHint: "DeepSeek API key", keyUrl: "https://platform.deepseek.com/api_keys" },
  { name: "DeepInfra", vendor: "deepinfra", keyAccount: "DEEPINFRA_API_KEY", defaultModel: "Qwen/Qwen3.5-35B-A3B", keyHint: "DeepInfra API key: open models (Qwen, Gemma, DeepSeek, Kimi) at low cost", keyUrl: "https://deepinfra.com/dash/api_keys" },
  { name: "Local", vendor: "ollama", keyAccount: null, defaultModel: "qwen2.5vl:7b", keyHint: "Runs on this computer with Ollama, no key needed" },
  { name: "ChatGPT plan", vendor: "chatgpt", keyAccount: null, defaultModel: "default", keyHint: "Uses your own Codex CLI (codex login), no API key" },
  { name: "Demo", vendor: "fake", keyAccount: null, defaultModel: "demo", keyHint: "A scripted model for a first look: no key, no network" },
];

/**
 * Live mode: one realtime model hears the microphone and watches the screen
 * as a video, and acts while the user is still talking. Needs its own key;
 * without one, Standard mode (push to talk + any model above) is the cheap way.
 */
export type LiveEngine = "off" | "gemini-live" | "openai-realtime" | "qwen";
export interface LiveEngineInfo {
  id: LiveEngine;
  name: string;
  keyAccount: string | null;
  keyHint: string;
  keyUrl?: string;
  /** The brain's default model for it, shown as the placeholder. */
  defaultModel: string;
  hint: string;
}
export const LIVE_ENGINES: LiveEngineInfo[] = [
  { id: "off", name: "Off (Standard mode)", keyAccount: null, keyHint: "", defaultModel: "", hint: "Push to talk, then Gorilla works. Uses your model above. The cheapest way." },
  {
    id: "gemini-live",
    name: "Gemini Live",
    keyAccount: "GEMINI_API_KEY",
    keyHint: "Google AI Studio key (has a free tier)",
    keyUrl: "https://aistudio.google.com/apikey",
    defaultModel: "gemini-4-live",
    hint: "Fast and low-cost. Recommended.",
  },
  {
    id: "openai-realtime",
    name: "OpenAI Realtime",
    keyAccount: "OPENAI_API_KEY",
    keyHint: "OpenAI API key",
    keyUrl: "https://platform.openai.com/api-keys",
    defaultModel: "gpt-realtime-2.1",
    hint: "Very capable; costs more per minute.",
  },
  {
    id: "qwen",
    name: "Qwen Omni Realtime",
    keyAccount: "DASHSCOPE_API_KEY",
    keyHint: "Alibaba Cloud Model Studio (DashScope) key",
    keyUrl: "https://modelstudio.console.alibabacloud.com/",
    defaultModel: "qwen3.8-omni-flash-realtime",
    hint: "Low-cost realtime model from Alibaba.",
  },
];

export function liveEngine(id: string): LiveEngineInfo {
  return LIVE_ENGINES.find((e) => e.id === id) ?? LIVE_ENGINES[0]!;
}

/** The brain's live provider spec, or null when Live mode is off. */
export function liveSpec(engine: LiveEngine, model: string): string | null {
  if (engine === "off") return null;
  const m = model.trim();
  return m ? `${engine}:${m}` : engine;
}

export const KEY_ACCOUNTS: readonly string[] = [
  ...new Set([...PROVIDERS.flatMap((p) => (p.keyAccount ? [p.keyAccount] : [])), ...LIVE_ENGINES.flatMap((e) => (e.keyAccount ? [e.keyAccount] : []))]),
];

export function providerNamed(name: string): Provider {
  return PROVIDERS.find((p) => p.name.toLowerCase() === name.toLowerCase()) ?? PROVIDERS[0]!;
}

/** Replays a fixed script without looking at the screen. */
export function isScripted(name: string): boolean {
  return providerNamed(name).vendor === "fake";
}

/** "OpenRouter" + "google/x" -> "openrouter:google/x". */
export function providerSpec(name: string, model: string): string {
  const p = providerNamed(name);
  const m = model.trim();
  return `${p.vendor}:${m.length > 0 ? m : p.defaultModel}`;
}

/**
 * The mode a session really gets. The Demo model is always a dry run or
 * Guide (its script would click blindly), and Drive needs consent.
 * Background needs per-app accessibility, which this client does not have,
 * so it is never requested.
 */
export function effectiveMode(requested: Mode, providerName: string, driveConsent: boolean): Mode {
  if (isScripted(providerName)) return requested === "guide" ? "guide" : "dry-run";
  if (requested === "drive" && !driveConsent) return "dry-run";
  if (requested === "background") return "dry-run";
  return requested;
}

/**
 * The keys handed to the brain the app starts: the selected provider's key,
 * and the OpenAI key (speech-to-text and the safety checker; the brain falls
 * back to an offline checker without it). Other saved keys stay stored.
 */
export function brainKeyAccounts(providerName: string, stt: string | null = null, live: LiveEngine = "off"): string[] {
  const out: string[] = [];
  const sttKey = stt?.startsWith("deepinfra:") ? "DEEPINFRA_API_KEY" : null;
  for (const a of [providerNamed(providerName).keyAccount, "OPENAI_API_KEY", sttKey, liveEngine(live).keyAccount]) {
    if (a && !out.includes(a)) out.push(a);
  }
  return out;
}

/** Scrub key values and common token shapes from text shown in the UI or logs. */
export function redact(text: string, secrets: readonly string[] = []): string {
  let t = text;
  for (const s of secrets) if (s.length >= 8) t = t.split(s).join("[redacted]");
  t = t.replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}/giu, "$1 [redacted]");
  t = t.replace(/\bsk-[A-Za-z0-9_-]{8,}/gu, "[redacted]");
  t = t.replace(/\bAIza[0-9A-Za-z_-]{30,}/gu, "[redacted]");
  t = t.replace(/([?&](?:key|api[_-]?key|access[_-]?token|token)=)[^&\s"']+/giu, "$1[redacted]");
  return t;
}

/** Turn the tail of the brain's log into one plain sentence. */
export function explainBrainFailure(logTail: string, port: number, bundled: boolean): string {
  const t = logTail;
  const missingModule = t.includes("No module named") || t.includes("ModuleNotFoundError");
  if (bundled && missingModule) return "Gorilla's built-in brain is damaged. Install Gorilla again.";
  if (missingModule) return "The brain's Python setup is incomplete. In the Gorilla folder run: uv venv && uv pip install -e .";
  if (/already in use|Address already in use|Errno 48|Errno 98|WinError 10048/u.test(t)) {
    return `Port ${port} is taken by another program. Quit it, or change the brain URL in Settings.`;
  }
  if (t.includes("must be private")) return "The folder ~/.gorilla is shared with other users. Run: chmod 700 ~/.gorilla";
  if (t.includes("requires a different Python") || t.includes("SyntaxError")) {
    return "The brain needs Python 3.11 or newer.";
  }
  const last = t
    .split(/\r?\n/u)
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .pop();
  if (last) return `The brain stopped: ${last.slice(0, 160)}`;
  return "The brain did not start. Open the brain log from Settings > Brain.";
}

/** Host and port when the brain URL points at this computer (the only case the app starts a brain). */
export function localEndpoint(url: string): { host: string; port: number } | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== "ws:") return null;
  const host = u.hostname.replace(/^\[|\]$/gu, "").toLowerCase();
  if (!["127.0.0.1", "localhost", "::1"].includes(host)) return null;
  const port = u.port ? Number(u.port) : 8765;
  return { host: host === "localhost" ? "127.0.0.1" : host, port };
}

/** Is `url` a usable brain session URL? Only loopback ws:// is accepted. */
export function validBrainUrl(url: string): boolean {
  const ep = localEndpoint(url);
  if (!ep || ep.port < 1 || ep.port > 65535) return false;
  try {
    const u = new URL(url);
    return u.pathname === "/v1/session" && u.username === "" && u.password === "" && u.search === "" && u.hash === "";
  } catch {
    return false;
  }
}

export const VOICE_LANGUAGES: readonly { code: string; name: string }[] = [
  { code: "", name: "Detect automatically" },
  { code: "en", name: "English" },
  { code: "es", name: "Spanish" },
  { code: "fr", name: "French" },
  { code: "de", name: "German" },
  { code: "pt", name: "Portuguese (Brazil)" },
  { code: "ar", name: "Arabic" },
  { code: "hi", name: "Hindi" },
  { code: "zh", name: "Chinese" },
  { code: "ja", name: "Japanese" },
  { code: "ko", name: "Korean" },
  { code: "ru", name: "Russian" },
];

export type VoiceEngine = "auto" | "openai" | "deepinfra" | "device" | "whisper-server";

/** DeepInfra's Whisper, through its OpenAI-compatible endpoint. */
export const DEEPINFRA_STT = "deepinfra:openai/whisper-large-v3-turbo";

export const VOICE_ENGINES: readonly { id: VoiceEngine; name: string; hint: string }[] = [
  { id: "auto", name: "Automatic", hint: "OpenAI when you saved an OpenAI key, otherwise the speech model on this computer." },
  { id: "openai", name: "OpenAI", hint: "Your voice goes to OpenAI for speech-to-text. Needs an OpenAI key." },
  { id: "deepinfra", name: "DeepInfra (Whisper)", hint: "Your voice goes to DeepInfra's Whisper Large v3 Turbo. Needs a DeepInfra key." },
  { id: "device", name: "On this computer", hint: "A speech model runs on this computer. No key, and your voice never leaves it." },
  { id: "whisper-server", name: "My Whisper server", hint: "A Whisper server you run yourself on 127.0.0.1:8178." },
];

/** Speech models the brain can run on this computer (brain/src/gorilla/audio/local_speech.py). */
export const SPEECH_MODELS: readonly { spec: string; name: string; sizeMb: number; hint: string }[] = [
  { spec: "parakeet:v3", name: "Parakeet v3", sizeMb: 670, hint: "Fast and accurate. English and 24 European languages." },
  { spec: "whisper:small", name: "Whisper Small", sizeMb: 250, hint: "Smallest download. 99 languages, including Hindi, Arabic, Chinese and Japanese." },
  { spec: "whisper:turbo", name: "Whisper Turbo", sizeMb: 1086, hint: "Best quality in 99 languages. Slower on older computers." },
];

export const DEFAULT_SPEECH_MODEL = "parakeet:v3";

/** The brain's `--stt` for these settings: null keeps its default (OpenAI). */
export function sttSpec(engine: VoiceEngine, speechModel: string, hasOpenAIKey: boolean): string | null {
  const model = SPEECH_MODELS.some((m) => m.spec === speechModel) ? speechModel : DEFAULT_SPEECH_MODEL;
  switch (engine) {
    case "openai":
      return null;
    case "deepinfra":
      return DEEPINFRA_STT;
    case "device":
      return model;
    case "whisper-server":
      return "whisper-local";
    default:
      return hasOpenAIKey ? null : model;
  }
}

/** Extra `serve` arguments for the voice settings. Only known values pass, so a stored value never injects a flag. */
export function voiceServeArguments(stt: string | null, language: string): string[] {
  const out: string[] = [];
  if (stt === "whisper-local" || stt === DEEPINFRA_STT || SPEECH_MODELS.some((m) => m.spec === stt)) out.push("--stt", stt!);
  if (language && VOICE_LANGUAGES.some((l) => l.code === language)) out.push("--stt-language", language);
  return out;
}
