import { confirmSentence } from "@shared/steps";
import { useEffect, useRef, useState } from "react";
import type { AppState } from "@shared/ipc";
import type { Settings, UserMode } from "@shared/settings";
import { isScripted } from "@shared/providers";
import { Mark, GearIcon, MicIcon, isMac, prettyShortcut, statusDot, useAppState, useSettings } from "../components/ui";

const MODE_NOTES: Record<UserMode, string> = {
  "dry-run": "Plans every click and key on your real screen, and posts nothing.",
  guide: "Explains, points and draws on screen. Never clicks or types.",
  drive: "Moves your pointer and types for you. Esc twice stops everything.",
};

function Countdown({ deadline }: { deadline: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  return <span className="mono muted small">{Math.max(0, Math.ceil((deadline - now) / 1000))} s</span>;
}

/** Live mode: start, mute, end; or how to turn it on. */
function LiveBar({ state, settings }: { state: AppState; settings: Settings }) {
  const keys = prettyShortcut(settings.talkShortcut, isMac);
  if (settings.liveEngine === "off") {
    return (
      <p className="talk-hint live-off">
        Want Gorilla to work while you talk?{" "}
        <a href="#" onClick={(e) => (e.preventDefault(), void window.gorilla.openSettings("live"))}>
          Turn on Live mode
        </a>
      </p>
    );
  }
  const l = state.live;
  return (
    <div className={`live-bar${l.on ? " on" : ""}${l.muted ? " muted" : ""}`}>
      <span className="live-dot" aria-hidden="true" />
      <span className="live-text">
        {l.starting ? "Starting Live…" : l.on ? (l.muted ? "Live, muted" : "Live, listening. Just talk.") : `Live mode is ready. Press ${keys} or Start.`}
      </span>
      {l.on ? (
        <>
          <button className="btn small" onClick={() => void window.gorilla.live("mute")}>
            {l.muted ? "Unmute" : "Mute"}
          </button>
          <button className="btn small danger" onClick={() => void window.gorilla.live("toggle")}>
            End
          </button>
        </>
      ) : (
        <button className="btn small primary" disabled={l.starting} onClick={() => void window.gorilla.live("toggle")}>
          Start Live
        </button>
      )}
      {l.error && !l.on ? <div className="live-error">{l.error}</div> : null}
    </div>
  );
}

function ConfirmCard({ state }: { state: AppState }) {
  const c = state.confirm;
  if (!c) return null;
  return (
    <div className="card confirm" role="alertdialog" aria-label="Allow Gorilla to finish this task?">
      <div className="confirm-head">Allow Gorilla to finish this task?</div>
      {c.task ? <div className="small muted confirm-task">“{c.task}”</div> : null}
      <div className="confirm-step">Next it will {confirmSentence(c.step)} in your app.</div>
      <div className="small muted confirm-why">Gorilla asks once per task when a step could post, send, delete, pay or sign in. Press Esc twice anytime to stop it.</div>
      <div className="row confirm-buttons">
        <button className="btn primary" onClick={() => void window.gorilla.confirm(c.confirmId, true)}>
          Allow
        </button>
        <button className="btn" onClick={() => void window.gorilla.confirm(c.confirmId, false)}>
          Deny
        </button>
        <span style={{ flex: 1 }} />
        <Countdown deadline={c.deadline} />
      </div>
    </div>
  );
}

export function Panel() {
  const state = useAppState();
  const [settings, update] = useSettings();
  const [text, setText] = useState("");
  const [askError, setAskError] = useState<string | null>(null);
  const feedEnd = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    feedEnd.current?.scrollIntoView({ block: "end" });
  }, [state?.feed.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape" && !text) void window.gorilla.hidePanel();
    };
    const onFocus = (): void => input.current?.focus();
    window.addEventListener("keydown", onKey);
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("focus", onFocus);
    };
  }, [text]);

  if (!state || !settings) return <div className="panel" />;

  const dot = statusDot(state);
  const scripted = isScripted(settings.provider);
  const busy = ["Thinking", "Working", "Waiting for you"].includes(state.label);
  const activeTasks = state.tasks.filter((t) => t.state === "active" || t.state === "queued");

  const submit = async (): Promise<void> => {
    const t = text.trim();
    if (!t) return;
    setAskError(null);
    setText("");
    const r = await window.gorilla.ask(t);
    if (!r.ok) {
      setAskError(r.error ?? "Could not send that.");
      setText(t);
    }
  };

  const setMode = (mode: UserMode): void => {
    if (mode === "drive" && !settings.driveConsent) {
      void window.gorilla.openSettings("safety");
      return;
    }
    void update({ mode });
  };

  return (
    <div className="panel">
      <div className="panel-head">
        <Mark />
        <span className="title">Gorilla</span>
        <span className="spacer" />
        <span className="status" title={state.statusDetail || state.label}>
          <i className={`dot ${dot.cls}`} />
          {dot.text}
        </span>
        <button className="icon-btn" aria-label="Settings" title="Settings" onClick={() => void window.gorilla.openSettings()}>
          <GearIcon />
        </button>
      </div>

      <LiveBar state={state} settings={settings} />

      <form
        className="ask"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {state.live.on ? (
          <button
            type="button"
            className={`mic${state.live.muted ? "" : " on"}`}
            aria-label={state.live.muted ? "Unmute" : "Mute"}
            title={state.live.muted ? "Muted: Gorilla is not listening. Click to unmute." : "Live: Gorilla is listening. Click to mute."}
            onClick={() => void window.gorilla.live("mute")}
          >
            <MicIcon />
          </button>
        ) : (
          <button
            type="button"
            className={`mic${state.listening ? " on" : ""}`}
            aria-label={state.listening ? "Send now" : "Talk"}
            title={state.listening ? "Click to send now" : "Click and speak. Gorilla sends it when you stop talking."}
            onClick={() => void window.gorilla.talk(!state.listening)}
          >
            <MicIcon />
          </button>
        )}
        <input
          ref={input}
          autoFocus
          value={text}
          maxLength={2000}
          placeholder={
            state.live.on
              ? "Live: just talk, or type here"
              : state.listening
              ? state.handsFree
                ? "Listening… just talk. It sends when you stop."
                : "Listening… let go to send."
              : "Ask Gorilla to do something"
          }
          onChange={(e) => setText(e.target.value)}
          aria-label="Ask Gorilla"
        />
        {state.capabilities.globalHooks ? <span className="kbd">{prettyShortcut(settings.talkShortcut, isMac)}</span> : null}
      </form>

      {state.capabilities.globalHooks && !state.listening && settings.liveEngine === "off" ? (
        <p className="talk-hint">
          Hold <span className="kbd">{prettyShortcut(settings.talkShortcut, isMac)}</span> while you speak, or tap it once and just talk.
        </p>
      ) : null}

      <div className="segmented" role="radiogroup" aria-label="Mode">
        {(["dry-run", "guide", "drive"] as UserMode[]).map((m) => (
          <button
            key={m}
            role="radio"
            aria-checked={settings.mode === m}
            className={settings.mode === m ? "on" : ""}
            disabled={(m === "drive" && (!state.capabilities.canDrive || scripted))}
            title={m === "drive" && !state.capabilities.canDrive ? (state.capabilities.driveNote ?? "") : m === "drive" && scripted ? "The Demo model only plans. Pick a real model to drive." : ""}
            onClick={() => setMode(m)}
          >
            {m === "dry-run" ? "Dry run" : m === "guide" ? "Guide" : "Drive"}
          </button>
        ))}
      </div>
      <div className="mode-note">
        {scripted && settings.mode === "drive" ? "The Demo model only plans. Pick a real model in Settings to drive." : MODE_NOTES[settings.mode]}
      </div>

      {state.status === "error" ? (
        <div className="banner">
          <div>{state.statusDetail || "Gorilla is not connected to its brain."}</div>
          <button className="btn small" onClick={() => void window.gorilla.reconnect()}>
            Retry
          </button>
        </div>
      ) : null}
      {askError ? <div className="banner">{askError}</div> : null}

      <div className="panel-body">
        <ConfirmCard state={state} />
        {activeTasks.length > 0 ? (
          <>
            <div className="section-label" style={{ marginTop: state.confirm ? 12 : 0 }}>
              Now
            </div>
            {activeTasks.map((t) => (
              <div className="card" key={t.id}>
                <div className="task">
                  <i className={`dot ${t.state === "active" ? "busy" : ""}`} />
                  <span className="t-title" title={t.title}>
                    {t.title}
                  </span>
                  <span className="t-state">{t.state === "queued" ? "Queued" : state.label}</span>
                  <button className="btn small danger" onClick={() => void window.gorilla.taskAction("dismiss", t.id)}>
                    Stop
                  </button>
                </div>
                {t.notes.length > 0 ? (
                  <ul className="task-notes">
                    {t.notes.slice(-4).map((n, i) => (
                      <li key={i}>{n}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ))}
          </>
        ) : null}

        <div className="feed" aria-live="polite">
          {state.feed.length === 0 && activeTasks.length === 0 && !state.confirm ? (
            <div className="empty">
              Say or type what you want done, like
              <br />
              <b>“search for flights to Lisbon”</b>
              <br />
              {state.capabilities.globalHooks ? `Esc twice stops everything.` : null}
            </div>
          ) : (
            state.feed.map((f) => (
              <div key={f.id} className={`msg ${f.kind}`}>
                {f.text}
              </div>
            ))
          )}
          <div ref={feedEnd} />
        </div>
      </div>

      <div className="panel-foot">
        <span title={state.provider ?? ""}>{state.provider ? state.provider.replace(/^fake:demo$/u, "Demo model") : "No model"}</span>
        <span className="spacer" />
        {busy || activeTasks.length > 0 ? (
          <button className="btn small danger" onClick={() => void window.gorilla.stopAll()}>
            Stop all
          </button>
        ) : (
          <span>{state.capabilities.globalHooks ? "Esc Esc stops" : ""}</span>
        )}
      </div>
    </div>
  );
}
