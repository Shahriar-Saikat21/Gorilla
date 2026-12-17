// The hidden media page: holds the screen stream, the microphone, voice
// playback and speech. The main process drives it with commands and gets
// frames (JPEG), PCM16 24 kHz mono audio and events back. It never decides
// anything and never talks to the network.

import type { MediaCommand } from "@shared/ipc";

const PCM_RATE = 24_000;
const PRINT_W = 32;
const PRINT_H = 18;

type FrameSource = { width: number; height: number; draw(ctx: OffscreenCanvasRenderingContext2D, w: number, h: number): void; close?(): void };

let stream: MediaStream | null = null;
let latest: FrameSource | null = null;
let reader: ReadableStreamDefaultReader<VideoFrame> | null = null;
let video: HTMLVideoElement | null = null;

function stopCapture(): void {
  void reader?.cancel().catch(() => undefined);
  reader = null;
  latest?.close?.();
  latest = null;
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  if (video) {
    video.srcObject = null;
    video.remove();
    video = null;
  }
}

async function startCapture(width: number, height: number): Promise<void> {
  stopCapture();
  // The main process answers this with the display it picked (no picker).
  stream = await navigator.mediaDevices.getDisplayMedia({
    video: { width: { ideal: width }, height: { ideal: height }, frameRate: { ideal: 5, max: 10 } },
    audio: false,
  });
  const track = stream.getVideoTracks()[0];
  if (!track) throw new Error("no video track");
  track.addEventListener("ended", () => {
    stopCapture();
    window.gorilla.mediaEvent({ kind: "capture-ended" });
  });
  const Processor = (globalThis as unknown as { MediaStreamTrackProcessor?: new (o: { track: MediaStreamTrack }) => { readable: ReadableStream<VideoFrame> } })
    .MediaStreamTrackProcessor;
  if (Processor) {
    reader = new Processor({ track }).readable.getReader();
    const r = reader;
    void (async () => {
      try {
        for (;;) {
          const { value, done } = await r.read();
          if (done || !value) break;
          latest?.close?.();
          const frame = value;
          latest = {
            width: frame.displayWidth,
            height: frame.displayHeight,
            draw: (ctx, w, h) => ctx.drawImage(frame, 0, 0, w, h),
            close: () => frame.close(),
          };
        }
      } catch {
        /* stream ended */
      }
    })();
  } else {
    video = document.createElement("video");
    video.muted = true;
    video.srcObject = stream;
    document.body.appendChild(video);
    await video.play();
    const v = video;
    latest = { get width() { return v.videoWidth; }, get height() { return v.videoHeight; }, draw: (ctx, w, h) => ctx.drawImage(v, 0, 0, w, h) } as FrameSource;
  }
}

async function waitForFrame(ms: number): Promise<FrameSource | null> {
  const end = performance.now() + ms;
  while (performance.now() < end) {
    if (latest && latest.width > 0 && latest.height > 0) return latest;
    await new Promise((r) => setTimeout(r, 40));
  }
  return null;
}

async function grab(reqId: number, maxWidth: number, quality: number): Promise<void> {
  try {
    const f = await waitForFrame(2500);
    if (!f) {
      window.gorilla.mediaGrabbed({ reqId, ok: false, error: "no-frame" });
      return;
    }
    const scale = Math.min(1, maxWidth / f.width);
    const w = Math.max(1, Math.round(f.width * scale));
    const h = Math.max(1, Math.round(f.height * scale));
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext("2d", { alpha: false })!;
    ctx.imageSmoothingQuality = "high";
    f.draw(ctx, w, h);
    const blob = await canvas.convertToBlob({ type: "image/jpeg", quality });
    // A tiny grayscale copy: the main process sends a frame only when it changed.
    const small = new OffscreenCanvas(PRINT_W, PRINT_H);
    const sctx = small.getContext("2d", { willReadFrequently: true })!;
    sctx.drawImage(canvas, 0, 0, PRINT_W, PRINT_H);
    const px = sctx.getImageData(0, 0, PRINT_W, PRINT_H).data;
    const print: number[] = [];
    for (let i = 0; i < px.length; i += 4) print.push(Math.round(0.299 * px[i]! + 0.587 * px[i + 1]! + 0.114 * px[i + 2]!));
    window.gorilla.mediaGrabbed({ reqId, ok: true, jpeg: await blob.arrayBuffer(), width: w, height: h, print });
  } catch (e) {
    window.gorilla.mediaGrabbed({ reqId, ok: false, error: (e as Error).message });
  }
}

