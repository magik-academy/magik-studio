#!/usr/bin/env node
// Prints a link into the local studio, starting the dashboard first if it is not running.
//   node scripts/link.mjs                    the studio home
//   node scripts/link.mjs lesson 03          a lesson page
//   node scripts/link.mjs project <folder>   a project's review page
// Always take links from here: the port moves up from 4700 when another program already uses it.
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {config, p, readJson, WIN} from './lib/common.mjs';

const base = config().dashboardPort || 4700;
const samePath = (a, b) => {
  if (!a || !b) return false;
  const n = s => resolve(s);
  return WIN ? n(a).toLowerCase() === n(b).toLowerCase() : n(a) === n(b);
};
async function ours(port) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/whoami`, {signal: AbortSignal.timeout(800)});
    const data = await r.json();
    return data.app === 'magik-studio' && samePath(data.root, p());
  } catch { return false; }
}
async function find() {
  const noted = readJson(p('.state', 'dashboard.json'))?.port;
  for (const port of [noted, ...Array.from({length: 20}, (_, i) => base + i)]) if (port && await ours(port)) return port;
  return null;
}
try {
  const [kind, arg] = process.argv.slice(2);
  if (kind === 'project' && !(arg && /^[\w.-]+$/.test(arg) && existsSync(p('projects', arg)))) throw Error(`No project "${arg}" in projects/.`);
  if (kind === 'lesson' && !/^\d{2}$/.test(arg || '')) throw Error('Usage: node scripts/link.mjs lesson 01');
  let port = await find();
  if (!port) {
    spawn(process.execPath, [p('dashboard', 'serve.mjs')], {cwd: p(), detached: true, stdio: 'ignore', windowsHide: true}).unref();
    for (let i = 0; i < 40 && !port; i++) { await new Promise(r => setTimeout(r, 250)); port = await find(); }
    if (!port) throw Error('The studio did not start. Run "node dashboard/serve.mjs" to see why.');
  }
  const hash = kind === 'lesson' ? `#lesson-${arg}` : kind === 'project' ? `#project=${encodeURIComponent(arg)}` : '';
  console.log(`http://localhost:${port}/${hash}`);
} catch (error) { console.error(error.message); process.exitCode = 1; }
