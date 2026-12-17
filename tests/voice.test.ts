import { describe, expect, it } from "vitest";
import { DEFAULT_SPEECH_MODEL, sttSpec, voiceServeArguments } from "../src/shared/providers";
import { sanitizeSettings } from "../src/shared/settings";
import { parseInstallLine, parseStatus } from "../src/main/speech";

describe("which speech-to-text the brain gets", () => {
  it("Automatic uses OpenAI with a key and the model on this computer without one", () => {
    expect(sttSpec("auto", "whisper:small", true)).toBeNull();
    expect(sttSpec("auto", "whisper:small", false)).toBe("whisper:small");
  });

  it("an explicit choice ignores the key", () => {
    expect(sttSpec("openai", "parakeet:v3", false)).toBeNull();
    expect(sttSpec("device", "parakeet:v3", true)).toBe("parakeet:v3");
    expect(sttSpec("whisper-server", "parakeet:v3", true)).toBe("whisper-local");
  });

  it("an unknown model falls back to the default", () => {
    expect(sttSpec("device", "--evil", false)).toBe(DEFAULT_SPEECH_MODEL);
  });

  it("only known values become serve arguments", () => {
    expect(voiceServeArguments(null, "")).toEqual([]);
    expect(voiceServeArguments("parakeet:v3", "hi")).toEqual(["--stt", "parakeet:v3", "--stt-language", "hi"]);
    expect(voiceServeArguments("whisper-local", "")).toEqual(["--stt", "whisper-local"]);
    expect(voiceServeArguments("--provider x", "--x")).toEqual([]);
  });
});

describe("voice settings on disk", () => {
  it("defaults to Automatic with the default model", () => {
    const s = sanitizeSettings({});
    expect(s.voiceEngine).toBe("auto");
    expect(s.speechModel).toBe(DEFAULT_SPEECH_MODEL);
  });

  it("the old Whisper-server switch becomes that engine", () => {
    expect(sanitizeSettings({ voiceLocal: true }).voiceEngine).toBe("whisper-server");
    expect(sanitizeSettings({ voiceLocal: false }).voiceEngine).toBe("auto");
    expect(sanitizeSettings({ voiceLocal: true, voiceEngine: "device" }).voiceEngine).toBe("device");
  });

  it("bad values fall back", () => {
    const s = sanitizeSettings({ voiceEngine: "cloud", speechModel: "canary:180m-flash" });
    expect(s.voiceEngine).toBe("auto");
    expect(s.speechModel).toBe(DEFAULT_SPEECH_MODEL);
  });
});

describe("reading the brain's speech-model output", () => {
  it("status", () => {
    expect(parseStatus("parakeet:v3 missing\ncanary:180m-flash ready\nwhisper:small ready\r\nwhisper:turbo missing\n")).toEqual({
      runtime: "ok",
      ready: ["whisper:small"],
    });
    expect(parseStatus("needs-runtime\nparakeet:v3 missing\n").runtime).toBe("missing");
    expect(parseStatus("unavailable\n")).toEqual({ runtime: "unavailable", ready: [] });
  });

  it("install lines", () => {
    expect(parseInstallLine("progress 0.42")).toEqual({ progress: 0.42 });
    expect(parseInstallLine("progress 1.00\r")).toEqual({ progress: 1 });
    expect(parseInstallLine("ready")).toEqual({ done: true });
    expect(parseInstallLine("error Download failed (ConnectError). Check your connection and try again.")).toEqual({
      error: "Download failed (ConnectError). Check your connection and try again.",
    });
    expect(parseInstallLine("something else")).toBeNull();
  });
});

describe("DeepInfra", async () => {
  const { brainKeyAccounts, providerSpec, providerNamed, DEEPINFRA_STT, KEY_ACCOUNTS } = await import("../src/shared/providers");

  it("is a model provider with its own key", () => {
    expect(providerNamed("DeepInfra").keyAccount).toBe("DEEPINFRA_API_KEY");
    expect(KEY_ACCOUNTS).toContain("DEEPINFRA_API_KEY");
    expect(providerSpec("DeepInfra", "")).toBe("deepinfra:Qwen/Qwen3.5-35B-A3B");
    expect(providerSpec("DeepInfra", "google/gemma-4-31B-it")).toBe("deepinfra:google/gemma-4-31B-it");
    expect(sanitizeSettings({ provider: "DeepInfra" }).provider).toBe("DeepInfra");
  });

  it("is a speech-to-text choice, and its key reaches the brain only when used", () => {
    expect(sttSpec("deepinfra", "parakeet:v3", false)).toBe(DEEPINFRA_STT);
    expect(voiceServeArguments(DEEPINFRA_STT, "")).toEqual(["--stt", DEEPINFRA_STT]);
    expect(brainKeyAccounts("Local", DEEPINFRA_STT)).toContain("DEEPINFRA_API_KEY");
    expect(brainKeyAccounts("Local", null)).not.toContain("DEEPINFRA_API_KEY");
    expect(brainKeyAccounts("DeepInfra")).toContain("DEEPINFRA_API_KEY");
  });
});
