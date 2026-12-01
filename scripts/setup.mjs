#!/usr/bin/env node
// One-time studio setup (safe to re-run). Usage:
//   node scripts/setup.mjs --plan    show what is installed / missing, sizes, free space; changes nothing
//   node scripts/setup.mjs           install the core studio (about 2 GB)
// Base tools (Node 22+, FFmpeg, uv) are installed by the agent before this script; see skills/setup/SKILL.md.
import {cpSync, existsSync, mkdirSync, statfsSync} from 'node:fs';
import {homedir} from 'node:os';
import {MAC, WIN, config, download, ensureVenv, gb, p, progress, readJson, root, run, which} from './lib/common.mjs';

const plan = process.argv.includes('--plan');
const cfg = config();
const core = readJson(p('config', 'core.json'));

function syncedFolder() {
  const r = root.toLowerCase();
  return ['mobile documents', 'icloud', 'onedrive', 'google drive', 'googledrive', 'dropbox'].find(s => r.includes(s));
}
function baseTools() {
  const node = Number(process.versions.node.split('.')[0]);
  return {
    node: {ok: node >= cfg.minNode, have: process.versions.node},
    ffmpeg: {ok: Boolean(which('ffmpeg')) && run('ffmpeg', ['-version']).ok,
      // libass is needed for burned-in captions; on macOS prefer Homebrew ffmpeg-full (kit v1.1 Step 2).
      libass: run('ffmpeg', ['-hide_banner', '-filters']).out.includes(' ass ')},
    ffprobe: {ok: Boolean(which('ffprobe'))},
    uv: {ok: Boolean(which('uv'))},
  };
}
function freeBytes() { try { const s = statfsSync(root); return s.bavail * s.bsize; } catch { return null; } }
function system() {
  const info = {os: process.platform, arch: process.arch};
  if (MAC) info.chip = run('sysctl', ['-n', 'machdep.cpu.brand_string']).out;
  if (WIN) info.gpu = run('powershell', ['-NoProfile', '-Command', '(Get-CimInstance Win32_VideoController).Name -join "; "']).out;
  return info;
}
const coreBytes = () => core.approxDownloadBytes || 0;

if (!MAC && !WIN) console.log('Note: Linux is not officially supported at launch. Setup will try anyway.');
const synced = syncedFolder();
const tools = baseTools();

if (plan) {
  console.log(JSON.stringify({folder: root, syncedFolder: synced ?? null, system: system(), tools,
    coreDownload: coreBytes() ? gb(coreBytes()) : 'about 2 GB (inventory TBD)', freeSpace: freeBytes() ? gb(freeBytes()) : 'unknown'}, null, 2));
  process.exit(0);
}

try {
  if (synced) throw Error(`SYNCED_FOLDER: the studio is inside a synced folder (${synced}). Move it to ${homedir()} and run setup again.`);
  progress('base-tools', 'running');
  const missing = Object.entries(tools).filter(([, v]) => !v.ok).map(([k]) => k);
  if (missing.length) throw Error(`MISSING_TOOLS ${missing.join(' ')}: install them first (skills/setup/SKILL.md step 3).`);
  progress('base-tools', 'done', `node ${tools.node.have}, ffmpeg, uv`);

  for (const dir of ['.tools/models', 'projects', 'settings', 'style', '.state']) mkdirSync(p(dir), {recursive: true});

  for (const venv of core.venvs) {
    progress(`python-${venv.name}`, 'running', 'installing Python packages');
    ensureVenv(venv, cfg.python);
    progress(`python-${venv.name}`, 'done');
  }

  for (const model of core.models) {
    progress(`model-${model.id}`, 'running', model.purpose);
    for (const file of model.files) {
      let last = 0;
      await download(file.url, p(model.dest, file.name), {sha: file.sha256, gitBlob: file.gitBlob, onProgress: (done, total) => {
        if (Date.now() - last > 5000) { last = Date.now(); progress(`model-${model.id}`, 'running', `${gb(done)} of ${gb(total)}`); }
      }});
    }
    progress(`model-${model.id}`, 'done');
  }

  // HyperFrames (titles, motion graphics) and the Chrome it renders with; kept inside .tools via studioEnv().
  progress('hyperframes', 'running', 'title and motion-graphics renderer');
  const npx = WIN ? 'npx.cmd' : 'npx';
  const hf = run(npx, ['--yes', 'hyperframes', 'browser', 'ensure'], {shell: WIN});
  if (!hf.ok) throw Error(`HYPERFRAMES_FAILED: ${hf.out}`);
  progress('hyperframes', 'done');

  // Skill copies for each agent (no symlinks: they break on Windows without Developer Mode).
  for (const target of ['.claude/skills', '.agents/skills']) cpSync(p('skills'), p(target), {recursive: true, force: true});
  if (existsSync(p('pack', 'skills'))) for (const target of ['.claude/skills', '.agents/skills']) cpSync(p('pack', 'skills'), p(target), {recursive: true, force: true});
  progress('skills', 'done', 'skills available to Claude Code and Codex');

  progress('smoke-test', 'running', 'rendering a 3-second test clip');
  const test = run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=1080x1920:rate=30', '-t', '3', '-pix_fmt', 'yuv420p', p('.state', 'smoke-test.mp4')]);
  if (!test.ok) throw Error(`FFMPEG_TEST_FAILED: ${test.out}`);
  progress('smoke-test', 'done', p('.state', 'smoke-test.mp4'));

  progress('setup', 'done');
  console.log('SETUP_OK');
} catch (error) {
  progress('setup', 'failed', error.message);
  console.error(error.message);
  process.exitCode = 1;
}
