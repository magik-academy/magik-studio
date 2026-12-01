#!/usr/bin/env node
// Heavy features, installed the first time they are needed.
//   node scripts/features.mjs status              JSON: each feature, installed or not, approximate size
//   node scripts/features.mjs install <feature>   install one feature (resumable)
//   node scripts/features.mjs remove <feature>    forget a feature (its model files are removed)
import {existsSync, rmSync} from 'node:fs';
import {MAC, config, download, ensureVenv, gb, p, progress, readJson, which, writeJson} from './lib/common.mjs';

const {features} = readJson(p('config', 'features.json'));
const stateFile = p('.state', 'features.json');
const state = readJson(stateFile, {});
const [cmd = 'status', name] = process.argv.slice(2);

function installed(id) {
  const f = features[id];
  return Boolean(state[id]?.installed) && f.models.every(m => m.files.every(file => existsSync(p(m.dest, file.name))));
}

try {
  if (cmd === 'status') {
    console.log(JSON.stringify(Object.fromEntries(Object.entries(features).map(([id, f]) => [id,
      {title: f.title, lessons: f.lessons, installed: installed(id), models: gb(f.approxModelBytes || 0), notes: f.notes ?? null}])), null, 2));
  } else if (cmd === 'install') {
    const f = features[name];
    if (!f) throw Error(`Unknown feature "${name}". Features: ${Object.keys(features).join(', ')}`);
    if (f.venv) { progress(`feature-${name}`, 'running', 'Python packages'); ensureVenv(f.venv, config().python); }
    for (const m of f.models) for (const file of m.files) {
      await download(file.url, p(m.dest, file.name), {sha: file.sha256, gitBlob: file.gitBlob, onProgress: (d, t) => progress(`feature-${name}`, 'running', `${gb(d)} of ${gb(t)}`)});
    }
    if (f.app === 'blender' && !which('blender') && !(MAC && existsSync('/Applications/Blender.app'))) {
      console.log(`NEEDS_APP blender: install it first (macOS: brew install --cask blender; Windows: winget install --id BlenderFoundation.Blender -e), then run this again.`);
      process.exit(2);
    }
    state[name] = {installed: true, at: new Date().toISOString()};
    writeJson(stateFile, state);
    progress(`feature-${name}`, 'done');
    console.log(`FEATURE_OK ${name}`);
  } else if (cmd === 'remove') {
    const f = features[name];
    if (!f) throw Error(`Unknown feature "${name}"`);
    for (const m of f.models) rmSync(p(m.dest), {recursive: true, force: true});
    delete state[name]; writeJson(stateFile, state);
    console.log(`FEATURE_REMOVED ${name}`);
  } else throw Error('Usage: node scripts/features.mjs status | install <feature> | remove <feature>');
} catch (error) { console.error(error.message); process.exitCode = 1; }
