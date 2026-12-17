// `open "App, folder or website"`: start or bring forward an app, open a
// folder, or open a web page (https://…, or a bare address like facebook.com)
// or an email draft (mailto:) in the default browser or mail app.
// The name comes from the model (checked by the brain's safety gate), so it
// never passes through a shell command line: it goes as one argv entry or an
// environment variable, and links and executables by path are refused here.

import { execFile } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const run = (file: string, args: string[], env?: NodeJS.ProcessEnv): Promise<void> =>
  new Promise((resolve, reject) => {
    execFile(file, args, { timeout: 15_000, windowsHide: true, env: env ?? process.env }, (err) => (err ? reject(err) : resolve()));
  });

// Top-level domains that make a bare name a web address: "facebook.com",
// "news.ycombinator.com". File extensions ("notes.txt", "setup.exe") are not here.
const TLDS = new Set(
  (
    "com org net edu gov io ai co app dev me tv gg xyz info biz us uk ca au in de fr es it nl be ch at se no dk fi pl pt br mx ar jp kr cn tw hk sg " +
    "nz za ru ua tr ir il ae sa eg ng ke id my th vn ph pk bd lk np eu asia online site store tech blog cloud page news live"
  ).split(" "),
);

/**
 * A web address for `open`: an http(s) link as is, a bare address
 * ("facebook.com", "www.youtube.com/feed") with https:// in front, a mailto:
 * draft as is. Null when the name is not one.
 */
export function webAddress(target: string): string | null {
  const t = target.trim();
  let candidate: string | null = null;
  if (/^https?:\/\//iu.test(t) || /^mailto:/iu.test(t)) candidate = t;
  else if (/^(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.([a-z]{2,10})(?:[/?#]\S*)?$/iu.test(t) && !/\s/u.test(t)) {
    const tld = /\.([a-z]{2,10})(?:[/?#]|$)/iu.exec(t)?.[1]?.toLowerCase();
    if (tld && TLDS.has(tld)) candidate = `https://${t}`;
  }
  if (!candidate) return null;
  try {
    const u = new URL(candidate);
    if (u.protocol === "mailto:") return u.href;
    if ((u.protocol !== "https:" && u.protocol !== "http:") || !u.hostname || u.username || u.password) return null;
    return u.href;
  } catch {
    return null;
  }
}

/** Refused: links that run code or open local files, and programs by path. `open` is for apps, folders and web pages. */
export function openRefusal(target: string): string | null {
  const t = target.trim();
  if (webAddress(t)) return null;
  if (/^[a-z][a-z0-9+.-]*:/iu.test(t) && !/^[a-z]:[\\/]/iu.test(t)) {
    return "bad_command: open takes an app, a folder or a web address (https://…), not this kind of link";
  }
  if (/\.(exe|bat|cmd|com|ps1|vbs|js|msi|scr|sh|command|app\/)$/iu.test(t) && /[\\/]/u.test(t)) {
    return "bad_command: open takes an app name, not a program path";
  }
  return null;
}

function expandHome(p: string): string {
  return p.startsWith("~") ? join(homedir(), p.slice(1)) : p;
}

function isDir(p: string): boolean {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/** Linux: a .desktop entry whose Name matches, as its id for gtk-launch. */
function desktopEntry(name: string): string | null {
  const dirs = [
    join(homedir(), ".local/share/applications"),
    "/usr/share/applications",
    "/usr/local/share/applications",
    "/var/lib/flatpak/exports/share/applications",
    join(homedir(), ".local/share/flatpak/exports/share/applications"),
  ];
  const want = name.trim().toLowerCase();
  for (const d of dirs) {
    let files: string[] = [];
    try {
      files = readdirSync(d).filter((f) => f.endsWith(".desktop"));
    } catch {
      continue;
    }
    for (const f of files) {
      const id = f.slice(0, -".desktop".length);
      if (id.toLowerCase() === want) return id;
      try {
        const text = readFileSync(join(d, f), "utf8");
        const m = /^Name=(.+)$/mu.exec(text);
        if (m && m[1]!.trim().toLowerCase() === want && !/^NoDisplay=true$/mu.test(text)) return id;
      } catch {
        /* unreadable entry */
      }
    }
  }
  return null;
}

/**
 * Windows: find the app as the Start menu names it ("Paint", "Calculator",
 * "Microsoft Edge"), exactly or by the shortest name that starts with it, and
 * launch it through shell:AppsFolder, which works for Store and desktop apps
 * alike. Otherwise Start-Process, which resolves App Paths and PATH
 * ("mspaint", "notepad", "chrome"). The name is read from the environment and
 * never parsed as PowerShell code; with GORILLA_OPEN_RESOLVE_ONLY set the script
 * prints what it would launch instead (tests).
 */
export const WINDOWS_OPEN_SCRIPT = [
  "$n = $env:GORILLA_OPEN_TARGET",
  "$apps = @(Get-StartApps)",
  "$app = $apps | Where-Object { $_.Name -eq $n } | Select-Object -First 1",
  "if (-not $app) { $p = [System.Management.Automation.WildcardPattern]::Escape($n) + '*'; $app = $apps | Where-Object { $_.Name -like $p } | Sort-Object { $_.Name.Length } | Select-Object -First 1 }",
  "if ($env:GORILLA_OPEN_RESOLVE_ONLY) { if ($app) { 'app ' + $app.Name } else { 'path ' + $n }; exit 0 }",
  "if ($app) { Start-Process -FilePath 'explorer.exe' -ArgumentList ('shell:AppsFolder\\' + $app.AppID) } else { Start-Process -FilePath $n }",
].join("; ");

export function windowsOpenArgs(): string[] {
  return ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", WINDOWS_OPEN_SCRIPT];
}

/** Open an app or folder; returns observed.via. Throws a bad_command reason. */
export async function openTarget(target: string, openFolder: (p: string) => Promise<string>, openUrl: (url: string) => Promise<void>): Promise<string> {
  const why = openRefusal(target);
  if (why) throw new Error(why);
  const url = webAddress(target);
  if (url) {
    try {
      await openUrl(url);
    } catch (e) {
      throw new Error(`bad_command: could not open ${JSON.stringify(url)}: ${(e as Error).message}`);
    }
    return "noop";
  }
  const name = target.trim();
  const path = expandHome(name);
  if ((path.includes("/") || path.includes("\\")) && existsSync(path) && isDir(path)) {
    const err = await openFolder(path);
    if (err) throw new Error(`bad_command: could not open the folder (${err})`);
    return "noop";
  }
  try {
    if (process.platform === "win32") {
      await run("powershell.exe", windowsOpenArgs(), { ...process.env, GORILLA_OPEN_TARGET: name });
    } else if (process.platform === "darwin") {
      await run("/usr/bin/open", ["-a", name]);
    } else {
      const id = desktopEntry(name);
      if (!id) throw new Error(`no app named ${name}`);
      await run("gtk-launch", [id]);
    }
  } catch (e) {
    // The model often names a website ("Facebook"): say how to open it instead.
    throw new Error(`bad_command: no app named ${JSON.stringify(name)} on this computer. For a website, write open "https://${name.toLowerCase().replace(/\s+/gu, "")}.com" (its real address).`);
  }
  return "noop";
}
