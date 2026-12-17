// Every command line the brain's parser accepts must mean the same thing to
// Gorilla's client parser. tests/fixtures/lines_cases.json holds 20k lines run
// through the brain (brain/src/gorilla/commands.py), with what it made of them.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { normalizeKey } from "@shared/keys";
import { parseLine, type Line } from "@shared/lines";

interface Case {
  l: string;
  k: boolean;
  e: unknown;
  o: { verb?: string; args?: Record<string, unknown>; raw?: string; rejected?: boolean } | null;
}

const cases = (JSON.parse(readFileSync(join(__dirname, "fixtures", "lines_cases.json"), "utf8")) as { lines: Case[] }).lines;

/** What the brain's accepted command means, in the client's terms. */
function expected(verb: string, a: Record<string, unknown>): Partial<Line> | null {
  switch (verb) {
    case "move":
      return { kind: "move", x: a.x as number, y: a.y as number };
    case "click":
      return { kind: "click", x: a.x as number, y: a.y as number, button: a.button as "left", count: a.count as number };
    case "double":
      return { kind: "double", x: a.x as number, y: a.y as number };
    case "drag":
      return { kind: "drag", x1: a.x1 as number, y1: a.y1 as number, x2: a.x2 as number, y2: a.y2 as number };
    case "scroll":
      return { kind: "scroll", x: a.x as number, y: a.y as number, dx: a.dx as number, dy: a.dy as number };
    case "type":
      return { kind: "type", text: a.text as string };
    case "wait":
      return { kind: "wait" };
    default:
      return null;
  }
}

describe("client parser agrees with the brain's parser", () => {
  const accepted = cases.filter((c) => !c.k && c.e === null && c.o && !c.o.rejected && c.o.verb);
  it("has a real corpus", () => expect(accepted.length).toBeGreaterThan(5000));

  it("pixel, text and wait lines parse to the brain's values", () => {
    const bad: string[] = [];
    let n = 0;
    for (const c of accepted) {
      const want = expected(c.o!.verb!, c.o!.args ?? {});
      if (!want) continue;
      n += 1;
      try {
        const got = parseLine(c.o!.raw ?? c.l) as unknown as Record<string, unknown>;
        for (const [k, v] of Object.entries(want)) if (got[k] !== v) bad.push(`${c.l} → ${k}=${String(got[k])}, brain ${String(v)}`);
      } catch (e) {
        bad.push(`${c.l} → threw ${(e as Error).message}`);
      }
    }
    expect(n).toBeGreaterThan(5000);
    expect(bad.slice(0, 20)).toEqual([]);
  });

  it("key chords name the same keys", () => {
    const bad: string[] = [];
    for (const c of accepted) {
      const verb = c.o!.verb!;
      if (verb !== "press" && verb !== "hold" && verb !== "release") continue;
      const a = c.o!.args ?? {};
      // The mouse is held as a key named after its button ("hold mouse left").
      const want = verb === "press" ? (a.keys as string[]) : [a.key === "mouse" ? `mouse_${String(a.button ?? "left")}` : (a.key as string)];
      if (!Array.isArray(want) || want.some((k) => typeof k !== "string")) continue;
      try {
        const got = parseLine(c.o!.raw ?? c.l);
        const keys = got.kind === "press" ? got.keys : got.kind === "hold" || got.kind === "release" ? [got.key] : null;
        if (!keys) {
          bad.push(`${c.l} → ${got.kind}`);
          continue;
        }
        const norm = (k: string): string => normalizeKey(k, "macos") ?? `?${k}`;
        if (keys.map(norm).join("+") !== want.map(norm).join("+")) bad.push(`${c.l} → ${keys.join("+")}, brain ${want.join("+")}`);
      } catch (e) {
        bad.push(`${c.l} → threw ${(e as Error).message}`);
      }
    }
    expect(bad.slice(0, 20)).toEqual([]);
  });
});
