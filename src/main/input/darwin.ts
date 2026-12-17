// macOS input through Quartz event services (CoreGraphics), loaded with koffi.
// Needs the Accessibility permission. Global DIP points are Quartz global
// points (top-left of the main display), so no conversion is needed.
// Every event carries EVENT_TAG in kCGEventSourceUserData, so Gorilla's own input is recognisable.

import { loadKoffi } from "./koffi";
import type { Button } from "@shared/lines";
import type { Primitives } from "./base";
import { EVENT_TAG } from "./win32";

/** Canonical key names to macOS virtual key codes (ANSI layout, src/gorilla/act/keys.py). */
export const MAC_KEYS: Readonly<Record<string, number>> = {
  a: 0, s: 1, d: 2, f: 3, h: 4, g: 5, z: 6, x: 7, c: 8, v: 9, b: 11, q: 12, w: 13, e: 14, r: 15, y: 16, t: 17,
  o: 31, u: 32, i: 34, p: 35, l: 37, j: 38, k: 40, n: 45, m: 46,
  "1": 18, "2": 19, "3": 20, "4": 21, "6": 22, "5": 23, "9": 25, "7": 26, "8": 28, "0": 29,
  "=": 24, "+": 24, "-": 27, "]": 30, "[": 33, "'": 39, ";": 41, "\\": 42, ",": 43, "/": 44, ".": 47, "`": 50,
  return: 36, tab: 48, space: 49, delete: 51, escape: 53, forwarddelete: 117, home: 115, end: 119, pageup: 116, pagedown: 121,
  left: 123, right: 124, down: 125, up: 126, help: 114, capslock: 57,
  f1: 122, f2: 120, f3: 99, f4: 118, f5: 96, f6: 97, f7: 98, f8: 100, f9: 101, f10: 109, f11: 103, f12: 111,
  volumeup: 72, volumedown: 73, mute: 74,
  cmd: 55, shift: 56, option: 58, control: 59, fn: 63, rightcmd: 54, rightshift: 60, rightoption: 61, rightcontrol: 62,
};

const FLAGS: Readonly<Record<string, bigint>> = {
  shift: 0x00020000n, rightshift: 0x00020000n,
  control: 0x00040000n, rightcontrol: 0x00040000n,
  option: 0x00080000n, rightoption: 0x00080000n,
  cmd: 0x00100000n, rightcmd: 0x00100000n,
  fn: 0x00800000n,
};

export function loadDarwin(): Primitives {
  const koffi = loadKoffi();
  const cg = koffi.load("/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices");
  const cf = koffi.load("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation");
  const CGPoint = koffi.struct("FF_CGPoint", { x: "double", y: "double" });

  const CGEventSourceCreate = cg.func("void *CGEventSourceCreate(int32_t stateID)");
  const CGEventCreateMouseEvent = cg.func("void *CGEventCreateMouseEvent(void *source, uint32_t type, FF_CGPoint pos, uint32_t button)");
  const CGEventCreateKeyboardEvent = cg.func("void *CGEventCreateKeyboardEvent(void *source, uint16_t key, bool down)");
  const CGEventCreateScrollWheelEvent2 = cg.func(
    "void *CGEventCreateScrollWheelEvent2(void *source, uint32_t units, uint32_t count, int32_t w1, int32_t w2, int32_t w3)",
  );
  const CGEventSetIntegerValueField = cg.func("void CGEventSetIntegerValueField(void *ev, uint32_t field, int64_t value)");
  const CGEventSetFlags = cg.func("void CGEventSetFlags(void *ev, uint64_t flags)");
  const CGEventKeyboardSetUnicodeString = cg.func("void CGEventKeyboardSetUnicodeString(void *ev, unsigned long len, const uint16_t *str)");
  const CGEventPost = cg.func("void CGEventPost(uint32_t tap, void *ev)");
  const CGEventSourceFlagsState = cg.func("uint64_t CGEventSourceFlagsState(int32_t stateID)");
  const CFRelease = cf.func("void CFRelease(void *cf)");

  const HID_STATE = 1; // kCGEventSourceStateHIDSystemState
  const source = CGEventSourceCreate(HID_STATE);
  const buttonsDown = new Set<Button>();
  const keysDown = new Set<string>();
  let at = { x: 0, y: 0 };

  const post = (ev: unknown): void => {
    if (!ev) throw new Error("macOS refused to create the event (is Accessibility allowed for Gorilla?)");
    CGEventSetIntegerValueField(ev, 42 /* kCGEventSourceUserData */, EVENT_TAG);
    CGEventPost(0 /* kCGHIDEventTap */, ev);
    CFRelease(ev);
  };
  const flags = (): bigint => [...keysDown].reduce((f, k) => f | (FLAGS[k] ?? 0n), 0n);

  const CG_BUTTON: Record<Button, number> = { left: 0, right: 1, middle: 2 };
  const DOWN: Record<Button, number> = { left: 1, right: 3, middle: 25 };
  const UP: Record<Button, number> = { left: 2, right: 4, middle: 26 };
  const DRAG: Record<Button, number> = { left: 6, right: 7, middle: 27 };

  return {
    move(x, y) {
      at = { x, y };
      const held = [...buttonsDown][0];
      const type = held ? DRAG[held] : 5; // kCGEventMouseMoved
      const ev = CGEventCreateMouseEvent(source, type, at, held ? CG_BUTTON[held] : 0);
      CGEventSetFlags(ev, flags());
      post(ev);
    },
    button(b, down, clicks) {
      const ev = CGEventCreateMouseEvent(source, down ? DOWN[b] : UP[b], at, CG_BUTTON[b]);
      CGEventSetIntegerValueField(ev, 1 /* kCGMouseEventClickState */, Math.max(1, clicks));
      CGEventSetFlags(ev, flags());
      post(ev);
      if (down) buttonsDown.add(b);
      else buttonsDown.delete(b);
    },
    scroll(dx, dy) {
      post(CGEventCreateScrollWheelEvent2(source, 1 /* line */, 2, dy, dx, 0));
    },
    key(name, down) {
      const code = MAC_KEYS[name];
      if (code === undefined) throw new Error(`bad_command: the ${name} key is not available on macOS`);
      if (down) keysDown.add(name);
      else keysDown.delete(name);
      const ev = CGEventCreateKeyboardEvent(source, code, down);
      CGEventSetFlags(ev, flags());
      post(ev);
    },
    char(ch) {
      const units = Array.from({ length: ch.length }, (_, i) => ch.charCodeAt(i));
      for (const down of [true, false]) {
        const ev = CGEventCreateKeyboardEvent(source, 0, down);
        CGEventKeyboardSetUnicodeString(ev, units.length, units);
        CGEventSetFlags(ev, 0n);
        post(ev);
      }
    },
    userModifiers(agentHolds) {
      const mine = agentHolds.reduce((f, k) => f | (FLAGS[k] ?? 0n), 0n);
      const now = BigInt(CGEventSourceFlagsState(HID_STATE) as number | bigint);
      const watched = 0x00020000n | 0x00040000n | 0x00080000n | 0x00100000n;
      return ((now & watched) & ~mine) !== 0n;
    },
    dispose() {
      if (source) CFRelease(source);
    },
  };
}
