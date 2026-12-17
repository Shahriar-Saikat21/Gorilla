/**
 * One agent step in plain words, for the on-screen status card and the
 * pointer effects: "Clicking", "Typing “hello”", keycaps for Ctrl+S.
 */
import type { Line } from "./lines";

export interface StepView {
  /** What Gorilla does now, in words. */
  action: string;
  /** Keys pressed or held, as keycaps ("Ctrl", "S"). */
  keys: string[];
  /** Where the pointer effect goes: a click ring, a drag line, or none. */
  effect: "click" | "drag" | "scroll" | "move" | "none";
}

const MAC_KEYS: Record<string, string> = { cmd: "⌘", command: "⌘", super: "⌘", meta: "⌘", ctrl: "⌃", control: "⌃", alt: "⌥", option: "⌥", opt: "⌥", shift: "⇧" };
const KEYS: Record<string, string> = {
  ctrl: "Ctrl",
  control: "Ctrl",
  alt: "Alt",
  option: "Alt",
  opt: "Alt",
  shift: "Shift",
  cmd: "Win",
  command: "Win",
  super: "Win",
  meta: "Win",
  win: "Win",
  return: "Enter",
  enter: "Enter",
  esc: "Esc",
  escape: "Esc",
  tab: "Tab",
  space: "Space",
  backspace: "Backspace",
  delete: "Delete",
  del: "Delete",
  up: "↑",
  down: "↓",
  left: "←",
  right: "→",
  pageup: "Page Up",
  pagedown: "Page Down",
  home: "Home",
  end: "End",
  capslock: "Caps Lock",
};

/** A key as printed on a keycap: "ctrl" -> "Ctrl" (⌃ on a Mac), "s" -> "S", "f5" -> "F5". */
export function keyCap(key: string, mac: boolean): string {
  const k = key.trim().toLowerCase();
  if (mac && MAC_KEYS[k]) return MAC_KEYS[k]!;
  if (KEYS[k]) return KEYS[k]!;
  if (/^f\d{1,2}$/u.test(k)) return k.toUpperCase();
  return k.length === 1 ? k.toUpperCase() : k.charAt(0).toUpperCase() + k.slice(1);
}

/** Text shown on screen while it is typed: one line, at most `max` characters. */
export function shownText(text: string, max = 40): string {
  const one = text.replace(/\s+/gu, " ").trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
}

export function describeStep(line: Line, mac: boolean): StepView | null {
  switch (line.kind) {
    case "move":
      return { action: "Moving the pointer", keys: [], effect: "move" };
    case "click": {
      const what = line.count >= 3 ? "Triple-clicking" : line.count === 2 ? "Double-clicking" : line.button === "right" ? "Right-clicking" : line.button === "middle" ? "Middle-clicking" : "Clicking";
      return { action: what, keys: [], effect: "click" };
    }
    case "double":
      return { action: "Double-clicking", keys: [], effect: "click" };
    case "drag":
      return { action: "Dragging", keys: [], effect: "drag" };
    case "scroll": {
      const dir = Math.abs(line.dy) >= Math.abs(line.dx) ? (line.dy > 0 ? "down" : "up") : line.dx > 0 ? "right" : "left";
      return { action: `Scrolling ${dir}`, keys: [], effect: "scroll" };
    }
    case "type": {
      const t = shownText(line.text);
      return { action: t ? `Typing “${t}”` : "Typing", keys: [], effect: "none" };
    }
    case "press":
      return { action: "Pressing", keys: line.keys.map((k) => keyCap(k, mac)), effect: "none" };
    case "hold":
      if (line.key.toLowerCase().startsWith("mouse")) return { action: "Holding the mouse button down", keys: [], effect: "none" };
      return { action: "Holding", keys: [keyCap(line.key, mac)], effect: "none" };
    case "release":
      if (line.key === "all") return { action: "Letting go of all keys", keys: [], effect: "none" };
      if (line.key.toLowerCase().startsWith("mouse")) return { action: "Letting go of the mouse button", keys: [], effect: "none" };
      return { action: "Letting go of", keys: [keyCap(line.key, mac)], effect: "none" };
    case "open":
      return { action: `Opening ${shownText(line.target, 32)}`, keys: [], effect: "none" };
    case "copy":
      return { action: "Copying an image", keys: [], effect: "none" };
    default:
      return null;
  }
}

