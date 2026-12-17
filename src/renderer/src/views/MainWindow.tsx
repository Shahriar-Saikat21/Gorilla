import { useEffect, useState } from "react";
import type { AppState, HistoryItem } from "@shared/ipc";
import { DEEPINFRA_STT, LIVE_ENGINES, liveEngine, PROVIDERS, SPEECH_MODELS, VOICE_ENGINES, VOICE_LANGUAGES, providerNamed, sttSpec, validBrainUrl } from "@shared/providers";
import { ACTION_SPEEDS, MAX_CUSTOM_INSTRUCTIONS, parseTalkShortcut, type Settings } from "@shared/settings";
import { Mark, Field, Switch, isMac, prettyShortcut, statusDot, useAppState, useSettings } from "../components/ui";

const SECTIONS: [string, string][] = [
  ["general", "General"],
  ["model", "Model"],
  ["voice", "Voice"],
  ["live", "Live"],
  ["behavior", "Behavior"],
  ["safety", "Safety"],
  ["brain", "Brain"],
  ["history", "History"],
  ["about", "About"],
];

export function MainWindow({ section }: { section: string }) {
  const state = useAppState();
  const [settings, update] = useSettings();
  const current = SECTIONS.some(([k]) => k === section) ? section : "general";
  if (!state || !settings) return null;
  const go = (k: string): void => {
    window.location.hash = k === "history" ? "#/history" : `#/settings/${k}`;
  };
  return (
    <div className="main">
      <nav className="side" aria-label="Settings sections">
        <div className="brand">
          <Mark size={24} /> Gorilla
        </div>
        {SECTIONS.map(([k, label]) => (
          <button key={k} className={current === k ? "on" : ""} onClick={() => go(k)} aria-current={current === k}>
            {label}
          </button>
        ))}
        <div className="grow" />
        <div className="small muted" style={{ padding: "0 10px" }}>
          <i className={`dot ${statusDot(state).cls}`} style={{ display: "inline-block", marginRight: 6 }} />
          {statusDot(state).text}
        </div>
      </nav>
      <main className="content">
        {current === "general" ? <General state={state} s={settings} update={update} /> : null}
        {current === "model" ? <Model state={state} s={settings} update={update} /> : null}
        {current === "voice" ? <Voice state={state} s={settings} update={update} /> : null}
        {current === "live" ? <Live state={state} s={settings} update={update} /> : null}
        {current === "behavior" ? <Behavior state={state} s={settings} update={update} /> : null}
        {current === "safety" ? <Safety state={state} s={settings} update={update} /> : null}
        {current === "brain" ? <Brain state={state} s={settings} update={update} /> : null}
        {current === "history" ? <History /> : null}
        {current === "about" ? <About state={state} /> : null}
      </main>
    </div>
  );
}

type Props = { state: AppState; s: Settings; update: (p: Partial<Settings>) => Promise<void> };

/** Paste, save and remove one API key (encrypted by the system's secure store). */
function KeyEntry({ state, account, name, keyUrl }: { state: AppState; account: string; name: string; keyUrl?: string }) {
  const [key, setKey] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const saved = state.savedKeys.includes(account);
  return (
    <Field
      label={`${name} API key`}
      hint={
        <>
          {saved ? "Saved. " : "Not saved yet. "}
          {keyUrl ? (
            <a href="#" onClick={(e) => (e.preventDefault(), void window.gorilla.openExternal(keyUrl))}>
              Get a key
            </a>
          ) : null}
        </>
      }
    >
      <div className="inline">
        <input
          className="input mono"
          type="password"
          autoComplete="off"
          value={key}
          placeholder={saved ? "••••••••  (saved)" : "Paste your key"}
          onChange={(e) => setKey(e.target.value)}
          aria-label={`${name} API key`}
        />
        <button
          className="btn primary"
          disabled={!key.trim()}
          onClick={async () => {
            const r = await window.gorilla.saveKey(account, key);
            setMsg(r.ok ? "Key saved." : (r.error ?? "Could not save the key."));
            if (r.ok) setKey("");
          }}
        >
          Save
        </button>
        {saved ? (
          <button className="btn danger" onClick={() => void window.gorilla.deleteKey(account)}>
            Remove
          </button>
        ) : null}
      </div>
      {msg ? <div className="hint">{msg}</div> : null}
    </Field>
  );
}

