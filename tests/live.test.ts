import { describe, expect, it } from "vitest";
import { KEY_ACCOUNTS, LIVE_ENGINES, brainKeyAccounts, liveEngine, liveSpec } from "../src/shared/providers";
import { sanitizeSettings } from "../src/shared/settings";
import { BaseInjector, PACES, TYPE_LINE_BUDGET_MS, typeGap, type Primitives } from "../src/main/input/base";

describe("Live mode settings", () => {
  it("names the brain's live provider, or nothing when off", () => {
    expect(liveSpec("off", "x")).toBeNull();
    expect(liveSpec("gemini-live", "")).toBe("gemini-live");
    expect(liveSpec("openai-realtime", " gpt-realtime-mini ")).toBe("openai-realtime:gpt-realtime-mini");
    expect(liveSpec("qwen", "")).toBe("qwen");
  });

  it("hands the brain the Live engine's key only when Live is chosen", () => {
    expect(KEY_ACCOUNTS).toEqual(expect.arrayContaining(["GEMINI_API_KEY", "DASHSCOPE_API_KEY", "DEEPINFRA_API_KEY"]));
    expect(brainKeyAccounts("DeepInfra", null, "qwen")).toContain("DASHSCOPE_API_KEY");
    expect(brainKeyAccounts("DeepInfra", null, "off")).not.toContain("DASHSCOPE_API_KEY");
    expect(brainKeyAccounts("DeepInfra", null, "gemini-live")).toContain("GEMINI_API_KEY");
    expect(liveEngine("nope").id).toBe("off");
    expect(LIVE_ENGINES[0]!.id).toBe("off");
  });

  it("keeps unknown or unsafe values out of settings", () => {
    const s = sanitizeSettings({ liveEngine: "skynet", liveModel: "a b;rm", actionSpeed: "ludicrous", customInstructions: "x".repeat(5000) });
    expect(s.liveEngine).toBe("off");
    expect(s.liveModel).toBe("");
    expect(s.actionSpeed).toBe("balanced");
    expect(s.customInstructions).toBe("");
    const ok = sanitizeSettings({ liveEngine: "gemini-live", liveModel: "gemini-4-live", actionSpeed: "deliberate", customInstructions: "Use Outlook." });
    expect([ok.liveEngine, ok.liveModel, ok.actionSpeed, ok.customInstructions]).toEqual(["gemini-live", "gemini-4-live", "deliberate", "Use Outlook."]);
  });
});

describe("Action speed", () => {
  function fake(): { prim: Primitives; log: string[] } {
    const log: string[] = [];
    const prim: Primitives = {
      move: (x, y) => log.push(`move ${Math.round(x)} ${Math.round(y)}`),
      button: (b, down) => log.push(`${down ? "down" : "up"} ${b}`),
      scroll: () => log.push("scroll"),
      key: (k, d) => log.push(`key ${k} ${d}`),
      char: (c) => log.push(`char ${c}`),
    };
    return { prim, log };
  }
  const click = (x: number, y: number) =>
    [
      { t: "move", x, y },
      { t: "down", button: "left", clicks: 1 },
      { t: "up", button: "left", clicks: 1 },
    ] as const;

  it("Deliberate glides to the target and waits before pressing", async () => {
    const { prim, log } = fake();
    const inj = new BaseInjector("test", prim, null);
    inj.setPace("deliberate");
    await inj.post([...click(0, 0)], () => null);
    log.length = 0;
    const t0 = Date.now();
    await inj.post([...click(300, 120)], () => null);
    const moves = log.filter((l) => l.startsWith("move"));
    expect(moves.length).toBeGreaterThan(5);
    expect(moves.at(-1)).toBe("move 300 120");
    expect(Date.now() - t0).toBeGreaterThanOrEqual(PACES.deliberate.beforePressMs + PACES.deliberate.glideMs - 60);
  });

  it("types slowly when Deliberate, but a long line still fits the brain's wait", () => {
    expect(typeGap(PACES.deliberate, 20)).toBe(PACES.deliberate.typeMs);
    expect(typeGap(PACES.deliberate, 1000) * 999).toBeLessThanOrEqual(TYPE_LINE_BUDGET_MS);
    for (const p of Object.values(PACES)) expect(typeGap(p, 1000)).toBeGreaterThanOrEqual(12);
    expect(typeGap(PACES.fast, 1)).toBe(0);
  });

  it("Fast jumps straight there and never glides while drawing", async () => {
    const { prim, log } = fake();
    const inj = new BaseInjector("test", prim, null);
    inj.setPace("fast");
    await inj.post([...click(10, 10), ...click(400, 400)], () => null);
    expect(log.filter((l) => l.startsWith("move"))).toEqual(["move 10 10", "move 400 400"]);
    inj.setPace("deliberate");
    log.length = 0;
    await inj.post(
      [
        { t: "move", x: 0, y: 0 },
        { t: "down", button: "left", clicks: 1 },
        { t: "move", x: 50, y: 50 },
        { t: "up", button: "left", clicks: 1 },
      ],
      () => null,
    );
    // The stroke while the button is down goes straight, as drawn.
    const afterDown = log.slice(log.indexOf("down left") + 1);
    expect(afterDown.filter((l) => l.startsWith("move"))).toEqual(["move 50 50"]);
  });
});
