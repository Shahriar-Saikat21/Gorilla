// The command lines the brain sends in `computer.commands`: the same grammar
// as the brain's own parser (brain/src/gorilla/commands.py), checked against
// tests/fixtures/lines_cases.json.
//
//   move X Y            click X Y [left|right|middle] [xN]    double X Y
//   drag X1 Y1 X2 Y2    scroll X Y DX DY                       type "text"
//   press KEY[+KEY]     hold KEY | release KEY                 wait MS
//   press #N            type #N "text"                         focus #N
//   open "App or folder"
//   inspect/say/done/note/task/point ...   (no input: acknowledged as noop)
//   circle/arrow/highlight/box/line/clear ...   (drawings: overlay, no input)
//
// The brain strips bullets and backticks, then sends most lines as the model
// wrote them: `hotkey ctrl+t`, `click 10, 20` and `type hello` arrive like
// that and must mean here what the brain checked.

export type Button = "left" | "right" | "middle";

export type Line =
  | { kind: "move"; x: number; y: number }
  | { kind: "click"; x: number; y: number; button: Button; count: number }
  | { kind: "double"; x: number; y: number }
  | { kind: "drag"; x1: number; y1: number; x2: number; y2: number }
  | { kind: "scroll"; x: number; y: number; dx: number; dy: number }
  | { kind: "type"; text: string }
  | { kind: "press"; keys: string[] }
  | { kind: "hold"; key: string }
  | { kind: "release"; key: string }
  | { kind: "wait"; ms: number }
  | { kind: "pressElement"; n: number }
  | { kind: "typeElement"; n: number; text: string }
  | { kind: "focusElement"; n: number }
  | { kind: "open"; target: string }
  /** Put a region of a frame (cut by the brain, sent as `image`) on the clipboard. */
  | { kind: "copy"; x: number; y: number; w: number; h: number }
  | { kind: "draw"; verb: string; rest: string }
  | { kind: "noInput"; verb: string };

export const MAX_TYPE_CHARS = 2000;
export const MAX_WAIT_MS = 10_000;
export const MAX_OPEN_CHARS = 200;

const I32_MIN = -2147483648;
const I32_MAX = 2147483647;

export function isElementLine(l: Line): boolean {
  return l.kind === "pressElement" || l.kind === "typeElement" || l.kind === "focusElement";
}

export function postsInput(l: Line): boolean {
  return l.kind !== "noInput" && l.kind !== "wait" && l.kind !== "draw";
}

/** The frame-pixel point a pointer line acts on (first point for drag). */
export function linePoint(l: Line): [number, number] | null {
  switch (l.kind) {
    case "move":
    case "click":
    case "double":
    case "scroll":
      return [l.x, l.y];
    case "drag":
      return [l.x1, l.y1];
    default:
      return null;
  }
}

/**
 * Whitespace as the brain's Python sees it (str.isspace): a line may carry
 * any of these between words, and the brain forwards it as written.
 */
const PY_SPACE = "\\t\\n\\v\\f\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
const SPACES = new RegExp(`[${PY_SPACE}]+`, "gu");
const EDGES = new RegExp(`^[${PY_SPACE}]+|[${PY_SPACE}]+$`, "gu");
const SEPARATORS = new RegExp(`[${PY_SPACE},]+`, "u");

/** str.strip() with no arguments. */
export function pyTrim(s: string): string {
  return s.replace(EDGES, "");
}

function tokens(rest: string): string[] {
  return rest.split(SEPARATORS).filter((t) => t.length > 0);
}

/**
 * Decimal digits of any script as ASCII ("٤١٤" is 414), as Python's int()
 * and float() read them. Unicode keeps each script's digits 0 to 9 in runs
 * of ten, so a digit's value is its place in its run.
 */
export function asciiDigits(tok: string): string {
  let out = "";
  for (const ch of tok) {
    if (ch >= "0" && ch <= "9") {
      out += ch;
      continue;
    }
    if (!/^\p{Nd}$/u.test(ch)) {
      out += ch;
      continue;
    }
    const cp = ch.codePointAt(0)!;
    let start = cp;
    while (start > 0 && /^\p{Nd}$/u.test(String.fromCodePoint(start - 1))) start -= 1;
    out += String((cp - start) % 10);
  }
  return out;
}

/** Round half to even, as Python's round() does in the brain. */
export function roundHalfEven(v: number): number {
  const r = Math.round(v);
  if (Math.abs(v % 1) === 0.5 && r % 2 !== 0) return r - 1 + 0;
  return r + 0; // never -0
}