function Live({ state, s, update }: Props) {
  const e = liveEngine(s.liveEngine);
  const [model, setModel] = useState(s.liveModel);
  useEffect(() => setModel(s.liveModel), [s.liveEngine, s.liveModel]);
  const keys = prettyShortcut(s.talkShortcut, isMac);
  const needsKey = !!e.keyAccount && !state.savedKeys.includes(e.keyAccount);
  return (
    <>
      <h1>Live mode</h1>
      <p className="lead">
        In Live mode one realtime model hears you and watches your screen as a video, and starts working while you are still talking. Talk to it like a person: change your mind mid-task,
        say “no, the other one”, ask what's on screen. Without a Live key, Standard mode (push to talk with your model in Settings &gt; Model) keeps working and costs less.
      </p>
      <div className="form">
        <Field label="Live engine" hint={e.hint}>
          <select className="input" value={s.liveEngine} onChange={(ev) => void update({ liveEngine: ev.target.value as Settings["liveEngine"], liveModel: "" })}>
            {LIVE_ENGINES.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </Field>
        {e.keyAccount ? <KeyEntry state={state} account={e.keyAccount} name={e.name} keyUrl={e.keyUrl} /> : null}
        {s.liveEngine !== "off" ? (
          <>
            <Field label="Live model" hint={`Leave empty for ${e.defaultModel}.`}>
              <div className="inline">
                <input className="input mono" value={model} placeholder={e.defaultModel} onChange={(ev) => setModel(ev.target.value)} aria-label="Live model name" />
                <button className="btn" disabled={model === s.liveModel} onClick={() => void update({ liveModel: model.trim() })}>
                  Save
                </button>
              </div>
            </Field>
            <Field label="Answer out loud" hint="Gorilla always answers on screen. Turn this on to hear it too.">
              <Switch label="Answer out loud" on={s.liveSpeak} onChange={(v) => void update({ liveSpeak: v })} />
            </Field>
            <Field label="How to use it" hint="">
              <ol className="howto">
                <li>
                  Press <span className="kbd">{keys}</span> (or Start Live in the panel). The corner card says <b>Live, listening</b>.
                </li>
                <li>Just talk. Gorilla acts as soon as it understands, and you can keep talking to steer it.</li>
                <li>
                  Mute from the card or the panel. Press <span className="kbd">{keys}</span> again to end Live; Esc twice stops a task at once.
                </li>
              </ol>
              {needsKey ? <div className="hint warn">Add your {e.name} key above first.</div> : null}
              {state.live.error ? <div className="hint warn">{state.live.error}</div> : null}
            </Field>
          </>
        ) : null}
      </div>
    </>
  );
}

function Behavior({ s, update }: Props) {
  const [text, setText] = useState(s.customInstructions);
  useEffect(() => setText(s.customInstructions), [s.customInstructions]);
  return (
    <>
      <h1>Behavior</h1>
      <div className="form">
        <Field label="Action speed" hint={ACTION_SPEEDS.find((a) => a.id === s.actionSpeed)?.hint}>
          <div className="segmented" role="radiogroup" aria-label="Action speed">
            {ACTION_SPEEDS.map((a) => (
              <button key={a.id} role="radio" aria-checked={s.actionSpeed === a.id} className={s.actionSpeed === a.id ? "on" : ""} onClick={() => void update({ actionSpeed: a.id })}>
                {a.name}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Custom instructions" hint={`Gorilla follows these in every task, in Standard and Live mode. ${text.length}/${MAX_CUSTOM_INSTRUCTIONS}`}>
          <textarea
            className="input"
            rows={5}
            maxLength={MAX_CUSTOM_INSTRUCTIONS}
            value={text}
            placeholder={"Use Outlook for email.\nSave files to Documents\\Gorilla.\nAlways reply in English."}
            onChange={(ev) => setText(ev.target.value)}
            aria-label="Custom instructions"
          />
          <div className="inline" style={{ marginTop: 8 }}>
            <button className="btn primary" disabled={text === s.customInstructions} onClick={() => void update({ customInstructions: text })}>
              Save
            </button>
          </div>
        </Field>
      </div>
    </>
  );
}

function Permissions({ state }: { state: AppState }) {
  const p = state.permissions;
  const plat = state.capabilities.platform;
  if (plat === "linux") {
    return (
      <p className="muted small">
        On Linux, screen sharing asks once through your desktop's sharing dialog. Drive mode needs an X11 session.
      </p>
    );
  }
  const row = (label: string, ok: boolean, kind: "screen" | "microphone" | "accessibility", hint: string) => (
    <div className="check-row" key={kind}>
      <div>
        <div style={{ fontWeight: 600 }}>{label}</div>
        <div className="small muted">{hint}</div>
      </div>
      {ok ? (
        <span className="pill ok">Allowed</span>
      ) : (
        <button className="btn small" onClick={() => void window.gorilla.requestPermission(kind)}>
          Allow…
        </button>
      )}
    </div>
  );
  return (
    <div className="check-list">
      {plat === "macos" ? row("Screen Recording", p.screen === "granted", "screen", "So Gorilla can see what you see.") : null}
      {row("Microphone", p.microphone === "granted" || p.microphone === "unknown", "microphone", "For push to talk. Typing works without it.")}
      {plat === "macos" ? row("Accessibility", p.accessibility === true, "accessibility", "Drive mode clicks and types, and Esc twice needs it.") : null}
    </div>
  );
}

function General({ state, s, update }: Props) {
  const [displays, setDisplays] = useState<{ id: number; label: string; primary: boolean }[]>([]);
  const [panelKey, setPanelKey] = useState(s.panelShortcut);
  useEffect(() => {
    void window.gorilla.listDisplays().then(setDisplays);
  }, []);
  return (
    <>
      <h1>General</h1>
      <p className="lead">How Gorilla starts, where it looks, and what it shows on screen.</p>
      <Permissions state={state} />
      <div className="form">
        {state.capabilities.platform !== "linux" ? (
          <Field label="Open at login" hint="Gorilla starts in the tray when you sign in.">
            <Switch label="Open at login" on={s.launchAtLogin} onChange={(v) => void update({ launchAtLogin: v })} />
          </Field>
        ) : null}
        <Field label="Screen to share" hint="Gorilla sees and acts on this display only.">
          <select className="input" value={s.displayId} onChange={(e) => void update({ displayId: Number(e.target.value) })}>
            <option value={0}>Primary display</option>
            {displays.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label}
                {d.primary ? " (primary)" : ""}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Show the companion" hint="The pointer that shows where Gorilla is about to act, and its drawings.">
          <Switch label="Show the companion" on={s.showCompanion} onChange={(v) => void update({ showCompanion: v })} />
        </Field>
        <Field label="Open the panel" hint="A shortcut that works in any app.">
          <div className="inline">
            <input className="input mono" value={panelKey} onChange={(e) => setPanelKey(e.target.value)} aria-label="Panel shortcut" />
            <button className="btn" disabled={panelKey === s.panelShortcut} onClick={() => void update({ panelShortcut: panelKey })}>
              Save
            </button>
          </div>
        </Field>
        <Field label="Frame width" hint="Screenshots are scaled down to this many pixels wide. Smaller is faster and cheaper.">
          <select className="input" value={s.frameMaxWidth} onChange={(e) => void update({ frameMaxWidth: Number(e.target.value) })}>
            {[1024, 1280, 1440, 1600, 1920].map((w) => (
              <option key={w} value={w}>
                {w} px
              </option>
            ))}
          </select>
        </Field>
      </div>
    </>
  );
}

function Model({ state, s, update }: Props) {
  const p = providerNamed(s.provider);
  const [model, setModel] = useState(s.model);
  useEffect(() => setModel(s.model), [s.provider, s.model]);
  return (
    <>
      <h1>Model</h1>
      <p className="lead">
        Any provider works. Keys are encrypted with your system's secure store and handed only to the brain on this computer.
        {state.capabilities.secretStore === "basic" ? " This Linux session has no secret service, so keys are only obfuscated on disk." : ""}
      </p>
      <div className="form">
        <Field label="Provider" hint={p.keyHint}>
          <select className="input" value={s.provider} onChange={(e) => void update({ provider: e.target.value, model: "" })}>
            {PROVIDERS.map((x) => (
              <option key={x.name} value={x.name}>
                {x.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Model" hint={`Leave empty for ${p.defaultModel}.`}>
          <div className="inline">
            <input className="input mono" value={model} placeholder={p.defaultModel} onChange={(e) => setModel(e.target.value)} aria-label="Model name" />
            <button className="btn" disabled={model === s.model} onClick={() => void update({ model: model.trim() })}>
              Save
            </button>
          </div>
        </Field>
        {p.keyAccount ? <KeyEntry state={state} account={p.keyAccount} name={p.name} keyUrl={p.keyUrl} /> : null}
        <Field label="OpenAI key for voice" hint="Push to talk turns speech into text with OpenAI unless voice stays on this computer (Voice settings).">
          <span className={`pill ${state.savedKeys.includes("OPENAI_API_KEY") ? "ok" : ""}`}>{state.savedKeys.includes("OPENAI_API_KEY") ? "Saved" : "Not saved"}</span>
          {p.keyAccount !== "OPENAI_API_KEY" ? (
            <button className="btn small" style={{ marginLeft: 8 }} onClick={() => void update({ provider: "OpenAI" })}>
              Add in OpenAI
            </button>
          ) : null}
        </Field>
      </div>
    </>
  );
}

function Voice({ state, s, update }: Props) {
  const [talk, setTalk] = useState(s.talkShortcut);
  const valid = parseTalkShortcut(talk) !== null;
  return (
    <>
      <h1>Voice</h1>
      <p className="lead">Hold the talk keys anywhere, say what you want, and let go.</p>
      <div className="form">
        <Field label="Hold to talk" hint={valid ? `Shown as ${prettyShortcut(talk, isMac)}. Modifiers plus one key, like Ctrl+Space.` : "Use modifiers plus one key, like Ctrl+Space or Ctrl+Alt+K."}>
          <div className="inline">
            <input className="input mono" value={talk} onChange={(e) => setTalk(e.target.value)} aria-label="Talk shortcut" />
            <button className="btn" disabled={!valid || talk === s.talkShortcut} onClick={() => void update({ talkShortcut: talk })}>
              Save
            </button>
          </div>
        </Field>
        <Field label="Language" hint="Sent to speech-to-text and named to the planner. Commands stay English.">
          <select className="input" value={s.voiceLanguage} onChange={(e) => void update({ voiceLanguage: e.target.value })}>
            {VOICE_LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Speech-to-text" hint={VOICE_ENGINES.find((e) => e.id === s.voiceEngine)?.hint ?? ""}>
          <select className="input" value={s.voiceEngine} onChange={(e) => void update({ voiceEngine: e.target.value as Settings["voiceEngine"] })}>
            {VOICE_ENGINES.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </select>
        </Field>
        <VoiceNow state={state} s={s} />
        {s.voiceEngine === "auto" || s.voiceEngine === "device" ? <SpeechModelPicker state={state} s={s} update={update} /> : null}
        <Field label="Speak replies" hint="Read every answer aloud with this computer's voices. The talk keys or Esc stop it.">
          <Switch label="Speak replies" on={s.speakReplies} onChange={(v) => void update({ speakReplies: v })} />
        </Field>
      </div>
    </>
  );
}

/** One line on what push to talk uses right now, so "Automatic" is never a mystery. */
function VoiceNow({ state, s }: { state: AppState; s: Settings }) {
  const stt = sttSpec(s.voiceEngine, s.speechModel, state.savedKeys.includes("OPENAI_API_KEY"));
  const model = SPEECH_MODELS.find((m) => m.spec === stt);
  let text: string;
  let warn = false;
  if (stt === null) {
    text = "Push to talk uses OpenAI.";
    if (!state.savedKeys.includes("OPENAI_API_KEY")) {
      text += " Add an OpenAI key in Settings > Model first.";
      warn = true;
    }
  } else if (stt === DEEPINFRA_STT) {
    text = "Push to talk uses DeepInfra's Whisper.";
    if (!state.savedKeys.includes("DEEPINFRA_API_KEY")) {
      text += " Add a DeepInfra key in Settings > Model first.";
      warn = true;
    }
  } else if (stt === "whisper-local") {
    text = "Push to talk uses your Whisper server on 127.0.0.1:8178.";
  } else {
    text = `Push to talk uses ${model?.name ?? stt} on this computer.`;
    if (!state.speech.ready.includes(stt)) {
      text += " Download it below first.";
      warn = true;
    }
  }
  return <p className={warn ? "voice-now warn" : "voice-now"}>{text}</p>;
}

function SpeechModelPicker({ state, s, update }: Props) {
  const sp = state.speech;
  useEffect(() => {
    void window.gorilla.speechRefresh();
  }, []);
  if (sp.runtime === "missing" || sp.runtime === "unavailable") {
    return <p className="muted">On-device speech is not part of this brain. Use OpenAI, or install the Gorilla app, which includes it.</p>;
  }
  return (
    <div className="speech-models">
      {SPEECH_MODELS.map((m) => {
        const ready = sp.ready.includes(m.spec);
        const busy = sp.installing === m.spec;
        const chosen = s.speechModel === m.spec;
        return (
          <label key={m.spec} className={chosen ? "speech-model chosen" : "speech-model"}>
            <input type="radio" name="speech-model" checked={chosen} onChange={() => void update({ speechModel: m.spec })} />
            <span className="speech-model-text">
              <strong>{m.name}</strong> <span className="muted">{m.sizeMb >= 1000 ? `${(m.sizeMb / 1000).toFixed(1)} GB` : `${m.sizeMb} MB`}</span>
              <br />
              <span className="muted">{m.hint}</span>
              {busy ? (
                <span className="speech-progress" role="progressbar" aria-valuenow={Math.round(sp.progress * 100)}>
                  <span style={{ width: `${Math.round(sp.progress * 100)}%` }} />
                </span>
              ) : null}
            </span>
            <span className="speech-model-action">
              {busy ? (
                <button className="btn" onClick={() => void window.gorilla.speechCancel()}>
                  Cancel {Math.round(sp.progress * 100)}%
                </button>
              ) : ready ? (
                <>
                  <span className="ok">Ready</span>
                  <button className="btn" disabled={sp.installing !== null} onClick={() => void window.gorilla.speechRemove(m.spec)}>
                    Remove
                  </button>
                </>
              ) : (
                <button className="btn primary" disabled={sp.installing !== null || sp.runtime !== "ok"} onClick={() => void window.gorilla.speechInstall(m.spec)}>
                  Download
                </button>
              )}
            </span>
          </label>
        );
      })}
      {sp.error ? <p className="voice-now warn">{sp.error}</p> : null}
      <p className="muted">Downloaded once from Hugging Face and checked against a pinned hash. After that, speech-to-text works offline.</p>
    </div>
  );
}

function Safety({ state, s, update }: Props) {
  const [ack, setAck] = useState(false);
  return (
    <>
      <h1>Safety</h1>
      <p className="lead">Gorilla starts in dry run: it plans on your real screen and posts nothing. Esc twice stops everything, in every mode.</p>
      <div className="form">
        <Field label="Ask before risky steps" hint="Sending, deleting, paying and passwords wait for your OK. Strongly recommended.">
          <Switch label="Ask before risky steps" on={s.confirmations} onChange={(v) => void update({ confirmations: v })} />
        </Field>
        <Field label="Keep history" hint="Your past requests, on this computer only.">
          <Switch label="Keep history" on={s.keepHistory} onChange={(v) => void update({ keepHistory: v })} />
        </Field>
      </div>
      <h2>Drive mode</h2>
      {!state.capabilities.canDrive ? (
        <p className="muted">{state.capabilities.driveNote}</p>
      ) : s.driveConsent ? (
        <div className="card">
          <p style={{ margin: "0 0 10px" }}>Drive is allowed. Gorilla moves your pointer and types when you pick Drive.</p>
          <div className="inline">
            <button className="btn" onClick={() => void update({ mode: "drive" })} disabled={s.mode === "drive"}>
              Switch to Drive
            </button>
            <button className="btn danger" onClick={() => void update({ driveConsent: false, mode: s.mode === "drive" ? "dry-run" : s.mode })}>
              Turn Drive off
            </button>
          </div>
        </div>
      ) : (
        <div className="card">
          <ul className="disclosure" style={{ margin: "0 0 12px", paddingLeft: 18 }}>
            <li>Gorilla will move your mouse pointer, click and type in whatever app is in front.</li>
            <li>Touching the mouse or keyboard pauses it. Pressing Esc twice stops everything at once.</li>
            <li>It asks before sending, deleting, paying or entering a password{s.confirmations ? "" : " (turned off above)"}.</li>
            <li>Models make mistakes. Watch it work, especially the first times.</li>
          </ul>
          <label className="inline" style={{ marginBottom: 12 }}>
            <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} /> I understand. Let Gorilla click and type for me.
          </label>
          <button className="btn primary" disabled={!ack} onClick={() => void update({ driveConsent: true, mode: "drive" })}>
            Allow Drive
          </button>
        </div>
      )}
    </>
  );
}

function Brain({ state, s, update }: Props) {
  const [url, setUrl] = useState(s.brainUrl);
  const [py, setPy] = useState(s.pythonPath);
  return (
    <>
      <h1>Brain</h1>
      <p className="lead">The brain plans on this computer and talks to the model you picked. Gorilla starts it and stops it with the app.</p>
      {state.status === "error" ? <div className="banner" style={{ margin: "0 0 14px" }}>{state.statusDetail}</div> : null}
      <div className="form">
        <Field label="Status" hint={state.statusDetail || undefined}>
          <div className="inline">
            <span className={`pill ${state.status === "connected" ? "ok" : state.status === "error" ? "bad" : ""}`}>{statusDot(state).text}</span>
            <button className="btn small" onClick={() => void window.gorilla.reconnect()}>
              Reconnect
            </button>
            <button className="btn small" onClick={() => void window.gorilla.openLogs()}>
              Open logs
            </button>
          </div>
        </Field>
        <Field label="Start the brain automatically" hint="Turn off to use a brain you started yourself (gorilla serve). Keys saved here are not sent to it.">
          <Switch label="Start the brain automatically" on={s.autoStartBrain} onChange={(v) => void update({ autoStartBrain: v })} />
        </Field>
        <Field label="Brain address" hint="Only this computer: ws://127.0.0.1:PORT/v1/session.">
          <div className="inline">
            <input className="input mono" value={url} onChange={(e) => setUrl(e.target.value)} aria-label="Brain URL" />
            <button className="btn" disabled={!validBrainUrl(url) || url === s.brainUrl} onClick={() => void update({ brainUrl: url })}>
              Save
            </button>
          </div>
        </Field>
        <Field label="Python for the brain" hint="Leave empty to use the brain bundled with Gorilla.">
          <div className="inline">
            <input className="input mono" value={py} placeholder="automatic" onChange={(e) => setPy(e.target.value)} aria-label="Python path" />
            <button className="btn" disabled={py === s.pythonPath} onClick={() => void update({ pythonPath: py.trim() })}>
              Save
            </button>
          </div>
        </Field>
      </div>
    </>
  );
}

function History() {
  const [items, setItems] = useState<HistoryItem[] | null>(null);
  useEffect(() => {
    void window.gorilla.history().then(setItems);
  }, []);
  return (
    <>
      <h1>History</h1>
      <p className="lead">What you asked for, kept on this computer only.</p>
      {items && items.length > 0 ? (
        <>
          {items.map((h, i) => (
            <div className="history-item" key={`${h.at}-${i}`}>
              <span className="h-title" title={h.title}>
                {h.title}
              </span>
              <span className={`pill ${h.state === "done" ? "ok" : ""}`}>{h.state}</span>
              <span className="small muted">{new Date(h.at).toLocaleString()}</span>
              <button className="btn small" onClick={() => void window.gorilla.ask(h.title)}>
                Run again
              </button>
            </div>
          ))}
          <button
            className="btn danger"
            style={{ marginTop: 16 }}
            onClick={async () => {
              await window.gorilla.clearHistory();
              setItems([]);
            }}
          >
            Clear history
          </button>
        </>
      ) : (
        <div className="empty">Nothing yet.</div>
      )}
    </>
  );
}

function About({ state }: { state: AppState }) {
  return (
    <>
      <h1>Gorilla {state.version}</h1>
      <p className="lead">Say it. Gorilla does it. An open-source voice and screen agent for Windows, macOS and Linux that works with any model.</p>
      <h2>What leaves your computer</h2>
      <ul className="disclosure">
        <li>While a task runs, screenshots of the shared display and your request go to the model provider you picked. The Demo and Local models send nothing.</li>
        <li>Push to talk sends your voice to OpenAI for speech-to-text, unless voice stays on this computer.</li>
        <li>Password fields are not hidden from screenshots on Windows and Linux yet. Keep secrets off screen while Gorilla works.</li>
        <li>Keys, settings and history stay on this computer.</li>
      </ul>
      <div className="inline" style={{ marginTop: 18 }}>
        <button className="btn" onClick={() => void window.gorilla.openLogs()}>
          Open logs
        </button>
        <button className="btn danger" onClick={() => void window.gorilla.quit()}>
          Quit Gorilla
        </button>
      </div>
    </>
  );
}
