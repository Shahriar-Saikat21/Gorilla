// Gorilla was called Elvii. On the first start after the rename, take the
// user's Elvii profile along: settings, saved keys, history, and on Windows
// and Linux the "Local State" file that holds the key the saved API keys are
// encrypted with (macOS keeps that key in the Keychain under the old name, so
// keys may need entering again there). The Elvii folders are copied, never
// moved or deleted, except the big speech-model folder in the home directory,
// which is moved (1+ GB; nothing else uses it).

import { cpSync, existsSync, mkdirSync, renameSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

/** Files of an app profile worth carrying over (relative to userData). */
export const PROFILE_FILES = ["settings.json", "keys.json", "history.json", "Local State"];

export interface MigrateResult {
  profile: string[];
  home: string | null;
}

/**
 * userData: Gorilla's profile folder (…/Gorilla). The old one is its sibling
 * …/Elvii. Runs only when Gorilla has no settings yet.
 */
export function migrateFromElvii(userData: string, home = homedir()): MigrateResult {
  const out: MigrateResult = { profile: [], home: null };
  try {
    const old = join(dirname(userData), "Elvii");
    if (!existsSync(join(userData, "settings.json")) && existsSync(join(old, "settings.json"))) {
      mkdirSync(userData, { recursive: true });
      for (const f of PROFILE_FILES) {
        const from = join(old, f);
        if (existsSync(from) && !existsSync(join(userData, f))) {
          cpSync(from, join(userData, f));
          out.profile.push(f);
        }
      }
    }
    // The brain's data folder: speech models, app notes.
    const oldHome = join(home, ".elvii");
    const newHome = join(home, ".gorilla");
    if (existsSync(oldHome) && !existsSync(newHome)) {
      renameSync(oldHome, newHome);
      out.home = newHome;
    } else if (existsSync(join(oldHome, "models")) && !existsSync(join(newHome, "models"))) {
      // The brain may have made ~/.gorilla already (its control files): still
      // take the downloaded speech models along, they are the big part.
      mkdirSync(newHome, { recursive: true });
      renameSync(join(oldHome, "models"), join(newHome, "models"));
      out.home = join(newHome, "models");
    }
  } catch {
    /* best effort: a fresh profile still works */
  }
  return out;
}
