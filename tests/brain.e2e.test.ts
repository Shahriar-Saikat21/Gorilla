// End to end against the real Python brain with its scripted fake model:
// the TypeScript session must speak the protocol exactly (every frame it
// sends validates against protocol/gorilla-protocol.v1.json), prove the
// owner token, run dry-run and guide tasks to the end, and stop on Esc twice.
// Skipped when no brain Python is installed (GORILLA_PYTHON or brain/.venv).

import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import Ajv2020 from "ajv/dist/2020";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BrainProcess, listening } from "../src/main/brain";
import type { Injector } from "../src/main/input/types";
import { Session, type SessionHost } from "../src/main/session";
import type { DrawCommand } from "@shared/draw";
import type { CommandResult, Mode, TaskUpdated } from "@shared/protocol";

const repo = resolve(__dirname, "..");
const brainDir = join(repo, "brain");
const python =
  process.env.GORILLA_PYTHON ??
  [join(brainDir, ".venv", "Scripts", "python.exe"), join(brainDir, ".venv", "bin", "python")].find((p) => existsSync(p));
const schema = JSON.parse(readFileSync(join(repo, "protocol", "gorilla-protocol.v1.json"), "utf8"));
const ajv = new Ajv2020({ strict: false, allErrors: true });
const validate = ajv.compile(schema);
const frameJpeg = new Uint8Array(readFileSync(join(repo, "tests", "fixtures", "frame.jpg")));

function freePort(): Promise<number> {
  return new Promise((res) => {
    const s = createServer();
    s.listen(0, "127.0.0.1", () => {
      const port = (s.address() as { port: number }).port;
      s.close(() => res(port));
    });
  });
}

class FakeInjector implements Injector {
  readonly name = "fake";
  readonly unavailable = null;
  posted: string[] = [];
  async post(): Promise<string> {
    this.posted.push("post");
    return "hid-events";
  }
  held(): string[] {
    return [];
  }
  async releaseAll(): Promise<string[]> {
    return [];
  }
  async letGo(): Promise<string[]> {
    return [];
  }
  dispose(): void {}
}

function host(drawn: DrawCommand[] = [], injector = new FakeInjector()): SessionHost {
  return {
    displays: () => [{ id: 1, width_pt: 1280, height_pt: 800, scale: 1, origin: [0, 0] }],
    grab: async () => ({ jpeg: frameJpeg, width: 1280, height: 800, region: [0, 0, 1280, 800], display: 1, print: [Math.random() * 255] }),
    injector,
    pointer: () => ({ x: 10, y: 20 }),
    frontmostApp: () => null,
    open: async () => "noop",
    copyImage: async () => undefined,
    draw: (c) => drawn.push(c),
    confirm: async () => false,
  };
}

interface Run {
  session: Session;
  sent: string[];
  results: CommandResult[];
  tasks: TaskUpdated[];
  said: string[];
  errors: string[];
  done: Promise<TaskUpdated>;
}

function track(mode: Mode, url: string, token: string | null, h: SessionHost): Run {
  const sent: string[] = [];
  const results: CommandResult[] = [];
  const tasks: TaskUpdated[] = [];
  const said: string[] = [];
  const errors: string[] = [];
  let finish: (t: TaskUpdated) => void = () => undefined;
  const done = new Promise<TaskUpdated>((r) => (finish = r));
  const session = new Session(
    { url, clientName: "gorilla-test/0.3", platform: "windows", mode, driveConsent: false, confirmations: true, ownerToken: token },
    h,
    {
      sent: (t) => sent.push(t),
      command: (_c, r) => results.push(r),
      task: (t) => {
        tasks.push(t);
        if (t.state === "done" || t.state === "stopped") finish(t);
      },
      say: (s) => said.push(s),
      error: (code, msg) => errors.push(`${code}: ${msg}`),
    },
  );
  return { session, sent, results, tasks, said, errors, done };
}

function expectValid(sent: string[]): void {
  expect(sent.length).toBeGreaterThan(0);
  for (const text of sent) {
    const ok = validate(JSON.parse(text));
    expect(ok, `${text}\n${JSON.stringify(validate.errors)}`).toBe(true);
  }
}

const withTimeout = <T>(p: Promise<T>, ms: number, what: string): Promise<T> =>
  Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error(`timeout: ${what}`)), ms))]);

