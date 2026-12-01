#!/usr/bin/env node
// Claude Code hook (SessionStart, UserPromptSubmit): prints dashboard notes the agent has not seen yet,
// so a click on "I'm stuck" reaches the agent with the user's next message. Codex users: the help skill reads .state/notes.jsonl.
import {existsSync, readFileSync} from 'node:fs';
import {p, readJson, writeJson} from './lib/common.mjs';
const file = p('.state', 'notes.jsonl');
if (existsSync(file)) {
  const lines = readFileSync(file, 'utf8').split('\n').filter(Boolean);
  const seen = readJson(p('.state', 'notes-seen.json'), {count: 0}).count;
  for (const line of lines.slice(seen)) { const n = JSON.parse(line); console.log(`DASHBOARD_NOTE ${n.kind} (${n.where}): ${n.text}`); }
  writeJson(p('.state', 'notes-seen.json'), {count: lines.length});
}
