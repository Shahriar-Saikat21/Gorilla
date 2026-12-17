import { describe, expect, it } from "vitest";
import { END_SILENCE_MS, MAX_MS, NO_SPEECH_MS, TAP_MS, Talk, pcmDbfs } from "../src/main/talk";

/** 85 ms of PCM at a given level (a sine at that RMS), as the mic sends it. */
function chunk(db: number): Uint8Array {
  const n = 2048;
  const amp = Math.pow(10, db / 20) * Math.SQRT2 * 32767;
  const out = new Int16Array(n);
  for (let i = 0; i < n; i++) out[i] = Math.round(amp * Math.sin((2 * Math.PI * 220 * i) / 24000));
  return new Uint8Array(out.buffer);
}

function clock() {
  let t = 1_000;
  return { now: () => t, wait: (ms: number) => (t += ms) };
}

/** Feed `ms` of audio at `db`; returns the first action. */
function speak(talk: Talk, c: ReturnType<typeof clock>, db: number, ms: number) {
  for (let done = 0; done < ms; done += 85) {
    c.wait(85);
    const a = talk.audio(chunk(db));
    if (a) return a;
  }
  return null;
}

describe("talk keys", () => {
  it("hold: starts on press and sends on release", () => {
    const c = clock();
    const t = new Talk(c.now);
    expect(t.press()).toEqual({ do: "start" });
    expect(speak(t, c, -20, 1500)).toBeNull(); // talking while held never ends it
    expect(t.release()).toEqual({ do: "send", why: "released" });
    expect(t.mode).toBe("idle");
  });

  it("key repeat while held changes nothing", () => {
    const c = clock();
    const t = new Talk(c.now);
    t.press();
    c.wait(600);
    expect(t.press()).toBeNull();
    expect(t.mode).toBe("held");
  });

  it("tap: keeps listening, and sends once they stop talking", () => {
    const c = clock();
    const t = new Talk(c.now);
    t.press();
    c.wait(TAP_MS - 100);
    expect(t.release()).toBeNull();
    expect(t.mode).toBe("hands-free");
    expect(speak(t, c, -60, 1200)).toBeNull(); // a quiet room before speaking
    expect(speak(t, c, -20, 2000)).toBeNull(); // "open Paint"
    const end = speak(t, c, -60, END_SILENCE_MS + 300);
    expect(end).toEqual({ do: "send", why: "silence" });
  });

  it("tap: a short pause between words does not cut the request", () => {
    const c = clock();
    const t = new Talk(c.now);
    t.press();
    t.release();
    speak(t, c, -22, 800);
    expect(speak(t, c, -60, END_SILENCE_MS - 400)).toBeNull();
    expect(speak(t, c, -22, 800)).toBeNull();
    expect(t.mode).toBe("hands-free");
  });

  it("tap again sends at once", () => {
    const c = clock();
    const t = new Talk(c.now);
    t.press();
    t.release();
    speak(t, c, -20, 700);
    expect(t.press()).toEqual({ do: "send", why: "tapped" });
  });

  it("tap with nothing said gives up after a while", () => {
    const c = clock();
    const t = new Talk(c.now);
    t.press();
    t.release();
    expect(speak(t, c, -62, NO_SPEECH_MS + 200)).toEqual({ do: "send", why: "no-speech" });
  });

  it("the timer ends it even if the mic sends nothing", () => {
    const c = clock();
    const t = new Talk(c.now);
    t.press();
    t.release();
    c.wait(NO_SPEECH_MS + 1);
    expect(t.tick()).toEqual({ do: "send", why: "no-speech" });
  });

  it("a noisy room (fan) is not taken for speech", () => {
    const c = clock();
    const t = new Talk(c.now);
    t.toggle();
    expect(speak(t, c, -38, 3000)).toBeNull(); // steady fan noise
    expect(t.heard).toBe(false);
    expect(speak(t, c, -18, 1500)).toBeNull(); // the voice over it
    expect(t.heard).toBe(true);
    expect(speak(t, c, -38, END_SILENCE_MS + 300)).toEqual({ do: "send", why: "silence" });
  });

  it("speech in the very first chunk still counts", () => {
    const c = clock();
    const t = new Talk(c.now);
    t.toggle();
    speak(t, c, -20, 85);
    expect(t.heard).toBe(true);
  });

  it("very long requests are sent before the brain's limit", () => {
    const c = clock();
    const t = new Talk(c.now);
    t.toggle();
    expect(speak(t, c, -20, MAX_MS + 200)).toEqual({ do: "send", why: "too-long" });
  });

  it("the mic button starts hands-free and a second click sends", () => {
    const c = clock();
    const t = new Talk(c.now);
    expect(t.toggle()).toEqual({ do: "start" });
    expect(t.mode).toBe("hands-free");
    expect(t.toggle()).toEqual({ do: "send", why: "tapped" });
  });

  it("reset (Esc twice) stops without sending", () => {
    const c = clock();
    const t = new Talk(c.now);
    t.toggle();
    t.reset();
    expect(t.mode).toBe("idle");
    expect(t.audio(chunk(-20))).toBeNull();
    expect(t.release()).toBeNull();
  });

  it("measures loudness", () => {
    expect(pcmDbfs(chunk(-20))).toBeCloseTo(-20, 0);
    expect(pcmDbfs(new Uint8Array(0))).toBe(-120);
  });
});
