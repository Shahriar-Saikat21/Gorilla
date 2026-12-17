// The main-process side of screen capture, the microphone and playback. The
// hidden media page holds the streams; this asks it for frames and forwards
// audio. One display is shared at a time (the one picked in Settings, or the
// primary display), at most `maxWidth` pixels wide.

import { desktopCapturer, ipcMain, screen, session as electronSession, type BrowserWindow, type Display } from "electron";
import type { GrabResult, MediaCommand } from "@shared/ipc";
import type { DisplayInfo } from "@shared/protocol";
import type { GrabbedFrame } from "./session";

export interface MediaCallbacks {
  onAudio(pcm: Uint8Array): void;
  onEvent(kind: string, detail?: string, on?: boolean): void;
  log(line: string): void;
}

export class MediaBridge {
  private reqId = 0;
  private pending = new Map<number, (r: GrabResult) => void>();
  private captureFor: { displayId: number; sourceId: string } | null = null;
  private starting: Promise<void> | null = null;
  private pendingSource: Electron.DesktopCapturerSource | null = null;

  constructor(
    private readonly host: () => BrowserWindow | null,
    private readonly cb: MediaCallbacks,
  ) {
    ipcMain.on("media:grabbed", (e, r: GrabResult) => {
      if (!this.fromHost(e)) return;
      const done = this.pending.get(r.reqId);
      if (done) {
        this.pending.delete(r.reqId);
        done(r);
      }
    });
    ipcMain.on("media:audio", (e, pcm: ArrayBuffer) => {
      if (!this.fromHost(e) || !(pcm instanceof ArrayBuffer)) return;
      this.cb.onAudio(new Uint8Array(pcm));
    });
    ipcMain.on("media:event", (e, ev: { kind: string; detail?: string; on?: boolean }) => {
      if (!this.fromHost(e)) return;
      if (ev.kind === "capture-ended" || ev.kind === "capture-error") this.captureFor = null;
      this.cb.onEvent(ev.kind, ev.detail, ev.on);
    });
    // getDisplayMedia in the media page gets the source picked here, with no picker.
    electronSession.defaultSession.setDisplayMediaRequestHandler((_req, callback) => {
      const src = this.pendingSource;
      if (src) callback({ video: src });
      else callback({});
    });
  }

  private fromHost(e: Electron.IpcMainEvent): boolean {
    const h = this.host();
    return !!h && !h.isDestroyed() && e.sender === h.webContents;
  }

  private send(c: MediaCommand): void {
    const h = this.host();
    if (h && !h.isDestroyed()) h.webContents.send("media:command", c);
  }

  /** The display to share: the one picked in Settings, else the primary one. */
  display(displayId: number): Display {
    const all = screen.getAllDisplays();
    return all.find((d) => d.id === displayId) ?? screen.getPrimaryDisplay();
  }

  /** Displays for session.create, the shared one first (the brain uses the first until frames arrive). */
  displays(displayId: number): DisplayInfo[] {
    const shared = this.display(displayId);
    const rest = screen.getAllDisplays().filter((d) => d.id !== shared.id);
    return [shared, ...rest].map((d) => ({
      id: protocolDisplayId(d.id),
      width_pt: d.bounds.width,
      height_pt: d.bounds.height,
      scale: d.scaleFactor > 0 ? d.scaleFactor : 1,
      origin: [d.bounds.x, d.bounds.y],
    }));
  }

  private async ensureCapture(display: Display): Promise<void> {
    if (this.captureFor?.displayId === display.id) return;
    if (this.starting) return this.starting;
    this.starting = (async () => {
      const sources = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 0, height: 0 } });
      if (sources.length === 0) throw new Error("no screen to capture (is screen recording allowed for Gorilla?)");
      const src = sources.find((s) => s.display_id === String(display.id)) ?? (sources.length === 1 ? sources[0] : sources.find((s) => s.display_id === "")) ?? sources[0]!;
      this.pendingSource = src;
      const size = { width: Math.round(display.bounds.width * display.scaleFactor), height: Math.round(display.bounds.height * display.scaleFactor) };
      this.send({ op: "capture-start", sourceId: src.id, ...size });
      this.captureFor = { displayId: display.id, sourceId: src.id };
    })().finally(() => {
      this.starting = null;
    });
    return this.starting;
  }

  /** One frame of the shared display, or null (no permission, no stream yet). */
  async grab(displayId: number, maxWidth: number): Promise<GrabbedFrame | null> {
    const display = this.display(displayId);
    try {
      await this.ensureCapture(display);
    } catch (e) {
      this.cb.log(`capture: ${(e as Error).message}`);
      return null;
    }
    const reqId = ++this.reqId;
    const result = await new Promise<GrabResult>((resolve) => {
      const t = setTimeout(() => {
        this.pending.delete(reqId);
        resolve({ reqId, ok: false, error: "timeout" });
      }, 4000);
      this.pending.set(reqId, (r) => {
        clearTimeout(t);
        resolve(r);
      });
      this.send({ op: "grab", reqId, maxWidth, quality: 0.72 });
    });
    if (!result.ok || !result.jpeg || !result.width || !result.height) {
      if (result.error && result.error !== "no-frame") this.cb.log(`grab failed: ${result.error}`);
      return null;
    }
    const b = display.bounds;
    return {
      jpeg: new Uint8Array(result.jpeg),
      width: result.width,
      height: result.height,
      region: [b.x, b.y, b.width, b.height],
      display: protocolDisplayId(display.id),
      print: result.print,
    };
  }

  stopCapture(): void {
    this.captureFor = null;
    this.send({ op: "capture-stop" });
  }

  micStart(): void {
    this.send({ op: "mic-start" });
  }
  micStop(): void {
    this.send({ op: "mic-stop" });
  }
  voice(pcm: Uint8Array): void {
    const copy = pcm.slice().buffer;
    this.send({ op: "voice-chunk", pcm: copy });
  }
  voiceStop(): void {
    this.send({ op: "voice-stop" });
  }
  speak(text: string, lang: string): void {
    this.send({ op: "speak", text, lang });
  }
  speakStop(): void {
    this.send({ op: "speak-stop" });
  }
}

/** Electron display ids can exceed the protocol's uint32; fold them into range. */
export function protocolDisplayId(id: number): number {
  const n = Math.abs(Math.trunc(id));
  return n <= 0xffffffff ? n : n % 0xffffffff;
}
