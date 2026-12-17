// How `open "Name"` finds apps on Windows, without launching anything
// (GORILLA_OPEN_RESOLVE_ONLY makes the script print what it would open).

import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { openRefusal, windowsOpenArgs } from "../src/main/open-target";

const resolve = (name: string): string =>
  execFileSync("powershell.exe", windowsOpenArgs(), {
    env: { ...process.env, GORILLA_OPEN_TARGET: name, GORILLA_OPEN_RESOLVE_ONLY: "1" },
    encoding: "utf8",
    windowsHide: true,
  }).trim();

describe.skipIf(process.platform !== "win32")("open on Windows", () => {
  it("finds Store apps by their Start menu name", () => {
    expect(resolve("Paint")).toBe("app Paint");
    expect(resolve("paint")).toBe("app Paint");
    expect(resolve("Calculator")).toBe("app Calculator");
  });

  it("falls back to commands on PATH and App Paths", () => {
    expect(resolve("mspaint")).toBe("path mspaint");
  });

  it("treats the name as text, never as a pattern or code", () => {
    expect(resolve("*")).toBe("path *");
    expect(resolve("x'; Remove-Item C:\\nothing; '")).toBe("path x'; Remove-Item C:\\nothing; '");
  });

  it("still refuses links and program paths", () => {
    expect(openRefusal("https://example.com")).toBeNull();
    expect(openRefusal("javascript:alert(1)")).not.toBeNull();
    expect(openRefusal("file:///C:/Windows/System32/cmd.exe")).not.toBeNull();
    expect(openRefusal("ms-settings:privacy")).not.toBeNull();
    expect(openRefusal("C:\\Windows\\System32\\cmd.exe")).not.toBeNull();
  });
}, 30_000);
