# Contributing to Gorilla

Thanks for helping. Gorilla moves people's mouse and types on their computer, so changes are held to a high bar for safety and privacy.

## Set up

```bash
npm install
npm run brain:setup
npm run dev
```

## Before you open a pull request

```bash
npm run typecheck
npm test
npm run test:brain
```

CI runs the same checks on Windows, macOS and Linux.

## Ground rules

- **Safe by default.** Dry run stays the default mode. Nothing may post input in Dry run or Guide. Esc twice must always stop everything.
- **Keys stay secret.** Never put a key in arguments, logs, files the app writes, or the socket. Logs record event kinds and sizes, never user text.
- **The protocol is a contract.** Change `protocol/gorilla-protocol.v1.json` first, then both sides. See `protocol/README.md`.
- **The command grammar is shared.** If you change `brain/src/gorilla/commands.py`, regenerate the fixture (`python brain/tests/test_lines_parity_fixture.py --regenerate`) and make sure `tests/lines.parity.test.ts` still passes.
- **Pinned dependencies.** Python pins are exact. Change one on purpose, then run `npm run lock-brain`.
- **Small, focused changes**, each with a test that would have caught the bug or shows the feature works.

## Reporting bugs

Open an issue with your OS, the Gorilla version (Settings > About), the steps to reproduce it, and the relevant lines from the logs (Settings > Brain > Open logs). Logs hold no keys or typed text, but check them before you share.
