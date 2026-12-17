// Real input on Windows: moves the pointer and puts it back. Opt-in, since it
// touches the desktop: GORILLA_INPUT_TESTS=1 npx vitest run tests/input.win32.test.ts

import koffi from "koffi";
import { describe, expect, it } from "vitest";
import { createInput } from "../src/main/input";

const run = process.platform === "win32" && process.env.GORILLA_INPUT_TESTS === "1";

describe.skipIf(!run)("SendInput backend", () => {
  const user32 = koffi.load("user32.dll");
  const POINT = koffi.struct("T_POINT", { x: "long", y: "long" });
  const GetCursorPos = user32.func("bool __stdcall GetCursorPos(_Out_ T_POINT *p)");
  const SetCursorPos = user32.func("bool __stdcall SetCursorPos(int x, int y)");
  const cursor = (): { x: number; y: number } => {
    const p = { x: 0, y: 0 };
    GetCursorPos(p);
    return p;
  };

  it("moves the pointer exactly where asked, then a click-free drag path", async () => {
    const start = cursor();
    const logs: string[] = [];
    const { injector, frontmostApp } = createInput((x, y) => [x, y], (l) => logs.push(l));
    expect(injector.unavailable).toBeNull();
    expect(injector.name).toBe("sendinput");
    try {
      for (const [x, y] of [
        [200, 200],
        [333, 247],
        [10, 10],
      ] as const) {
        await injector.post([{ t: "move", x, y }], () => null);
        expect(cursor()).toEqual({ x, y });
      }
      // A stop request between events stops the batch.
      let n = 0;
      await expect(
        injector.post(
          [
            { t: "move", x: 50, y: 50 },
            { t: "move", x: 400, y: 400 },
          ],
          () => (n++ >= 1 ? "escape" : null),
        ),
      ).rejects.toThrow();
      expect(cursor()).toEqual({ x: 50, y: 50 });
      expect(typeof (frontmostApp() ?? "")).toBe("string");
      expect(logs).toEqual([]);
    } finally {
      SetCursorPos(start.x, start.y);
      injector.dispose();
    }
  });
});
