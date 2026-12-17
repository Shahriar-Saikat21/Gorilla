// koffi is loaded when an input backend is picked, not when the app starts:
// a native module that fails to load then turns Drive off instead of
// stopping Gorilla.

import { createRequire } from "node:module";
import type koffiModule from "koffi";

export type Koffi = typeof koffiModule;

export function loadKoffi(): Koffi {
  const req = createRequire(__filename);
  const m = req("koffi") as Koffi & { default?: Koffi };
  return m.default ?? m;
}