describe.skipIf(!python)("against the real brain", () => {
  let brain: BrainProcess;
  let port: number;
  let url: string;
  let token: string;
  const dir = mkdtempSync(join(tmpdir(), "gorilla-e2e-"));
  const script = join(dir, "script.txt");

  beforeAll(async () => {
    // A script with a wait, a drawing, a malformed line and a done.
    writeFileSync(script, 'say "scripted"\nwait 50\ncircle 100 100 40\nmove 10 10\ndone "ok"\n');
    process.env.GORILLA_FAKE_SCRIPT_FILE = script;
    port = await freePort();
    url = `ws://127.0.0.1:${port}/v1/session`;
    brain = new BrainProcess(
      () => ({ bundledDir: null, brainRoots: [brainDir], pythonOverride: python!, platform: process.platform }),
      join(dir, "brain.log"),
    );
    const out = await brain.ensure("127.0.0.1", port, "fake:demo", ["--decider", "local"], () => ({}));
    expect(out, brain.logTail()).toEqual({ kind: "started" });
    token = brain.ownerToken("127.0.0.1", port)!;
    expect(token).toMatch(/^[0-9a-f]{64}$/u);
  });

  afterAll(async () => {
    await brain?.stop();
    expect(await listening("127.0.0.1", port)).toBe(false);
  });

  it("runs the demo as a dry run and every frame it sends validates", async () => {
    const r = track("dry-run", url, token, host());
    const created = await r.session.connect();
    expect(created.provider).toBe("fake:demo");
    expect(await r.session.captureOnce(true)).toBe(true);
    r.session.sendState(true);
    r.session.sendText("show me a dry run");
    const t = await withTimeout(r.done, 30_000, "demo task");
    expect(t.state).toBe("done");
    expect(r.said.join(" ")).toContain("dry run");
    expect(r.results.length).toBeGreaterThanOrEqual(4);
    for (const res of r.results) expect(res.ok, JSON.stringify(res)).toBe(true);
    const planned = r.results.flatMap((x) => (x.observed?.planned as string[] | undefined) ?? []);
    expect(planned).toContain("mouse_down left");
    expect(planned.some((p) => p.startsWith("unicode "))).toBe(true);
    expect(planned.join(" ")).not.toContain("hello from Gorilla"); // typed text never goes back
    await r.session.close();
    expectValid(r.sent);
  });

  it("starts and ends Live mode, and takes custom instructions", async () => {
    const sent: string[] = [];
    const live: { type: string; data: Record<string, unknown> }[] = [];
    const session = new Session(
      { url, clientName: "gorilla-test/0.3", platform: "windows", mode: "dry-run", driveConsent: false, confirmations: true, ownerToken: token },
      host(),
      { sent: (t) => sent.push(t), live: (type, data) => live.push({ type, data }) },
    );
    await session.connect();
    session.setMemory("Stated preferences (always follow): use Outlook for email");
    expect(await session.captureOnce(true)).toBe(true);
    session.liveStart("fake:demo", false);
    const on = await withTimeout(
      (async () => {
        for (;;) {
          const s = live.find((e) => e.type === "live.state");
          if (s) return s;
          await new Promise((r) => setTimeout(r, 50));
        }
      })(),
      15_000,
      "live.state",
    );
    expect(on.data, JSON.stringify(on.data)).toMatchObject({ on: true });
    session.sendAudio(new Uint8Array(4800)); // 0.1 s of silence goes to the live model
    session.liveStop();
    await withTimeout(
      (async () => {
        while (!live.some((e) => e.type === "live.state" && e.data.on === false)) await new Promise((r) => setTimeout(r, 50));
      })(),
      15_000,
      "live off",
    );
    await session.close();
    expectValid(sent);
  });

  it("refuses a session that cannot prove the owner token", async () => {
    const r = track("dry-run", url, "0".repeat(64), host());
    await expect(r.session.connect()).rejects.toThrow();
    const anon = track("dry-run", url, null, host());
    await expect(anon.session.connect()).rejects.toThrow(/refused|closed/u);
  });

  it("plans in guide mode without ever posting input", async () => {
    const inj = new FakeInjector();
    const r = track("guide", url, token, host([], inj));
    await r.session.connect();
    await r.session.captureOnce(true);
    r.session.sendText("show me a dry run");
    await withTimeout(r.done, 30_000, "guide task");
    expect(inj.posted).toEqual([]);
    for (const res of r.results) if (!res.ok) expect(res.error).toMatch(/guide|bad_command/u);
    await r.session.close();
    expectValid(r.sent);
  });

  it("stops for good on Esc twice and NACKs with scope escape", async () => {
    const r = track("dry-run", url, token, host());
    let killed = false;
    await r.session.connect();
    (r.session as unknown as { events: { killed: () => void } }).events.killed = () => (killed = true);
    await r.session.captureOnce(true);
    expect(await r.session.onUserEvent({ kind: "keyDown", escape: true, t: 1 })).toBe("ignore");
    expect(await r.session.onUserEvent({ kind: "keyDown", escape: true, t: 1.3 })).toBe("killAll");
    expect(killed).toBe(true);
    expect(r.session.stopped).toBe(true);
    expect(await r.session.captureOnce(true)).toBe(false);
    const nack = r.sent.map((s) => JSON.parse(s)).find((e) => e.type === "computer.input.nack");
    expect(nack.data).toEqual({ scope: "escape", cmd_ids: [], released: [] });
    await r.session.close();
    expectValid(r.sent);
  });
});