// ---------------------------------------------------------------- microphone

// The microphone opens on the first press of the talk keys and stays open
// (sending nothing) for WARM_MS (5 minutes) after a release, so the next press records
// at once. Opening it takes up to a second on Windows, which used to cut off
// the first words. A short pre-roll from just before the press is sent too.
// Audio goes to the brain only while the keys are held.

const WARM_MS = 5 * 60_000;
const PREROLL_SAMPLES = Math.round(PCM_RATE * 0.3);
const TAIL_MS = 60; // the last buffer after release

type Mic = { ctx: AudioContext; stream: MediaStream; node: ScriptProcessorNode; src: MediaStreamAudioSourceNode };
let mic: Mic | null = null;
let opening: Promise<Mic | null> | null = null;
let talking = false;
let sendUntil = 0; // keeps sending briefly after release
let closeTimer: ReturnType<typeof setTimeout> | null = null;
let preroll: Int16Array[] = [];
let prerollLen = 0;

function toPcm(input: Float32Array): Int16Array {
  const out = new Int16Array(input.length);
  for (let i = 0; i < input.length; i++) {
    const v = Math.max(-1, Math.min(1, input[i]!));
    out[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
  }
  return out;
}

async function openMic(): Promise<Mic | null> {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: true } });
    // Chromium resamples the microphone to the context's rate.
    const ctx = new AudioContext({ sampleRate: PCM_RATE });
    const src = ctx.createMediaStreamSource(stream);
    const node = ctx.createScriptProcessor(2048, 1, 1);
    let announced = false;
    node.onaudioprocess = (ev) => {
      const pcm = toPcm(ev.inputBuffer.getChannelData(0));
      if (talking && !announced) {
        // A cold microphone takes up to a second to start: say when it records.
        announced = true;
        readyCue();
      }
      if (talking || performance.now() < sendUntil) {
        window.gorilla.mediaAudio(pcm.buffer as ArrayBuffer);
        return;
      }
      preroll.push(pcm);
      prerollLen += pcm.length;
      while (preroll.length > 1 && prerollLen - preroll[0]!.length >= PREROLL_SAMPLES) prerollLen -= preroll.shift()!.length;
    };
    src.connect(node);
    node.connect(ctx.destination);
    return { ctx, stream, node, src };
  } catch (e) {
    window.gorilla.mediaEvent({ kind: "mic-error", detail: (e as Error).message });
    return null;
  }
}

let cueCtx: AudioContext | null = null;

/** A soft two-note blip: the microphone is recording now. */
function readyCue(): void {
  try {
    cueCtx ??= new AudioContext();
    const ctx = cueCtx;
    const t = ctx.currentTime;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.06, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
    gain.connect(ctx.destination);
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(660, t);
    osc.frequency.setValueAtTime(880, t + 0.06);
    osc.connect(gain);
    osc.start(t);
    osc.stop(t + 0.15);
  } catch {
    /* no audio output: nothing to play */
  }
}

function closeMic(): void {
  closeTimer = null;
  const m = mic;
  mic = null;
  preroll = [];
  prerollLen = 0;
  if (!m) return;
  m.node.disconnect();
  m.src.disconnect();
  m.stream.getTracks().forEach((t) => t.stop());
  void m.ctx.close();
}

