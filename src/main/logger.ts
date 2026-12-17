// A small rotating log file in the app's logs folder. Never holds keys: the
// callers redact, and nothing here logs request text or typed text.

import { createWriteStream, existsSync, mkdirSync, renameSync, statSync, type WriteStream } from "node:fs";
import { dirname } from "node:path";

const MAX_BYTES = 2 * 1024 * 1024;

export class Logger {
  private out: WriteStream | null = null;

  constructor(readonly path: string) {
    try {
      mkdirSync(dirname(path), { recursive: true });
      if (existsSync(path) && statSync(path).size > MAX_BYTES) renameSync(path, `${path}.1`);
      this.out = createWriteStream(path, { flags: "a", mode: 0o600 });
    } catch {
      this.out = null;
    }
  }

  private write(level: string, line: string): void {
    const text = `${new Date().toISOString()} ${level} ${line.replace(/\s+$/u, "")}\n`;
    this.out?.write(text);
    if (process.env.ELECTRON_RENDERER_URL) process.stdout.write(text);
  }

  info(line: string): void {
    this.write("INFO", line);
  }
  warn(line: string): void {
    this.write("WARN", line);
  }
  error(line: string): void {
    this.write("ERROR", line);
  }
  close(): void {
    this.out?.end();
    this.out = null;
  }
}
