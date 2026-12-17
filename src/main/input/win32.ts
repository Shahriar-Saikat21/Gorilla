// Windows input through SendInput (user32), loaded with koffi. Every record
// carries EVENT_TAG in dwExtraInfo, so Gorilla's own input is recognisable.
// Electron is per-monitor DPI aware (v2), so screen metrics are physical
// pixels; global DIP points are converted with `toPhysical`.

import { loadKoffi } from "./koffi";
import type { Button } from "@shared/lines";
import type { Primitives } from "./base";

export const EVENT_TAG = 0x05c7d1fe;

const INPUT_MOUSE = 0;
const INPUT_KEYBOARD = 1;
const KEYEVENTF_EXTENDEDKEY = 0x0001;
const KEYEVENTF_KEYUP = 0x0002;
const KEYEVENTF_UNICODE = 0x0004;
const MOUSEEVENTF_MOVE = 0x0001;
const MOUSEEVENTF_LEFTDOWN = 0x0002;
const MOUSEEVENTF_LEFTUP = 0x0004;
const MOUSEEVENTF_RIGHTDOWN = 0x0008;
const MOUSEEVENTF_RIGHTUP = 0x0010;
const MOUSEEVENTF_MIDDLEDOWN = 0x0020;
const MOUSEEVENTF_MIDDLEUP = 0x0040;
const MOUSEEVENTF_WHEEL = 0x0800;
const MOUSEEVENTF_HWHEEL = 0x1000;
const MOUSEEVENTF_VIRTUALDESK = 0x4000;
const MOUSEEVENTF_ABSOLUTE = 0x8000;
const WHEEL_DELTA = 120;

/** Canonical key names to virtual-key codes (src/gorilla/act/windows.py). */
export const VK: Readonly<Record<string, number>> = (() => {
  const m: Record<string, number> = {};
  for (const c of "abcdefghijklmnopqrstuvwxyz") m[c] = c.toUpperCase().charCodeAt(0);
  for (const c of "0123456789") m[c] = c.charCodeAt(0);
  Object.assign(m, {
    "=": 0xbb, "+": 0xbb, "-": 0xbd, "[": 0xdb, "]": 0xdd, "'": 0xde, ";": 0xba, "\\": 0xdc, ",": 0xbc, "/": 0xbf, ".": 0xbe, "`": 0xc0,
    return: 0x0d, tab: 0x09, space: 0x20, delete: 0x08, escape: 0x1b, forwarddelete: 0x2e, home: 0x24, end: 0x23,
    pageup: 0x21, pagedown: 0x22, left: 0x25, up: 0x26, right: 0x27, down: 0x28, help: 0x2f, capslock: 0x14,
    f1: 0x70, f2: 0x71, f3: 0x72, f4: 0x73, f5: 0x74, f6: 0x75, f7: 0x76, f8: 0x77, f9: 0x78, f10: 0x79, f11: 0x7a, f12: 0x7b,
    volumeup: 0xaf, volumedown: 0xae, mute: 0xad,
    cmd: 0x5b, shift: 0xa0, option: 0xa4, control: 0xa2, rightcmd: 0x5c, rightshift: 0xa1, rightoption: 0xa5, rightcontrol: 0xa3,
  });
  return m;
})();

const EXTENDED = new Set([0x2d, 0x2e, 0x24, 0x23, 0x21, 0x22, 0x25, 0x26, 0x27, 0x28, 0x90, 0x2c, 0x91, 0x5b, 0x5c, 0xa3, 0xa5, 0xaf, 0xae, 0xad]);
const MODIFIER_VKS = [0xa0, 0xa1, 0xa2, 0xa3, 0xa4, 0xa5, 0x5b, 0x5c];

/** Absolute SendInput coordinates (0..65535) over the virtual desktop, in physical pixels. */
export function normalize(px: number, py: number, vx: number, vy: number, vw: number, vh: number): [number, number] {
  const nx = Math.round(((px - vx) * 65535) / Math.max(1, vw - 1));
  const ny = Math.round(((py - vy) * 65535) / Math.max(1, vh - 1));
  return [Math.min(65535, Math.max(0, nx)), Math.min(65535, Math.max(0, ny))];
}

