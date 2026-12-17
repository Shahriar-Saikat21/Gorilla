// Drawings the brain sends to a client without the `draw` capability: the
// v1 lines (circle X Y R, arrow X1 Y1 X2 Y2, highlight X Y W H, clear) plus
// the simple shapes that share their syntax, and `ink.draw` events. All
// coordinates are frame pixels; the main process maps them to the screen.
// Drawings never post input.

import { unquote } from "./lines";

export type Shape =
  | { kind: "circle"; x: number; y: number; r: number; label?: string }
  | { kind: "rect"; x: number; y: number; w: number; h: number; label?: string }
  | { kind: "arrow"; x1: number; y1: number; x2: number; y2: number; label?: string }
  | { kind: "line"; x1: number; y1: number; x2: number; y2: number }
  | { kind: "label"; x: number; y: number; text: string }
  | { kind: "clear" };

export interface DrawCommand {
  shape: Shape;
  color: string;
  keep: boolean;
  id?: string;
}

const COLORS: Readonly<Record<string, string>> = {
  red: "#ff453a", orange: "#ff9f0a", yellow: "#ffd60a", green: "#32d74b", mint: "#63e6e2", teal: "#40c8e0",
  cyan: "#64d2ff", blue: "#0a84ff", indigo: "#5e5ce6", purple: "#bf5af2", pink: "#ff375f", brown: "#ac8e68",
  gray: "#98989d", white: "#ffffff", black: "#000000",
};
export const DEFAULT_DRAW_COLOR = "#8b6bff";
const MAX_LABEL = 120;

/** A color from a name or #RRGGBB[AA]; null when it is neither. */
export function drawColor(v: string): string | null {
  const s = v.trim().toLowerCase();
  if (COLORS[s]) return COLORS[s]!;
  return /^#[0-9a-f]{6}([0-9a-f]{2})?$/u.test(s) ? s : null;
}

/** Split into tokens, keeping one quoted string whole. */
function split(rest: string): { nums: number[]; quoted: string | null; opts: string[] } {
  const nums: number[] = [];
  const opts: string[] = [];
  let quoted: string | null = null;
  const q = /(["'])(?:\\.|(?!\1).)*\1/u.exec(rest);
  let body = rest;
  if (q) {
    quoted = unquote(q[0]);
    body = rest.slice(0, q.index) + " " + rest.slice(q.index + q[0].length);
  }
  for (const t of body.split(/[\s,]+/u).filter((x) => x.length > 0)) {
    if (/^-?\d+(\.\d+)?$/u.test(t)) nums.push(Number(t));
    else opts.push(t);
  }
  return { nums, quoted, opts };
}

function label(s: string | null): string | undefined {
  if (s === null) return undefined;
  const one = s.replace(/\s+/gu, " ").trim();
  return one.length > 0 ? one.slice(0, MAX_LABEL) : undefined;
}

/** Parse one draw line (verb and the rest). Throws bad_command for one it cannot draw. */
export function parseDraw(verb: string, rest: string): DrawCommand {
  const { nums, quoted, opts } = split(rest);
  let color = DEFAULT_DRAW_COLOR;
  let keep = false;
  let id: string | undefined;
  for (const o of opts) {
    const lower = o.toLowerCase();
    if (lower.startsWith("color=")) color = drawColor(o.slice(6)) ?? color;
    else if (lower === "keep") keep = true;
    else if (/^@[A-Za-z0-9_-]{1,24}$/u.test(o)) id = o.slice(1);
    else if (drawColor(o)) color = drawColor(o)!;
    // width=, speed=, icon=, straight: accepted and not drawn differently here.
  }
  const need = (n: number): void => {
    if (nums.length < n) throw new Error(`bad_command: ${verb} needs ${n} numbers`);
  };
  const base = { color, keep, ...(id ? { id } : {}) };
  switch (verb) {
    case "clear":
      return { ...base, shape: { kind: "clear" } };
    case "circle":
      need(3);
      return { ...base, shape: { kind: "circle", x: nums[0]!, y: nums[1]!, r: Math.max(4, nums[2]!), label: label(quoted) } };
    case "highlight":
    case "box":
    case "ellipse":
      need(4);
      return { ...base, shape: { kind: "rect", x: nums[0]!, y: nums[1]!, w: Math.max(1, nums[2]!), h: Math.max(1, nums[3]!), label: label(quoted) } };
    case "arrow":
      need(4);
      return { ...base, shape: { kind: "arrow", x1: nums[0]!, y1: nums[1]!, x2: nums[2]!, y2: nums[3]!, label: label(quoted) } };
    case "line":
      need(4);
      return { ...base, shape: { kind: "line", x1: nums[0]!, y1: nums[1]!, x2: nums[2]!, y2: nums[3]! } };
    case "label":
    case "text":
    case "card": {
      need(2);
      const text = label(quoted);
      if (!text) throw new Error(`bad_command: ${verb} needs quoted text`);
      return { ...base, shape: { kind: "label", x: nums[0]!, y: nums[1]!, text } };
    }
    default:
      throw new Error(`bad_command: ${verb} is not drawn by this client`);
  }
}

/** An `ink.draw` event as a draw command, or null when it has nothing drawable. */
export function inkToDraw(ink: { shape: string; params: Record<string, unknown>; color?: string }): DrawCommand | null {
  const p = ink.params;
  const n = (k: string): number | null => (typeof p[k] === "number" && Number.isFinite(p[k]) ? (p[k] as number) : null);
  const color = (ink.color && drawColor(ink.color)) || DEFAULT_DRAW_COLOR;
  const text = typeof p.text === "string" ? label(p.text) : typeof p.label === "string" ? label(p.label) : undefined;
  switch (ink.shape) {
    case "clear":
      return { shape: { kind: "clear" }, color, keep: false };
    case "circle": {
      const [x, y, r] = [n("x"), n("y"), n("r") ?? n("radius")];
      return x !== null && y !== null ? { shape: { kind: "circle", x, y, r: Math.max(4, r ?? 24), label: text }, color, keep: false } : null;
    }
    case "rect": {
      const [x, y, w, h] = [n("x"), n("y"), n("w"), n("h")];
      return x !== null && y !== null && w !== null && h !== null ? { shape: { kind: "rect", x, y, w, h, label: text }, color, keep: false } : null;
    }
    case "arrow":
    case "line": {
      const [x1, y1, x2, y2] = [n("x1"), n("y1"), n("x2"), n("y2")];
      if (x1 === null || y1 === null || x2 === null || y2 === null) return null;
      return ink.shape === "arrow"
        ? { shape: { kind: "arrow", x1, y1, x2, y2, label: text }, color, keep: false }
        : { shape: { kind: "line", x1, y1, x2, y2 }, color, keep: false };
    }
    case "text": {
      const [x, y] = [n("x"), n("y")];
      return x !== null && y !== null && text ? { shape: { kind: "label", x, y, text }, color, keep: false } : null;
    }
    default:
      return null;
  }
}
