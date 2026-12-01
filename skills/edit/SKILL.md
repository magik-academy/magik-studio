---
name: edit
description: Edit the user's video with Magik Studio. Use for any editing request such as "make a Reel", "edit this video", "add captions", "fix the color", "remove the echo", "replace the background", "blur a face", "add B-roll", "add music".
---

# Edit a video

This public file only routes the request. The editing method is in the paid pack.

1. If `pack/manifest.json` is missing, follow `skills/activate/SKILL.md` and come back.
2. Read `pack/skills/playbook-edit/SKILL.md` and follow it exactly. Consult `pack/playbook/playbook-148-en.md` for
   technique; the skill's own `references/` hold recipes A to E and the full edit. Read `settings/user.json` and `style/profile.json` first.
3. If the lesson (lessons/lessons.json) or the technique needs a feature in `config/features.json`, check `node scripts/features.mjs status`. If it is missing, tell the
   user what it is and its size, ask, and run `node scripts/features.mjs install <feature>`.
   If `settings/user.json` `segment` starts with `practice-`, or the user asks for a doctor, clinic or med spa video, also read `pack/presets/practices/README.md` and follow it.
4. Create or resume `projects/YYYY-MM-DD_short-name/` (ask the name and the source path together if needed).
5. When an export is checked, give the full path and the review link from
   `node scripts/link.mjs project <folder-name>`.
