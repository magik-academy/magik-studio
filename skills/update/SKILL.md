---
name: update
description: Update Magik Studio and the course pack. Use when the user says "update", "update magik studio", "get the latest version", or when the dashboard shows an update.
---

# Update

1. Run `node scripts/update.mjs --check` and tell the user what is new (studio and pack versions).
2. Ask, then run `node scripts/update.mjs`. It pulls the public studio with `git pull --ff-only`, re-runs setup for any
   new requirement, and downloads the new pack if the license is still inside its 12-month update window.
3. If it prints `UPDATES_EXPIRED <date>`, the studio keeps working with the current pack; updates ended on that date.
4. User projects, settings and installed features are never touched by an update.
