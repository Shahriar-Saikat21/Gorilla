// Linux input on X11 through XTest (libXtst), loaded with koffi. Wayland
// compositors do not let one app post input into others without the
// RemoteDesktop portal, so Drive is offered on X11 sessions only.

import { loadKoffi } from "./koffi";
import type { Button } from "@shared/lines";
import type { Primitives } from "./base";

/** Canonical key names to X keysym names. */
const KEYSYM_NAMES: Readonly<Record<string, string>> = {
  "=": "equal", "+": "equal", "-": "minus", "[": "bracketleft", "]": "bracketright", "'": "apostrophe", ";": "semicolon",
  "\\": "backslash", ",": "comma", "/": "slash", ".": "period", "`": "grave",
  return: "Return", tab: "Tab", space: "space", delete: "BackSpace", escape: "Escape", forwarddelete: "Delete",
  home: "Home", end: "End", pageup: "Prior", pagedown: "Next", left: "Left", up: "Up", right: "Right", down: "Down",
  help: "Help", capslock: "Caps_Lock",
  volumeup: "XF86AudioRaiseVolume", volumedown: "XF86AudioLowerVolume", mute: "XF86AudioMute",
  cmd: "Super_L", shift: "Shift_L", option: "Alt_L", control: "Control_L",
  rightcmd: "Super_R", rightshift: "Shift_R", rightoption: "Alt_R", rightcontrol: "Control_R",
};

const MODIFIER_SYMS = ["Shift_L", "Shift_R", "Control_L", "Control_R", "Alt_L", "Alt_R", "Super_L", "Super_R"];

export function keysymName(name: string): string | null {
  if (/^[a-z0-9]$/u.test(name)) return name;
  if (/^f([1-9]|1[0-2])$/u.test(name)) return name.toUpperCase();
  return KEYSYM_NAMES[name] ?? null;
}

/** The keysym of a character: Latin-1 keysyms equal the code point, the rest are 0x01000000 + code point. */
export function charKeysym(cp: number): number {
  if ((cp >= 0x20 && cp <= 0x7e) || (cp >= 0xa0 && cp <= 0xff)) return cp;
  return 0x01000000 + cp;
}

export function waylandOnly(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.XDG_SESSION_TYPE === "wayland" || (!env.DISPLAY && !!env.WAYLAND_DISPLAY);
}

