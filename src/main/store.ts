// Settings, API keys and history on disk, in the app's user-data folder.
// Keys are encrypted with the OS secret store through Electron safeStorage
// (DPAPI on Windows, Keychain on macOS, libsecret or KWallet on Linux) and
// never written in plain text. Writes are atomic (temp file, then rename).

import { safeStorage } from "electron";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { HistoryItem } from "@shared/ipc";
import { KEY_ACCOUNTS } from "@shared/providers";
import { DEFAULT_SETTINGS, sanitizeSettings, type Settings } from "@shared/settings";

function readJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

function writeJsonAtomic(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, 2), { encoding: "utf8", mode: 0o600 });
  renameSync(tmp, path);
}

export class SettingsStore {
  private value: Settings;
  constructor(private readonly path: string) {
    this.value = existsSync(path) ? sanitizeSettings(readJson(path)) : { ...DEFAULT_SETTINGS };
  }
  get(): Settings {
    return { ...this.value };
  }
  /** Apply a patch from a window: every field is validated again. */
  update(patch: Partial<Settings>): Settings {
    this.value = sanitizeSettings({ ...this.value, ...patch });
    writeJsonAtomic(this.path, this.value);
    return this.get();
  }
}

export type SecretBackend = "os" | "basic" | "none";

export class SecretStore {
  private cache: Record<string, string> = {};

  constructor(private readonly path: string) {
    const raw = readJson(path);
    if (raw && typeof raw === "object") {
      for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
        if (!KEY_ACCOUNTS.includes(k) || typeof v !== "string") continue;
        try {
          this.cache[k] = safeStorage.decryptString(Buffer.from(v, "base64"));
        } catch {
          /* unreadable (another user or machine): treated as not saved */
        }
      }
    }
  }

  /** How keys are protected here. "basic" on Linux without a secret service: obfuscated only. */
  backend(): SecretBackend {
    if (!safeStorage.isEncryptionAvailable()) return "none";
    if (process.platform === "linux") {
      const b = (safeStorage as unknown as { getSelectedStorageBackend?: () => string }).getSelectedStorageBackend?.();
      if (b === "basic_text" || b === "unknown") return "basic";
    }
    return "os";
  }

  accounts(): string[] {
    return Object.keys(this.cache).filter((k) => (this.cache[k] ?? "").length > 0);
  }

  get(account: string): string {
    return this.cache[account] ?? "";
  }

  set(account: string, value: string): void {
    if (!KEY_ACCOUNTS.includes(account)) throw new Error("unknown key name");
    const v = value.trim();
    if (v.length === 0) {
      this.delete(account);
      return;
    }
    if (v.length > 4096 || /\s/u.test(v)) throw new Error("That does not look like an API key.");
    if (!safeStorage.isEncryptionAvailable()) throw new Error("This system has no secure store for keys.");
    this.cache[account] = v;
    this.persist();
  }

  delete(account: string): void {
    delete this.cache[account];
    this.persist();
  }

  private persist(): void {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(this.cache)) {
      if (v) out[k] = safeStorage.encryptString(v).toString("base64");
    }
    writeJsonAtomic(this.path, out);
  }

  /** The keys handed to a brain this app starts. */
  pick(accounts: string[]): Record<string, string> {
    const out: Record<string, string> = {};
    for (const a of accounts) if (this.cache[a]) out[a] = this.cache[a]!;
    return out;
  }

  all(): string[] {
    return Object.values(this.cache).filter((v) => v.length > 0);
  }
}

const MAX_HISTORY = 200;

export class HistoryStore {
  private items: HistoryItem[];
  constructor(private readonly path: string) {
    const raw = readJson(path);
    this.items = Array.isArray(raw)
      ? raw
          .filter(
            (x): x is HistoryItem =>
              typeof x === "object" && x !== null && typeof x.title === "string" && typeof x.at === "number" && typeof x.state === "string",
          )
          .slice(0, MAX_HISTORY)
      : [];
  }
  list(): HistoryItem[] {
    return [...this.items];
  }
  add(item: HistoryItem): void {
    this.items = [item, ...this.items.filter((x) => !(x.title === item.title && Math.abs(x.at - item.at) < 1000))].slice(0, MAX_HISTORY);
    writeJsonAtomic(this.path, this.items);
  }
  clear(): void {
    this.items = [];
    try {
      rmSync(this.path, { force: true });
    } catch {
      /* gone */
    }
  }
}

export function storePaths(userData: string): { settings: string; keys: string; history: string; logs: string } {
  return {
    settings: join(userData, "settings.json"),
    keys: join(userData, "keys.json"),
    history: join(userData, "history.json"),
    logs: join(userData, "logs"),
  };
}
