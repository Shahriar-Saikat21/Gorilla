import { useEffect, useState, type ReactNode } from "react";
import type { AppState } from "@shared/ipc";
import type { Settings } from "@shared/settings";

/** Gorilla's mark: an orb with a satellite. It is also the on-screen companion, centred on its target. */
export function Mark({ size = 22, glow = false }: { size?: number; glow?: boolean }) {
  const id = `gorilla-mark-${size}`;
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" style={glow ? { filter: "drop-shadow(0 0 12px rgba(124,92,255,.65))" } : undefined}>
      <defs>
        <radialGradient id={id} cx="0.35" cy="0.3" r="0.8">
          <stop offset="0" stopColor="#c9bcff" />
          <stop offset="0.45" stopColor="#7c5cff" />
          <stop offset="1" stopColor="#1fb6d5" />
        </radialGradient>
      </defs>
      <ellipse cx="32" cy="32" rx="29" ry="12" fill="none" stroke="#7c5cff" strokeOpacity="0.55" strokeWidth="3" transform="rotate(-28 32 32)" />
      <circle cx="32" cy="32" r="17" fill={`url(#${id})`} />
      <circle cx="56" cy="19" r="5.5" fill="#22d3ee" />
    </svg>
  );
}

export function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className={`switch${on ? " on" : ""}`} disabled={disabled} onClick={() => onChange(!on)} />;
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="row-field">
      <div>
        <div className="label">{label}</div>
        {hint ? <div className="hint">{hint}</div> : null}
      </div>
      <div>{children}</div>
    </div>
  );
}

export function MicIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <rect x="9" y="3" width="6" height="12" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
    </svg>
  );
}

export function GearIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <circle cx="12" cy="12" r="3.2" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </svg>
  );
}

export function useAppState(): AppState | null {
  const [state, setState] = useState<AppState | null>(null);
  useEffect(() => {
    let alive = true;
    void window.gorilla.getState().then((s) => alive && setState(s));
    const off = window.gorilla.onState((s) => setState(s));
    return () => {
      alive = false;
      off();
    };
  }, []);
  return state;
}

export function useSettings(): [Settings | null, (patch: Partial<Settings>) => Promise<void>] {
  const [s, setS] = useState<Settings | null>(null);
  useEffect(() => {
    void window.gorilla.getSettings().then(setS);
  }, []);
  const update = async (patch: Partial<Settings>): Promise<void> => {
    setS(await window.gorilla.setSettings(patch));
  };
  return [s, update];
}

export { prettyShortcut } from "@shared/settings";

export const isMac = navigator.userAgent.includes("Mac");

export function statusDot(state: AppState): { cls: string; text: string } {
  switch (state.status) {
    case "connected":
      return { cls: ["Thinking", "Working", "Waiting for you"].includes(state.label) ? "busy" : "ok", text: state.label };
    case "starting-brain":
      return { cls: "busy", text: "Starting" };
    case "connecting":
    case "reconnecting":
      return { cls: "busy", text: "Connecting" };
    case "error":
      return { cls: "bad", text: "Not connected" };
    default:
      return { cls: "", text: "Idle" };
  }
}