export interface ConfirmStep {
  /** The step in words ("Pressing", "Typing “hi”"), or the raw line when it is not one Gorilla can word. */
  action: string;
  keys: string[];
  /** What the step lands on ("button “Post”"), when the brain named it. */
  target: string | null;
  /** Keys or buttons held while it runs. */
  held: string[];
}

/**
 * A confirmation's summary in plain words. The brain sends the command line,
 * then what it lands on in parentheses, then the keys held:
 * `press ctrl+return (button "Post") (held: shift)`.
 */
export function describeConfirm(summary: string, mac: boolean, parse: (line: string) => Line): ConfirmStep {
  let rest = summary.trim();
  let held: string[] = [];
  const h = /\s*\(held: ([^)]*)\)$/u.exec(rest);
  if (h) {
    held = h[1]!
      .split(",")
      .map((k) => k.trim())
      .filter(Boolean)
      .map((k) => (k.startsWith("mouse") ? "Mouse button" : keyCap(k, mac)));
    rest = rest.slice(0, h.index).trim();
  }
  const tryLine = (line: string): StepView | null => {
    try {
      return describeStep(parse(line), mac);
    } catch {
      return null;
    }
  };
  let view = tryLine(rest);
  let target: string | null = null;
  if (!view) {
    const open = rest.lastIndexOf(" (");
    if (open > 0 && rest.endsWith(")")) {
      view = tryLine(rest.slice(0, open));
      if (view) target = rest.slice(open + 2, -1).trim() || null;
    }
  }
  if (!view) return { action: rest, keys: [], target: null, held };
  return { action: view.action, keys: view.keys, target, held };
}

/**
 * What Gorilla is about to do, as the end of "Next it will …":
 * "press Ctrl + Enter", "type “hello”", "click on button “Post”".
 */
export function confirmSentence(step: ConfirmStep): string {
  const a = step.action;
  const verbs: [RegExp, string][] = [
    [/^Double-clicking/u, "double-click"],
    [/^Triple-clicking/u, "triple-click"],
    [/^Right-clicking/u, "right-click"],
    [/^Middle-clicking/u, "middle-click"],
    [/^Clicking/u, "click"],
    [/^Dragging/u, "drag the mouse"],
    [/^Scrolling/u, "scroll"],
    [/^Typing/u, "type"],
    [/^Pressing/u, "press"],
    [/^Holding the mouse button down/u, "hold the mouse button down"],
    [/^Holding/u, "hold down"],
    [/^Letting go of the mouse button/u, "let go of the mouse button"],
    [/^Letting go of/u, "let go of"],
    [/^Opening/u, "open"],
    [/^Moving the pointer/u, "move the mouse"],
    [/^Copying an image/u, "copy an image"],
  ];
  let out = a;
  for (const [re, verb] of verbs) {
    if (re.test(a)) {
      out = a.replace(re, verb);
      break;
    }
  }
  if (out === a) return `do this: ${a}`;
  if (step.keys.length > 0) out = `${out.trimEnd()} ${step.keys.join(" + ")}`;
  if (step.target) out += ` on ${step.target}`;
  const mouseHeld = step.held.includes("Mouse button");
  const keysHeld = step.held.filter((k) => k !== "Mouse button");
  if (mouseHeld && !/mouse button/u.test(out)) out += " with the mouse button held down (drawing)";
  if (keysHeld.length > 0) out += ` while holding ${keysHeld.join(" + ")}`;
  return out.trim();
}