/** A whole or decimal number in the i32 range, rounded half to even. No exponents. */
function int(raw: string | undefined): number {
  if (raw === undefined) throw new Error("missing number");
  const tok = asciiDigits(raw);
  const unsigned = tok.startsWith("-") ? tok.slice(1) : tok;
  const dot = unsigned.indexOf(".");
  const whole = dot >= 0 ? unsigned.slice(0, dot) : unsigned;
  const part = dot >= 0 ? unsigned.slice(dot + 1) : "0";
  for (const s of [whole, part]) {
    if (s.length === 0 || !/^[0-9]+$/u.test(s)) throw new Error("not a number");
  }
  const v = Number(tok);
  if (!Number.isFinite(v)) throw new Error("not a number");
  if (v < I32_MIN || v > I32_MAX) throw new Error("number out of range");
  return roundHalfEven(v) + 0; // +0 turns -0 into 0
}

const isWordChar = (c: string | undefined): boolean => c !== undefined && /[\p{L}\p{N}_]/u.test(c);

function elementId(rest: string): [number, string] {
  if (!rest.startsWith("#")) throw new Error("missing #N");
  const digits = rest.slice(1);
  const m = /^[0-9]+/u.exec(digits);
  const n = m ? Number(m[0]) : NaN;
  const tail = m ? digits.slice(m[0].length) : digits;
  if (!Number.isInteger(n) || n < 1 || n > 100_000 || isWordChar(tail[0])) throw new Error("bad element id");
  return [n, pyTrim(tail)];
}

function isQuoted(s: string): boolean {
  return s.length >= 2 && (s[0] === '"' || s[0] === "'") && s[0] === s[s.length - 1];
}

/**
 * The text of a line: quoted (`"` or `'`, with `\\ \" \' \n \t` escapes) or as
 * written. An unknown escape stays as it is, so the client types exactly the
 * text the brain checked.
 */
export function unquote(input: string): string {
  const s = pyTrim(input);
  const quote = s[0];
  if (quote !== '"' && quote !== "'") return s;
  let escaped = false;
  let closed = false;
  for (const c of s.slice(1)) {
    const end = !escaped && c === quote;
    escaped = !escaped && c === "\\";
    if (end) {
      closed = true;
      break;
    }
  }
  if (!closed) throw new Error("unterminated string");
  if (!isQuoted(s)) return s;
  let out = "";
  const chars = [...s.slice(1, -1)];
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i]!;
    if (c !== "\\") {
      out += c;
      continue;
    }
    const next = chars[++i];
    if (next === undefined) out += "\\";
    else if (next === "n") out += "\n";
    else if (next === "t") out += "\t";
    else if (next === '"' || next === "'" || next === "\\") out += next;
    else out += "\\" + next;
  }
  return out;
}

function typed(text: string): string {
  const n = [...text].length;
  if (n === 0) throw new Error("type needs text");
  if (n > MAX_TYPE_CHARS) throw new Error("text too long");
  return text;
}

/** `cmd+shift+t`, `ctrl + t`, `cmd++` (cmd and "+"). Lower-cased, not yet canonical. */
function combo(rest: string): string[] {
  if (!rest.includes("+")) {
    const first = tokens(rest)[0];
    if (first === undefined) throw new Error("missing key");
    return [first.toLowerCase()];
  }
  const text = rest.split(SPACES).join("").toLowerCase();
  let keys = text.split("+");
  if (text.endsWith("++")) {
    keys = keys.slice(0, -2);
    keys.push("+");
  }
  if (keys.some((k) => k.length === 0)) throw new Error("empty key in combo");
  return keys;
}

/** Other names the brain accepts for a verb and sends on unchanged. */
function canonicalVerb(verb: string): string {
  switch (verb) {
    case "doubleclick":
    case "double_click":
    case "dblclick":
      return "double";
    case "rightclick":
    case "right_click":
      return "click";
    case "mouse_move":
    case "hover":
      return "move";
    case "key":
    case "hotkey":
    case "keypress":
      return "press";
    case "sleep":
      return "wait";
    case "finish":
      return "done";
    case "write":
      return "type";
    default:
      return verb;
  }
}

/** Drawing verbs (protocol x-draw). They never post input. */
export const DRAW_VERBS = new Set([
  "circle",
  "arrow",
  "highlight",
  "box",
  "ellipse",
  "line",
  "stroke",
  "step",
  "label",
  "card",
  "text",
  "pen",
  "marker",
  "erase",
  "clear",
  "answer",
  "ink",
]);

