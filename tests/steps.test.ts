import { describe, expect, it } from "vitest";
import { parseLine } from "../src/shared/lines";
import { describeStep, keyCap, shownText } from "../src/shared/steps";

const step = (l: string, mac = false) => describeStep(parseLine(l), mac);

describe("steps in plain words", () => {
  it("names mouse steps and where their effect goes", () => {
    expect(step("click 10 20")).toEqual({ action: "Clicking", keys: [], effect: "click" });
    expect(step("click 10 20 right")?.action).toBe("Right-clicking");
    expect(step("double 10 20")?.action).toBe("Double-clicking");
    expect(step("drag 1 2 3 4")).toMatchObject({ action: "Dragging", effect: "drag" });
    expect(step("scroll 10 20 0 5")?.action).toBe("Scrolling down");
    expect(step("scroll 10 20 0 -5")?.action).toBe("Scrolling up");
    expect(step("move 10 20")?.effect).toBe("move");
  });

  it("shows keys as keycaps, Mac symbols on a Mac", () => {
    expect(step("press ctrl+s")).toEqual({ action: "Pressing", keys: ["Ctrl", "S"], effect: "none" });
    expect(step("press cmd+shift+t", true)?.keys).toEqual(["⌘", "⇧", "T"]);
    expect(step("press return")?.keys).toEqual(["Enter"]);
    expect(step("hold shift")).toMatchObject({ action: "Holding", keys: ["Shift"] });
    expect(keyCap("f5", false)).toBe("F5");
    expect(keyCap("pagedown", false)).toBe("Page Down");
  });

  it("shows typed text on one short line", () => {
    expect(step('type "hello world"')?.action).toBe("Typing “hello world”");
    expect(shownText("a\\n  b", 40)).toBe("a\\n b");
    expect(shownText("x".repeat(60), 10)).toBe(`${"x".repeat(9)}…`);
    expect(step('open "Paint"')?.action).toBe("Opening Paint");
  });

  it("has nothing to show for steps that touch nothing", () => {
    expect(step("wait 500")).toBeNull();
    expect(step("say hi")).toBeNull();
  });
});

describe("confirmations in plain words", async () => {
  const { describeConfirm } = await import("../src/shared/steps");
  const c = (s: string) => describeConfirm(s, false, parseLine);

  it("words the step and shows its keys", () => {
    expect(c("press ctrl+return")).toEqual({ action: "Pressing", keys: ["Ctrl", "Enter"], target: null, held: [] });
  });

  it("names what the step lands on and what is held", () => {
    expect(c('press #3 (button "Post")').action).toBe('press #3 (button "Post")');
    expect(c('click 10 20 (button "Post") (held: shift, mouse_left)')).toEqual({ action: "Clicking", keys: [], target: 'button "Post"', held: ["Shift", "Mouse button"] });
    expect(c('type "hello (there)"').action).toBe("Typing “hello (there)”");
  });

  it("falls back to the line itself", () => {
    expect(c("frobnicate 1 2").action).toBe("frobnicate 1 2");
  });
});

describe("the confirmation sentence", async () => {
  const { confirmSentence, describeConfirm } = await import("../src/shared/steps");
  const say = (s: string) => confirmSentence(describeConfirm(s, false, parseLine));
  it("says what Gorilla will do, not what the user must press", () => {
    expect(say("press ctrl+return")).toBe("press Ctrl + Enter");
    expect(say('type "hello there"')).toBe("type “hello there”");
    expect(say('click 10 20 (button "Post")')).toBe('click on button "Post"');
    expect(say("hold mouse left (held: mouse_left)")).toBe("hold the mouse button down");
    expect(say("move 5 5 (held: mouse_left)")).toBe("move the mouse with the mouse button held down (drawing)");
    expect(say("press c (held: ctrl)")).toBe("press C while holding Ctrl");
    expect(say("frobnicate 1 2")).toBe("do this: frobnicate 1 2");
  });
});
