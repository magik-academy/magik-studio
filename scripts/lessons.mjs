#!/usr/bin/env node
// node scripts/lessons.mjs done <NN> | list
import {p, readJson, writeJson} from './lib/common.mjs';
const file = p('.state', 'lessons.json');
const state = readJson(file, {done: []});
const [cmd, id] = process.argv.slice(2);
if (cmd === 'done' && /^\d{2}$/.test(id || '')) {
  if (!state.done.includes(id)) state.done.push(id);
  writeJson(file, state);
  const next = readJson(p('lessons', 'lessons.json')).lessons.find(l => !state.done.includes(l.id));
  console.log(next ? `NEXT ${next.id} ${next.title}` : 'ALL_DONE');
} else console.log(JSON.stringify(state));
