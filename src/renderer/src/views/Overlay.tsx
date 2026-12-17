import { useEffect, useState, type ReactNode } from "react";
import type { HudState, OverlayItem, OverlayState } from "@shared/ipc";
import { Mark } from "../components/ui";

function Arrow({ x1, y1, x2, y2, color }: { x1: number; y1: number; x2: number; y2: number; color: string }) {
  const a = Math.atan2(y2 - y1, x2 - x1);
  const h = 16;
  const p1 = `${x2 - h * Math.cos(a - 0.45)},${y2 - h * Math.sin(a - 0.45)}`;
  const p2 = `${x2 - h * Math.cos(a + 0.45)},${y2 - h * Math.sin(a + 0.45)}`;
  return (
    <g>
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth={4} strokeLinecap="round" />
      <polygon points={`${x2},${y2} ${p1} ${p2}`} fill={color} />
    </g>
  );
}

function shapes(items: OverlayItem[]) {
  return items.map((i) => {
    switch (i.kind) {
      case "circle":
        return <circle key={i.id} cx={i.x} cy={i.y} r={i.r} fill="none" stroke={i.color} strokeWidth={4} className="draw-in" />;
      case "rect":
        return <rect key={i.id} x={i.x} y={i.y} width={i.w} height={i.h} rx={6} fill={`${i.color.slice(0, 7)}22`} stroke={i.color} strokeWidth={3} />;
      case "arrow":
        return <Arrow key={i.id} {...i} />;
      case "line":
        return <line key={i.id} x1={i.x1} y1={i.y1} x2={i.x2} y2={i.y2} stroke={i.color} strokeWidth={4} strokeLinecap="round" />;
      default:
        return null;
    }
  });
}

function labelPos(i: OverlayItem): { x: number; y: number; text: string } | null {
  switch (i.kind) {
    case "circle":
      return i.label ? { x: i.x, y: i.y + i.r + 8, text: i.label } : null;
    case "rect":
      return i.label ? { x: i.x + i.w / 2, y: i.y + i.h + 8, text: i.label } : null;
    case "arrow":
      return i.label ? { x: i.x1, y: i.y1 + 8, text: i.label } : null;
    case "label":
      return { x: i.x, y: i.y, text: i.text };
    default:
      return null;
  }
}

/** A button on the click-through overlay: it takes clicks only while the pointer is on it. */
function OverlayButton({ className, label, title, onClick, children }: { className: string; label: string; title?: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      className={className}
      aria-label={label}
      title={title ?? label}
      onMouseEnter={() => void window.gorilla.overlayInteractive(true)}
      onMouseLeave={() => void window.gorilla.overlayInteractive(false)}
      onClick={() => {
        void window.gorilla.overlayInteractive(false);
        onClick();
      }}
    >
      {children}
    </button>
  );
}

/** Where a mark's X goes: its top-left corner. */
function closeSpot(i: OverlayItem): { x: number; y: number } | null {
  switch (i.kind) {
    case "circle":
      return { x: i.x - i.r * 0.72, y: i.y - i.r * 0.72 };
    case "rect":
      return { x: i.x, y: i.y };
    case "arrow":
    case "line":
      return { x: Math.min(i.x1, i.x2), y: Math.min(i.y1, i.y2) };
    default:
      return null;
  }
}

function Keycaps({ keys }: { keys: string[] }) {
  return (
    <span className="keycaps">
      {keys.map((k, i) => (
        <span key={i}>
          {i > 0 ? <span className="plus">+</span> : null}
          <kbd>{k}</kbd>
        </span>
      ))}
    </span>
  );
}

const PHASE_ICON: Record<HudState["phase"], string> = {
  listening: "mic",
  thinking: "dots",
  working: "dots",
  waiting: "hand",
  done: "check",
  stopped: "stop",
  problem: "warn",
};

function PhaseIcon({ phase }: { phase: HudState["phase"] }) {
  const kind = PHASE_ICON[phase];
  if (kind === "mic") {
    return (
      <span className="hud-icon mic" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </span>
    );
  }
  if (kind === "dots") {
    return (
      <span className="hud-icon dots" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
    );
  }
  const glyph = kind === "check" ? "✓" : kind === "stop" ? "■" : kind === "hand" ? "✋" : "!";
  return (
    <span className={`hud-icon glyph ${kind}`} aria-hidden="true">
      {glyph}
    </span>
  );
}

const MODE_NAMES: Record<HudState["mode"], string> = { drive: "Drive", guide: "Guide", "dry-run": "Dry run", background: "Background" };

/** The status card in the corner: what Gorilla heard, what it does now, how to stop. */
function Hud({ hud }: { hud: HudState }) {
  return (
    <div className={`hud ${hud.phase}`} style={{ right: hud.inset.right + 18, bottom: hud.inset.bottom + 18 }} role="status" aria-live="polite">
      <div className="hud-top">
        <Mark size={18} />
        <PhaseIcon phase={hud.phase} />
        <span className="hud-title">{hud.title}</span>
        <span className="hud-mode">{MODE_NAMES[hud.mode]}</span>
      </div>
      {hud.task ? <div className="hud-task">“{hud.task}”</div> : null}
      {hud.action ? (
        <div className="hud-step">
          <span>{hud.action}</span>
          {hud.keys.length > 0 ? <Keycaps keys={hud.keys} /> : null}
        </div>
      ) : null}
      {hud.said ? <div className="hud-said">{hud.said}</div> : null}
      {hud.hint ? <div className="hud-hint">{hud.hint}</div> : null}
      {hud.canStop || hud.live ? (
        <div className="hud-actions">
          {hud.canStop ? (
            <OverlayButton className="hud-btn stop" label="Stop" title="Stop what Gorilla is doing (Esc twice)" onClick={() => void window.gorilla.stopAll()}>
              ■ Stop
            </OverlayButton>
          ) : null}
          {hud.live ? (
            <>
              <OverlayButton className="hud-btn" label={hud.muted ? "Unmute" : "Mute"} onClick={() => void window.gorilla.live("mute")}>
                {hud.muted ? "Unmute" : "Mute"}
              </OverlayButton>
              <OverlayButton className="hud-btn" label="End Live" onClick={() => void window.gorilla.live("toggle")}>
                End Live
              </OverlayButton>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function Overlay() {
  const [state, setState] = useState<OverlayState>({ companion: null, items: [], stopHint: false, hud: null });
  const [now, setNow] = useState(Date.now());
  useEffect(() => window.gorilla.onOverlay(setState), []);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  const live = state.items.filter((i) => i.until > now);
  const c = state.companion;
  return (
    <div className="overlay">
      <svg aria-hidden="true">{shapes(live)}</svg>
      {live.map((i) => {
        const at = closeSpot(i);
        if (!at) return null;
        return (
          <div key={`x${i.id}`} className="mark-x-wrap" style={{ left: at.x - 11, top: at.y - 11 }}>
            <OverlayButton className="mark-x" label="Close this mark" onClick={() => void window.gorilla.dismissMark(i.id)}>
              ×
            </OverlayButton>
          </div>
        );
      })}
      {c ? (
        // Just a label beside the real mouse pointer (no icon of its own).
        <div className="companion" style={{ transform: `translate(${c.x - 20}px, ${c.y - 20}px)`, opacity: c.visible ? 1 : 0 }}>
          {c.label && c.busy ? <span className="tag">{c.label}</span> : null}
        </div>
      ) : null}
      {state.stopHint ? <div className="stop-hint">Gorilla is driving. Press Esc twice to stop.</div> : null}
      {state.hud ? <Hud hud={state.hud} /> : null}
    </div>
  );
}