const NO_INPUT_VERBS = new Set(["inspect", "say", "done", "note", "task", "point", "point_at"]);

export function parseLine(input: string): Line {
  const line = pyTrim(input);
  const m = /^[A-Za-z_]*/u.exec(line);
  const word0 = m ? m[0] : "";
  const rest0 = line.slice(word0.length);
  if (isWordChar(rest0[0])) {
    throw new Error(`unknown verb ${line.split(SPACES)[0] ?? ""}`);
  }
  const word = word0.toLowerCase();
  const right = word === "rightclick" || word === "right_click";
  const verb = canonicalVerb(word);
  const rest = pyTrim(rest0);
  if (verb === "focus" || ((verb === "press" || verb === "click" || verb === "type") && rest.startsWith("#"))) {
    return element(verb, right, rest);
  }
  const quotedRest = rest.startsWith(":") ? rest.slice(1) : rest; // `type: "text"`
  const toks = tokens(rest);
  switch (verb) {
    case "move":
      return { kind: "move", x: int(toks[0]), y: int(toks[1]) };
    case "click": {
      const x = int(toks[0]);
      const y = int(toks[1]);
      let button: Button = right ? "right" : "left";
      let count = 1;
      for (const t of toks.slice(2)) {
        switch (t.toLowerCase()) {
          case "left":
          case "right":
          case "middle":
            button = t.toLowerCase() as Button;
            break;
          case "x1":
            count = 1;
            break;
          case "x2":
            count = 2;
            break;
          case "x3":
            count = 3;
            break;
          default:
            throw new Error(`unknown click option ${t}`);
        }
      }
      return { kind: "click", x, y, button, count };
    }
    case "double":
      return { kind: "double", x: int(toks[0]), y: int(toks[1]) };
    case "drag":
      return { kind: "drag", x1: int(toks[0]), y1: int(toks[1]), x2: int(toks[2]), y2: int(toks[3]) };
    case "scroll":
      return { kind: "scroll", x: int(toks[0]), y: int(toks[1]), dx: int(toks[2]), dy: int(toks[3]) };
    case "type":
      return { kind: "type", text: typed(unquote(quotedRest)) };
    case "press":
      return { kind: "press", keys: combo(rest) };
    case "hold":
    case "release": {
      const first = toks[0];
      if (first === undefined) throw new Error("missing key");
      let key = first.toLowerCase();
      if (key === "mouse") {
        const button = (toks[1] ?? "left").toLowerCase();
        if (button !== "left" && button !== "right" && button !== "middle") {
          throw new Error(`unknown mouse button ${JSON.stringify(button)}`);
        }
        key = `mouse_${button}`;
      }
      return verb === "hold" ? { kind: "hold", key } : { kind: "release", key };
    }
    case "wait": {
      const ms = int(toks[0]);
      if (ms < 0 || ms > MAX_WAIT_MS) throw new Error("wait out of range");
      return { kind: "wait", ms };
    }
    case "open": {
      const target = unquote(quotedRest);
      // eslint-disable-next-line no-control-regex
      if (target.trim().length === 0 || [...target].length > MAX_OPEN_CHARS || /[\u0000-\u001f\u007f-\u009f]/u.test(target)) {
        throw new Error("open needs an app or folder name");
      }
      return { kind: "open", target };
    }
    case "copy": {
      const [x, y, w, h] = [int(toks[0]), int(toks[1]), int(toks[2]), int(toks[3])];
      if (w <= 0 || h <= 0) throw new Error("copy needs a positive size");
      return { kind: "copy", x, y, w, h };
    }
    case "":
      throw new Error("empty line");
    default:
      if (NO_INPUT_VERBS.has(verb)) return { kind: "noInput", verb };
      if (DRAW_VERBS.has(verb)) return { kind: "draw", verb, rest };
      throw new Error(`unknown verb ${verb}`);
  }
}

function element(verb: string, right: boolean, rest: string): Line {
  const [n, tail] = elementId(rest);
  if (verb === "type") {
    if (!isQuoted(tail)) throw new Error("type #N needs quoted text");
    return { kind: "typeElement", n, text: typed(unquote(tail)) };
  }
  if (right || tail.length > 0) throw new Error(`${verb} #N takes no options`);
  return verb === "focus" ? { kind: "focusElement", n } : { kind: "pressElement", n };
}
