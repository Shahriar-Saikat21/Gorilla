// Starts the local brain when nothing listens on its port, and stops it when
// the app quits. Port of BrainProcess.swift. Keys reach the child only as
// environment variables (never arguments, files, logs or the WebSocket). The
// child keeps our stdin pipe and exits when it closes, so a crashed app never
// leaves a brain with stale keys behind. No Electron imports: tests run it.

import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createWriteStream, existsSync, mkdirSync, readFileSync, statSync, type WriteStream } from "node:fs";
import { connect } from "node:net";
import { dirname, join } from "node:path";
import { explainBrainFailure, redact } from "@shared/providers";

export interface BrainCommand {
  exe: string;
  args: string[];
  bundled: boolean;
  cwd?: string;
}

export interface BrainLocations {
  /** Folder that holds the bundled brain (resources/brain), when packaged. */
  bundledDir: string | null;
  /** Brain source folders (brain/ in this repo) to look for a development venv in. */
  brainRoots: string[];
  /** A Python the user picked in Settings ("" = automatic). */
  pythonOverride: string;
  platform: NodeJS.Platform;
}

const exists = (p: string): boolean => {
  try {
    return existsSync(p);
  } catch {
    return false;
  }
};

function venvPython(root: string, platform: NodeJS.Platform): string {
  return platform === "win32" ? join(root, ".venv", "Scripts", "python.exe") : join(root, ".venv", "bin", "python");
}

export function bundledPython(dir: string, platform: NodeJS.Platform): string {
  return platform === "win32" ? join(dir, "python", "python.exe") : join(dir, "python", "bin", "python3");
}

/** Where `uv` usually lives. */
function uvCandidates(platform: NodeJS.Platform): string[] {
  const home = process.env.HOME ?? process.env.USERPROFILE ?? "";
  if (platform === "win32") {
    return [join(home, ".local", "bin", "uv.exe"), join(home, ".cargo", "bin", "uv.exe"), join(process.env.LOCALAPPDATA ?? "", "Programs", "uv", "uv.exe")];
  }
  return [join(home, ".local", "bin", "uv"), "/opt/homebrew/bin/uv", "/usr/local/bin/uv", join(home, ".cargo", "bin", "uv")];
}

/**
 * The command that runs `python -m gorilla.cli ARGS`: the Python the user
 * picked, the brain bundled with the app, a development venv, then `uv run`
 * in the repository. Null when there is none.
 */
export function pythonCommand(cli: string[], loc: BrainLocations): BrainCommand | null {
  if (loc.pythonOverride && exists(loc.pythonOverride)) {
    return { exe: loc.pythonOverride, args: ["-u", ...cli], bundled: false };
  }
  if (loc.bundledDir) {
    const py = bundledPython(loc.bundledDir, loc.platform);
    // -I isolates it from the user's Python (no PYTHON* variables, user
    // site-packages or current folder), -B writes no bytecode, -u unbuffered.
    if (exists(py)) return { exe: py, args: ["-I", "-B", "-u", ...cli], bundled: true };
  }
  const roots = loc.brainRoots.filter((r) => exists(join(r, "pyproject.toml")) && exists(join(r, "src", "gorilla")));
  for (const r of roots) {
    const py = venvPython(r, loc.platform);
    if (exists(py)) return { exe: py, args: ["-u", ...cli], bundled: false, cwd: r };
  }
  const root = roots[0];
  const uv = uvCandidates(loc.platform).find(exists);
  if (root && uv) return { exe: uv, args: ["run", "--quiet", "--project", root, "python", "-u", ...cli], bundled: false, cwd: root };
  return null;
}

export function serveCommand(loc: BrainLocations, host: string, port: number, spec: string, extra: string[]): BrainCommand | null {
  return pythonCommand(["-m", "gorilla.cli", "serve", "--host", host, "--port", String(port), "--provider", spec, ...extra], loc);
}

/** True when something accepts TCP connections on host:port. */
export function listening(host: string, port: number, timeoutMs = 400): Promise<boolean> {
  return new Promise((resolve) => {
    const s = connect({ host: host === "::1" ? "::1" : host, port });
    const done = (v: boolean): void => {
      s.removeAllListeners();
      s.destroy();
      resolve(v);
    };
    s.setTimeout(timeoutMs, () => done(false));
    s.once("connect", () => done(true));
    s.once("error", () => done(false));
  });
}

/** A fresh owner token: 32 random bytes as hex, kept in memory only. */
export function newOwnerToken(): string {
  return randomBytes(32).toString("hex");
}

export const OWNER_TOKEN_ENV = "GORILLA_OWNER_TOKEN";

/** Environment for the brain the app starts. */
export function childEnvironment(base: NodeJS.ProcessEnv, keys: Record<string, string>, ownerToken: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...base };
  delete env[OWNER_TOKEN_ENV];
  // Electron's own switches must not reach a Python child.
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.ELECTRON_NO_ATTACH_CONSOLE;
  const given = Object.entries(keys).filter(([, v]) => v.length > 0);
  for (const [k, v] of given) env[k] = v;
  env[OWNER_TOKEN_ENV] = ownerToken;
  env.GORILLA_APP_KEYS = given
    .map(([k]) => k)
    .sort()
    .join(",");
  env.GORILLA_EXIT_WITH_APP = "1";
  env.PYTHONUNBUFFERED = "1";
  env.PYTHONIOENCODING = "utf-8";
  return env;
}

export type BrainOutcome = { kind: "started" } | { kind: "already-running" } | { kind: "failed"; message: string };

function fingerprint(keys: Record<string, string>): string {
  return Object.entries(keys)
    .filter(([, v]) => v.length > 0)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");
}