export function loadX11(toPhysical: (x: number, y: number) => [number, number]): Primitives {
  const koffi = loadKoffi();
  const x11 = koffi.load("libX11.so.6");
  const xtst = koffi.load("libXtst.so.6");
  const XOpenDisplay = x11.func("void *XOpenDisplay(const char *name)");
  const XCloseDisplay = x11.func("int XCloseDisplay(void *dpy)");
  const XFlush = x11.func("int XFlush(void *dpy)");
  const XSync = x11.func("int XSync(void *dpy, int discard)");
  const XStringToKeysym = x11.func("unsigned long XStringToKeysym(const char *s)");
  const XKeysymToKeycode = x11.func("uint8_t XKeysymToKeycode(void *dpy, unsigned long keysym)");
  const XDisplayKeycodes = x11.func("int XDisplayKeycodes(void *dpy, _Out_ int *min, _Out_ int *max)");
  const XGetKeyboardMapping = x11.func("void *XGetKeyboardMapping(void *dpy, uint8_t first, int count, _Out_ int *per)");
  const XChangeKeyboardMapping = x11.func("int XChangeKeyboardMapping(void *dpy, int first, int per, unsigned long *syms, int count)");
  const XQueryKeymap = x11.func("int XQueryKeymap(void *dpy, _Out_ uint8_t *keys)");
  const XFree = x11.func("int XFree(void *data)");
  const XTestFakeMotionEvent = xtst.func("int XTestFakeMotionEvent(void *dpy, int screen, int x, int y, unsigned long delay)");
  const XTestFakeButtonEvent = xtst.func("int XTestFakeButtonEvent(void *dpy, unsigned int button, int press, unsigned long delay)");
  const XTestFakeKeyEvent = xtst.func("int XTestFakeKeyEvent(void *dpy, unsigned int keycode, int press, unsigned long delay)");

  const dpy = XOpenDisplay(null);
  if (!dpy) throw new Error("cannot open the X display");

  const symsOf = (code: number): number[] => {
    const per = [0];
    const ptr = XGetKeyboardMapping(dpy, code, 1, per);
    if (!ptr) return [];
    try {
      return (koffi.decode(ptr, "unsigned long", per[0] ?? 0) as (number | bigint)[]).map(Number);
    } finally {
      XFree(ptr);
    }
  };
  const keycode = (sym: number): number => XKeysymToKeycode(dpy, sym) as number;
  const shiftCode = keycode(XStringToKeysym("Shift_L") as number);

  // A spare keycode (no symbols) for characters the layout does not have.
  let scratch = 0;
  {
    const min = [0];
    const max = [0];
    XDisplayKeycodes(dpy, min, max);
    for (let c = (max[0] ?? 255) - 1; c >= (min[0] ?? 8); c--) {
      if (symsOf(c).every((s) => s === 0)) {
        scratch = c;
        break;
      }
    }
  }
  let scratchUsed = false;

  const tap = (code: number, shift: boolean): void => {
    if (shift && shiftCode) XTestFakeKeyEvent(dpy, shiftCode, 1, 0);
    XTestFakeKeyEvent(dpy, code, 1, 0);
    XTestFakeKeyEvent(dpy, code, 0, 0);
    if (shift && shiftCode) XTestFakeKeyEvent(dpy, shiftCode, 0, 0);
  };

  const BUTTON: Record<Button, number> = { left: 1, middle: 2, right: 3 };

  return {
    move(x, y) {
      const [px, py] = toPhysical(x, y).map(Math.round) as [number, number];
      XTestFakeMotionEvent(dpy, -1, px, py, 0);
      XFlush(dpy);
    },
    button(b, down) {
      XTestFakeButtonEvent(dpy, BUTTON[b], down ? 1 : 0, 0);
      XFlush(dpy);
    },
    scroll(dx, dy) {
      const clicks = (n: number, pos: number, neg: number): void => {
        const button = n > 0 ? pos : neg;
        for (let i = 0; i < Math.abs(n); i++) {
          XTestFakeButtonEvent(dpy, button, 1, 0);
          XTestFakeButtonEvent(dpy, button, 0, 0);
        }
      };
      clicks(dy, 4, 5); // 4 up, 5 down
      clicks(dx, 6, 7); // 6 left, 7 right
      XFlush(dpy);
    },
    key(name, down) {
      const sym = keysymName(name);
      const code = sym ? keycode(XStringToKeysym(sym) as number) : 0;
      if (!code) throw new Error(`bad_command: the ${name} key is not available on this keyboard`);
      XTestFakeKeyEvent(dpy, code, down ? 1 : 0, 0);
      XFlush(dpy);
    },
    char(ch) {
      for (const c of ch) {
        const sym = charKeysym(c.codePointAt(0)!);
        const code = keycode(sym);
        if (code) {
          const syms = symsOf(code);
          if (syms[0] === sym) {
            tap(code, false);
            continue;
          }
          if (syms[1] === sym) {
            tap(code, true);
            continue;
          }
        }
        if (!scratch) throw new Error("bad_command: no free keycode to type this character");
        XChangeKeyboardMapping(dpy, scratch, 2, [sym, sym], 1);
        XSync(dpy, 0);
        scratchUsed = true;
        tap(scratch, false);
      }
      XSync(dpy, 0);
    },
    userModifiers(agentHolds) {
      const mine = new Set(agentHolds.map((k) => keysymName(k)).filter((s): s is string => s !== null));
      const keys = Buffer.alloc(32);
      XQueryKeymap(dpy, keys);
      return MODIFIER_SYMS.some((s) => {
        if (mine.has(s)) return false;
        const code = keycode(XStringToKeysym(s) as number);
        return code > 0 && ((keys[code >> 3] ?? 0) & (1 << (code & 7))) !== 0;
      });
    },
    dispose() {
      if (scratchUsed && scratch) {
        XChangeKeyboardMapping(dpy, scratch, 1, [0], 1);
        XSync(dpy, 0);
      }
      XCloseDisplay(dpy);
    },
  };
}
