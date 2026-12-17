# Security policy

Gorilla can control the mouse and keyboard, so security reports get priority.

## Reporting a vulnerability

Please **do not open a public issue**. Use GitHub's private vulnerability reporting (the repository's **Security** tab, then **Report a vulnerability**). Include:

- what an attacker can do, and what they need first (a local process, a web page, a malicious model reply, and so on)
- the steps to reproduce it, and the Gorilla version and OS

We aim to acknowledge reports within a few days and to fix serious issues before disclosing them.

## In scope

- Anything that makes Gorilla post input outside Drive mode, or after Esc twice
- Ways to reach the local brain without the app's owner proof, or to make it listen beyond loopback
- Leaks of API keys, typed text or screenshots to logs, files or other processes
- Escapes from the renderer sandbox, the Content Security Policy or the IPC sender checks
- Bypasses of the brain's safety gate (confirmations, refused actions)

## Out of scope

- A model making a wrong but allowed choice in Drive mode that you approved
- Attacks that require administrator or root access to the machine
