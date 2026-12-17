import { useState } from "react";
import { PROVIDERS, providerNamed } from "@shared/providers";
import { Mark, isMac, prettyShortcut, useAppState, useSettings } from "../components/ui";

const STEPS = 5;

export function Onboarding() {
  const state = useAppState();
  const [s, update] = useSettings();
  const [step, setStep] = useState(0);
  const [key, setKey] = useState("");
  const [keyMsg, setKeyMsg] = useState<string | null>(null);
  if (!state || !s) return null;
  const p = providerNamed(s.provider);
  const saved = p.keyAccount ? state.savedKeys.includes(p.keyAccount) : true;
  const next = (): void => setStep((x) => Math.min(STEPS - 1, x + 1));
  const back = (): void => setStep((x) => Math.max(0, x - 1));

  const saveKey = async (): Promise<boolean> => {
    if (!p.keyAccount || !key.trim()) return saved;
    const r = await window.gorilla.saveKey(p.keyAccount, key);
    setKeyMsg(r.ok ? "Key saved." : (r.error ?? "Could not save the key."));
    if (r.ok) setKey("");
    return r.ok;
  };

  return (
    <div className="onboarding">
      <div className="ob-hero">
        <div className="hero-mark">
          <Mark size={86} glow />
        </div>
      </div>
      <div className="ob-body">
        <div className="steps" aria-label={`Step ${step + 1} of ${STEPS}`}>
          {Array.from({ length: STEPS }, (_, i) => (
            <i key={i} className={i < step ? "done" : i === step ? "now" : ""} />
          ))}
          <span>
            Step {step + 1} of {STEPS}
          </span>
        </div>

        {step === 0 ? (
          <>
            <h1>Say it. Gorilla does it.</h1>
            <p>
              Gorilla sees your screen, hears what you want, and does it: in any app, with any model. It starts in <b>dry run</b>, so it plans every click and key
              on your real screen and posts nothing until you allow it.
            </p>
            <p>
              Press <span className="kbd">Esc</span> twice at any time to stop everything.
            </p>
            <div className="ob-actions">
              <button className="btn primary" onClick={next} autoFocus>
                Get started
              </button>
            </div>
          </>
        ) : null}

        {step === 1 ? (
          <>
            <h1>Permissions</h1>
            {state.capabilities.platform === "macos" ? (
              <p>macOS asks once for each. Gorilla never sees or hears anything while it is idle except to show you where it would act.</p>
            ) : state.capabilities.platform === "windows" ? (
              <p>Windows needs nothing special for the screen. The microphone is only for push to talk.</p>
            ) : (
              <p>Your desktop asks which screen to share the first time Gorilla looks. The microphone is only for push to talk.</p>
            )}
            <div className="check-list">
              {state.capabilities.platform === "macos" ? (
                <div className="check-row">
                  <div>
                    <b>Screen Recording</b>
                    <div className="small muted">So Gorilla can see what you see.</div>
                  </div>
                  {state.permissions.screen === "granted" ? <span className="pill ok">Allowed</span> : <button className="btn small" onClick={() => void window.gorilla.requestPermission("screen")}>Allow…</button>}
                </div>
              ) : null}
              <div className="check-row">
                <div>
                  <b>Microphone</b>
                  <div className="small muted">
                    Hold {prettyShortcut(s.talkShortcut, isMac)} to talk. Typing works without it.
                  </div>
                </div>
                {state.permissions.microphone === "granted" || state.permissions.microphone === "unknown" ? (
                  <span className="pill ok">Ready</span>
                ) : (
                  <button className="btn small" onClick={() => void window.gorilla.requestPermission("microphone")}>
                    Allow…
                  </button>
                )}
              </div>
              {state.capabilities.platform === "macos" ? (
                <div className="check-row">
                  <div>
                    <b>Accessibility</b>
                    <div className="small muted">Needed for Drive mode and for Esc twice.</div>
                  </div>
                  {state.permissions.accessibility ? <span className="pill ok">Allowed</span> : <button className="btn small" onClick={() => void window.gorilla.requestPermission("accessibility")}>Allow…</button>}
                </div>
              ) : null}
            </div>
            <div className="ob-actions">
              <button className="btn" onClick={back}>
                Back
              </button>
              <button className="btn primary" onClick={next}>
                Continue
              </button>
            </div>
          </>
        ) : null}

        {step === 2 ? (
          <>
            <h1>Pick a model</h1>
            <p>Any provider works. Your key is encrypted with this computer's secure store and handed only to the brain on this computer.</p>
            <div className="inline" style={{ maxWidth: 640 }}>
              <select className="input" style={{ maxWidth: 220 }} value={s.provider} onChange={(e) => void update({ provider: e.target.value, model: "" })} aria-label="Provider">
                {PROVIDERS.map((x) => (
                  <option key={x.name}>{x.name}</option>
                ))}
              </select>
              <input className="input mono" value={s.model} placeholder={p.defaultModel} onChange={(e) => void update({ model: e.target.value })} aria-label="Model" />
            </div>
            <p className="small" style={{ marginTop: 8 }}>
              {p.keyHint}
            </p>
            {p.keyAccount ? (
              <div className="inline" style={{ maxWidth: 640 }}>
                <input
                  className="input mono"
                  type="password"
                  autoComplete="off"
                  value={key}
                  placeholder={saved ? "Key saved. Paste a new one to replace it." : `Paste your ${p.name} key`}
                  onChange={(e) => setKey(e.target.value)}
                  aria-label="API key"
                />
                {p.keyUrl ? (
                  <button className="btn" onClick={() => void window.gorilla.openExternal(p.keyUrl!)}>
                    Get a key
                  </button>
                ) : null}
              </div>
            ) : null}
            {keyMsg ? <p className="small">{keyMsg}</p> : null}
            <div className="ob-actions">
              <button className="btn" onClick={back}>
                Back
              </button>
              <button
                className="btn primary"
                disabled={!!p.keyAccount && !saved && !key.trim()}
                onClick={async () => {
                  if (await saveKey()) next();
                }}
              >
                Continue
              </button>
            </div>
          </>
        ) : null}

        {step === 3 ? (
          <>
            <h1>What leaves your computer</h1>
            <ul className="disclosure">
              {p.vendor === "fake" ? (
                <li>The Demo model is a script on this computer: nothing is sent anywhere.</li>
              ) : p.vendor === "ollama" ? (
                <li>The Local model runs on this computer with Ollama: screenshots stay here.</li>
              ) : (
                <li>
                  While a task runs, screenshots of the shared display and your request go to <b>{p.name}</b>.
                </li>
              )}
              <li>
                Push to talk uses OpenAI for speech-to-text when you save an OpenAI key. Without one, it uses a speech model on this computer (download it in
                Settings &gt; Voice), and your voice never leaves it.
              </li>
              <li>Password fields are not hidden from screenshots on Windows and Linux yet. Keep secrets off screen while Gorilla works.</li>
              <li>Keys, settings and history stay on this computer.</li>
            </ul>
            <div className="ob-actions">
              <button className="btn" onClick={back}>
                Back
              </button>
              <button className="btn primary" onClick={next}>
                I understand
              </button>
            </div>
          </>
        ) : null}

        {step === 4 ? (
          <>
            <h1>You're set</h1>
            <p>
              Open Gorilla from the {state.capabilities.platform === "macos" ? "menu bar" : "tray"} icon or with <span className="kbd">{prettyShortcut(s.panelShortcut, isMac)}</span>, then type
              or hold <span className="kbd">{prettyShortcut(s.talkShortcut, isMac)}</span> and talk.
            </p>
            <p>
              Try <b>“show me a dry run”</b> first: Gorilla plans on your real screen and shows where it would act, and clicks nothing. When you're ready, allow
              Drive in Settings &gt; Safety.
            </p>
            <div className="ob-actions">
              <button className="btn" onClick={back}>
                Back
              </button>
              <button className="btn primary" onClick={() => void window.gorilla.finishOnboarding()} autoFocus>
                Start Gorilla
              </button>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
