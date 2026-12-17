# Gorilla brain

The Python service that plans for the Gorilla desktop app. It reads the screen frames the app sends, asks the configured model what to do, checks every step against its safety gate, and sends back one batch of commands at a time over a local WebSocket (`protocol/gorilla-protocol.v1.json`).

The desktop app starts and stops the brain for you, so most people never run it directly. For development:

```bash
uv venv --python 3.13 && uv pip install -e ".[dev]"
python -m gorilla.cli serve --provider fake:demo --decider local   # ws://127.0.0.1:8765/v1/session
python -m pytest -q
```

- `src/gorilla/`: the package. Start at `server/` (sessions and dispatch), `brain/` (the planning loop), `safety/` (the gate), `commands.py` (the command grammar) and `providers/` (model back ends).
- `tests/`: the pytest suite. `tests/test_lines_parity_fixture.py --regenerate` re-records the shared parser fixture (`../tests/fixtures/lines_cases.json`) after an intended grammar change.
- `locks/`: hash-locked dependencies per OS for the bundled brain (`npm run lock-brain` in the repo root rewrites them).

Dependencies are pinned exactly in `pyproject.toml`. Bump a pin deliberately, then regenerate the locks.
