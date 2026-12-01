---
name: setup
description: Install Magik Studio on this computer. Use when the user says "setup magik studio", "setup github.com/magik-academy/magik-studio", "install magik studio", "set me up", or when a command fails because ffmpeg, node, uv or a studio model is missing.
---

# Set up Magik Studio

The user is not technical. Do the work, explain each install in one sentence, ask once before installing.

## 1. Folder
If the current folder has `AGENTS.md` and `scripts/setup.mjs`, use it. Otherwise clone
`https://github.com/magik-academy/magik-studio` into the home folder (`~/magik-studio` or `%USERPROFILE%\magik-studio`).
If the folder is inside iCloud Drive, OneDrive, Google Drive or Dropbox, stop and move it to the home folder first.

## 2. Plan before writing anything
Run `node scripts/setup.mjs --plan` if Node exists; otherwise check by hand. Tell the user, in one short list:
what is already installed, what will be installed, the download size (core about 2 GB), the time (about 15 minutes
at 100 Mbps) and the free disk space. Ask: "May I install this?"

## 3. Base tools (only what is missing)
macOS:
- uv: `curl -LsSf https://astral.sh/uv/install.sh | sh` (no admin password).
- Node 22+ and FFmpeg: if `brew` exists, `brew install node ffmpeg`. If Homebrew is missing, ask before installing
  it (`/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"`) and say a
  macOS password prompt will appear and that typing it there is expected.
Windows (PowerShell):
- `winget install --id OpenJS.NodeJS.LTS -e`, `winget install --id Gyan.FFmpeg -e`, `winget install --id astral-sh.uv -e`.
- If winget is missing, send the user to the App Installer page in the Microsoft Store, then try again.
- After installing, new tools may not be on PATH in this session: re-check with the full path or ask the user to
  restart the agent app, then say "set me up" again.
- If Windows Smart App Control blocks a Python file, stop, name the blocked file, and do not change any security
  setting. Point to the Windows section of `docs/troubleshooting.md`.

Re-check each tool after installing.

## 4. Studio install
Run `node scripts/setup.mjs`. Relay its progress lines in plain words every minute or so. It is resumable: if it stops,
run it again. On success it prints `SETUP_OK`.

## 5. Personal settings
If `settings/user.json` is missing, ask the user's first name, what they make videos about (optional) and one
multiple-choice question: "Which fits you best? 1. General creator or business 2. Doctor's office or clinic 3. Med spa or
aesthetics". Then write:
`{"name": "...", "niche": "...", "segment": "general" | "practice-doctor" | "practice-medspa", "createdAt": "<ISO date>"}`.

## 6. Unlock the course pack
Follow `skills/activate/SKILL.md`.

## 7. Finish
Run `node scripts/link.mjs`, open the printed address, and say only:
"Setup complete. Your studio is open at <address>. Say **start lesson 1** when you're ready."
If `segment` starts with `practice-`, say instead: "Setup complete. Your studio is open at <address>. Say **make my first
practice video** when you're ready."
