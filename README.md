# Magik Studio

The local AI video studio from **Magik AI Video Academy** by Dr. Walter Zamarian.
Your AI agent edits your videos on your own computer. You approve and give notes in plain English.

## Install (one sentence)

Open **Claude Code** (the Code tab in the Claude desktop app) or **Codex**, and say:

```text
Setup github.com/magik-academy/magik-studio
```

Your agent downloads this folder, checks your computer, tells you what it will install and asks once.
The core install is about 2 GB and takes roughly 15 minutes. When it is done, a Whop page opens: click
**Authorize** (Sign in with Whop) to unlock your course pack, and your studio opens at a local address such as
`http://localhost:4700/`. You can also use the **license key** shown in your Whop orders instead.

From a terminal, this does the same (macOS, or Windows PowerShell):

```text
git clone https://github.com/magik-academy/magik-studio.git
cd magik-studio
claude "Set me up"
```

## Requirements

- macOS (Apple Silicon recommended) or Windows 10/11 (64-bit)
- Claude Code (needs a paid Claude plan) or Codex (sign in with ChatGPT)
- About 5 GB free disk space for the core install and your first projects
- Plain claude.ai chat and chatgpt.com web chat cannot install software on your computer, so they cannot run the studio

## After setup

Say any of these to your agent, inside the `magik-studio` folder:

| To | Say |
| --- | --- |
| Open the studio | `open my studio` |
| Start the course | `start lesson 1` |
| Edit a video | `make a Reel from ~/Downloads/take1.mov` |
| Get help | `I'm stuck` |
| Get the latest version | `update magik studio` |

Heavy tools (background removal, image animation, room-reverb removal, face tracking) download the first
time a lesson or an edit needs them. Your agent tells you the size and asks first.

## What is in this repository

The installer, the local engine and the studio dashboard. The course content (the editing playbook,
the editing skill, presets, practice footage and lesson videos) is the paid pack: it is downloaded
after your purchase is checked (Sign in with Whop or license key) and is never stored in this repository.

Your videos, settings and the paid pack stay on your computer and are never committed.

## License

See [LICENSE](LICENSE). Third-party tools keep their own licenses: [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).
