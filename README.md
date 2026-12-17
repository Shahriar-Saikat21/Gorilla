<p align="center">
  <img src="build/icon.png" width="112" alt="Gorilla logo">
</p>

<h1 align="center">Gorilla</h1>

<p align="center"><b>Say it. Gorilla does it.</b><br>
An open-source voice and screen assistant for <b>Windows, macOS and Linux</b> that works with the AI model you choose.</p>

<p align="center">
  <img src="https://img.shields.io/badge/license-MIT-blue" alt="License: MIT">
  <img src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-555" alt="Windows, macOS and Linux">
  <img src="https://img.shields.io/badge/Electron-45-47848F?logo=electron&logoColor=white" alt="Electron 45">
  <img src="https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white" alt="TypeScript 5.9">
  <img src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black" alt="React 19">
  <img src="https://img.shields.io/badge/Python-3.13-3776AB?logo=python&logoColor=white" alt="Python 3.13">
  <img src="https://img.shields.io/badge/tests-4%2C150%2B-success" alt="Over 4,150 tests">
</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#your-first-five-minutes">First five minutes</a> ·
  <a href="#using-gorilla">Using Gorilla</a> ·
  <a href="#standard-mode-and-live-mode">Live mode</a> ·
  <a href="#troubleshooting">Troubleshooting</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#security-model">Security</a> ·
  <a href="#for-developers">For developers</a>
</p>

<p align="center">
  <img src="docs/images/hero.png" alt="The Gorilla panel next to the status card that shows Gorilla pressing Ctrl + S" width="860">
</p>

---

## What is Gorilla?

Gorilla is a helper that uses your computer the way you do: it looks at the screen, moves the mouse, clicks and types. You tell it what you want, by voice or by typing, and it does it.

> "Open Notepad and write a shopping list."
> "Find the cheapest flight to Lisbon next Friday."
> "Reply to this email and say I'll be there at 3."

It works with almost any app, because it uses the screen and keyboard like a person rather than a special connection to each app. **You stay in charge:**

- It starts in **Dry run**, where it only *shows* what it would do and touches nothing.
- It **asks before risky steps** such as sending, deleting, paying or typing a password.
- **Pressing Esc twice** stops it at once, any time.

The AI "brain" can be a paid cloud model (OpenAI, Anthropic, Gemini, DeepSeek, DeepInfra, OpenRouter), a free model running on your own computer (Ollama), or a built-in **Demo** that needs no account at all.

### Highlights

| | |
| --- | --- |
| 🗣️ **Talk or type** | Hold **Ctrl+Space** and speak, tap it once and just talk, or type in the panel. |
| 👀 **Sees your screen** | Works in any app: browsers, Office, Paint, Settings, and more. |
| 🛡️ **Safe by default** | Dry run first, asks before risky steps, Esc twice stops everything. |
| ⚡ **Live mode** | An always-listening, realtime mode: talk while it works and steer it ("no, the other one"). |
| 💸 **Cheap mode too** | Standard mode works with low-cost models, or free local ones. |
| 🔒 **Private** | Your keys are encrypted on your computer. Speech can stay on the computer. |
| 🖥️ **Cross-platform** | Windows, macOS and Linux from one code base. |

---

## Install

Download the file for your system from the project's **Releases** page, or [build it yourself](#build-and-release).

| System | File | How to install |
| --- | --- | --- |
| **Windows 10/11** | `Gorilla-Setup-<version>-x64.exe` | Double-click it. No admin rights needed. |
| **macOS** | `Gorilla-<version>-arm64.dmg` (Apple silicon) or `-x64.dmg` (Intel) | Open it and drag Gorilla to Applications. |
| **Linux** | `Gorilla-<version>-x86_64.AppImage` | `chmod +x Gorilla-*.AppImage`, then run it. |

> **Windows says "Windows protected your PC"?** That warning appears for apps without a paid code-signing certificate. Click **More info**, then **Run anyway**.

> **macOS** asks for **Screen Recording** permission (to see the screen) and **Accessibility** permission (to click and type). Gorilla's welcome guide walks you through both.

---

## Your first five minutes

<p align="center"><img src="docs/images/onboarding.png" alt="Gorilla's welcome guide, step 1 of 5" width="640"></p>

1. **Start Gorilla.** A short welcome guide opens. Read it and click through.
2. **Pick a model** in **Settings > Model**:
   - To try it without an account, pick **Demo**.
   - For real work, pick a provider and paste its API key (each provider has a **Get a key** link). **DeepInfra** is a good low-cost start.
