// Picks the injector for this OS. Loading never throws: an OS that cannot
// post input gets an injector that says why, and dry-run and guide still work.

import { BaseInjector } from "./base";
import { loadDarwin } from "./darwin";
import { loadWin32 } from "./win32";
import { loadX11, waylandOnly } from "./x11";

export interface InputSystem {
  injector: BaseInjector;
  frontmostApp(): string | null;
  /** Remember the app window with the keyboard; the function returned gives the keyboard back to it. */
  rememberFocus(): (() => void) | null;
}

export function createInput(toPhysical: (x: number, y: number) => [number, number], log: (l: string) => void): InputSystem {
  try {
    if (process.platform === "win32") {
      const w = loadWin32(toPhysical);
      return { injector: new BaseInjector("sendinput", w.primitives, null), frontmostApp: w.frontmostApp, rememberFocus: w.rememberFocus };
    }
    if (process.platform === "darwin") {
      return { injector: new BaseInjector("quartz", loadDarwin(), null), frontmostApp: () => null, rememberFocus: () => null };
    }
    if (process.platform === "linux") {
      if (waylandOnly()) {
        return {
          injector: new BaseInjector("xtest", null, "Drive mode needs an X11 session on Linux. On Wayland, Gorilla plans and guides but does not click or type."),
          frontmostApp: () => null,
          rememberFocus: () => null,
        };
      }
      return { injector: new BaseInjector("xtest", loadX11(toPhysical), null), frontmostApp: () => null, rememberFocus: () => null };
    }
  } catch (e) {
    log(`input backend unavailable: ${(e as Error).message}`);
    return { injector: new BaseInjector("none", null, `Input is not available: ${(e as Error).message}`), frontmostApp: () => null, rememberFocus: () => null };
  }
  return { injector: new BaseInjector("none", null, "This system is not supported for Drive mode."), frontmostApp: () => null, rememberFocus: () => null };
}
