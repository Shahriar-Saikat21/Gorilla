import { describe, expect, it } from "vitest";
import { inkToDraw, parseDraw } from "@shared/draw";
import { normalizeKey } from "@shared/keys";
import { parseLine } from "@shared/lines";
import { Held, describeEvent, planLine, scrollLines, toGlobal, type Mapping } from "@shared/plan";
import { MediaKind, decodeMedia, encodeMedia, parseBrainEvent } from "@shared/protocol";
import { brainKeyAccounts, effectiveMode, localEndpoint, providerSpec, redact, validBrainUrl } from "@shared/providers";
import { InputArbiter, checkMode } from "@shared/safety";
import { DEFAULT_SETTINGS, parseTalkShortcut, sanitizeSettings } from "@shared/settings";

const MAP: Mapping = { region: [100, 50, 640, 400], frame: [1280, 800] };
const plan = (l: string, m: Mapping | null = MAP) => planLine(parseLine(l), m, "windows");

describe("plan", () => {
  it("maps frame pixels into the region", () => {
    expect(toGlobal(MAP, 0, 0)).toEqual([100.25, 50.25]);
    expect(toGlobal(MAP, 1279, 799)).toEqual([739.75, 449.75]);
    expect(() => toGlobal(MAP, 1280, 0)).toThrow();
    expect(() => toGlobal(MAP, -1, 0)).toThrow();
  });

  it("plans clicks, combos and text without logging the text", () => {
    expect(plan("click 640 360").map(describeEvent)).toEqual(["mouse_move 420.2 230.2", "mouse_down left", "mouse_up left"]);
    expect(plan("press ctrl+shift+t").map(describeEvent)).toEqual([
      "key_down control",
      "key_down shift",
      "key_down t",
      "key_up t",
      "key_up shift",
      "key_up control",
    ]);
    expect(describeEvent(plan('type "secret words"')[0]!)).toBe("unicode 12 chars");
    expect(() => plan("click 5000 5")).toThrow();
    expect(() => plan("click 5 5", null)).toThrow("no_frame_mapping");
    expect(() => plan("press hyper+t")).toThrow("unknown key");
  });

  it("scrolls like the brain's executor: pixels down are wheel lines down", () => {
    expect(scrollLines(120)).toBe(-3);
    expect(scrollLines(-120)).toBe(3);
    expect(scrollLines(5)).toBe(-1);
    expect(scrollLines(0)).toBe(0);
    expect(plan("scroll 10 10 0 400").at(-1)).toEqual({ t: "scroll", dx: 0, dy: -10 });
    expect(() => plan("scroll 10 10 0 100000")).toThrow();
  });

  it("drags in steps and lets go where the button went down on a stop", () => {
    const d = plan("drag 0 0 100 100");
    expect(d[1]).toEqual({ t: "down", button: "left", clicks: 1 });
    expect(d.at(-1)).toEqual({ t: "up", button: "left", clicks: 1 });
    const h = new Held();
    for (const l of ["move 10 72", "hold mouse", "move 70 74"]) for (const e of plan(l)) h.apply(e);
    const [bx, by] = toGlobal(MAP, 10, 72);
    expect(h.letGoEvents()).toEqual([{ t: "move", x: bx, y: by }, { t: "up", button: "left", clicks: 1 }]);
    expect(h.releaseEvents()).toEqual([{ t: "up", button: "left", clicks: 1 }]);
  });

  it("tracks holds and releases in reverse", () => {
    const h = new Held();
    for (const l of ["hold control", "hold shift", "press a", "hold mouse", "hold mouse right", "release mouse right"]) {
      for (const e of plan(l)) h.apply(e);
    }
    expect(h.names()).toEqual(["control", "shift", "mouse_left"]);
    expect(plan("release all")).toEqual([]);
    expect(h.releaseEvents()).toEqual([
      { t: "up", button: "left", clicks: 1 },
      { t: "keyUp", key: "shift" },
      { t: "keyUp", key: "control" },
    ]);
  });
});