3. **Open the panel** by clicking the Gorilla icon in the tray (next to the clock), or press **Ctrl+Shift+Space** (**⌘+Shift+Space** on a Mac).
4. **Ask for something**, for example *"show me a dry run"*. Watch the corner of your screen: Gorilla shows what it is doing, step by step.
5. When you trust it, switch to **Drive** so it really clicks and types (see [Modes](#modes-dry-run-guide-drive)).

---

## Using Gorilla

### The panel

<p align="center"><img src="docs/images/panel.png" alt="The Gorilla panel: ask box, mode switch and conversation" width="360"></p>

The panel is where you ask, choose the mode, and read what Gorilla says.

- **Ask box:** type a request and press Enter, or click the microphone.
- **Mode switch:** Dry run, Guide or Drive.
- **Conversation:** what you asked, what Gorilla answered, and how each task ended.
- **Live bar** (when Live mode is set up): start, mute or end Live mode.
- **⚙ Settings** (top right): everything else.

### Talking to Gorilla

| You want to… | Do this |
| --- | --- |
| Say one thing | **Hold Ctrl+Space**, speak, let go. |
| Talk without holding a key | **Tap Ctrl+Space** once and speak. Gorilla sends when you stop talking. |
| Type instead | Open the panel and type. |
| Stop everything | Press **Esc twice**. |

You can change the talk keys in **Settings > Voice**.

### Modes: Dry run, Guide, Drive

| Mode | What Gorilla does | Use it when |
| --- | --- | --- |
| **Dry run** (default) | Plans every click and key on your real screen, and **does nothing**. | You are trying Gorilla or a new kind of task. |
| **Guide** | Explains, points and draws on screen. **Never clicks or types.** | You want to learn how to do something yourself. |
| **Drive** | **Really moves the mouse, clicks and types.** | You want the task done. Turn it on once in **Settings > Safety**. |

### Watching it work

While Gorilla works, a **status card** sits in the bottom-right corner of your screen. It shows what you asked, what it is doing right now, the keys it presses, and a **Stop** button. A small label beside the mouse pointer (such as "Clicking") shows where it is acting.

<table>
<tr>
<td align="center"><img src="docs/images/card-typing.png" alt="Status card: typing a note" width="300"><br><sub>Typing</sub></td>
<td align="center"><img src="docs/images/card-keys.png" alt="Status card: pressing Ctrl + S" width="300"><br><sub>Pressing keys</sub></td>
<td align="center"><img src="docs/images/card-done.png" alt="Status card: done" width="300"><br><sub>Finished</sub></td>
</tr>
</table>

In Guide mode, Gorilla can also **draw on your screen** (circles, arrows, notes). Each drawing has a small **×** to close it.

### Staying in control

- **Esc twice** stops everything, in every mode.
- **Touching the mouse or keyboard** while Gorilla drives makes it pause and back off.
- **Risky steps wait for your OK.** Before sending, deleting, paying or typing into a password field, Gorilla asks: *"Allow Gorilla to finish this task?"* and says in plain words what it will do next. If you don't answer within 60 seconds, the answer is **no**. **One Allow covers the rest of that task**, so you aren't asked again and again. In Live mode, one Allow covers what you last asked for.
- A task may run for **up to 5 minutes**. Time spent waiting for your OK doesn't count.

### Things you can ask

- "Open Paint and draw a red triangle."
- "Open facebook.com." (Websites open in your default browser.)
- "Rename the files on my desktop to start with today's date."
- "Write an email to Sam saying the meeting moved to 3 pm." (Gorilla asks before sending.)
- "Where do I turn on dark mode in Windows?" (Guide mode points the way.)

---

## Standard mode and Live mode

Gorilla can listen in two ways. **Standard is the default and costs the least.** Live mode is optional: if you never set it up, nothing changes.

| | **Standard** (default) | **Live** |
| --- | --- | --- |
| How you talk | Hold or tap **Ctrl+Space** for each request | Press **Ctrl+Space** once, then just talk; press it again to end |
| What it sees | A screenshot at each step | Your screen as a live video (about 1 picture per second) |
| Steering | Wait for the task to finish, then ask again | Interrupt any time: "no, the other one" |
| Model | Any model in **Settings > Model** | A realtime engine: **Gemini Live**, **OpenAI Realtime** or **Qwen Omni Realtime** |
| Cost | Lowest (free with a local model) | Charged per minute while Live is on |

<p align="center"><img src="docs/images/settings-live.png" alt="Settings, Live page: engine, key, model and how to use it" width="720"></p>

**To use Live mode:**

1. Open **Settings > Live** and pick an engine. **Gemini Live** is fast and low-cost; **Qwen** is the cheapest; **OpenAI Realtime** is the most capable and costs the most.
2. Paste that engine's API key on the same page.
3. Press **Ctrl+Space** (or **Start Live** in the panel). The card says **Live, listening**.
4. Talk normally. **Mute** and **End Live** are on the card and in the panel.

**Rough cost** (December 2026 list prices, which change often, so check your provider): Qwen about $0.20–0.50 per hour of Live, Gemini Live about $0.50–1, OpenAI Realtime about $2–6 (the `-mini` model is about a third of that). Live is billed while it is on, even when you are quiet, so **end Live when you're done**. Spoken replies ("Answer out loud") cost the most; they're off by default.

---

## Choosing a model

<p align="center"><img src="docs/images/settings-model.png" alt="Settings, Model page" width="720"></p>

| Provider | Key | Good for |
| --- | --- | --- |
| **Demo** | none | A first look. Scripted, offline, dry run only. |
| **Local (Ollama)** | none | Free and private: runs on your computer. Needs a capable PC. |
| **DeepInfra** | DeepInfra | Low cost. Open models such as Qwen and DeepSeek. |
| **OpenRouter** | OpenRouter | One key for many models. |
| **OpenAI** | OpenAI | Strong general model. The key also enables OpenAI speech-to-text. |
| **Anthropic** | Anthropic | Claude models. |
| **Gemini** | Google AI Studio | Fast, low-cost vision models. |
| **DeepSeek** | DeepSeek | Low-cost reasoning models. |
| **ChatGPT plan** | none | Uses your own Codex CLI login instead of an API key. |

Leave **Model** empty to use the provider's recommended model, or type another model name.

**Keys are safe:** they are encrypted by your operating system (Windows DPAPI, macOS Keychain, Linux Secret Service) and handed only to Gorilla's own brain on your computer. They never appear in logs or files.

---

## Voice

<p align="center"><img src="docs/images/settings-voice.png" alt="Settings, Voice page with on-device speech models" width="720"></p>

In Standard mode, your speech is turned into text first. Pick how in **Settings > Voice**:

| Speech-to-text | Key | Does your voice leave the computer? |
| --- | --- | --- |
| **Automatic** (default) | – | OpenAI if an OpenAI key is saved, otherwise the on-device model |
| **OpenAI** | OpenAI | Yes |
| **DeepInfra (Whisper)** | DeepInfra | Yes |
| **On this computer** | none | **No** |
| **My Whisper server** | none | No (your own server on 127.0.0.1:8178) |

On-device models download once, are checked against a fixed fingerprint (SHA-256), and run on the processor with no internet:

| Model | Size | Languages |
| --- | --- | --- |
| **Parakeet v3** (default) | 670 MB | English and 24 European languages |
| **Whisper Small** | 250 MB | 99, including Hindi, Arabic, Chinese and Japanese |
| **Whisper Turbo** | 1.1 GB | 99, best quality |

The microphone turns on the first time you press the talk keys. Afterwards it stays ready (sending nothing) for 5 minutes, so your next request is heard from its first word.

---

## Behavior and safety settings

<table>
<tr>
<td><img src="docs/images/settings-behavior.png" alt="Settings, Behavior page" width="420"></td>
<td><img src="docs/images/settings-safety.png" alt="Settings, Safety page" width="420"></td>
</tr>
</table>

- **Action speed** (Settings > Behavior):
  - **Deliberate** glides the pointer and pauses before each click, so you can follow.
  - **Balanced** is the default.
  - **Fast** skips the pauses.
- **Custom instructions** (Settings > Behavior): rules Gorilla follows in every task, in both modes. For example: *"Use Outlook for email. Save downloads to my Documents folder."*
- **Ask before risky steps** (Settings > Safety): on by default, and strongly recommended.
- **Drive mode** (Settings > Safety): read the short list, tick the box, and click **Allow Drive**.
- **Keep history** (Settings > Safety): your past requests, stored only on this computer.

---

## Privacy

| What | Where it goes |
| --- | --- |
| **Screenshots and your request** | While a task runs, to the model provider **you** picked. Nowhere for Demo or Local. |
| **Your voice** | To OpenAI or DeepInfra only if you chose them for speech. With the on-device model it never leaves the computer. In Live mode, to your Live engine. |
| **API keys** | Encrypted on your computer and given only to Gorilla's own brain. |
| **Logs** | On your computer. They record event types and sizes, **never** what you said or typed. |
| **Gorilla's own windows** | Hidden from all screen capture, so the AI never sees its own panel. This also means screen recorders can't record them. |

Where Gorilla keeps its files:

| | Settings, keys, history, logs | Speech models |
| --- | --- | --- |
| Windows | `%APPDATA%\Gorilla` | `%USERPROFILE%\.gorilla\models` |
| macOS | `~/Library/Application Support/Gorilla` | `~/.gorilla/models` |
| Linux | `~/.config/Gorilla` | `~/.gorilla/models` |

---

## Troubleshooting

<details>
<summary><b>Gorilla doesn't click or type anything</b></summary>

Check the mode in the panel. **Dry run** and **Guide** never click or type. Switch to **Drive**; the first time, allow it in **Settings > Safety**.
</details>

<details>
<summary><b>It typed into the wrong window, or stopped halfway</b></summary>

Gorilla pauses when you touch the mouse or keyboard. Let it finish, or press Esc twice and ask again. On Windows, it can't control apps running as administrator unless Gorilla runs as administrator too; it tells you when this happens.
</details>

<details>
<summary><b>Live mode is slow</b></summary>

Each click is several steps: the realtime model decides, a vision model finds the button, the safety check runs, then the click happens. Expect 2–5 seconds per click. To speed it up, use a full model instead of a `-mini` one, or use **Gemini Live**, which looks at the screen twice as often as OpenAI Realtime. Check `brain.log` (below): lines starting with `live:` show the time of each step.
</details>

<details>
<summary><b>"Push to talk will not work yet"</b></summary>

No speech engine is ready. Download a speech model in **Settings > Voice**, or save an OpenAI or DeepInfra key and choose that engine.
</details>

<details>
<summary><b>The microphone hears nothing</b></summary>

Check that the right microphone is the system default and that Gorilla is allowed to use it (Windows: Settings > Privacy & security > Microphone; macOS: System Settings > Privacy & Security > Microphone).
</details>

<details>
<summary><b>Where are the logs?</b></summary>

In the `logs` folder of the settings folder (see the table above): `app.log` for the app and `brain.log` for the brain. They contain no personal text, so they're safe to share when you report a problem.
</details>

<details>
<summary><b>Linux: it can see but not click</b></summary>

Clicking and typing need an **X11** session. On **Wayland**, Gorilla can see the screen (through the system's share dialog) and plan and guide, but it can't drive. Choose an "on Xorg" session at login to use Drive.
</details>

---

## For developers

This half of the manual is for engineers: the stack, the architecture, how a request flows through the system, the wire protocol, the safety pipeline, the security model, and how the project is tested, built and shipped.

**Contents:** [Tech stack](#tech-stack) · [Architecture](#architecture) · [Request lifecycle](#request-lifecycle) · [Live mode internals](#live-mode-internals) · [Wire protocol](#wire-protocol) · [Command language](#command-language) · [Safety pipeline](#safety-pipeline) · [Security model](#security-model) · [Screen, input and voice](#screen-input-and-voice) · [Design decisions](#design-decisions) · [Repository layout](#repository-layout) · [Develop](#develop) · [Testing](#testing) · [Build and release](#build-and-release) · [Brain command line](#brain-command-line) · [Platform support](#platform-support)

### Tech stack

| Layer | Technology | Why |
| --- | --- | --- |
| Desktop shell | **Electron 45** | One code base for Windows, macOS and Linux, with tray, global shortcuts, screen capture and secure storage built in. |
| UI | **React 19**, **TypeScript 5.9** (strict), plain CSS | Small, typed UI with no CSS framework. Four surfaces: panel, settings/onboarding, overlay, hidden media page. |
| Build | **electron-vite 6** on **Vite 8** | Separate bundles for main, preload and renderer, with hot reload in development. |
| Native input | **koffi 3.5** (FFI) | Calls `SendInput` (user32), Quartz `CGEvent` and `XTest` directly, with no C++ addon to compile per Electron version. |
| Global hooks | **uiohook-napi 1.5** | Watches the user's own keyboard and mouse (Esc twice, takeover, hold-to-talk) without swallowing input. |
| Transport | **ws 8** (app), **websockets 15** (brain) | One local WebSocket carrying JSON events plus binary media frames. |
| Brain | **Python 3.13** (bundled CPython from python-build-standalone) | The planner loop, model adapters, Live engines, safety gate and speech. |
| HTTP | **httpx 0.29** | Every model provider is a thin HTTP adapter: no vendor SDKs, a small audited dependency set. |
| On-device speech | **onnx-asr 0.13** + **ONNX Runtime 1.23** | Parakeet and Whisper on the CPU, on all three systems. |
| Agent interop | **MCP 1.30** | `gorilla mcp` lets other agents use the screen through the same safety gate. |
| Tests | **Vitest 5**, **pytest 9**, **Ajv 8** | App unit and end-to-end tests, the brain suite, and JSON Schema validation of every frame on the wire. |
| Packaging | **electron-builder 26**, **uv** | NSIS (Windows), DMG (macOS), AppImage and deb (Linux), with a hash-locked bundled Python. |

Size: about 8,300 lines of TypeScript in the app and 26,500 lines of Python in the brain, covered by 79 app tests, a 20,313-case parser parity fixture and 4,074 brain tests.

### Architecture

Gorilla is split along a trust boundary. The **app** owns everything that touches the user's machine (screen, keyboard, mouse, microphone, windows, secrets). The **brain** owns everything that thinks (models, plans, safety decisions). They talk over one authenticated loopback WebSocket.

```mermaid
flowchart LR
    subgraph App["Electron app (TypeScript)"]
        direction TB
        Main["Main process<br/>Controller · Session · Stores"]
        Input["Input backends<br/>SendInput · Quartz · XTest"]
        Monitor["UserMonitor<br/>Esc twice · takeover · hold-to-talk"]
        Media["Hidden media page<br/>screen frames · mic · playback"]
        UI["Panel · Settings · Onboarding · Overlay"]
        Main --- Input
        Main --- Monitor
        Main <-->|typed IPC| Media
        Main <-->|typed IPC, contextBridge| UI
    end
    subgraph Brain["Brain (Python, bundled)"]
        direction TB
        Server["WebSocket server<br/>owner-verified sessions"]
        Loop["Planner loop<br/>streams command lines"]
        Gate["Safety gate<br/>rules · risk · confirm"]
        Live["Live agent<br/>realtime engines + tools"]
        STT["Speech-to-text<br/>cloud or on-device"]
        Server --- Loop --- Gate
        Server --- Live --- Gate
        Server --- STT
    end
    Main <-->|"ws://127.0.0.1:8765/v1/session<br/>JSON events + binary media"| Server
    Brain -->|HTTPS| Providers[("Model providers<br/>OpenAI · Anthropic · Gemini · DeepInfra · ...")]
    Brain -.->|loopback only| Local[("Ollama · LM Studio · Whisper server")]
```

**Processes**

| Process | Runs | Privileges |
| --- | --- | --- |
| Electron main | Controller, session, brain supervisor, input backends, global hook, stores, tray | Full user privileges. The only process that posts input or reads secrets. |
| Renderers (panel, settings, overlay) | React UI | Sandboxed, context-isolated, no Node.js. Talk to main only through `window.gorilla`. |
| Hidden media page | Screen capture stream, microphone, voice playback | Sandboxed renderer. Holds the media streams and returns JPEG frames and PCM audio. |
| Brain (Python) | Planner, providers, Live, safety gate, speech | A child of the app. Gets API keys through its environment only. Exits with the app. |

**Main-process modules**

| Module | Responsibility |
| --- | --- |
| `controller.ts` | Orchestration: settings, sessions, talk, Live, status card, confirmations, tasks, history. |
| `session.ts` | The protocol client: handshake, event dispatch, command queue, mode gate, frame metadata and coordinate mapping. |
| `brain.ts` | Starts, health-checks, restarts and stops the brain; owner token; scrubbed child environment. |
| `input/*` | Per-OS input backends behind one `Injector` interface; pacing; held-key tracking; tagging of Gorilla's own events. |
| `monitor.ts` | The global hook: Esc twice, takeover detection (it ignores Gorilla's tagged events), the talk chord. |
| `talk.ts` | The hold-or-tap push-to-talk state machine. |
| `media.ts` | Screen capture and audio bridge to the hidden media page. |
| `store.ts` | Settings (sanitized on every load), encrypted keys, history; atomic writes. |
| `speech.ts` | On-device speech model downloads (pinned revision, SHA-256 checked). |
| `open-target.ts` | Safe `open`: apps, folders and web addresses only. |
| `windows.ts` | Window factory with hardened `webPreferences` and content protection. |

**Brain packages** (`brain/src/gorilla/`)

| Package | Responsibility |
| --- | --- |
| `server/` | WebSocket hub, owner verification, per-session state, dispatch, confirmation gate. |
| `brain/` | The planner loop, prompt building, stream guard. |
| `providers/` | One thin adapter per vendor: OpenAI (Responses and Realtime), Anthropic, Gemini (incl. Live and Computer Use), OpenRouter, DeepSeek, OpenAI-compatible (DeepInfra, Ollama, LM Studio, vLLM), ChatGPT plan, Vercel, a scripted fake. |
| `decide/` | The fast decision model: OpenAI Decisions, structured output from any provider, an offline heuristic, and others. |
| `safety/` | The gate, egress allowlist, the machine-wide acting lock, the kill switch, terminal-typing rules. |
| `live/` | The Live agent, realtime backends (Gemini, OpenAI, Qwen), and the target resolver. |
| `audio/` | Speech-to-text engines and on-device models. |
| `commands.py`, `instant.py` | The command grammar and parser; the no-model instant commands. |
| `capture/`, `point/`, `act/` | Screen and pointer helpers used by the command line and the MCP server. |
| `mcp/` | The MCP server. |

### Request lifecycle

What happens between pressing Ctrl+Space and the click, in Standard mode:

```mermaid
sequenceDiagram
    autonumber
    actor U as You
    participant A as App (main)
    participant M as Media page
    participant B as Brain
    participant P as Model provider
    U->>A: Hold Ctrl+Space and speak
    A->>M: mic-start
    M-->>A: PCM16 24 kHz (with 0.3 s pre-roll)
    A->>B: binary audio_in frames
    U->>A: Release keys
    A->>B: input.audio.end
    B->>B: speech-to-text, then start the task
    A->>B: screen_frame (JPEG) + media.frame.meta
    B->>P: frame + request + history (streaming)
    P-->>B: "click 640 300" / "type ..." (one command per line)
    loop each complete line, while the model is still writing
        B->>B: parse + safety gate (allow / confirm / deny)
        opt risky step
            B->>A: confirm.request
            A->>U: "Allow Gorilla to finish this task?"
            U-->>A: Allow (or 60 s timeout = deny)
            A->>B: confirm.reply
        end
        B->>A: computer.commands
        A->>A: mode gate (Dry run / Guide / Drive), map to screen pixels
        A->>A: post input (Drive) or show only, update the status card
        A->>B: computer.command.results
    end
    A->>B: fresh frame after the screen settles
    B->>P: next turn ... until the model writes done
    B->>A: task.updated (done)
```

Key properties:

- **Streaming execution.** Each line runs the moment it is complete, while the model keeps writing, so the first click can happen before the model has finished its plan.
- **Change-gated frames.** The app compares a 32×18 grayscale fingerprint of each frame with the last one sent, and sends a frame only when the screen changed (or every 4 s as a keepalive). Frames are JPEG (quality 0.72), at most 1,600 px wide by default.
- **Coordinates are the brain's, mapping is the app's.** The model works in screenshot pixels. The app keeps the display region and scale of each frame (`media.frame.meta`) and maps every point back to physical screen pixels, per-monitor DPI aware.
- **Bounded tasks.** A task may run for 5 minutes. Time spent waiting for the user's OK is excluded from the limit.
- **Resilient networking.** Connection failures to a provider are retried (3 tries with backoff) before a task fails.

### Live mode internals

```mermaid
flowchart LR
    Mic["Microphone<br/>PCM16 24 kHz"] --> Agent
    Frames["Screen frames<br/>≤ 1 fps, change-gated"] --> Agent
    Agent["Live agent"] <-->|realtime session| Engine[("Gemini Live · OpenAI Realtime · Qwen Omni")]
    Engine -->|tool calls| Tools
    subgraph Tools
        act["act: command lines"]
        find["find: describe → point"]
        check["check: ask about the screen"]
        draw["draw · say · task"]
    end
    find --> Resolver["Target resolver<br/>vision model of the engine's vendor"]
    act --> Gate["Safety gate"] --> App["App executes"]
    App -->|fresh frames| Frames
```

- **One realtime model** hears the user and watches the screen at the engine's frame budget: Gemini Live and Qwen at up to 1 fps, OpenAI Realtime at 0.5 fps (each image is billed on every reply).
- **The model names targets; it doesn't guess pixels.** `act` lines use `@"the Search box"`; the resolver turns the description into a point with a vision model from the same vendor as the Live engine, so the key the user chose is the one that pays. Raw coordinates are accepted only near a point the resolver already found.
- **Same gate, same modes.** Live actions go through the same safety gate, mode gate and confirmation flow as Standard mode. One Allow covers the rest of what the user last asked for.
- **Custom instructions** are appended to the Live system prompt (capped at 2,000 characters), exactly as they are given to the Standard planner through `memory.set`.
- **Observability.** Every tool call logs its duration and, for lookups, the lookup time and method (`live: act ok in 1408 ms (find 771 ms via grounder:openai:...)`), with no user text.

### Wire protocol

The contract between app and brain is a versioned JSON Schema, [`protocol/gorilla-protocol.v1.json`](protocol/gorilla-protocol.v1.json). The app's end-to-end tests validate every frame they send against it.

| | |
| --- | --- |
| Endpoint | `ws://127.0.0.1:8765/v1/session` (loopback only) |
| Text frames | JSON events `{ "type": "...", "data": {...} }` |
| Binary frames | 13-byte header `>BdI` (kind uint8, timestamp float64, sequence uint32), then the payload |
| Media kinds | `1` screen frame (JPEG, app → brain) · `2` audio in (PCM16 24 kHz mono, app → brain) · `3` voice out (PCM16 24 kHz mono, brain → app) |
| Modes | `dry-run` (default) · `guide` · `drive` (the protocol also defines `background`, used by the macOS reference client) |
| Capabilities the app declares | `draw`, `live`, `voice.out` |

| Direction | Events |
| --- | --- |
| App → brain | `session.create` · `client.state` · `media.frame.meta` · `input.text.append` · `input.audio.end` · `computer.command.results` · `computer.input.nack` · `confirm.reply` · `memory.set` · `live.start` · `live.stop` · `ax.result` · `draw.event` |
| Brain → app | `session.created` · `task.updated` · `computer.commands` · `computer.label.updated` · `confirm.request` · `say` · `error` · `live.state` · `live.transcript` · `live.activity` · `ink.draw` · `ax.query` · `clock.report` |

### Command language

Models don't call dozens of JSON tools. They write **one plain command per line**, which streams well, is cheap in tokens, and is easy to check and log. The same parser exists in Python (brain) and TypeScript (app), and a fixture of **20,313 cases** keeps them in exact agreement.

| Group | Verbs | Example |
| --- | --- | --- |
| Pointer | `move` `click` `double` `drag` `scroll` | `click 640 300` · `drag 100 100 400 400` |
| Keyboard | `type` `press` `hold` `release` | `type "Team meeting at 3"` · `press ctrl+s` |
| Apps | `open` `focus` `copy` | `open "Notepad"` · `open "https://example.com"` |
| Flow | `wait` `say` `done` `note` `task` | `wait 500` · `done "Saved the note"` |
| Guide | `point` `inspect` `ink` and drawing verbs | `circle 320 200 40` · `arrow 10 10 200 200` |

**Instant commands** skip the model entirely. A small grammar matches requests such as "scroll down", "next tab", "zoom in", "go back", "press ctrl+t" or "open Safari", and runs them in about a millisecond, through the same safety gate and mode.

### Safety pipeline

Every command passes several independent checks before it can touch the machine.

```mermaid
flowchart TB
    L["Command line from the model"] --> P{"Parser<br/>valid grammar? limits?"}
    P -- no --> R1["Rejected, reason sent back to the model"]
    P -- yes --> H{"1 · Hard deny rules<br/>dangerous shell text, agent commands typed into a terminal"}
    H -- deny --> R2["Denied"]
    H -- pass --> C{"2 · Always-confirm rules<br/>delete/quit/close/send shortcuts, multi-line typing"}
    C -- confirm --> Ask
    C -- pass --> D{"3 · Decision model risk score<br/>send · delete · pay · credentials<br/>(offline heuristic if slow or absent)"}
    D -- risky --> Ask
    D -- low --> F{"4 · Floor<br/>target named Send / Delete / Pay / Submit"}
    F -- risky --> Ask
    F -- pass --> G{"App mode gate<br/>Dry run · Guide · Drive"}
    Ask["Confirm card<br/>60 s, defaults to No<br/>one Allow per task"] -- Allow --> G
    Ask -- Deny or timeout --> R3["Skipped"]
    G -- Drive --> X["Input posted (paced)"]
    G -- Dry run / Guide --> S["Shown only"]
    U["You: Esc twice / touch mouse or keyboard"] -.->|stop / pause| X
```

Additional guarantees:

- **Kill switch:** Esc pressed twice within 1 second stops every task and drops queued input, in every mode.
- **Takeover:** Gorilla tags its own synthetic events. Any untagged mouse or keyboard input is the user's, and it pauses Gorilla at once.
- **One actor per machine:** a lock in the home folder (`flock` on macOS and Linux, `msvcrt.locking` on Windows) lets only one agent act on the screen at a time. It is released automatically if the process dies.
- **Egress allowlist:** a caller (an MCP client or a session) can only use model providers the user configured, or local ones that send nothing off the computer.
- **Input limits:** a single `type` line is capped at 2,000 characters, and typing is paced at no less than 12 ms per character, because some apps (Windows 11 Notepad) drop characters typed in bursts.
- **Safe open:** `open` accepts app names, folders, `http(s)` web addresses and `mailto:` drafts. Any other link scheme and any executable by path is refused, and the name never passes through a shell: it goes as a single argument.

### Security model

**Trust boundaries and threats**

| Threat | Mitigation |
| --- | --- |
| Another local program connects to the brain and drives the screen | The brain listens on loopback only. A brain started by the app serves **only** that app: the app proves a per-run 256-bit owner token with **HMAC-SHA256** over a single-use nonce, and the brain proves it back with a different role label, so neither proof can be replayed. A brain started by hand can only make settings stricter. |
| API keys leak | Keys are encrypted with Electron `safeStorage` (DPAPI on Windows, Keychain on macOS, libsecret/KWallet on Linux). They are decrypted only in the main process and passed to the brain **only through its environment**, never in arguments, files, logs or the socket. The brain removes the owner token from its environment on start. |
| A web page or compromised renderer reaches Node.js | All renderers run with `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, `webSecurity: true`. Pages get a fixed intent API (`window.gorilla`), never `ipcRenderer`. Every IPC handler checks the sender. |
| Remote content or navigation | Strict CSP (`default-src 'self'`, no remote scripts, `object-src 'none'`, `frame-ancestors 'none'`). Navigation and `<webview>` are blocked. `window.open` is denied; https links go to the default browser. |
| Device permissions abused | Only Gorilla's own pages may get the microphone or screen capture; every other permission request is denied. |
| The model sees Gorilla's own UI and acts on it | All Gorilla windows use OS content protection, so they never appear in its screenshots. |
| Two agents (or a model typing an agent command into a terminal) act at once | The machine-wide acting lock and the terminal-typing deny rules. |
| Personal data in logs | Logs record event types, sizes and timings, never what the user said, typed or asked. |
| Supply-chain tampering in the bundled Python | Dependencies are exact-pinned and installed **by SHA-256 hash only** from per-OS lock files, as binary wheels. The staged runtime is smoke-tested before packaging. On-device speech models are pinned to a revision and SHA-256 checked. |
| Control channel abuse | POSIX: a unix socket in `~/.gorilla` (mode 0700). Windows: loopback TCP with a per-run token stored in the user profile. |

See [SECURITY.md](SECURITY.md) to report a vulnerability.

### Screen, input and voice

**Screen capture.** The hidden media page holds one display stream (`getDisplayMedia` with a main-process source picker). The main process asks it for a frame. The page draws the frame to an `OffscreenCanvas`, scales it to the configured width, encodes JPEG, computes the 32×18 fingerprint for the change gate, and returns both. The loop asks every 0.5 s while busy and every 3 s while idle.

**Input injection.**

| | Windows | macOS | Linux |
| --- | --- | --- | --- |
| API | `SendInput` (user32) | Quartz `CGEventPost` | XTest (`libXtst`) |
| Loaded with | koffi | koffi | koffi |
| Own-event tag | `dwExtraInfo` | `kCGEventSourceUserData` | tracked by the monitor |
| Notes | Per-monitor DPI v2; elevated windows refuse input, which Gorilla reports | Needs Accessibility permission | X11 only; Wayland has no input API for other apps |

**Pacing** (Settings > Behavior): Deliberate glides the pointer to click targets over 320 ms in 12 eased steps and waits 450 ms before pressing; Balanced waits 90 ms; Fast doesn't wait. Long typed lines speed up so a line always finishes within 15 s.

**Focus safety.** Before showing a confirmation, Gorilla remembers the foreground window and gives it back after Allow, so the next keystrokes land in the right app.

**Voice.** The microphone opens on the first press and stays warm for 5 minutes (sending nothing), keeping a 0.3 s pre-roll so the first word isn't cut. Audio streams as PCM16 at 24 kHz. Speech-to-text runs in the brain: OpenAI or DeepInfra Whisper in the cloud, or Parakeet/Whisper with ONNX Runtime on the CPU.

### Design decisions

| Decision | Reasoning |
| --- | --- |
| **Electron + a Python brain**, not one runtime | The desktop side needs mature cross-platform windows, tray, capture and secure storage (Electron). The AI side needs the Python ecosystem (ONNX Runtime, model tooling) and was already proven. A versioned protocol keeps them independent: the brain also serves the command line and MCP. |
| **Plain command lines**, not function calling | Lines stream: execution starts before the model finishes. They are compact, easy to validate, log and test against a shared fixture, and work with every provider, including small local models. |
| **Thin HTTP adapters**, no vendor SDKs | A small, pinned, auditable dependency set in a program that controls the user's mouse and keyboard. |
| **koffi FFI**, not native addons | No C++ toolchain or per-Electron rebuilds. The same JavaScript code calls user32, CoreGraphics and libXtst. |
| **Loopback WebSocket with mutual HMAC**, not stdio | Keeps the brain restartable and reusable by other clients, while only the owning app can control it. |
| **Dry run by default** | A new user sees exactly what would happen on their real screen before anything is clicked. |
| **Bundled, hash-locked Python** | Users install nothing, and the shipped runtime is reproducible. |

### Repository layout

```
src/
  shared/          code used by main and renderers (no Electron imports)
    protocol.ts    wire types            lines.ts     command parser (parity with the brain)
    plan.ts        commands → OS events  keys.ts      key names and chords
    safety.ts      client-side checks    providers.ts providers, voice and Live engines
    settings.ts    settings + sanitizer  steps.ts     plain-language step descriptions
    ipc.ts         IPC contract          draw.ts      overlay drawing model
  main/            Electron main process (see Architecture)
    input/         base.ts (pacing, held keys) · win32.ts · darwin.ts · x11.ts · koffi.ts
  preload/         the window.gorilla bridge
  renderer/src/
    views/         Panel · MainWindow (settings) · Onboarding · Overlay
    media.ts       hidden capture/audio page
brain/
  src/gorilla/     the Python brain (see Brain packages)
  tests/           4,074 pytest tests
  locks/           per-OS hash locks for the bundled runtime
protocol/          gorilla-protocol.v1.json (JSON Schema)
tests/             app tests (Vitest) and the shared 20,313-case parser fixture
scripts/           stage-brain.mjs (bundle Python) · lock-brain.mjs (refresh hash locks)
build/             icons and installer resources
docs/images/       README screenshots
.github/workflows/ CI: tests on 3 OSes, installers on tags
```

### Develop

You need **Node.js 24+** and **[uv](https://docs.astral.sh/uv/)**.

```bash
npm install
node node_modules/electron/install.js   # only if npm skipped Electron's download
npm run brain:setup                     # Python 3.13 venv for the brain, in brain/.venv
npm run dev                             # the app, with hot reload
```

Pick **Demo** as the model to run with no key and no network. Development-only switches (ignored in packaged builds):

| Variable | Effect |
| --- | --- |
| `GORILLA_USER_DATA=<dir>` | Use a separate profile, so tests never touch your real settings or keys. |
| `GORILLA_SMOKE_ASK="…"` | Ask once after the first connect. |
| `GORILLA_SMOKE_SHOTS=<dir>` | Save PNGs of Gorilla's windows (they are hidden from ordinary screenshots). |
| `GORILLA_SMOKE_ROUTES=settings/model,onboarding` | Also open and capture these pages. |
| `GORILLA_SMOKE_EVERY=<ms>` · `GORILLA_SMOKE_FIRST=<ms>` · `GORILLA_SMOKE_NO_PANEL=1` | Keep capturing during a task · first capture delay · hide the panel so the status card shows. |
| `GORILLA_FAKE_SCRIPT_FILE=<file>` | Script the Demo provider's replies (with a model name other than `demo`). |

The screenshots in this README were made with these switches, using the Demo model in Dry run.

### Testing

```bash
npm run typecheck     # strict TypeScript for main, preload and renderer
npm test              # Vitest: unit tests + end-to-end against the real brain
npm run test:brain    # pytest: the brain suite
```

| Suite | What it covers |
| --- | --- |
| **App unit tests** (Vitest) | Settings sanitizing, provider and Live routing, key handling, step wording, safe `open`, migration, input pacing, voice routing. |
| **Parser parity** | 20,313 command lines parsed by both the TypeScript and Python parsers must agree exactly. |
| **Protocol end-to-end** | Starts the real brain, runs Dry run, Guide, Esc twice, owner-token refusal, scripted drawings and Live start/stop, and validates every frame sent against the JSON Schema. |
| **Brain suite** (pytest, 4,074 tests) | Planner loop, every provider adapter, safety gate rules, egress, acting lock, Live agent and resolver, speech, instant commands, HTTP retry, timing. |

Run the brain suite on its own: its machine-wide acting-lock test is sensitive to another Gorilla acting at the same time.

### Build and release

```bash
npm run dist:win     # release/Gorilla-Setup-<version>-x64.exe   (NSIS, per-user, no admin rights)
npm run dist:mac     # release/Gorilla-<version>-{arm64,x64}.dmg
npm run dist:linux   # release/Gorilla-<version>-x86_64.AppImage (+ .deb when package.json has "homepage")
```

1. `electron-vite build` bundles main, preload and renderer into `out/`.
2. `scripts/stage-brain.mjs` installs a relocatable CPython 3.13 (python-build-standalone, via uv) into `build/brain`, installs the brain's dependencies **by hash only** from `brain/locks/<os>.txt`, installs the brain, prunes tests and caches, and smoke-tests the result.
3. `electron-builder` packages the app with the staged brain as an extra resource.

- Build each system on that system (the bundled Python is native). On Windows, the Linux build works in **WSL**: copy the project to the Linux file system, install Node.js 24 and uv, then `npm ci && npm run dist:linux`.
- Always use the `dist:*` scripts. A bare `electron-builder` packages a stale `out/`.
- After changing a dependency in `brain/pyproject.toml`, run `npm run lock-brain`.
- **CI** (`.github/workflows/ci.yml`) runs typecheck, app tests and brain tests on Windows, macOS and Linux for every push, and builds all three installers on `v*` tags.
- **Code signing:** set `CSC_LINK` and `CSC_KEY_PASSWORD` (Windows and macOS), plus `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD` and `APPLE_TEAM_ID` for notarization. Unsigned Windows builds work, but SmartScreen warns on first run.

### Brain command line

The brain is also a standalone tool (from the dev venv: `brain/.venv/Scripts/gorilla` on Windows, `brain/.venv/bin/gorilla` elsewhere):

| Command | What it does |
| --- | --- |
| `gorilla doctor` | Checks permissions, keys (names only), the selected model and what to fix. |
| `gorilla run --dry-run --text "…"` | Runs one task from the terminal. Dry run unless `--live`. |
| `gorilla serve` | Runs the brain server the app connects to. |
| `gorilla mcp` | An MCP server, so other agents can see the screen and run tasks through the same safety gate. |
| `gorilla models` | Lists tested models. |
| `gorilla replay` / `gorilla bench` | Timing tables from recorded runs; capture and provider latency benchmarks. |
| `gorilla speech-model install parakeet:v3` | Manages on-device speech models (`status`, `remove`). |

### Platform support

| | Windows | macOS | Linux |
| --- | --- | --- | --- |
| See the screen | ✓ | ✓ (Screen Recording permission) | ✓ X11; Wayland through the share dialog |
| Drive (click and type) | ✓ | ✓ (Accessibility permission) | ✓ X11; **not on Wayland** |
| Esc twice, takeover, hold-to-talk | ✓ | ✓ (Accessibility) | ✓ X11 |
| Installer | NSIS `.exe` | `.dmg` (arm64, x64) | AppImage, `.deb` |

**Known limits**

- Password fields aren't masked in screenshots on Windows and Linux. The welcome guide says so.
- Windows doesn't let a normal app control administrator windows. Gorilla reports this instead of failing silently.
- In Live mode, finding a named control takes a vision-model call (about 1–3 s), because the Windows app doesn't read other apps' accessibility trees.
- macOS and Linux builds are produced by CI; day-to-day manual testing happens on Windows.

---

## Contributing

Bug reports and pull requests are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md). Before a pull request, run `npm run typecheck`, `npm test` and `npm run test:brain`. When you report a problem, attach `app.log` and `brain.log`: they contain no personal text.

## License

Gorilla is MIT licensed ([LICENSE](LICENSE)). It builds on MIT-licensed work credited in [NOTICE](NOTICE).