describe.skipIf(!python)("a scripted run with waits, drawings and lines", () => {
  it("draws on the overlay and acknowledges every line", async () => {
    const port = await freePort();
    const dir = mkdtempSync(join(tmpdir(), "gorilla-e2e2-"));
    const script = join(dir, "script.txt");
    writeFileSync(script, 'say "scripted"\nwait 50\ncircle 100 100 40\nmove 10 10\ndone "ok"\n');
    process.env.GORILLA_FAKE_SCRIPT_FILE = script;
    const brain = new BrainProcess(
      () => ({ bundledDir: null, brainRoots: [brainDir], pythonOverride: python!, platform: process.platform }),
      join(dir, "brain.log"),
    );
    try {
      const out = await brain.ensure("127.0.0.1", port, "fake:script", ["--decider", "local"], () => ({}));
      expect(out, brain.logTail()).toEqual({ kind: "started" });
      const drawn: DrawCommand[] = [];
      const r = track("dry-run", `ws://127.0.0.1:${port}/v1/session`, brain.ownerToken("127.0.0.1", port), host(drawn));
      await r.session.connect();
      await r.session.captureOnce(true);
      r.session.sendText("draw something");
      await withTimeout(r.done, 30_000, "scripted task");
      expect(drawn.map((d) => d.shape.kind)).toContain("circle");
      // The circle comes as ink.draw (no draw capability); every line is acknowledged ok.
      for (const res of r.results) expect(res.ok, JSON.stringify(res)).toBe(true);
      expect(r.results.map((x) => x.observed?.via)).toContain("dry-run");
      await r.session.close();
      expectValid(r.sent);
    } finally {
      await brain.stop();
    }
  });
});

// Push to talk with speech-to-text on this computer: spoken audio at the
// app's 24 kHz goes over the protocol, the brain transcribes it with an
// on-device model, and the task it starts carries the words. Needs a
// downloaded model: GORILLA_SPEECH_MODELS_DIR (and optionally
// GORILLA_SPEECH_MODEL, default whisper:small).
const speechModels = process.env.GORILLA_SPEECH_MODELS_DIR;
describe.skipIf(!python || !speechModels)("push to talk with on-device speech", () => {
  it("transcribes the request on this computer and starts the task", async () => {
    const dir = mkdtempSync(join(tmpdir(), "gorilla-stt-"));
    process.env.GORILLA_MODELS_DIR = speechModels;
    const port = await freePort();
    const brain = new BrainProcess(
      () => ({ bundledDir: null, brainRoots: [brainDir], pythonOverride: python!, platform: process.platform }),
      join(dir, "brain.log"),
    );
    const spec = process.env.GORILLA_SPEECH_MODEL ?? "whisper:small";
    try {
      const out = await brain.ensure("127.0.0.1", port, "fake:demo", ["--decider", "local", "--stt", spec], () => ({}));
      expect(out, brain.logTail()).toEqual({ kind: "started" });
      const run = track("dry-run", `ws://127.0.0.1:${port}/v1/session`, brain.ownerToken("127.0.0.1", port), host());
      await withTimeout(run.session.connect(), 10_000, "connect");
      expect(await run.session.captureOnce(true)).toBe(true); // as the app does when the talk keys go down
      run.session.sendState(true);
      const wav = readFileSync(join(repo, "tests", "fixtures", "speech.wav"));
      const pcm = new Uint8Array(wav.subarray(44)); // 24 kHz, 16-bit mono
      for (let i = 0; i < pcm.byteLength; i += 4800) run.session.sendAudio(pcm.subarray(i, Math.min(i + 4800, pcm.byteLength)));
      run.session.endAudio();
      await withTimeout(run.done, 120_000, "task from speech").catch((e: Error) => {
        throw new Error(`${e.message}\nopen: ${run.session.open} sent: ${run.sent.map((t) => JSON.parse(t).type).join(",")} said: ${run.said.join("|")} tasks: ${JSON.stringify(run.tasks)}\nerrors: ${run.errors.join(" | ")}\n${brain.logTail()}`);
      });
      const title = run.tasks[0]?.title ?? "";
      expect(run.errors).toEqual([]);
      expect(title.toLowerCase()).toMatch(/open paint and draw a triangle/u);
      await run.session.close();
    } finally {
      delete process.env.GORILLA_MODELS_DIR;
      await brain.stop();
    }
  }, 180_000);
});
