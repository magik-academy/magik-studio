#!/usr/bin/env node
// One-screen health report for the help skill. Read-only.
import {existsSync, statfsSync} from 'node:fs';
import {config, gb, p, readJson, run, venvPython, which} from './lib/common.mjs';

const tool = (cmd, args = ['--version']) => { const path = which(cmd); return path ? (run(cmd, args).out.split(/\r?\n/)[0] || 'ok') : 'MISSING'; };
let free = 'unknown'; try { const s = statfsSync(p()); free = gb(s.bavail * s.bsize); } catch {}
const setup = readJson(p('.state', 'setup.json'), {steps: {}});
const report = {
  studio: {folder: p(), version: config().studioVersion, os: `${process.platform} ${process.arch}`, freeSpace: free},
  tools: {node: process.versions.node, ffmpeg: tool('ffmpeg', ['-version']), uv: tool('uv'), git: tool('git')},
  pythonEnvs: Object.fromEntries(['asr', 'vision-lite', 'repair', 'audio', 'vision', 'gen', 'dub', 'voice'].map(n => [n, existsSync(venvPython(n)) ? 'present' : '-'])),
  setup: Object.fromEntries(Object.entries(setup.steps).map(([k, v]) => [k, `${v.status}${v.status !== 'done' && v.detail ? ': ' + v.detail : ''}`])),
  features: readJson(p('.state', 'features.json'), {}),
  pack: readJson(p('pack', 'manifest.json'))?.version ?? 'NOT_ACTIVE',
  dashboard: readJson(p('.state', 'dashboard.json')),
  openNotes: existsSync(p('.state', 'notes.jsonl')) ? 'see .state/notes.jsonl' : 'none',
};
console.log(JSON.stringify(report, null, 2));
