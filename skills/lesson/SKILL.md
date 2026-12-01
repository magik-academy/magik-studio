---
name: lesson
description: Run a Magik AI Video Academy lesson. Use when the user says "start lesson N", "next lesson", "what's next", "lesson 3", "make my first practice video", or asks what to learn next.
---

# Run a lesson

1. Read `lessons/lessons.json`. Find the lesson (by number, or the first not in `.state/lessons.json` `done`).
2. If `pack/manifest.json` is missing, follow `skills/activate/SKILL.md` first.
3. Open the lesson page: `node scripts/link.mjs lesson <NN>` and open the address. Tell the user to watch the video
   there (it is also in the Whop course).
4. Say the lesson's `say` sentence back to them as the one thing to try, for example:
   "When you're ready, drop a video here and say: make my first Reel."
5. When they do, follow `skills/edit/SKILL.md` and apply the lesson's `recipe` file (the lesson brief, in `pack/lessons/prompts/`).
   Lesson 11 has no recipe: help them pick a technique from `pack/playbook/playbook-148-en.md`.
   First video for a practice: if the user says "make my first practice video", or starts lesson 1 while `settings/user.json`
   `segment` starts with `practice-`, use `pack/lessons/prompts/P1 - Your first practice video.md` as the recipe instead
   (fall back to lesson 1 if the pack has no such file), and mark lesson 01 done when its export is checked.
6. When the export is checked, mark it done: `node scripts/lessons.mjs done <NN>`, and suggest the next lesson.
