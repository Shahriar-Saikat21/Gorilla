// Stages the brain that ships inside the app: a relocatable CPython
// (python-build-standalone, installed by uv) plus the gorilla package and its
// exact, hash-locked dependencies. electron-builder copies build/brain into
// the app's resources/brain. Run it on the OS you build for:
//
//   node scripts/stage-brain.mjs            stage for this OS
//   node scripts/stage-brain.mjs --check    only smoke-test what is staged
//
// Dependencies come from PyPI only, by SHA-256: brain/locks/windows.txt,
// brain/locks/macos.txt or brain/locks/linux.txt (npm run lock-brain writes them
// from brain/pyproject.toml's exact pins).

import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const BRAIN = join(ROOT, "brain");
const OUT = join(ROOT, "build", "brain");
const RUNTIME_DIR = join(OUT, ".runtime");
// Bump deliberately; it must match the minor version the locks were compiled for.
const PYTHON = process.env.GORILLA_BRAIN_PYTHON ?? "3.13.15";
const INDEX = "https://pypi.org/simple";
const plat = process.platform;
const py = plat === "win32" ? join(OUT, "python", "python.exe") : join(OUT, "python", "bin", "python3");

const log = (m) => console.log(`  ${m}`);

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: "inherit", cwd: ROOT, ...opts, env: { ...process.env, UV_LINK_MODE: "copy", ...(opts.env ?? {}) } });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`${cmd} ${args.slice(0, 3).join(" ")} … exited with ${r.status}`);
}

function uv() {
  try {
    execFileSync("uv", ["--version"], { stdio: "ignore" });
    return "uv";
  } catch {
    throw new Error("uv is needed to stage the brain: https://docs.astral.sh/uv/getting-started/installation/");
  }
}

function lockFile() {
  const name = plat === "win32" ? "windows" : plat === "darwin" ? "macos" : "linux";
  const lock = join(BRAIN, "locks", `${name}.txt`);
  if (!existsSync(lock)) throw new Error(`no lock for this OS at ${lock}: run npm run lock-brain`);
  return lock;
}

const PRUNE = ["test", "idlelib", "tkinter", "turtledemo", "ensurepip", "lib2to3", "pydoc_data"];

function prune(dir) {
  const lib = plat === "win32" ? join(dir, "Lib") : join(dir, "lib", `python${PYTHON.split(".").slice(0, 2).join(".")}`);
  for (const p of PRUNE) rmSync(join(lib, p), { recursive: true, force: true });
  for (const p of ["include", "share", "tcl"]) rmSync(join(dir, p), { recursive: true, force: true });
  const site = join(lib, "site-packages");
  if (existsSync(site)) for (const n of readdirSync(site)) if (/^(pip|setuptools|_distutils_hack)([-.]|$)|^distutils-precedence\.pth$/u.test(n)) rmSync(join(site, n), { recursive: true, force: true });
  // Bytecode is written at first run where allowed; the app runs python -B, so drop caches.
  const walk = (d) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (!statSync(p).isDirectory()) continue;
      if (n === "__pycache__") rmSync(p, { recursive: true, force: true });
      else walk(p);
    }
  };
  walk(dir);
}

function check() {
  if (!existsSync(py)) throw new Error(`no staged brain at ${py}`);
  const out = execFileSync(py, ["-I", "-B", "-c", "import gorilla, gorilla.cli, websockets, httpx; print(gorilla.__file__)"], { encoding: "utf8" });
  if (!out.includes(join("brain", "python"))) throw new Error(`the staged brain imports gorilla from outside the bundle: ${out.trim()}`);
  execFileSync(py, ["-I", "-B", "-m", "gorilla.cli", "serve", "--help"], { stdio: "ignore" });
  log(`staged brain ok: ${out.trim()}`);
}

function stage() {
  const uvBin = uv();
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(RUNTIME_DIR, { recursive: true });
  log(`installing CPython ${PYTHON} (python-build-standalone)`);
  run(uvBin, ["python", "install", PYTHON, "--install-dir", RUNTIME_DIR, "--no-bin"], { env: { ...process.env, UV_PYTHON_INSTALL_DIR: RUNTIME_DIR } });
  const got = readdirSync(RUNTIME_DIR).find((n) => n.startsWith(`cpython-${PYTHON}`));
  if (!got) throw new Error(`uv did not install cpython-${PYTHON} into ${RUNTIME_DIR}`);
  renameSync(join(RUNTIME_DIR, got), join(OUT, "python"));
  rmSync(RUNTIME_DIR, { recursive: true, force: true });

  const lock = lockFile();
  log(`installing dependencies from ${lock} (hashes required)`);
  run(uvBin, ["pip", "install", "--python", py, "--break-system-packages", "--require-hashes", "--no-deps", "--only-binary", ":all:", "--index-url", INDEX, "-r", lock]);
  log("installing the gorilla brain");
  // Build from a copy: setuptools writes build/ and *.egg-info next to the sources.
  const src = mkdtempSync(join(tmpdir(), "gorilla-brain-"));
  try {
    for (const n of ["pyproject.toml", "README.md", "src"]) {
      if (existsSync(join(BRAIN, n))) cpSync(join(BRAIN, n), join(src, n), { recursive: true, filter: (p) => !/__pycache__|\.egg-info/u.test(p) });
    }
    run(uvBin, ["pip", "install", "--python", py, "--break-system-packages", "--no-deps", "--reinstall-package", "gorilla", src]);
  } finally {
    rmSync(src, { recursive: true, force: true });
  }
  prune(join(OUT, "python"));
  const version = execFileSync(py, ["-I", "-B", "-c", "import importlib.metadata as m; print(m.version('gorilla'))"], { encoding: "utf8" }).trim();
  const manifest = {
    runtime: { python: PYTHON, source: "python-build-standalone via uv" },
    gorilla: version,
    platform: `${plat}-${process.arch}`,
    lock: { file: lock.replace(ROOT, "").replace(/\\/gu, "/"), sha256: createHash("sha256").update(readFileSync(lock)).digest("hex") },
    staged: new Date().toISOString(),
  };
  writeFileSync(join(OUT, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  check();
}

try {
  if (process.argv.includes("--check")) check();
  else stage();
} catch (e) {
  console.error(`stage-brain: ${e.message}`);
  process.exit(1);
}