/**
 * A kept-open stream can go dead on Windows (Chromium then delivers exact
 * zeros, or nothing at all, once focus moves to another app). A real
 * microphone never sends exact zeros, so: dead when the track ended or was
 * muted, the context stopped, or the last moments held no sound at all.
 */
function warmMicIsDead(m: Mic): boolean {
  const track = m.stream.getAudioTracks()[0];
  if (!track || track.readyState !== "live" || track.muted || !track.enabled) return true;
  if (m.ctx.state !== "running") return true;
  if (prerollLen === 0) return true; // no audio arrived since the last request
  return preroll.every((c) => c.every((v) => v === 0));
}

async function micStart(): Promise<void> {
  talking = true;
  if (closeTimer) {
    clearTimeout(closeTimer);
    closeTimer = null;
  }
  if (mic && !warmMicIsDead(mic)) {
    // Warm: the words said just before the keys went down come first.
    for (const chunk of preroll) window.gorilla.mediaAudio(chunk.buffer as ArrayBuffer);
    preroll = [];
    prerollLen = 0;
    return;
  }
  if (mic) closeMic(); // it went quiet for good: open the microphone again
  if (!opening) {
    opening = openMic().then((m) => {
      opening = null;
      mic = m;
      // Released while it was opening: keep it warm, close it later.
      if (m && !talking && !closeTimer) closeTimer = setTimeout(closeMic, WARM_MS);
      return m;
    });
  }
  await opening;
}

function micStop(): void {
  if (!talking) return;
  talking = false;
  sendUntil = performance.now() + TAIL_MS;
  preroll = [];
  prerollLen = 0;
  if (closeTimer) clearTimeout(closeTimer);
  closeTimer = mic ? setTimeout(closeMic, WARM_MS) : null;
}

// ---------------------------------------------------------------- voice out

let player: { ctx: AudioContext; at: number } | null = null;

function playChunk(pcm: ArrayBuffer): void {
  if (!player) player = { ctx: new AudioContext({ sampleRate: PCM_RATE }), at: 0 };
  const samples = new Int16Array(pcm);
  if (samples.length === 0) return;
  const buf = player.ctx.createBuffer(1, samples.length, PCM_RATE);
  const ch = buf.getChannelData(0);
  for (let i = 0; i < samples.length; i++) ch[i] = samples[i]! / 0x8000;
  const src = player.ctx.createBufferSource();
  src.buffer = buf;
  src.connect(player.ctx.destination);
  const start = Math.max(player.ctx.currentTime + 0.02, player.at);
  src.start(start);
  player.at = start + buf.duration;
}

function voiceStop(): void {
  if (!player) return;
  void player.ctx.close();
  player = null;
}

// ---------------------------------------------------------------- speech

function speak(text: string, lang: string): void {
  const synth = window.speechSynthesis;
  if (!synth) return;
  const u = new SpeechSynthesisUtterance(text.slice(0, 1200));
  if (lang) u.lang = lang;
  u.onstart = () => window.gorilla.mediaEvent({ kind: "speaking", on: true });
  u.onend = () => window.gorilla.mediaEvent({ kind: "speaking", on: synth.speaking });
  synth.speak(u);
}

export function startMediaHost(): void {
  window.gorilla.onMedia((c: MediaCommand) => {
    switch (c.op) {
      case "capture-start":
        startCapture(c.width, c.height).catch((e: Error) => window.gorilla.mediaEvent({ kind: "capture-error", detail: e.message }));
        break;
      case "capture-stop":
        stopCapture();
        break;
      case "grab":
        void grab(c.reqId, c.maxWidth, c.quality);
        break;
      case "mic-start":
        void micStart();
        break;
      case "mic-stop":
        micStop();
        break;
      case "voice-chunk":
        playChunk(c.pcm);
        break;
      case "voice-stop":
        voiceStop();
        break;
      case "speak":
        speak(c.text, c.lang);
        break;
      case "speak-stop":
        window.speechSynthesis?.cancel();
        window.gorilla.mediaEvent({ kind: "speaking", on: false });
        break;
    }
  });
}