describe("keys", () => {
  it("normalizes aliases per platform", () => {
    expect(normalizeKey("Ctrl", "windows")).toBe("control");
    expect(normalizeKey("win", "windows")).toBe("cmd");
    expect(normalizeKey("Enter", "linux")).toBe("return");
    expect(normalizeKey("delete", "windows")).toBe("forwarddelete");
    expect(normalizeKey("delete", "macos")).toBe("delete");
    expect(normalizeKey("backspace", "windows")).toBe("delete");
    expect(normalizeKey("+", "windows")).toBe("+");
    expect(normalizeKey("hyper", "windows")).toBeNull();
  });
});

describe("safety", () => {
  it("Esc twice within a second kills, agent input is ignored", () => {
    const a = new InputArbiter();
    const esc = (t: number) => ({ kind: "keyDown" as const, escape: true, t });
    expect(a.observe(esc(0), false)).toBe("ignore");
    expect(a.observe(esc(1.5), false)).toBe("ignore");
    expect(a.observe(esc(2.2), true)).toBe("killAll");
    const b = new InputArbiter();
    expect(b.observe({ kind: "mouseDown", agent: true, t: 0 }, true)).toBe("ignore");
    expect(b.observe({ kind: "mouseDown", t: 0.1 }, true)).toBe("interrupt");
    expect(b.observe({ kind: "keyDown", t: 0.2 }, false)).toBe("ignore");
    expect(b.observe({ kind: "mouseMove", t: 1.0 }, true)).toBe("ignore");
    expect(b.observe({ kind: "mouseMove", t: 1.1 }, true)).toBe("ignore");
    expect(b.observe({ kind: "mouseMove", t: 1.2 }, true)).toBe("interrupt");
  });

  it("modes gate commands", () => {
    expect(() => checkMode("dry-run", "dry-run", false, false)).not.toThrow();
    expect(() => checkMode("dry-run", "drive", true, true)).toThrow();
    expect(() => checkMode("background", undefined, false, false)).toThrow("no_target_app");
    expect(() => checkMode("drive", undefined, false, true)).toThrow("consent");
    expect(() => checkMode("drive", undefined, true, false)).not.toThrow();
    expect(() => checkMode("guide", undefined, true, true)).toThrow("guide");
  });
});

describe("protocol", () => {
  it("media frames match Python's struct.pack('>BdI')", () => {
    const f = encodeMedia(MediaKind.ScreenFrame, 0.5, 17, new TextEncoder().encode("jpeg"));
    expect([...f.slice(0, 13)]).toEqual([1, 0x3f, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 17]);
    const d = decodeMedia(f);
    expect([d.kind, d.ts, d.seq, new TextDecoder().decode(d.payload)]).toEqual([1, 0.5, 17, "jpeg"]);
    expect(() => decodeMedia(f.slice(0, 5))).toThrow();
    expect(() => decodeMedia(encodeMedia(MediaKind.VoiceOut, NaN, 1, new Uint8Array()))).not.toThrow(); // NaN is clamped to 0 on encode
  });

  it("parses brain events and ignores unknown ones", () => {
    expect(parseBrainEvent('{"type":"say","id":"1","session":"s","ts":1,"data":{"text":"hi"}}')).toEqual({ type: "say", data: { text: "hi" } });
    expect(parseBrainEvent('{"type":"future.thing","data":{}}')).toBeNull();
    expect(() => parseBrainEvent("[]")).toThrow();
    expect(() => parseBrainEvent('{"type":"computer.commands","data":{"cmds":[{"line":1}]}}')).toThrow();
  });
});