export class BrainProcess {
  private child: ChildProcess | null = null;
  private owner: { token: string; host: string; port: number } | null = null;
  private spec: string | null = null;
  private args: string[] = [];
  private keysPrint: string | null = null;
  private log: WriteStream | null = null;
  private lastCommand: BrainCommand | null = null;
  startTimeoutMs = 45_000;
  /** Called when the brain this object started exits on its own. */
  onExit: ((code: number | null) => void) | null = null;

  constructor(
    private readonly loc: () => BrainLocations,
    readonly logPath: string,
  ) {}

  get running(): boolean {
    return this.child !== null && this.child.exitCode === null && this.child.signalCode === null;
  }

  /** The owner token for a brain at host:port, only when this object started it and it runs. */
  ownerToken(host: string, port: number): string | null {
    if (!this.running || !this.owner) return null;
    return this.owner.host === host && this.owner.port === port ? this.owner.token : null;
  }

  /**
   * Make sure a brain answers at host:port. Starts one when nothing listens;
   * restarts our own child when the spec, arguments or a key changed.
   * `keys` is read only for a brain this object starts or owns.
   */
  async ensure(host: string, port: number, spec: string, extra: string[], keys: () => Record<string, string>): Promise<BrainOutcome> {
    let current: Record<string, string> | null = null;
    if (this.running) {
      current = keys();
      if (this.spec !== spec || this.args.join("\u0000") !== extra.join("\u0000") || this.keysPrint !== fingerprint(current)) {
        await this.stop();
      }
    }
    if (await listening(host, port)) return this.running ? { kind: "started" } : { kind: "already-running" };
    return this.start(host, port, spec, extra, current ?? keys());
  }

  private async start(host: string, port: number, spec: string, extra: string[], keys: Record<string, string>): Promise<BrainOutcome> {
    const cmd = serveCommand(this.loc(), host, port, spec, extra);
    if (!cmd) {
      return {
        kind: "failed",
        message: "Gorilla could not find its brain. Install the packaged app, or in the Gorilla folder run: uv venv && uv pip install -e .",
      };
    }
    this.lastCommand = cmd;
    mkdirSync(dirname(this.logPath), { recursive: true });
    // Owner-only log: it never holds keys, but it holds what the brain said.
    this.log = createWriteStream(this.logPath, { flags: "w", mode: 0o600 });
    const token = newOwnerToken();
    let child: ChildProcess;
    try {
      child = spawn(cmd.exe, cmd.args, {
        env: childEnvironment(process.env, keys, token),
        cwd: cmd.cwd,
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
        detached: false,
      });
    } catch (e) {
      return { kind: "failed", message: `Could not start the brain (${cmd.exe}): ${(e as Error).message}` };
    }
    const secrets = Object.values(keys);
    const write = (chunk: Buffer): void => {
      this.log?.write(redact(chunk.toString("utf8"), secrets));
    };
    child.stdout?.on("data", write);
    child.stderr?.on("data", write);
    child.stdin?.on("error", () => undefined); // EPIPE when the brain already exited
    let spawnError: Error | null = null;
    child.once("error", (e) => {
      spawnError = e;
    });
    child.once("exit", (code) => {
      if (this.child === child) {
        this.child = null;
        this.owner = null;
        this.onExit?.(code);
      }
    });
    this.child = child;
    this.owner = { token, host, port };
    this.spec = spec;
    this.args = [...extra];
    this.keysPrint = fingerprint(keys);

    const deadline = Date.now() + this.startTimeoutMs;
    while (Date.now() < deadline) {
      if (spawnError) break;
      if (await listening(host, port)) return { kind: "started" };
      if (!this.running) break;
      await new Promise((r) => setTimeout(r, 200));
    }
    await new Promise((r) => setTimeout(r, 100)); // let the last output reach the log
    const tail = redact(this.logTail(), secrets);
    await this.stop();
    if (spawnError) return { kind: "failed", message: `Could not start the brain (${cmd.exe}): ${(spawnError as Error).message}` };
    return { kind: "failed", message: explainBrainFailure(tail, port, cmd.bundled) };
  }

  logTail(bytes = 4000): string {
    try {
      const size = statSync(this.logPath).size;
      const buf = readFileSync(this.logPath);
      return buf.subarray(Math.max(0, size - bytes)).toString("utf8");
    } catch {
      return "";
    }
  }

  get command(): BrainCommand | null {
    return this.lastCommand;
  }

  /** Stop the brain we started (no-op for a brain someone else runs). */
  async stop(): Promise<void> {
    const child = this.child;
    const bound = this.owner;
    this.child = null;
    this.owner = null;
    this.spec = null;
    this.args = [];
    this.keysPrint = null;
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = new Promise<void>((r) => child.once("exit", () => r()));
      try {
        child.stdin?.end(); // the brain exits when its stdin closes
      } catch {
        /* closed */
      }
      child.kill();
      const timeout = new Promise<"timeout">((r) => setTimeout(() => r("timeout"), 3000));
      if ((await Promise.race([exited, timeout])) === "timeout") {
        try {
          child.kill("SIGKILL");
        } catch {
          /* gone */
        }
      }
      // Windows can keep the port open a moment after the process is gone;
      // a restart right away would then find it taken ("already running").
      if (bound) {
        const until = Date.now() + 2000;
        while (Date.now() < until && (await listening(bound.host, bound.port, 200))) await new Promise((r) => setTimeout(r, 50));
      }
    }
    this.log?.end();
    this.log = null;
  }

  /** Synchronous last resort at process exit. */
  killNow(): void {
    try {
      this.child?.stdin?.end();
      this.child?.kill();
    } catch {
      /* gone */
    }
    this.child = null;
  }
}