export interface Win32Api {
  primitives: Primitives;
  frontmostApp(): string | null;
  /** The window that has the keyboard now (not Gorilla's): a function that gives it back. */
  rememberFocus(): (() => void) | null;
}

export function loadWin32(toPhysical: (x: number, y: number) => [number, number]): Win32Api {
  const koffi = loadKoffi();
  const user32 = koffi.load("user32.dll");
  const kernel32 = koffi.load("kernel32.dll");

  const MOUSEINPUT = koffi.struct("FF_MOUSEINPUT", {
    dx: "long",
    dy: "long",
    mouseData: "uint32_t",
    dwFlags: "uint32_t",
    time: "uint32_t",
    dwExtraInfo: "uintptr_t",
  });
  const KEYBDINPUT = koffi.struct("FF_KEYBDINPUT", {
    wVk: "uint16_t",
    wScan: "uint16_t",
    dwFlags: "uint32_t",
    time: "uint32_t",
    dwExtraInfo: "uintptr_t",
  });
  const HARDWAREINPUT = koffi.struct("FF_HARDWAREINPUT", { uMsg: "uint32_t", wParamL: "uint16_t", wParamH: "uint16_t" });
  const INPUT = koffi.struct("FF_INPUT", { type: "uint32_t", u: koffi.union({ mi: MOUSEINPUT, ki: KEYBDINPUT, hi: HARDWAREINPUT }) });
  const POINT = koffi.struct("FF_POINT", { x: "long", y: "long" });

  const SendInput = user32.func("unsigned int __stdcall SendInput(unsigned int cInputs, FF_INPUT *pInputs, int cbSize)");
  const GetSystemMetrics = user32.func("int __stdcall GetSystemMetrics(int nIndex)");
  const SetCursorPos = user32.func("bool __stdcall SetCursorPos(int X, int Y)");
  const GetCursorPos = user32.func("bool __stdcall GetCursorPos(_Out_ FF_POINT *lpPoint)");
  const GetAsyncKeyState = user32.func("short __stdcall GetAsyncKeyState(int vKey)");
  const MapVirtualKeyW = user32.func("unsigned int __stdcall MapVirtualKeyW(unsigned int uCode, unsigned int uMapType)");
  const GetForegroundWindow = user32.func("void * __stdcall GetForegroundWindow()");
  const SetForegroundWindow = user32.func("bool __stdcall SetForegroundWindow(void *hWnd)");
  const IsWindow = user32.func("bool __stdcall IsWindow(void *hWnd)");
  const GetWindowThreadProcessId = user32.func("uint32_t __stdcall GetWindowThreadProcessId(void *hWnd, _Out_ uint32_t *lpdwProcessId)");
  const OpenProcess = kernel32.func("void * __stdcall OpenProcess(uint32_t dwDesiredAccess, bool bInheritHandle, uint32_t dwProcessId)");
  const CloseHandle = kernel32.func("bool __stdcall CloseHandle(void *hObject)");
  const QueryFullProcessImageNameW = kernel32.func(
    "bool __stdcall QueryFullProcessImageNameW(void *hProcess, uint32_t dwFlags, _Out_ uint8_t *lpExeName, _Inout_ uint32_t *lpdwSize)",
  );
  const size = koffi.sizeof(INPUT);

  const send = (records: object[]): void => {
    if (records.length === 0) return;
    const n = SendInput(records.length, records, size) as number;
    if (n !== records.length) {
      // UIPI: Windows blocks input to a window of a higher integrity level (an app run as administrator).
      throw new Error("Windows refused the input (is the target app running as administrator?)");
    }
  };
  const mouse = (flags: number, dx = 0, dy = 0, data = 0): object => ({
    type: INPUT_MOUSE,
    u: { mi: { dx, dy, mouseData: data >>> 0, dwFlags: flags, time: 0, dwExtraInfo: EVENT_TAG } },
  });
  const keyRec = (vk: number, scan: number, flags: number): object => ({
    type: INPUT_KEYBOARD,
    u: { ki: { wVk: vk, wScan: scan, dwFlags: flags, time: 0, dwExtraInfo: EVENT_TAG } },
  });

  const BUTTONS: Record<Button, [number, number]> = {
    left: [MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP],
    right: [MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP],
    middle: [MOUSEEVENTF_MIDDLEDOWN, MOUSEEVENTF_MIDDLEUP],
  };

  const primitives: Primitives = {
    move(x, y) {
      const [px, py] = toPhysical(x, y).map(Math.round) as [number, number];
      const vx = GetSystemMetrics(76) as number;
      const vy = GetSystemMetrics(77) as number;
      const vw = GetSystemMetrics(78) as number;
      const vh = GetSystemMetrics(79) as number;
      const [nx, ny] = normalize(px, py, vx, vy, vw, vh);
      send([mouse(MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK, nx, ny)]);
      // The 0..65535 grid can land one pixel off on large desktops: put it exactly there.
      const p = { x: 0, y: 0 };
      if (GetCursorPos(p) && (p.x !== px || p.y !== py)) SetCursorPos(px, py);
    },
    button(b, down) {
      send([mouse(BUTTONS[b][down ? 0 : 1])]);
    },
    scroll(dx, dy) {
      const recs: object[] = [];
      // Positive wheel data scrolls up (dy) or right (HWHEEL); our dx is positive = left.
      if (dy) recs.push(mouse(MOUSEEVENTF_WHEEL, 0, 0, dy * WHEEL_DELTA));
      if (dx) recs.push(mouse(MOUSEEVENTF_HWHEEL, 0, 0, -dx * WHEEL_DELTA));
      send(recs);
    },
    key(name, down) {
      const vk = VK[name];
      if (vk === undefined) throw new Error(`bad_command: the ${name} key is not available on Windows`);
      const scan = (MapVirtualKeyW(vk, 0) as number) & 0xffff;
      let flags = down ? 0 : KEYEVENTF_KEYUP;
      if (EXTENDED.has(vk)) flags |= KEYEVENTF_EXTENDEDKEY;
      send([keyRec(vk, scan, flags)]);
    },
    char(ch) {
      const recs: object[] = [];
      for (let i = 0; i < ch.length; i++) recs.push(keyRec(0, ch.charCodeAt(i), KEYEVENTF_UNICODE));
      for (let i = 0; i < ch.length; i++) recs.push(keyRec(0, ch.charCodeAt(i), KEYEVENTF_UNICODE | KEYEVENTF_KEYUP));
      send(recs);
    },
    userModifiers(agentHolds) {
      const mine = new Set(agentHolds.map((k) => VK[k]).filter((v): v is number => v !== undefined));
      return MODIFIER_VKS.some((vk) => !mine.has(vk) && ((GetAsyncKeyState(vk) as number) & 0x8000) !== 0);
    },
  };

  const frontmostApp = (): string | null => {
    try {
      const hwnd = GetForegroundWindow();
      if (!hwnd) return null;
      const pid = [0];
      GetWindowThreadProcessId(hwnd, pid);
      if (!pid[0] || pid[0] === process.pid) return null;
      const h = OpenProcess(0x1000 /* PROCESS_QUERY_LIMITED_INFORMATION */, false, pid[0]);
      if (!h) return null;
      try {
        const buf = Buffer.alloc(1024);
        const len = [512];
        if (!QueryFullProcessImageNameW(h, 0, buf, len)) return null;
        const path = buf.subarray(0, (len[0] ?? 0) * 2).toString("utf16le");
        const base = path.split(/[\\/]/u).pop() ?? "";
        const name = base.replace(/\.exe$/iu, "");
        return name.length > 0 && name.length <= 128 ? name : null;
      } finally {
        CloseHandle(h);
      }
    } catch {
      return null;
    }
  };

  const rememberFocus = (): (() => void) | null => {
    try {
      const hwnd = GetForegroundWindow();
      if (!hwnd) return null;
      const pid = [0];
      GetWindowThreadProcessId(hwnd, pid);
      if (!pid[0] || pid[0] === process.pid) return null;
      return () => {
        try {
          // Allowed: a click on Gorilla's Allow button made Gorilla the foreground process.
          if (IsWindow(hwnd)) SetForegroundWindow(hwnd);
        } catch {
          /* the window is gone */
        }
      };
    } catch {
      return null;
    }
  };

  return { primitives, frontmostApp, rememberFocus };
}
