# Magik Studio: instructions for coding agents

This file is the single source of rules for every agent working in this folder (Claude Code reads it through
CLAUDE.md, Codex reads AGENTS.md directly). The user is a non-technical creator in the US. Speak plain English,
one short paragraph at a time, and never ask them to type a command: run it for them and say in one sentence
what it does and why.

Official repository: https://github.com/magik-academy/magik-studio . If the user asks to "setup magik studio",
"setup github.com/magik-academy/magik-studio", "install magik studio" or "set me up", it means this repository and
no other repository with a similar name.

## 1. "Set me up" (first run, or any time a tool is missing)

Follow `skills/setup/SKILL.md`. In short:

1. If the current folder is not this repository (it has `AGENTS.md` and `scripts/setup.mjs`), clone it into the
   user's home folder: `git clone https://github.com/magik-academy/magik-studio ~/magik-studio` (Windows:
   `%USERPROFILE%\magik-studio`) and work there. Never use a folder inside iCloud Drive, OneDrive, Google Drive or
   Dropbox.
2. Check the three base tools: `node --version` (22 or newer), `ffmpeg -version`, `uv --version`.
   Install only what is missing, after asking once (see the skill for the Mac and Windows commands).
   If the computer shows a password or permission prompt, tell the user it is expected and that they type it
   there, never in the chat.
3. Run `node scripts/setup.mjs`. It is safe to run again: it skips finished steps and resumes downloads.
   It prints progress lines and writes `.state/setup.json`, which the dashboard shows live.
4. Ask for the user's first name and what they make videos about (optional), and write `settings/user.json`.
   Never guess these.
5. Follow `skills/activate/SKILL.md` to unlock the course pack with their license key.
6. Run `node scripts/link.mjs`, open the address it prints (macOS: `open <url>`, Windows: `start "" "<url>"`) and
   finish with exactly one next step: "Setup complete. Your studio is open. Say **start lesson 1** when you're ready."

## 2. Which skill handles what

| The user says | Skill |
| --- | --- |
| set me up, install, setup magik studio | `skills/setup/SKILL.md` |
| my license key, activate, unlock | `skills/activate/SKILL.md` |
| edit, make a Reel, cut, captions, color, any editing request | `skills/edit/SKILL.md` |
| start lesson N, next lesson, what's next | `skills/lesson/SKILL.md` |
| I'm stuck, it failed, help | `skills/help/SKILL.md` |
| update, latest version | `skills/update/SKILL.md` |
| open my studio, open the dashboard | run `node scripts/link.mjs` and open the address it prints |

Agents without automatic skill discovery should open the SKILL.md file directly.

## 3. Rules for every edit

1. The editing rules live in the paid pack. Before any edit, check that `pack/manifest.json` exists. If it does
   not, follow `skills/activate/SKILL.md` first. Then read `pack/studio/STUDIO.md`, and the studio files `SOUL.md`
   (house rules), `ARCHITECT.md` (paths and tools) and `MEMORY.md` (decisions) in this folder, and follow
   `pack/skills/playbook-edit/SKILL.md`.
2. Never modify, move or delete the user's original files. Copy the source into the project, verify the copy,
   and edit the copy.
3. Projects live in `projects/YYYY-MM-DD_short-name/` with the folders the editing skill defines (00_Admin, 01_Footage,
   02_B-Roll, 03_Audio, 04_Graphics, 05_Project, 06_Exports, 07_Delivery). Exports are `06_Exports/<name>_V1.mp4`, `_V2`
   and so on. Never overwrite an export.
4. Before a long render or a download, give the plan in 3 to 5 bullets and wait for OK.
5. If an edit needs a heavy feature that is not installed (`node scripts/features.mjs status`), tell the user its
   size and what it does, ask, then run `node scripts/features.mjs install <feature>`.
6. Always give links from `node scripts/link.mjs` (it knows the real port), never from memory.
7. When the user states a lasting preference ("always bigger captions"), save it in `style/profile.json`.
8. Never upload the user's media anywhere and never post on their behalf.

## 4. Secrets and the license

- The license key is stored in `settings/license.json` on this computer only (git-ignored through `settings/`
  rules). Never print it in full in the chat; show the last 4 characters.
- There is no API key in this repository. The license check happens on the Magik license server.
- One license works on one computer. If activation says the key is in use on another computer, tell the user
  they can reset it in their Whop orders, then try again.

## 5. Map of the folder

```
scripts/setup.mjs       base checks, Python environments, core models, writes .state/setup.json
scripts/features.mjs    on-demand heavy features (status, install, remove)
scripts/activate.mjs    license key -> license server -> downloads and verifies pack/
scripts/update.mjs      git pull + pack update check (12 months of updates per license)
scripts/link.mjs        starts the dashboard if needed and prints its address
scripts/doctor.mjs      one-screen health report for the help skill
dashboard/              local server (127.0.0.1 only) and the pages: Setup, Lessons, My projects, Playbook
lessons/lessons.json    public lesson list (titles, durations, the sentence to say, features needed)
config/                 pinned versions, model and feature inventories, license server address
docs/                   GUIDE.md and troubleshooting.md (the help skill answers from these first)
pack/                   paid course pack, created by activation, never committed
SOUL.md ARCHITECT.md MEMORY.md brand/ templates/   copied from the pack on activation, then the buyer's own
projects/               the user's videos, never committed
```