describe("draw", () => {
  it("parses v1 draw lines with labels and colors", () => {
    expect(parseDraw("circle", '10 20 30 "Save" color=blue').shape).toEqual({ kind: "circle", x: 10, y: 20, r: 30, label: "Save" });
    expect(parseDraw("circle", "10 20 30 blue").color).toBe("#0a84ff");
    expect(parseDraw("highlight", "1 2 3 4").shape.kind).toBe("rect");
    expect(parseDraw("clear", "").shape.kind).toBe("clear");
    expect(parseDraw("arrow", '1 2 3 4 "go" @a keep')).toMatchObject({ keep: true, id: "a" });
    expect(() => parseDraw("circle", "1 2")).toThrow();
    expect(() => parseDraw("pen", "1 2 3 4")).toThrow();
    expect(inkToDraw({ shape: "rect", params: { x: 1, y: 2, w: 3, h: 4 }, color: "#4285ff" })?.color).toBe("#4285ff");
    expect(inkToDraw({ shape: "rect", params: { x: 1 } })).toBeNull();
  });
});

describe("providers and settings", () => {
  it("builds specs and modes", () => {
    expect(providerSpec("OpenRouter", "")).toBe("openrouter:google/gemini-3.1-flash-lite");
    expect(providerSpec("Anthropic", " claude-x ")).toBe("anthropic:claude-x");
    expect(effectiveMode("drive", "Demo", true)).toBe("dry-run");
    expect(effectiveMode("guide", "Demo", true)).toBe("guide");
    expect(effectiveMode("drive", "OpenAI", false)).toBe("dry-run");
    expect(effectiveMode("drive", "OpenAI", true)).toBe("drive");
    expect(brainKeyAccounts("Anthropic")).toEqual(["ANTHROPIC_API_KEY", "OPENAI_API_KEY"]);
    expect(brainKeyAccounts("Demo")).toEqual(["OPENAI_API_KEY"]);
  });

  it("accepts loopback brains only", () => {
    expect(validBrainUrl("ws://127.0.0.1:8765/v1/session")).toBe(true);
    expect(validBrainUrl("ws://localhost:8765/v1/session")).toBe(true);
    expect(validBrainUrl("ws://[::1]:8765/v1/session")).toBe(true);
    expect(validBrainUrl("ws://10.0.0.2:8765/v1/session")).toBe(false);
    expect(validBrainUrl("wss://127.0.0.1:8765/v1/session")).toBe(false);
    expect(validBrainUrl("ws://127.0.0.1:8765/other")).toBe(false);
    expect(validBrainUrl("ws://user:pw@127.0.0.1:8765/v1/session")).toBe(false);
    expect(localEndpoint("ws://localhost:9000/v1/session")).toEqual({ host: "127.0.0.1", port: 9000 });
  });

  it("redacts secrets", () => {
    expect(redact("key sk-abcdefghijkl and Bearer abcdefgh123 ?api_key=zzz", ["mysecretvalue"])).toBe(
      "key [redacted] and Bearer [redacted] ?api_key=[redacted]",
    );
    expect(redact("x mysecretvalue y", ["mysecretvalue"])).toBe("x [redacted] y");
  });

  it("sanitizes settings field by field", () => {
    expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    const s = sanitizeSettings({ provider: "Nope", mode: "drive", brainUrl: "ws://8.8.8.8:1/v1/session", frameMaxWidth: 99, talkShortcut: "Ctrl+Space" });
    expect(s.provider).toBe("Demo");
    expect(s.mode).toBe("drive");
    expect(s.brainUrl).toBe(DEFAULT_SETTINGS.brainUrl);
    expect(s.frameMaxWidth).toBe(DEFAULT_SETTINGS.frameMaxWidth);
    expect(parseTalkShortcut("Ctrl+Space")).toEqual({ modifiers: ["ctrl"], key: "space" });
    expect(parseTalkShortcut("ctrl+alt+k")).toEqual({ modifiers: ["ctrl", "alt"], key: "k" });
    expect(parseTalkShortcut("Ctrl+Nope")).toBeNull();
  });
});
