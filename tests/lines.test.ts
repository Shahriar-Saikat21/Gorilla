// The command grammar must mean here exactly what the brain means by it.
import { describe, expect, it } from "vitest";
import { MAX_TYPE_CHARS, linePoint, parseLine, postsInput, roundHalfEven } from "@shared/lines";

describe("parseLine", () => {
  it("parses the demo script and elements", () => {
    expect(parseLine("move 640 360")).toEqual({ kind: "move", x: 640, y: 360 });
    expect(parseLine("click 640 360 right x2")).toEqual({ kind: "click", x: 640, y: 360, button: "right", count: 2 });
    expect(parseLine('type "hello \\"you\\"\\n"')).toEqual({ kind: "type", text: 'hello "you"\n' });
    expect(parseLine("press cmd+Space")).toEqual({ kind: "press", keys: ["cmd", "space"] });
    expect(parseLine("press #3")).toEqual({ kind: "pressElement", n: 3 });
    expect(parseLine("click #3")).toEqual({ kind: "pressElement", n: 3 });
    expect(parseLine('type #2 "Jev"')).toEqual({ kind: "typeElement", n: 2, text: "Jev" });
    expect(parseLine("focus #9")).toEqual({ kind: "focusElement", n: 9 });
    expect(parseLine('say "This is a dry run."')).toEqual({ kind: "noInput", verb: "say" });
    expect(linePoint(parseLine("drag 1 2 3 4"))).toEqual([1, 2]);
    expect(parseLine("hold Control")).toEqual({ kind: "hold", key: "control" });
    expect(parseLine("hold mouse")).toEqual({ kind: "hold", key: "mouse_left" });
    expect(parseLine("hold mouse right")).toEqual({ kind: "hold", key: "mouse_right" });
    expect(parseLine("release mouse")).toEqual({ kind: "release", key: "mouse_left" });
    expect(parseLine("release all")).toEqual({ kind: "release", key: "all" });
  });

  it("reads lines as models write them", () => {
    const click = (x: number, y: number, button: string) => ({ kind: "click", x, y, button, count: 1 });
    expect(parseLine("CLICK 10, 20")).toEqual(click(10, 20, "left"));
    expect(parseLine("click 10.6 20.5")).toEqual(click(11, 20, "left")); // half to even
    expect(parseLine("right_click 3 4")).toEqual(click(3, 4, "right"));
    expect(parseLine("double_click 3 4")).toEqual({ kind: "double", x: 3, y: 4 });
    expect(parseLine("hover 3 4")).toEqual({ kind: "move", x: 3, y: 4 });
    expect(parseLine("sleep 250 ms")).toEqual({ kind: "wait", ms: 250 });
    for (const [line, keys] of [
      ["hotkey ctrl + t", ["ctrl", "t"]],
      ["press cmd++", ["cmd", "+"]],
      ["press cmd+,", ["cmd", ","]],
    ] as const) {
      expect(parseLine(line)).toEqual({ kind: "press", keys });
    }
    for (const [line, text] of [
      ["type hello", "hello"],
      ["write 'hi'", "hi"],
      ['type: "a"', "a"],
      ['type "it\\\'s"', "it's"],
      ['type "C:\\dir"', "C:\\dir"],
      ['type "a" b', '"a" b'],
    ] as const) {
      expect(parseLine(line), line).toEqual({ kind: "type", text });
    }
  });

  it("parses open, copy and draw lines", () => {
    const open = parseLine('open "Notepad"');
    expect(open).toEqual({ kind: "open", target: "Notepad" });
    expect(postsInput(open)).toBe(true);
    expect(parseLine("copy 1 2 30 40")).toEqual({ kind: "copy", x: 1, y: 2, w: 30, h: 40 });
    const circle = parseLine('circle 10 20 30 "here"');
    expect(circle.kind).toBe("draw");
    expect(postsInput(circle)).toBe(false);
    expect(postsInput(parseLine("wait 10"))).toBe(false);
  });

  it("rejects malformed lines", () => {
    for (const bad of [
      "",
      "click",
      "click 1",
      "click 1 2 sideways",
      "click 1 2 x9",
      "click 1e3 2",
      "click1 2",
      'type "cut off',
      'type ""',
      "press",
      "press a++b",
      "press +",
      "focus 3",
      "press #0",
      "press #3 x2",
      "right_click #3",
      "type #2 hello",
      "hold mouse sideways",
      "wait 99999",
      "scroll 0 0 0 2147483648",
      'open ""',
      'open "a\nb"',
      "rm -rf /",
      "copy 1 2 0 4",
    ]) {
      expect(() => parseLine(bad), bad).toThrow();
    }
    expect(() => parseLine(`type "${"a".repeat(MAX_TYPE_CHARS + 1)}"`)).toThrow();
  });

  it("rounds half to even like Python", () => {
    expect([0.5, 1.5, 2.5, -0.5, -1.5, -2.5, 2.4, 2.6].map(roundHalfEven)).toEqual([0, 2, 2, 0, -2, -2, 2, 3]);
  });
});
