// Canonical key names (src/gorilla/act/keys.py). The brain checks lines with
// these names; every injector maps them to its OS codes. `cmd` is the Windows
// or Super key on Windows and Linux, `option` is Alt.

import type { Platform } from "./protocol";

export const KEY_NAMES: ReadonlySet<string> = new Set([
  ..."abcdefghijklmnopqrstuvwxyz",
  ..."0123456789",
  "=", "+", "-", "]", "[", "'", ";", "\\", ",", "/", ".", "`",
  "return", "tab", "space", "delete", "escape", "forwarddelete", "home", "end", "pageup", "pagedown",
  "left", "right", "down", "up", "help", "capslock",
  "f1", "f2", "f3", "f4", "f5", "f6", "f7", "f8", "f9", "f10", "f11", "f12",
  "volumeup", "volumedown", "mute",
  "cmd", "shift", "option", "control", "fn", "rightcmd", "rightshift", "rightoption", "rightcontrol",
]);

const ALIASES: Readonly<Record<string, string>> = {
  command: "cmd", meta: "cmd", super: "cmd", win: "cmd", "⌘": "cmd",
  rightwin: "rightcmd", rightalt: "rightoption", rightctrl: "rightcontrol",
  alt: "option", opt: "option", "⌥": "option",
  ctrl: "control", ctl: "control", "⌃": "control", "⇧": "shift",
  enter: "return", ret: "return", "↩": "return",
  esc: "escape", backspace: "delete", bksp: "delete", del: "forwarddelete",
  pgup: "pageup", pgdn: "pagedown", page_up: "pageup", page_down: "pagedown",
  arrowleft: "left", arrowright: "right", arrowup: "up", arrowdown: "down",
  spacebar: "space", minus: "-", equal: "=", equals: "=", comma: ",", period: ".",
  slash: "/", backslash: "\\", semicolon: ";", quote: "'", backtick: "`", grave: "`", plus: "+",
};

export const MODIFIERS: ReadonlySet<string> = new Set([
  "shift", "control", "option", "cmd", "fn", "rightshift", "rightcontrol", "rightoption", "rightcmd",
]);

/**
 * The canonical key name, or null if unknown. `platform` is the brain's OS:
 * on Windows the literal "Delete" key is forward delete (keys.py), while
 * Backspace stays "delete".
 */
export function normalizeKey(name: string, platform: Platform): string | null {
  const k = name.trim().toLowerCase();
  if (k.length === 0) return null;
  if ([...k].length === 1 && KEY_NAMES.has(k)) return k;
  if (platform === "windows" && k === "delete") return "forwarddelete";
  const c = ALIASES[k] ?? k;
  return KEY_NAMES.has(c) ? c : null;
}
