// Writes brain/locks/{windows,macos,linux}.txt: every package the bundled
// brain installs, at the exact versions pinned in brain/pyproject.toml, with
// the SHA-256 of every file PyPI offers for it. Run after changing a pin:
//   npm run lock-brain

import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const BRAIN = join(resolve(dirname(fileURLToPath(import.meta.url)), ".."), "brain");
const PYTHON_MINOR = "3.13"; // the minor version scripts/stage-brain.mjs installs
const TARGETS = [
  // Every installer ships on-device speech-to-text (the local-stt extra).
  { name: "windows", platform: "x86_64-pc-windows-msvc", extras: ["local-stt"] },
  { name: "macos", platform: "aarch64-apple-darwin", extras: ["local-stt"] },
  { name: "linux", platform: "x86_64-unknown-linux-gnu", extras: ["local-stt"] },
];

for (const t of TARGETS) {
  const args = ["pip", "compile", join(BRAIN, "pyproject.toml"), "--generate-hashes", "--python-version", PYTHON_MINOR,
    "--python-platform", t.platform, "--index-url", "https://pypi.org/simple", "--no-header", "--quiet",
    "-o", join(BRAIN, "locks", `${t.name}.txt`), ...t.extras.flatMap((e) => ["--extra", e])];
  const r = spawnSync("uv", args, { stdio: "inherit", cwd: BRAIN });
  if (r.status !== 0) {
    console.error(`lock-brain: ${t.name} failed`);
    process.exit(1);
  }
  console.log(`  brain/locks/${t.name}.txt`);
}
