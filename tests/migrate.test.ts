import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { migrateFromElvii } from "../src/main/migrate";

describe("Elvii to Gorilla", () => {
  it("copies the old profile and moves the brain's data folder once", () => {
    const root = mkdtempSync(join(tmpdir(), "gorilla-migrate-"));
    const appData = join(root, "AppData");
    const home = join(root, "home");
    mkdirSync(join(appData, "Elvii"), { recursive: true });
    mkdirSync(join(home, ".elvii", "models"), { recursive: true });
    writeFileSync(join(appData, "Elvii", "settings.json"), '{"onboarded":true}');
    writeFileSync(join(appData, "Elvii", "keys.json"), "{}");
    writeFileSync(join(appData, "Elvii", "Local State"), "{}");
    const r = migrateFromElvii(join(appData, "Gorilla"), home);
    expect(r.profile.sort()).toEqual(["Local State", "keys.json", "settings.json"]);
    expect(readFileSync(join(appData, "Gorilla", "settings.json"), "utf8")).toBe('{"onboarded":true}');
    expect(existsSync(join(appData, "Elvii", "settings.json"))).toBe(true); // copied, not moved
    expect(existsSync(join(home, ".gorilla", "models"))).toBe(true);
    expect(existsSync(join(home, ".elvii"))).toBe(false);
    // Second start: Gorilla has its own settings now, nothing is copied again.
    writeFileSync(join(appData, "Gorilla", "settings.json"), '{"onboarded":true,"mode":"drive"}');
    expect(migrateFromElvii(join(appData, "Gorilla"), home)).toEqual({ profile: [], home: null });
    expect(readFileSync(join(appData, "Gorilla", "settings.json"), "utf8")).toContain("drive");
  });

  it("does nothing for a new user", () => {
    const root = mkdtempSync(join(tmpdir(), "gorilla-migrate-"));
    expect(migrateFromElvii(join(root, "Gorilla"), join(root, "home"))).toEqual({ profile: [], home: null });
  });
  it("moves the speech models even when ~/.gorilla already exists", () => {
    const root = mkdtempSync(join(tmpdir(), "gorilla-migrate-"));
    const home = join(root, "home");
    mkdirSync(join(home, ".elvii", "models", "parakeet"), { recursive: true });
    mkdirSync(join(home, ".gorilla"), { recursive: true });
    const r = migrateFromElvii(join(root, "Gorilla"), home);
    expect(existsSync(join(home, ".gorilla", "models", "parakeet"))).toBe(true);
    expect(r.home).toBe(join(home, ".gorilla", "models"));
    expect(migrateFromElvii(join(root, "Gorilla"), home).home).toBeNull();
  });
});
