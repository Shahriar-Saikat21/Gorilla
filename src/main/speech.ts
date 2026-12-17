// On-device speech models: asks the brain's Python which models are
// downloaded, and downloads or removes one (`gorilla speech-model ...`). The
// brain checks every file against its pinned SHA-256; this only runs the
// command and reads its short lines. No Electron imports: tests run it.

import { spawn, type ChildProcess } from "node:child_process";
import { SPEECH_MODELS } from "@shared/providers";
import type { SpeechState } from "@shared/ipc";
import { pythonCommand, type BrainLocations } from "./brain";

const knownSpec = (spec: string): boolean => SPEECH_MODELS.some((m) => m.spec === spec);

/** Read `speech-model status` output. */
export function parseStatus(out: string): Pick<SpeechState, "runtime" | "ready"> {
  const lines = out.split(/\r?\n/u).map((l) => l.trim());
  if (lines.includes("unavailable")) return { runtime: "unavailable", ready: [] };
  const runtime = lines.includes("needs-runtime") ? "missing" : "ok";
  const ready = lines
    .map((l) => l.split(/\s+/u))
    .filter(([spec, word]) => word === "ready" && knownSpec(spec!))
    .map(([spec]) => spec!);
  return { runtime, ready };
}

/** One line of `speech-model install`: progress, done, or the reason it failed. */
export function parseInstallLine(line: string): { progress: number } | { done: true } | { error: string } | null {
  const l = line.trim();
  const m = /^progress (\d(?:\.\d+)?)$/u.exec(l);
  if (m) return { progress: Math.min(1, Math.max(0, Number(m[1]))) };
  if (l === "ready") return { done: true };
  if (l.startsWith("error ")) return { error: l.slice(6).slice(0, 300) };
  return null;
}

function childEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, PYTHONUNBUFFERED: "1", PYTHONIOENCODING: "utf-8" };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.ELECTRON_NO_ATTACH_CONSOLE;
  return env;
}

export class SpeechModels {
  state: SpeechState = { runtime: "unknown", ready: [], installing: null, progress: 0, error: "" };
  private job: ChildProcess | null = null;
  private cancelled = false;

  constructor(
    private readonly loc: () => BrainLocations,
    private readonly changed: (s: SpeechState) => void,
  ) {}

  private run(args: string[], onLine?: (line: string) => void): { child: ChildProcess; done: Promise<{ code: number | null; out: string }> } | null {
    const cmd = pythonCommand(["-m", "gorilla.cli", "speech-model", ...args], this.loc());
    if (!cmd) return null;
    const child = spawn(cmd.exe, cmd.args, { cwd: cmd.cwd, env: childEnv(), windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let partial = "";
    child.stdout!.setEncoding("utf8");
    child.stdout!.on("data", (chunk: string) => {
      out += chunk;
      partial += chunk;
      const lines = partial.split(/\r?\n/u);
      partial = lines.pop() ?? "";
      for (const l of lines) onLine?.(l);
    });
    child.stderr!.resume();
    const done = new Promise<{ code: number | null; out: string }>((resolve) => {
      child.once("error", () => resolve({ code: -1, out }));
      child.once("close", (code) => {
        if (partial) onLine?.(partial);
        resolve({ code, out });
      });
    });
    return { child, done };
  }

  private set(patch: Partial<SpeechState>): void {
    this.state = { ...this.state, ...patch };
    this.changed(this.state);
  }

  async refresh(): Promise<SpeechState> {
    const job = this.run(["status"]);
    if (!job) {
      this.set({ runtime: "unavailable" });
      return this.state;
    }
    const { code, out } = await job.done;
    this.set(code === 0 ? parseStatus(out) : { runtime: "unavailable", ready: [] });
    return this.state;
  }

  /** Download a model; resolves when it is ready, failed or cancelled. */
  async install(spec: string): Promise<void> {
    if (!knownSpec(spec) || this.job) return;
    this.cancelled = false;
    let error = "";
    let ok = false;
    const job = this.run(["install", spec], (line) => {
      const r = parseInstallLine(line);
      if (!r) return;
      if ("progress" in r) this.set({ progress: r.progress });
      else if ("done" in r) ok = true;
      else error = r.error;
    });
    if (!job) {
      this.set({ error: "The brain is not available, so the model cannot be downloaded." });
      return;
    }
    this.job = job.child;
    this.set({ installing: spec, progress: 0, error: "" });
    await job.done;
    this.job = null;
    this.set({ installing: null, progress: 0, error: this.cancelled ? "" : ok ? "" : error || "The download stopped. Try again." });
    await this.refresh();
  }

  /** Stop a download; the brain deletes the partial file. */
  cancel(): void {
    if (!this.job) return;
    this.cancelled = true;
    this.job.kill();
  }

  async remove(spec: string): Promise<void> {
    if (!knownSpec(spec) || this.job) return;
    const job = this.run(["remove", spec]);
    if (job) await job.done;
    await this.refresh();
  }

  dispose(): void {
    this.cancel();
  }
}
